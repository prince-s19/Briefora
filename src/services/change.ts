import {
  checkScopeChange as coreCheckScopeChange,
  computeChangeOrderAmount as coreComputeChangeOrderAmount,
  maskPersonalData,
  revisionPolicy as coreRevisionPolicy,
  verifyQuotes,
  type VerifiedClaim,
} from '@/core';
import type { ScopeVerdict, StyleProfile, SupportedLanguage } from '@/shared/schemas';
import { callScopeAi, type AiClientOptions } from '@/infra/ai-client';
import {
  exportEvidencePackToPdf,
  formatEvidencePackMarkdown,
  type DocumentExporterHooks,
  type EvidencePackDocument,
  type EvidencePackEvent,
} from '@/infra/exporters';
import type {
  AuditEventType,
  BrieforaStore,
  DecryptedAuditEvent,
  DecryptedChangeRequest,
  DecryptedSnapshot,
  SnapshotClaimEntry,
} from '@/infra/store';
import { retrieveProjectMemory } from './project';
import { getPromptStyleProfile } from './style';

/**
 * Scope change checking, deterministic change orders, audit logging, unplanned work, and evidence pack.
 * Governing spec: BP §7 (F15, F16, F17, F18, F21, F25), §13, §13.1; Fig 6, Fig 10.
 */

const MAX_OUTBOUND_SNAPSHOT_CHARS = 20_000;
const MAX_OUTBOUND_MEMORY_CHARS = 500;

export interface ScopeCorePort {
  maskPersonalData(text: string): { maskedText: string };
  checkScopeHeuristic(
    newMessage: string,
    snapshotClaims: SnapshotClaimEntry[],
    language?: SupportedLanguage,
  ): { verdict: ScopeVerdict; quote: string; reason: string };
}

function generateId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `chg_${String(Date.now())}_${Math.random().toString(36).slice(2, 10)}`;
}

function toVerifiedClaimsFromSnapshot(
  snapshotClaims: readonly SnapshotClaimEntry[],
): VerifiedClaim[] {
  return snapshotClaims.map((c) => ({
    point: c.point,
    label: c.label,
    quote: c.quote,
    ...(c.slot !== undefined ? { slot: c.slot } : {}),
    reason: c.reason,
    match_type: c.match_type,
    span_start: null,
    span_end: null,
  }));
}

function verifyQuoteInNewMessage(
  quote: string,
  message: string,
  language: SupportedLanguage,
): string | null {
  const trimmed = quote.trim();
  if (trimmed.length === 0) {
    return null;
  }
  // Use core Quote-or-Drop matcher (exact or >=95% fuzzy on a real span).
  // Pass label 'Unclear' so scope quotes containing vague terms are still verified by span existence.
  const result = verifyQuotes(
    [{ point: 'scope_check', label: 'Unclear', quote: trimmed, reason: 'scope check' }],
    message,
    { language },
  );
  const verified = result.claims[0];
  if (!verified || verified.match_type === 'none' || verified.quote.length === 0) {
    return null;
  }
  return verified.quote;
}

function maskOutboundMemoryItems(
  items: readonly string[],
  maskFn: (text: string) => { maskedText: string },
): string[] {
  return items.map((item) => {
    const masked = maskFn(item).maskedText;
    if (masked.length <= MAX_OUTBOUND_MEMORY_CHARS) {
      return masked;
    }
    return `${masked.slice(0, MAX_OUTBOUND_MEMORY_CHARS - 3)}...`;
  });
}

/**
 * Default scope core adapter backed by `src/core/` (F04, F17).
 */
export function createDefaultScopeCorePort(): ScopeCorePort {
  return {
    maskPersonalData(text: string) {
      return maskPersonalData(text);
    },
    checkScopeHeuristic(
      newMessage: string,
      snapshotClaims: SnapshotClaimEntry[],
      language: SupportedLanguage = 'en',
    ) {
      return coreCheckScopeChange(
        newMessage,
        toVerifiedClaimsFromSnapshot(snapshotClaims),
        language,
      );
    },
  };
}

