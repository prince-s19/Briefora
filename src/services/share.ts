import { z } from 'zod';
import {
  ClaimLabelSchema,
  MatchTypeSchema,
  ScopeVerdictSchema,
  SupportedLanguageSchema,
  TemplateSlotSchema,
} from '@/shared/schemas';
import {
  CLIENT_LINK_PRIVACY_WARNING,
  decodeClientLink,
  decodeReplyCode,
  deriveQuestionOptions,
  encodeClientLink,
  encodeReplyCode,
  generateCompactFormId,
  getFormSubmissionRecord,
  hasFormBeenSubmitted,
  markFormSubmitted,
  MAX_CLIENT_QUESTIONS,
  type ClientAnswerItem,
  type ClientLinkPayload,
  type ClientQuestionItem,
  type ClientReplyPayload,
  type DecodeResult,
  type EncodeClientLinkParams,
  type FormSubmissionRecord,
} from '@/infra/client-link';
import {
  buildEmailShareUrl,
  buildWhatsAppShareUrl,
  DEFAULT_BRIEFORA_LOGO_URL,
  downloadBlobAsFile,
  generateQrDataUrl,
  QR_POSTER_HEIGHT,
  QR_POSTER_WIDTH,
  renderQrPosterPng,
  sharePosterOrLink,
  shareViaEmailWithPoster,
  shareViaWhatsAppWithPoster,
  tryCopyPosterImageToClipboard,
  type QrPosterInput,
  type QrPosterResult,
  type SharePosterChannelInput,
  type SharePosterChannelResult,
  type SharePosterOrLinkInput,
  type SharePosterOutcome,
} from '@/infra/qr-poster';
import { exportWithShareKey, importWithShareKey, type EncryptedPayload } from '@/infra/crypto';
import type {
  BrieforaStore,
  DecryptedAuditEvent,
  DecryptedChangeRequest,
  DecryptedClaim,
  DecryptedProject,
  DecryptedRequest,
  DecryptedSnapshot,
  SnapshotClaimEntry,
} from '@/infra/store';
import { logAuditEvent } from './change';

/**
 * Client answer link, reply code application, and encrypted share bundle export/import.
 * Governing spec: BP §7 (F19, F20, F26), §13.2, §13.3, §15.3; Fig 7, Fig 9, Fig 10.
 */

export {
  buildEmailShareUrl,
  buildWhatsAppShareUrl,
  CLIENT_LINK_PRIVACY_WARNING,
  DEFAULT_BRIEFORA_LOGO_URL,
  deriveQuestionOptions,
  downloadBlobAsFile,
  generateCompactFormId,
  generateQrDataUrl,
  getFormSubmissionRecord,
  hasFormBeenSubmitted,
  markFormSubmitted,
  MAX_CLIENT_QUESTIONS,
  QR_POSTER_HEIGHT,
  QR_POSTER_WIDTH,
  renderQrPosterPng,
  sharePosterOrLink,
  shareViaEmailWithPoster,
  shareViaWhatsAppWithPoster,
  tryCopyPosterImageToClipboard,
};
export type {
  ClientAnswerItem,
  ClientLinkPayload,
  ClientQuestionItem,
  ClientReplyPayload,
  DecodeResult,
  EncodeClientLinkParams,
  FormSubmissionRecord,
  QrPosterInput,
  QrPosterResult,
  SharePosterChannelInput,
  SharePosterChannelResult,
  SharePosterOrLinkInput,
  SharePosterOutcome,
};
export type { EncryptedPayload };
export type { BrieforaStore, DecryptedProject };

export const SHARE_EXPORT_WARNING =
  'Anyone with the share bundle and link (containing the decryption key after #) can read this project.';