/**
 * F15: logAuditEvent — Encrypts and saves an audit event row for a project.
 */
export async function logAuditEvent(
  store: BrieforaStore,
  projectId: string,
  type: AuditEventType,
  detail: Record<string, unknown>,
): Promise<DecryptedAuditEvent> {
  return store.saveAuditEvent({
    id: generateId(),
    project_id: projectId,
    type,
    detail,
  });
}

/**
 * F25: revisionPolicy — Builds standard revision policy text from revision rounds and extra-round rate.
 */
export function revisionPolicy(
  revisionRounds: number,
  extraRoundRate: number,
  currency = 'INR',
  language: SupportedLanguage = 'en',
): string {
  const rounds = Math.max(0, Math.floor(revisionRounds));
  const rate = Math.max(0, extraRoundRate);
  return coreRevisionPolicy({
    revisionRounds: rounds,
    extraRoundFee: rate,
    currency,
    language,
  });
}

/**
 * F18: computeChangeOrderAmount — Deterministic code formula per BP §13.1.
 * Amount = estimated hours * hourly rate + (includeExtraRound ? extraRoundFee : 0).
 * AI never sets any number.
 */
export function computeChangeOrderAmount(
  hours: number,
  hourlyRate: number,
  extraRoundFee = 0,
  includeExtraRound = false,
): number {
  const result = coreComputeChangeOrderAmount({
    hours,
    hourlyRate,
    extraRoundFee,
    includeExtraRound,
  });
  return Number(result.totalAmount.toFixed(2));
}

/**
 * Applies optional display rounding from device StyleProfile without mutating exact accounting totals.
 */
export function formatDisplayAmount(
  exactAmount: number,
  rounding: StyleProfile['rounding'],
): number {
  if (rounding === '100') {
    return Math.round(exactAmount / 100) * 100;
  }
  if (rounding === '500') {
    return Math.round(exactAmount / 500) * 500;
  }
  return exactAmount;
}

export interface CheckScopeChangeParams {
  projectId: string;
  newMessage: string;
  aiEnabled?: boolean;
  core?: ScopeCorePort;
  aiOptions?: AiClientOptions;
}

export interface CheckScopeChangeResult {
  verdict: ScopeVerdict;
  quote: string;
  reason: string;
  aiUsed: boolean;
  aiNotice: string | null;
  snapshotVersion: number;
}

/**
 * F17: checkScopeChange — Compares a new client message against the latest project snapshot.
 * Enforces Quote-or-Drop on the returned quote (Fig 6) and logs an audit event (F15).
 */
export async function checkScopeChange(
  store: BrieforaStore,
  params: CheckScopeChangeParams,
): Promise<CheckScopeChangeResult> {
  const project = await store.getProject(params.projectId);
  if (!project) {
    throw new Error(`Project "${params.projectId}" not found.`);
  }

  const latestSnapshot = await store.getLatestSnapshot(project.id);
  const snapshotClaims = latestSnapshot?.claims ?? [];
  const snapshotSummary =
    snapshotClaims.length > 0
      ? snapshotClaims.map((c) => `[${c.label}] ${c.point} ("${c.quote}")`).join('\n')
      : 'No confirmed scope claims in snapshot yet.';

  const core = params.core ?? createDefaultScopeCorePort();
  const { maskedText } = core.maskPersonalData(params.newMessage);
  const aiEnabled = params.aiEnabled ?? true;

  let verdict: ScopeVerdict;
  let quote: string;
  let reason: string;
  let aiUsed = false;
  let aiNotice: string | null = null;

  if (aiEnabled) {
    const [styleProfile, projectMemory] = await Promise.all([
      getPromptStyleProfile(store),
      retrieveProjectMemory(store, project.id, maskedText, 5),
    ]);

    // Fig 1 / AGENTS.md §4.1: mask all outbound snapshot & project memory text before leaving the browser
    const maskedSnapshot = core
      .maskPersonalData(snapshotSummary)
      .maskedText.slice(0, MAX_OUTBOUND_SNAPSHOT_CHARS);
    const maskedMemory = maskOutboundMemoryItems(projectMemory, (t) => core.maskPersonalData(t));

    const aiRes = await callScopeAi(
      {
        maskedText,
        snapshot: maskedSnapshot,
        language: project.language,
        styleProfile,
        ...(maskedMemory.length > 0 ? { projectMemory: maskedMemory } : {}),
      },
      params.aiOptions,
    );

    if (aiRes.ok) {
      aiUsed = true;
      verdict = aiRes.output.verdict;
      quote = aiRes.output.quote;
      reason = aiRes.output.reason;
    } else {
      aiNotice = aiRes.message;
      const fallback = core.checkScopeHeuristic(
        params.newMessage,
        snapshotClaims,
        project.language,
      );
      verdict = fallback.verdict;
      quote = fallback.quote;
      reason = fallback.reason;
    }
  } else {
    aiNotice = 'AI disabled by user; running in rule-only mode.';
    const fallback = core.checkScopeHeuristic(params.newMessage, snapshotClaims, project.language);
    verdict = fallback.verdict;
    quote = fallback.quote;
    reason = fallback.reason;
  }

  // Fig 6 Verifier: quoted text must exist in the new message (exact or >=95% fuzzy)
  const verifiedQuote = verifyQuoteInNewMessage(quote, params.newMessage, project.language);
  if (verifiedQuote === null) {
    await logAuditEvent(store, project.id, 'claim_downgraded', {
      context: 'scope_check',
      original_verdict: verdict,
      resulting_verdict: 'ambiguous',
      reason: 'Quote not found in new client message',
      quote,
    });
    verdict = 'ambiguous';
    quote = '';
    reason = `${reason} (Downgraded to ambiguous: quote not verified in new message.)`;
  } else {
    quote = verifiedQuote;
  }

  await logAuditEvent(store, project.id, 'scope_checked', {
    verdict,
    quote,
    reason,
    snapshot_version: latestSnapshot?.version ?? 0,
    ai_used: aiUsed,
  });

  return {
    verdict,
    quote,
    reason,
    aiUsed,
    aiNotice,
    snapshotVersion: latestSnapshot?.version ?? 0,
  };
}

export interface DraftChangeOrderParams {
  projectId: string;
  item: string;
  quote: string;
  reason: string;
  hoursEst: number;
  verdict?: ScopeVerdict;
  includeExtraRound?: boolean;
  status?: 'draft' | 'proposed';
}

export interface DraftChangeOrderResult {
  changeRequest: DecryptedChangeRequest;
  formula: string;
  displayAmount: number;
  revisionText: string;
}

/**
 * F18, F25: draftChangeOrder — Creates a change order using the deterministic rate formula
 * (`hours * hourly_rate + optional extra_round_fee`) and project revision policy text.
 */