const ShareBundleSchema = z.object({
  v: z.literal(1),
  exportedAt: z.number().int().nonnegative(),
  project: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    client_label: z.string().min(1),
    currency: z.string().min(1),
    language: SupportedLanguageSchema,
    hourly_rate: z.number().nonnegative(),
    revision_rounds: z.number().int().nonnegative(),
    extra_round_fee: z.number().nonnegative(),
    created_at: z.number().int().nonnegative(),
  }),
  requests: z.array(
    z.object({
      id: z.string().min(1),
      source_type: z.enum(['paste', 'pdf', 'docx', 'txt', 'whatsapp']),
      masked_text: z.string(),
      original_text: z.string().optional(),
      created_at: z.number().int().nonnegative(),
    }),
  ),
  claims: z.array(
    z.object({
      id: z.string().min(1),
      request_id: z.string().min(1),
      point: z.string(),
      label: ClaimLabelSchema,
      reason: z.string(),
      quote: z.string(),
      span_start: z.number().int(),
      span_end: z.number().int(),
      match_type: MatchTypeSchema,
      confidence: z.number().min(0).max(1).nullable(),
      slot: TemplateSlotSchema.optional(),
      created_at: z.number().int().nonnegative(),
    }),
  ),
  snapshots: z.array(
    z.object({
      id: z.string().min(1),
      version: z.number().int().positive(),
      source: z.enum(['initial', 'client_reply', 'change_order', 'manual_edit']),
      claims: z.array(
        z.object({
          id: z.string().min(1),
          point: z.string(),
          label: ClaimLabelSchema,
          quote: z.string(),
          reason: z.string(),
          slot: TemplateSlotSchema.optional(),
          match_type: MatchTypeSchema,
          confidence: z.number().min(0).max(1).nullable(),
        }),
      ),
      created_at: z.number().int().nonnegative(),
    }),
  ),
  changeRequests: z.array(
    z.object({
      id: z.string().min(1),
      verdict: ScopeVerdictSchema,
      quote: z.string(),
      item: z.string(),
      reason: z.string(),
      order_text: z.string(),
      hours_est: z.number().nonnegative(),
      amount: z.number().nonnegative(),
      status: z.enum(['draft', 'proposed', 'accepted', 'rejected']),
      paid: z.boolean(),
      created_at: z.number().int().nonnegative(),
    }),
  ),
  auditEvents: z.array(
    z.object({
      id: z.string().min(1),
      type: z.enum([
        'project_created',
        'snapshot_created',
        'claim_dropped',
        'claim_downgraded',
        'scope_checked',
        'change_order_drafted',
        'change_accepted',
        'change_rejected',
        'client_link_created',
        'client_reply_applied',
        'unplanned_work_logged',
      ]),
      detail: z.record(z.string(), z.unknown()),
      created_at: z.number().int().nonnegative(),
    }),
  ),
});

function generateId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `shr_${String(Date.now())}_${Math.random().toString(36).slice(2, 10)}`;
}

export interface CreateClientLinkParams {
  projectId: string;
  baseUrl: string;
  formId?: string;
  revision?: number;
  clientName?: string;
  freelancerName?: string;
  companyName?: string;
  projectSummary?: string;
  confirmedScope?: string[];
  timeline?: string;
  paymentNotes?: string;
  createdAtIso?: string;
  questions: Array<{
    id: string;
    text: string;
    slot?: string;
    doubtPhrase?: string;
    doubtReason?: string;
    options?: string[];
  }>;
}

export interface CreateClientLinkResult {
  url: string;
  fragment: string;
  privacyWarning: string;
  questionCount: number;
  payload: ClientLinkPayload;
  formId: string;
  revision: number;
  createdAtIso: string;
}

/**
 * F19: createClientLink — Encodes up to 20 questions and optional prefilled context into the
 * URL `#` fragment with zero server storage.
 */