export async function draftChangeOrder(
  store: BrieforaStore,
  params: DraftChangeOrderParams,
): Promise<DraftChangeOrderResult> {
  const project = await store.getProject(params.projectId);
  if (!project) {
    throw new Error(`Project "${params.projectId}" not found.`);
  }

  const style = await getPromptStyleProfile(store);
  const includeExtra = params.includeExtraRound ?? false;
  const amount = computeChangeOrderAmount(
    params.hoursEst,
    project.hourly_rate,
    project.extra_round_fee,
    includeExtra,
  );
  const displayAmount = formatDisplayAmount(amount, style.rounding);

  const extraPart =
    includeExtra && project.extra_round_fee > 0
      ? ` + ${project.currency} ${String(project.extra_round_fee)} (extra round)`
      : '';
  const formula = `${String(params.hoursEst)} hrs × ${project.currency} ${String(project.hourly_rate)}/hr${extraPart} = ${project.currency} ${String(amount)}`;

  const revisionText =
    style.revision_text.trim().length > 0
      ? style.revision_text.trim()
      : revisionPolicy(
          project.revision_rounds,
          project.extra_round_fee,
          project.currency,
          project.language,
        );

  const i18nNote =
    project.language !== 'en'
      ? ` [TODO(i18n): localize change order template for ${project.language}]`
      : '';

  const orderText = [
    `Change Order — ${project.name} (${project.client_label})${i18nNote}`,
    `Requested item: ${params.item}`,
    `Client quote: "${params.quote}"`,
    `Formula: ${formula}`,
    `Total amount: ${project.currency} ${String(amount)}`,
    `Revision policy: ${revisionText}`,
  ].join('\n');

  const changeRequest = await store.saveChangeRequest({
    id: generateId(),
    project_id: project.id,
    verdict: params.verdict ?? 'out_of_scope',
    quote: params.quote,
    item: params.item,
    reason: params.reason,
    order_text: orderText,
    hours_est: params.hoursEst,
    amount,
    status: params.status ?? 'draft',
    paid: false,
  });

  await logAuditEvent(store, project.id, 'change_order_drafted', {
    change_request_id: changeRequest.id,
    item: params.item,
    quote: params.quote,
    hours_est: params.hoursEst,
    rate_used: project.hourly_rate,
    extra_round_fee: includeExtra ? project.extra_round_fee : 0,
    amount,
    formula,
  });

  return {
    changeRequest,
    formula,
    displayAmount,
    revisionText,
  };
}

export interface RespondToChangeOrderParams {
  projectId: string;
  changeRequestId: string;
  accepted: boolean;
  hoursEst?: number;
  includeExtraRound?: boolean;
}

/**
 * Fig 6: respondToChangeOrder — Handles client acceptance or rejection of a change order.
 * If accepted: saves Snapshot v(n+1) and an audit event with quote and rate used.
 * If rejected: keeps the current snapshot unchanged and logs rejection.
 */
export async function respondToChangeOrder(
  store: BrieforaStore,
  params: RespondToChangeOrderParams,
): Promise<{ changeRequest: DecryptedChangeRequest; snapshot: DecryptedSnapshot | null }> {
  const project = await store.getProject(params.projectId);
  if (!project) {
    throw new Error(`Project "${params.projectId}" not found.`);
  }

  const existingList = await store.listChangeRequests(project.id);
  const target = existingList.find((c) => c.id === params.changeRequestId);
  if (!target) {
    throw new Error(`ChangeRequest "${params.changeRequestId}" not found.`);
  }
  if (target.status !== 'proposed') {
    throw new Error('Client response can only be recorded for a proposed change order.');
  }

  const nextHours = params.hoursEst ?? target.hours_est;
  const nextAmount =
    params.hoursEst === undefined && params.includeExtraRound === undefined
      ? target.amount
      : computeChangeOrderAmount(
          nextHours,
          project.hourly_rate,
          project.extra_round_fee,
          params.includeExtraRound ?? false,
        );

  const updated = await store.updateChangeRequest(project.id, target.id, {
    hours_est: nextHours,
    amount: nextAmount,
    status: params.accepted ? 'accepted' : 'rejected',
  });

  if (!params.accepted) {
    await logAuditEvent(store, project.id, 'change_rejected', {
      change_request_id: updated.id,
      quote: updated.quote,
      rate_used: project.hourly_rate,
      amount: updated.amount,
    });
    const currentSnapshot = await store.getLatestSnapshot(project.id);
    return { changeRequest: updated, snapshot: currentSnapshot };
  }

  const latestSnapshot = await store.getLatestSnapshot(project.id);
  const nextVersion = (latestSnapshot?.version ?? 0) + 1;
  const prevClaims = latestSnapshot?.claims ?? [];
  const nextClaims: SnapshotClaimEntry[] = [
    ...prevClaims,
    {
      id: updated.id,
      point: updated.item,
      label: 'Confirmed',
      quote: updated.quote,
      reason: `Accepted change order (${String(updated.hours_est)} hrs @ ${project.currency} ${String(project.hourly_rate)}/hr)`,
      match_type: updated.quote.trim().length > 0 ? 'exact' : 'none',
      confidence: 1,
    },
  ];

  const newSnapshot = await store.saveSnapshot({
    id: generateId(),
    project_id: project.id,
    version: nextVersion,
    source: 'change_order',
    claims: nextClaims,
  });

  await logAuditEvent(store, project.id, 'change_accepted', {
    change_request_id: updated.id,
    snapshot_version: newSnapshot.version,
    quote: updated.quote,
    hours_est: updated.hours_est,
    rate_used: project.hourly_rate,
    amount: updated.amount,
  });

  return { changeRequest: updated, snapshot: newSnapshot };
}

export interface TrackUnplannedWorkParams {
  projectId: string;
  item: string;
  quote: string;
  estimatedHours: number;
  paid: boolean;
}

export interface UnplannedWorkSummary {
  unpaidHours: number;
  paidHours: number;
  totalHours: number;
  entries: DecryptedChangeRequest[];
}

/**
 * F16: trackUnplannedWork — Records unplanned work hours (paid or unpaid) and returns updated summary totals.
 */
export async function trackUnplannedWork(
  store: BrieforaStore,
  params: TrackUnplannedWorkParams,
): Promise<{ entry: DecryptedChangeRequest; summary: UnplannedWorkSummary }> {
  const project = await store.getProject(params.projectId);
  if (!project) {
    throw new Error(`Project "${params.projectId}" not found.`);
  }

  const amount = computeChangeOrderAmount(params.estimatedHours, project.hourly_rate);
  const entry = await store.saveChangeRequest({
    id: generateId(),
    project_id: project.id,
    verdict: 'out_of_scope',
    quote: params.quote,
    item: params.item,
    reason: params.paid ? 'Unplanned work (paid)' : 'Unplanned work (unpaid)',
    order_text: `Unplanned work: ${params.item} (${String(params.estimatedHours)} hrs)`,
    hours_est: params.estimatedHours,
    amount,
    status: params.paid ? 'accepted' : 'proposed',
    paid: params.paid,
  });

  await logAuditEvent(store, project.id, 'unplanned_work_logged', {
    change_request_id: entry.id,
    item: params.item,
    quote: params.quote,
    hours_est: params.estimatedHours,
    paid: params.paid,
    rate_used: project.hourly_rate,
    amount,
  });

  const summary = await getUnplannedWorkSummary(store, project.id);
  return { entry, summary };
}

/**
 * F16: getUnplannedWorkSummary — Computes exact running totals of unpaid, paid, and total unplanned hours.
 */
export async function getUnplannedWorkSummary(
  store: BrieforaStore,
  projectId: string,
): Promise<UnplannedWorkSummary> {
  const all = await store.listChangeRequests(projectId);
  const entries = all.filter(
    (c) =>
      c.verdict === 'out_of_scope' &&
      c.status !== 'rejected' &&
      c.reason.startsWith('Unplanned work'),
  );

  let unpaidHours = 0;
  let paidHours = 0;
  for (const e of entries) {
    if (e.paid) {
      paidHours += e.hours_est;
    } else {
      unpaidHours += e.hours_est;
    }
  }

  return {
    unpaidHours: Number(unpaidHours.toFixed(2)),
    paidHours: Number(paidHours.toFixed(2)),
    totalHours: Number((unpaidHours + paidHours).toFixed(2)),
    entries,
  };
}