export async function createClientLink(
  store: BrieforaStore,
  params: CreateClientLinkParams,
): Promise<CreateClientLinkResult> {
  const project = await store.getProject(params.projectId);
  if (!project) {
    throw new Error(`Project "${params.projectId}" not found.`);
  }

  const formId = params.formId?.trim() || generateCompactFormId();
  const revision = params.revision ?? 1;
  const createdAtIso = params.createdAtIso?.trim() || new Date().toISOString();
  const clientName = params.clientName?.trim() || project.client_label;

  const encoded = encodeClientLink({
    baseUrl: params.baseUrl,
    projectId: project.id,
    projectTitle: project.name,
    formId,
    revision,
    clientName,
    ...(params.freelancerName !== undefined ? { freelancerName: params.freelancerName } : {}),
    ...(params.companyName !== undefined ? { companyName: params.companyName } : {}),
    ...(params.projectSummary !== undefined ? { projectSummary: params.projectSummary } : {}),
    ...(params.confirmedScope !== undefined ? { confirmedScope: params.confirmedScope } : {}),
    ...(params.timeline !== undefined ? { timeline: params.timeline } : {}),
    ...(params.paymentNotes !== undefined ? { paymentNotes: params.paymentNotes } : {}),
    createdAtIso,
    questions: params.questions,
  });

  await logAuditEvent(store, project.id, 'client_link_created', {
    question_count: params.questions.length,
    form_id: formId,
    revision,
  });

  return {
    ...encoded,
    questionCount: params.questions.length,
    formId,
    revision,
    createdAtIso,
  };
}

/**
 * F19: reopenClientLink — Creates an unlocked updated client link keeping the same `formId`
 * and bumping `revision` so a client who already submitted can edit and resubmit.
 */
export function reopenClientLink(
  previousLinkPayloadOrUrl: string | ClientLinkPayload,
  baseUrl?: string,
): Omit<CreateClientLinkResult, 'questionCount'> & { questionCount: number } {
  let previousPayload: ClientLinkPayload;
  let inferredBaseUrl = 'https://briefora.app/client';

  if (typeof previousLinkPayloadOrUrl === 'string') {
    const decoded = decodeClientLink(previousLinkPayloadOrUrl);
    if (!decoded.ok) {
      throw new Error(decoded.error);
    }
    previousPayload = decoded.data;
    const hashIdx = previousLinkPayloadOrUrl.indexOf('#');
    const candidateBase =
      hashIdx >= 0
        ? previousLinkPayloadOrUrl.slice(0, hashIdx).trim()
        : previousLinkPayloadOrUrl.trim();
    if (/^https?:\/\//i.test(candidateBase)) {
      inferredBaseUrl = candidateBase;
    }
  } else {
    previousPayload = previousLinkPayloadOrUrl;
  }

  const targetBaseUrl = baseUrl?.trim() || inferredBaseUrl;
  const formId = previousPayload.formId?.trim() || previousPayload.projectId;
  const revision = (previousPayload.revision ?? 1) + 1;
  const createdAtIso = new Date().toISOString();

  const encoded = encodeClientLink({
    baseUrl: targetBaseUrl,
    projectId: previousPayload.projectId,
    ...(previousPayload.projectTitle !== undefined
      ? { projectTitle: previousPayload.projectTitle }
      : {}),
    formId,
    revision,
    ...(previousPayload.clientName !== undefined ? { clientName: previousPayload.clientName } : {}),
    ...(previousPayload.freelancerName !== undefined
      ? { freelancerName: previousPayload.freelancerName }
      : {}),
    ...(previousPayload.companyName !== undefined
      ? { companyName: previousPayload.companyName }
      : {}),
    ...(previousPayload.projectSummary !== undefined
      ? { projectSummary: previousPayload.projectSummary }
      : {}),
    ...(previousPayload.confirmedScope !== undefined
      ? { confirmedScope: previousPayload.confirmedScope }
      : {}),
    ...(previousPayload.timeline !== undefined ? { timeline: previousPayload.timeline } : {}),
    ...(previousPayload.paymentNotes !== undefined
      ? { paymentNotes: previousPayload.paymentNotes }
      : {}),
    createdAtIso,
    questions: previousPayload.questions,
  });

  return {
    ...encoded,
    questionCount: previousPayload.questions.length,
    formId,
    revision,
    createdAtIso,
  };
}

/**
 * Formats decoded client clarification answers into a clean structured follow-up message
 * ready for AI re-analysis inside the project's Chat (`request`) screen.
 */
export function formatClientReplyForAiAnalysis(
  projectName: string,
  clientName: string,
  answers: Array<{ question: string; answer: string; slot?: string }>,
): string {
  const cleanProject = projectName.trim() || 'Project';
  const cleanClient = clientName.trim() || 'Client';

  const lines: string[] = [
    `Client clarification update for "${cleanProject}" (from ${cleanClient}):`,
    '',
  ];

  answers.forEach((item, index) => {
    const slotTag = item.slot?.trim() ? ` [${item.slot.trim()}]` : '';
    lines.push(`${String(index + 1)}. Q${slotTag}: ${item.question.trim()}`);
    lines.push(`   A: ${item.answer.trim()}`);
    lines.push('');
  });

  lines.push(
    'Please analyse these client answers against the existing brief: update confirmed items, flag anything still unclear or missing, and note any potential scope changes.',
  );

  return lines.join('\n').trim();
}

/**
 * Helper for the static Client Link screen (no login, zero network calls) to decode `#q=...`
 * questions from the URL hash or pasted link (BP §13.2, Fig 7, Fig 10).
 */
export function decodeClientLinkFromHash(urlOrHash: string): DecodeResult<ClientLinkPayload> {
  return decodeClientLink(urlOrHash);
}

/**
 * Helper for the static Client Link screen (no login) to encode answers into a reply code (Fig 7).
 */
export function buildClientReplyCode(
  payload: ClientReplyPayload,
  options?: { maxPartLength?: number },
): { parts: string[]; totalParts: number; fullCode: string } {
  return encodeReplyCode(payload, options);
}

/**
 * F20: applyClientReply — Decodes and validates a client reply code, saves Snapshot v(n+1),
 * and creates one AuditEvent per client answer (Fig 7 step 8).
 */