/**
 * F21: exportEvidencePack — Builds an evidence trail pack for a project and optional date range.
 */
export async function exportEvidencePack(
  store: BrieforaStore,
  projectId: string,
  options?: {
    from?: number;
    to?: number;
    exporterHooks?: DocumentExporterHooks;
    includePdf?: boolean;
  },
): Promise<{ pack: EvidencePackDocument; markdown: string; pdfBytes?: Uint8Array }> {
  const project = await store.getProject(projectId);
  if (!project) {
    throw new Error(`Project "${projectId}" not found.`);
  }

  const [auditEvents, changeRequests] = await Promise.all([
    store.listAuditEvents(projectId),
    store.listChangeRequests(projectId),
  ]);

  const from = options?.from;
  const to = options?.to;

  const filteredEvents = auditEvents.filter((ev) => {
    if (from !== undefined && ev.created_at < from) {
      return false;
    }
    if (to !== undefined && ev.created_at > to) {
      return false;
    }
    return true;
  });

  const filteredChanges = changeRequests.filter((cr) => {
    if (from !== undefined && cr.created_at < from) {
      return false;
    }
    if (to !== undefined && cr.created_at > to) {
      return false;
    }
    return true;
  });

  let acceptedChangeOrderAmount = 0;
  let unpaidUnplannedHours = 0;
  let paidUnplannedHours = 0;

  for (const cr of filteredChanges) {
    if (cr.status === 'accepted') {
      acceptedChangeOrderAmount += cr.amount;
    }
    if (cr.verdict === 'out_of_scope' && cr.status !== 'rejected') {
      if (cr.paid) {
        paidUnplannedHours += cr.hours_est;
      } else {
        unpaidUnplannedHours += cr.hours_est;
      }
    }
  }

  const events: EvidencePackEvent[] = filteredEvents.map((ev) => {
    const quote = typeof ev.detail.quote === 'string' ? ev.detail.quote : undefined;
    const rateUsed = typeof ev.detail.rate_used === 'number' ? ev.detail.rate_used : undefined;
    const amount = typeof ev.detail.amount === 'number' ? ev.detail.amount : undefined;
    const summary =
      typeof ev.detail.item === 'string'
        ? ev.detail.item
        : typeof ev.detail.reason === 'string'
          ? ev.detail.reason
          : ev.type;

    return {
      id: ev.id,
      timestampIso: new Date(ev.created_at).toISOString(),
      createdAt: ev.created_at,
      type: ev.type,
      ...(quote !== undefined ? { quote } : {}),
      ...(rateUsed !== undefined ? { rateUsed } : {}),
      ...(amount !== undefined ? { amount } : {}),
      summary,
    };
  });

  const pack: EvidencePackDocument = {
    projectId: project.id,
    projectName: project.name,
    clientLabel: project.client_label,
    currency: project.currency,
    hourlyRate: project.hourly_rate,
    generatedAtIso: new Date().toISOString(),
    dateRange: {
      ...(from !== undefined ? { fromIso: new Date(from).toISOString() } : {}),
      ...(to !== undefined ? { toIso: new Date(to).toISOString() } : {}),
    },
    totals: {
      acceptedChangeOrderAmount: Number(acceptedChangeOrderAmount.toFixed(2)),
      unpaidUnplannedHours: Number(unpaidUnplannedHours.toFixed(2)),
      paidUnplannedHours: Number(paidUnplannedHours.toFixed(2)),
      totalUnplannedHours: Number((unpaidUnplannedHours + paidUnplannedHours).toFixed(2)),
    },
    events,
  };

  const markdown = formatEvidencePackMarkdown(pack);
  let pdfBytes: Uint8Array | undefined;
  if (options?.includePdf) {
    pdfBytes = await exportEvidencePackToPdf(pack, options.exporterHooks);
  }

  return {
    pack,
    markdown,
    ...(pdfBytes !== undefined ? { pdfBytes } : {}),
  };
}