export async function applyClientReply(
  store: BrieforaStore,
  projectId: string,
  replyCode: string | string[],
): Promise<{ snapshot: DecryptedSnapshot; appliedAnswersCount: number }> {
  const project = await store.getProject(projectId);
  if (!project) {
    throw new Error(`Project "${projectId}" not found.`);
  }

  const decoded = decodeReplyCode(replyCode);
  if (!decoded.ok) {
    throw new Error(decoded.error);
  }

  if (decoded.data.projectId !== project.id) {
    throw new Error(`Reply code belongs to a different project ("${decoded.data.projectId}").`);
  }

  const latestSnapshot = await store.getLatestSnapshot(project.id);
  const nextVersion = (latestSnapshot?.version ?? 0) + 1;
  const existingClaims = latestSnapshot?.claims ?? [];

  const answerClaims: SnapshotClaimEntry[] = decoded.data.answers.map((ans) => {
    const isUnsure = /^(?:i'?m\s+)?not\s+sure(?:\s+yet)?$/i.test(ans.answer.trim());
    return {
      id: generateId(),
      point: `${ans.question} -> ${ans.answer}`,
      label: isUnsure ? 'Unclear' : 'Confirmed',
      quote: ans.answer,
      reason: isUnsure
        ? `Client marked unsure (${new Date(decoded.data.answeredAt).toISOString()})`
        : `Confirmed by client reply (${new Date(decoded.data.answeredAt).toISOString()})`,
      ...(ans.slot !== undefined ? { slot: ans.slot as SnapshotClaimEntry['slot'] } : {}),
      match_type: isUnsure ? 'none' : 'exact',
      confidence: isUnsure ? 0.5 : 1,
    };
  });

  // Replace/update matching slot claims in the snapshot & latest request so counts and open questions update immediately (FX-04).
  const answeredBySlot = new Map<string, SnapshotClaimEntry>();
  for (const ac of answerClaims) {
    if (ac.slot) answeredBySlot.set(ac.slot, ac);
  }
  const mergedSnapshotClaims: SnapshotClaimEntry[] = [
    ...existingClaims.filter((c) => !c.slot || !answeredBySlot.has(c.slot)),
    ...answerClaims,
  ];

  const snapshot = await store.saveSnapshot({
    id: generateId(),
    project_id: project.id,
    version: nextVersion,
    source: 'client_reply',
    claims: mergedSnapshotClaims,
  });

  const requests = await store.listRequests(project.id);
  const latestReq = requests[0];
  if (latestReq) {
    const existingReqClaims = await store.listClaims(project.id, latestReq.id);
    const nowMs = Date.now();
    const updatedClaims = [
      ...existingReqClaims.filter((c) => !c.slot || !answeredBySlot.has(c.slot)),
      ...answerClaims.map((ac) => ({
        id: ac.id,
        request_id: latestReq.id,
        project_id: project.id,
        point: ac.point,
        label: ac.label,
        reason: ac.reason,
        quote: ac.quote,
        span_start: 0,
        span_end: ac.quote.length,
        match_type: ac.match_type,
        confidence: ac.confidence,
        ...(ac.slot !== undefined ? { slot: ac.slot } : {}),
        created_at: nowMs,
      })),
    ];
    await store.saveClaims(updatedClaims);
  }

  // Fig 7 step 8: save an audit event for each answer
  for (const ans of decoded.data.answers) {
    await logAuditEvent(store, project.id, 'client_reply_applied', {
      question_id: ans.questionId,
      question: ans.question,
      quote: ans.answer,
      answered_at: decoded.data.answeredAt,
      snapshot_version: snapshot.version,
    });
  }

  return {
    snapshot,
    appliedAnswersCount: decoded.data.answers.length,
  };
}

export interface ExportShareBundleResult {
  encryptedBundle: EncryptedPayload;
  shareKey: string;
  shareUrl: string;
  warning: string;
}

/**
 * F26: exportShareBundle — Exports an entire project as one AES-256-GCM encrypted bundle
 * encrypted with a fresh random key K, returning K after `#` in the link (BP §15.3, Fig 9).
 */
export async function exportShareBundle(
  store: BrieforaStore,
  projectId: string,
  baseUrl = 'https://briefora.app/import',
): Promise<ExportShareBundleResult> {
  const project = await store.getProject(projectId);
  if (!project) {
    throw new Error(`Project "${projectId}" not found.`);
  }

  const [requests, claims, snapshots, changeRequests, auditEvents] = await Promise.all([
    store.listRequests(projectId),
    store.listClaims(projectId),
    store.listSnapshots(projectId),
    store.listChangeRequests(projectId),
    store.listAuditEvents(projectId),
  ]);

  const bundle = ShareBundleSchema.parse({
    v: 1,
    exportedAt: Date.now(),
    project,
    requests: requests.map((r) => ({
      id: r.id,
      source_type: r.source_type,
      masked_text: r.masked_text,
      ...(r.original_text !== undefined ? { original_text: r.original_text } : {}),
      created_at: r.created_at,
    })),
    claims: claims.map((c) => ({
      id: c.id,
      request_id: c.request_id,
      point: c.point,
      label: c.label,
      reason: c.reason,
      quote: c.quote,
      span_start: c.span_start,
      span_end: c.span_end,
      match_type: c.match_type,
      confidence: c.confidence,
      ...(c.slot !== undefined ? { slot: c.slot } : {}),
      created_at: c.created_at,
    })),
    snapshots: snapshots.map((s) => ({
      id: s.id,
      version: s.version,
      source: s.source,
      claims: s.claims,
      created_at: s.created_at,
    })),
    changeRequests: changeRequests.map((cr) => ({
      id: cr.id,
      verdict: cr.verdict,
      quote: cr.quote,
      item: cr.item,
      reason: cr.reason,
      order_text: cr.order_text,
      hours_est: cr.hours_est,
      amount: cr.amount,
      status: cr.status,
      paid: cr.paid,
      created_at: cr.created_at,
    })),
    auditEvents: auditEvents.map((ev) => ({
      id: ev.id,
      type: ev.type,
      detail: ev.detail,
      created_at: ev.created_at,
    })),
  });

  const { payload, shareKey } = await exportWithShareKey(JSON.stringify(bundle));
  const cleanBase = baseUrl.split('#')[0] ?? baseUrl;
  return {
    encryptedBundle: payload,
    shareKey,
    shareUrl: `${cleanBase}#share=${shareKey}`,
    warning: SHARE_EXPORT_WARNING,
  };
}

/**
 * F26: importShareBundle — Decrypts a shared bundle using key K from the `#` fragment
 * and restores the project into the local encrypted store under a fresh local non-extractable key.
 */
export async function importShareBundle(
  store: BrieforaStore,
  encryptedBundle: EncryptedPayload,
  shareKeyOrHash: string,
): Promise<{
  project: DecryptedProject;
  counts: {
    requests: number;
    claims: number;
    snapshots: number;
    changeRequests: number;
    auditEvents: number;
  };
}> {
  const hashIndex = shareKeyOrHash.indexOf('#');
  const fragment = hashIndex >= 0 ? shareKeyOrHash.slice(hashIndex + 1) : shareKeyOrHash;
  const shareKey = fragment.startsWith('share=') ? fragment.slice('share='.length) : fragment;

  const plaintextJson = await importWithShareKey(encryptedBundle, shareKey);
  const parsedJson: unknown = JSON.parse(plaintextJson);
  const bundle = ShareBundleSchema.parse(parsedJson);

  // Avoid overwriting an existing project on this device if the same ID already exists.
  const existing = await store.getProject(bundle.project.id);
  const targetProjectId = existing ? generateId() : bundle.project.id;

  const project = await store.createProject({
    id: targetProjectId,
    name: bundle.project.name,
    client_label: bundle.project.client_label,
    currency: bundle.project.currency,
    language: bundle.project.language,
    hourly_rate: bundle.project.hourly_rate,
    revision_rounds: bundle.project.revision_rounds,
    extra_round_fee: bundle.project.extra_round_fee,
    created_at: bundle.project.created_at,
  });

  const requestIdMap = new Map<string, string>();
  for (const req of bundle.requests) {
    const newReqId = existing ? generateId() : req.id;
    requestIdMap.set(req.id, newReqId);
    const toSave: Omit<DecryptedRequest, 'created_at'> & { created_at?: number } = {
      id: newReqId,
      project_id: project.id,
      source_type: req.source_type,
      masked_text: req.masked_text,
      ...(req.original_text !== undefined ? { original_text: req.original_text } : {}),
      created_at: req.created_at,
    };
    await store.saveRequest(toSave);
  }

  const claimsToSave: Array<Omit<DecryptedClaim, 'created_at'> & { created_at?: number }> =
    bundle.claims.map((c) => ({
      id: existing ? generateId() : c.id,
      request_id: requestIdMap.get(c.request_id) ?? c.request_id,
      project_id: project.id,
      point: c.point,
      label: c.label,
      reason: c.reason,
      quote: c.quote,
      span_start: c.span_start,
      span_end: c.span_end,
      match_type: c.match_type,
      confidence: c.confidence,
      ...(c.slot !== undefined ? { slot: c.slot } : {}),
      created_at: c.created_at,
    }));
  await store.saveClaims(claimsToSave);

  for (const snap of bundle.snapshots) {
    await store.saveSnapshot({
      id: existing ? generateId() : snap.id,
      project_id: project.id,
      version: snap.version,
      source: snap.source,
      claims: snap.claims,
      created_at: snap.created_at,
    });
  }

  for (const cr of bundle.changeRequests) {
    const crToSave: Omit<DecryptedChangeRequest, 'created_at'> & { created_at?: number } = {
      id: existing ? generateId() : cr.id,
      project_id: project.id,
      verdict: cr.verdict,
      quote: cr.quote,
      item: cr.item,
      reason: cr.reason,
      order_text: cr.order_text,
      hours_est: cr.hours_est,
      amount: cr.amount,
      status: cr.status,
      paid: cr.paid,
      created_at: cr.created_at,
    };
    await store.saveChangeRequest(crToSave);
  }

  for (const ev of bundle.auditEvents) {
    const evToSave: Omit<DecryptedAuditEvent, 'created_at'> & { created_at?: number } = {
      id: existing ? generateId() : ev.id,
      project_id: project.id,
      type: ev.type,
      detail: ev.detail,
      created_at: ev.created_at,
    };
    await store.saveAuditEvent(evToSave);
  }

  return {
    project,
    counts: {
      requests: bundle.requests.length,
      claims: bundle.claims.length,
      snapshots: bundle.snapshots.length,
      changeRequests: bundle.changeRequests.length,
      auditEvents: bundle.auditEvents.length,
    },
  };
}
