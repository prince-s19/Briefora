import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileJson,
  FileSignature,
  FileSpreadsheet,
  FileText,
  GitPullRequest,
  Layers,
  ListChecks,
  PlusCircle,
  Scale,
  ScanSearch,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { AutoDismissBanner } from '@/ui/components/AutoDismissBanner';
import { Blockquote } from '@astryxdesign/core/Blockquote';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Code } from '@astryxdesign/core/Code';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack } from '@astryxdesign/core/HStack';
import { InfoTip } from '@astryxdesign/core/InfoTip';
import { List, ListItem } from '@astryxdesign/core/List';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import type { ScopeVerdict } from '@/shared/schemas';
import type { AnalyzeRequestResult } from '@/services/analysis';
import {
  checkScopeChange,
  computeChangeOrderAmount,
  draftChangeOrder,
  exportEvidencePack,
  formatDisplayAmount,
  getUnplannedWorkSummary,
  logAuditEvent,
  respondToChangeOrder,
  revisionPolicy,
  trackUnplannedWork,
  type CheckScopeChangeResult,
  type DraftChangeOrderResult,
  type UnplannedWorkSummary,
} from '@/services/change';
import type { createProject } from '@/services/project';
import {
  downloadFileInBrowser,
  exportChangeOrderPdf,
  exportEvidencePackDocument,
  exportEvidencePackDocxDocument,
  formatEvidenceMarkdown,
  readCoBrandingConfig,
  runExportPreFlightPiiCheck,
  type ExportAudienceMode,
  type ExportDocumentOptions,
} from '@/services/runtime';
import {
  buildTicketExportPack,
  createDexieGovernedRepository,
  createGovernedChangesService,
  formatTicketPackJiraCsv,
  GENESIS_HASH,
  SINGLE_DEVICE_LIMITATION_NOTE,
  type ApprovedTextHashVerificationResult,
  type AuditChainEntry,
  type AuditChainVerificationResult,
  type ChangeOrderApprover,
  type ChangeOrderState,
  type GovernedChangeOrder,
  type GovernedChangesService,
} from '@/services/governed-changes';
import {
  createDexieEncryptedScopeTraceStore,
  executeAndStoreScopeAgentRun,
  loadAndReplayScopeAgentRun,
  type DexieEncryptedScopeTraceStore,
} from '@/services/scope-agent';
import { getStyleProfile } from '@/services/style';
import {
  BentoActionTile,
  BentoPageHeader,
  BentoSectionCard,
  BentoStatTile,
  BentoTabs,
  pluralize,
  type BentoTabItem,
  type BentoTone,
} from '@/ui/components/BentoKit';
import { ESignatureControls, type ESignatureValue } from '@/ui/components/ESignatureControls';

type BrieforaStore = Parameters<typeof createProject>[0];
type DecryptedProject = Awaited<ReturnType<typeof createProject>>;
type DecryptedSnapshot = AnalyzeRequestResult['snapshot'];
type DecryptedChangeRequest = DraftChangeOrderResult['changeRequest'];
type DecryptedAuditEvent = Awaited<ReturnType<typeof logAuditEvent>>;

type ChangesTabId = 'check' | 'orders' | 'unplanned' | 'exports';

export interface ChangesScreenProps {
  store: BrieforaStore;
  project: DecryptedProject;
  aiEnabled: boolean;
  onExportEvidence?: () => Promise<void>;
  onProjectUpdated?: () => void;
}

export type ChangePreviewResult =
  | {
      valid: true;
      hours: number;
      amount: number;
      formula: string;
    }
  | {
      valid: false;
      error: string;
    };

const VERDICT_OPTIONS = [
  { value: 'out_of_scope', label: 'Out of scope' },
  { value: 'ambiguous', label: 'Ambiguous' },
  { value: 'in_scope', label: 'In scope' },
];

const EXPORT_AUDIENCE_OPTIONS: Array<{ value: ExportAudienceMode; label: string }> = [
  { value: 'client_safe', label: 'Client-Safe (hides hourly rate breakdown)' },
  { value: 'internal_audit', label: 'Internal Audit (includes rate & audit details)' },
];

/**
 * Pure helper: maps scope verdict enum to explicit text (never colour alone).
 */
export function getScopeVerdictText(verdict: ScopeVerdict): string {
  if (verdict === 'in_scope') {
    return 'In scope';
  }
  if (verdict === 'out_of_scope') {
    return 'Out of scope';
  }
  return 'Ambiguous';
}

/**
 * Pure helper: builds explicit pricing formula shown beside the computed amount (BP §13.1).
 */
export function formatChangeOrderFormula(
  hours: number,
  hourlyRate: number,
  currency: string,
  extraRoundFee: number,
  includeExtraRound: boolean,
  totalAmount: number,
): string {
  const extraPart =
    includeExtraRound && extraRoundFee > 0
      ? ` + ${currency} ${String(extraRoundFee)} (extra round)`
      : '';
  return `${String(hours)} hrs × ${currency} ${String(hourlyRate)}/hr${extraPart} = ${currency} ${String(totalAmount)}`;
}

/**
 * Pure helper: formats a saved change request's formula, preferring the exact stored `Formula:`
 * line in `cr.order_text` so extra-round fees and historical rates are never omitted.
 */
export function formatSavedChangeOrderFormula(
  cr: Pick<DecryptedChangeRequest, 'hours_est' | 'amount' | 'order_text'>,
  project: Pick<DecryptedProject, 'hourly_rate' | 'extra_round_fee' | 'currency'>,
): string {
  for (const line of cr.order_text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('Formula:')) {
      const storedFormula = trimmed.slice('Formula:'.length).trim();
      if (storedFormula.length > 0) {
        return storedFormula;
      }
    }
  }
  const baseAmount = computeChangeOrderAmount(cr.hours_est, project.hourly_rate, 0, false);
  const includesExtraRound =
    project.extra_round_fee > 0 &&
    Math.abs(cr.amount - (baseAmount + project.extra_round_fee)) < 1e-6;
  return formatChangeOrderFormula(
    cr.hours_est,
    project.hourly_rate,
    project.currency,
    project.extra_round_fee,
    includesExtraRound,
    cr.amount,
  );
}

/**
 * Pure helper: validates user-entered hours and computes deterministic change order amount + formula.
 * AI never sets any number (BP §13.1, F18).
 */
export function calculateDeterministicChangePreview(
  hoursRaw: string,
  hourlyRate: number,
  extraRoundFee: number,
  includeExtraRound: boolean,
  currency: string,
): ChangePreviewResult {
  const trimmed = hoursRaw.trim();
  if (trimmed.length === 0) {
    return { valid: false, error: 'Enter estimated hours to compute the amount.' };
  }
  const hours = Number(trimmed);
  if (!Number.isFinite(hours) || hours < 0) {
    return { valid: false, error: 'Estimated hours must be a non-negative number.' };
  }

  const amount = computeChangeOrderAmount(hours, hourlyRate, extraRoundFee, includeExtraRound);
  const formula = formatChangeOrderFormula(
    hours,
    hourlyRate,
    currency,
    extraRoundFee,
    includeExtraRound,
    amount,
  );

  return { valid: true, hours, amount, formula };
}

/**
 * Pure helper: sorts audit events newest first without mutating input.
 */
export function sortAuditEventsNewestFirst(
  events: readonly DecryptedAuditEvent[],
): DecryptedAuditEvent[] {
  return [...events].sort((a, b) => b.created_at - a.created_at);
}

/**
 * Pure helper: extracts a concise summary string from an audit event detail map.
 */
export function formatAuditEventSummary(event: DecryptedAuditEvent): string {
  const detail = event.detail;
  const parts: string[] = [];

  if (typeof detail.item === 'string' && detail.item.length > 0) {
    parts.push(detail.item);
  } else if (typeof detail.reason === 'string' && detail.reason.length > 0) {
    parts.push(detail.reason);
  } else if (typeof detail.verdict === 'string' && detail.verdict.length > 0) {
    parts.push(`Verdict: ${detail.verdict}`);
  }

  if (typeof detail.snapshot_version === 'number') {
    parts.push(`Snapshot v${String(detail.snapshot_version)}`);
  }
  if (typeof detail.quote === 'string' && detail.quote.length > 0) {
    parts.push(`Quote: "${detail.quote}"`);
  }
  if (typeof detail.rate_used === 'number') {
    parts.push(`Rate: ${String(detail.rate_used)}/hr`);
  }
  if (typeof detail.amount === 'number') {
    parts.push(`Amount: ${String(detail.amount)}`);
  }

  return parts.length > 0 ? parts.join(' | ') : event.type;
}

function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function triggerMarkdownDownload(filename: string, content: string): void {
  triggerFileDownload(filename, content, 'text/markdown');
}

function getGovernedStateLabel(state: ChangeOrderState): string {
  switch (state) {
    case 'draft':
      return 'Draft';
    case 'pending_approval':
      return 'Pending Approval';
    case 'approved':
      return 'Approved';
    case 'sent_to_client':
      return 'Sent to Client';
    case 'accepted':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'withdrawn':
      return 'Withdrawn';
  }
}

function getGovernedStateMeta(state: ChangeOrderState): {
  tone: BentoTone;
  label: string;
  icon: ReactNode;
} {
  switch (state) {
    case 'pending_approval':
      return {
        tone: 'amber',
        label: 'Pending Approval',
        icon: <Clock size={13} aria-hidden="true" />,
      };
    case 'approved':
      return {
        tone: 'green',
        label: 'Approved',
        icon: <CheckCircle2 size={13} aria-hidden="true" />,
      };
    case 'sent_to_client':
      return {
        tone: 'blue',
        label: 'Sent to Client',
        icon: <Send size={13} aria-hidden="true" />,
      };
    case 'accepted':
      return {
        tone: 'green',
        label: 'Accepted',
        icon: <CheckCircle2 size={13} aria-hidden="true" />,
      };
    case 'rejected':
      return {
        tone: 'red',
        label: 'Rejected',
        icon: <XCircle size={13} aria-hidden="true" />,
      };
    case 'withdrawn':
      return {
        tone: 'neutral',
        label: 'Withdrawn',
        icon: <AlertCircle size={13} aria-hidden="true" />,
      };
    case 'draft':
      return {
        tone: 'neutral',
        label: 'Draft',
        icon: <FileText size={13} aria-hidden="true" />,
      };
  }
}

function createLocalEventId(prefix: string): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `${prefix}_${globalThis.crypto.randomUUID()}`;
  }
  return `${prefix}_${String(Date.now())}_${Math.random().toString(36).slice(2, 10)}`;
}

type StoredScopeAgentRun = Awaited<ReturnType<typeof executeAndStoreScopeAgentRun>>;
type ScopeReplayResult = NonNullable<
  Awaited<ReturnType<typeof loadAndReplayScopeAgentRun>>
>['replay'];

function getVerdictPresentation(verdict: ScopeVerdict): {
  tone: BentoTone;
  badgeText: string;
  exactText: string;
  icon: ReactNode;
} {
  if (verdict === 'in_scope') {
    return {
      tone: 'green',
      badgeText: 'In Scope',
      exactText: getScopeVerdictText(verdict),
      icon: <CheckCircle2 size={14} aria-hidden="true" />,
    };
  }
  if (verdict === 'out_of_scope') {
    return {
      tone: 'red',
      badgeText: 'Out of Scope',
      exactText: getScopeVerdictText(verdict),
      icon: <XCircle size={14} aria-hidden="true" />,
    };
  }
  return {
    tone: 'amber',
    badgeText: 'New Change · Ambiguous',
    exactText: getScopeVerdictText(verdict),
    icon: <AlertTriangle size={14} aria-hidden="true" />,
  };
}

function getChangeStatusPresentation(status: DecryptedChangeRequest['status']): {
  tone: BentoTone;
  text: string;
  icon: ReactNode;
} {
  if (status === 'accepted') {
    return {
      tone: 'green',
      text: 'Approved',
      icon: <CheckCircle2 size={13} aria-hidden="true" />,
    };
  }
  if (status === 'rejected') {
    return {
      tone: 'red',
      text: 'Rejected',
      icon: <XCircle size={13} aria-hidden="true" />,
    };
  }
  if (status === 'proposed') {
    return {
      tone: 'amber',
      text: 'Pending Approval',
      icon: <Send size={13} aria-hidden="true" />,
    };
  }
  return {
    tone: 'neutral',
    text: 'Draft',
    icon: <Clock size={13} aria-hidden="true" />,
  };
}

function TonePill({ tone, icon, label }: { tone: BentoTone; icon?: ReactNode; label: string }) {
  return (
    <span
      className={`bento-tone-${tone} inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold leading-none whitespace-nowrap`}
      style={{
        backgroundColor: 'var(--b-chip-bg)',
        color: 'var(--b-chip-fg)',
        border: '1px solid var(--b-border)',
      }}
    >
      {icon}
      <span>{label}</span>
    </span>
  );
}

function formatHours(hours: number): string {
  return pluralize(hours, 'hr');
}

function formatScopeConfidenceDisplay(raw: string | undefined): string {
  if (!raw || raw.trim().length === 0 || /WP-6/i.test(raw)) {
    return 'Confidence: Not scored offline (local run; scores appear once calibrated)';
  }
  return raw;
}

function formatShortDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return new Date(timestamp).toISOString().slice(0, 10);
  }
}

export function ChangesScreen({
  store,
  project,
  aiEnabled,
  onExportEvidence,
  onProjectUpdated,
}: ChangesScreenProps) {
  const headingId = useId();
  const hoursInputId = useId();
  const extraRoundId = useId();
  const reduceMotion = useReducedMotion();

  const [activeTab, setActiveTab] = useState<ChangesTabId>('check');

  const [latestSnapshot, setLatestSnapshot] = useState<DecryptedSnapshot | null>(null);
  const [changeRequests, setChangeRequests] = useState<DecryptedChangeRequest[]>([]);
  const [unplannedSummary, setUnplannedSummary] = useState<UnplannedWorkSummary>({
    unpaidHours: 0,
    paidHours: 0,
    totalHours: 0,
    entries: [],
  });
  const [auditEvents, setAuditEvents] = useState<DecryptedAuditEvent[]>([]);
  const [roundingMode, setRoundingMode] = useState<'100' | '500' | 'none'>('none');
  const [loading, setLoading] = useState<boolean>(true);

  const [newMessage, setNewMessage] = useState<string>('');
  const [scopeResult, setScopeResult] = useState<CheckScopeChangeResult | null>(null);

  const [orderItem, setOrderItem] = useState<string>('');
  const [orderQuote, setOrderQuote] = useState<string>('');
  const [orderReason, setOrderReason] = useState<string>('');
  const [orderVerdict, setOrderVerdict] = useState<ScopeVerdict>('out_of_scope');
  const [hoursInput, setHoursInput] = useState<string>('');
  const [includeExtraRound, setIncludeExtraRound] = useState<boolean>(false);

  const [unplannedItem, setUnplannedItem] = useState<string>('');
  const [unplannedQuote, setUnplannedQuote] = useState<string>('');
  const [unplannedHoursInput, setUnplannedHoursInput] = useState<string>('1');
  const [unplannedPaid, setUnplannedPaid] = useState<boolean>(false);

  const [evidencePreview, setEvidencePreview] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [governedService, setGovernedService] = useState<GovernedChangesService | null>(null);
  const [governedOrders, setGovernedOrders] = useState<GovernedChangeOrder[]>([]);
  const [governedAuditEntries, setGovernedAuditEntries] = useState<AuditChainEntry[]>([]);
  const [auditVerification, setAuditVerification] = useState<AuditChainVerificationResult | null>(
    null,
  );
  const [textIntegrityResults, setTextIntegrityResults] = useState<
    Record<string, ApprovedTextHashVerificationResult>
  >({});
  const [govActorName, setGovActorName] = useState<string>('Freelancer');
  const [govApprovalLimitInput, setGovApprovalLimitInput] = useState<string>('10000');
  const [govApproverOne, setGovApproverOne] = useState<string>('');
  const [govApproverTwo, setGovApproverTwo] = useState<string>('');
  const [govReturnNote, setGovReturnNote] = useState<string>('');
  const [govClientEvidence, setGovClientEvidence] = useState<string>('');
  const [govWithdrawReason, setGovWithdrawReason] = useState<string>('');

  const [scopeTraceStore, setScopeTraceStore] = useState<DexieEncryptedScopeTraceStore | null>(
    null,
  );
  const [scopeAgentRun, setScopeAgentRun] = useState<StoredScopeAgentRun | null>(null);
  const [scopeReplayResult, setScopeReplayResult] = useState<ScopeReplayResult | null>(null);

  // PDF Export options for Change Orders & Evidence Pack
  const [exportAudienceMode, setExportAudienceMode] = useState<ExportAudienceMode>('client_safe');
  const [exportIncludeSignOff, setExportIncludeSignOff] = useState<boolean>(true);
  const [exportMaskPii, setExportMaskPii] = useState<boolean>(false);
  const [eSignature, setESignature] = useState<ESignatureValue>(() => ({
    freelancerName: '',
    clientOrCompanyName: project.client_label,
    signatureMode: 'none',
    typedSignature: '',
    includeVerifiedSeal: true,
  }));

  useEffect(() => {
    setESignature((prev) => ({
      ...prev,
      clientOrCompanyName: project.client_label,
    }));
  }, [project.id, project.client_label]);

  useEffect(() => {
    const repo = createDexieGovernedRepository();
    const service = createGovernedChangesService(repo);
    const traceStore = createDexieEncryptedScopeTraceStore();
    setGovernedService(service);
    setScopeTraceStore(traceStore);
    return () => {
      repo.close();
      traceStore.close();
    };
  }, []);

  const refreshGovernedData = useCallback(async () => {
    if (!governedService) return;
    const [orders, entries] = await Promise.all([
      governedService.listChangeOrders(project.id),
      governedService.listAuditEntries(project.id),
    ]);
    setGovernedOrders(orders);
    setGovernedAuditEntries(entries);
  }, [governedService, project.id]);

  useEffect(() => {
    if (!governedService) return;
    let cancelled = false;
    setAuditVerification(null);
    setTextIntegrityResults({});
    setScopeAgentRun(null);
    setScopeReplayResult(null);

    void Promise.all([
      governedService.listChangeOrders(project.id),
      governedService.listAuditEntries(project.id),
    ])
      .then(([orders, entries]) => {
        if (cancelled) return;
        setGovernedOrders(orders);
        setGovernedAuditEntries(entries);
      })
      .catch(() => {
        // Keep screen usable if governed store is unavailable in a restricted context.
      });

    return () => {
      cancelled = true;
    };
  }, [governedService, project.id]);

  const refreshProjectChanges = useCallback(async () => {
    const [snapshot, requests, summary, events, style] = await Promise.all([
      store.getLatestSnapshot(project.id),
      store.listChangeRequests(project.id),
      getUnplannedWorkSummary(store, project.id),
      store.listAuditEvents(project.id),
      getStyleProfile(store),
    ]);
    setLatestSnapshot(snapshot);
    setChangeRequests(requests);
    setUnplannedSummary(summary);
    setAuditEvents(sortAuditEventsNewestFirst(events));
    setRoundingMode(style.rounding);
  }, [store, project.id]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setScopeResult(null);
    setEvidencePreview(null);
    setStatusMessage(null);
    setErrorMessage(null);

    void Promise.all([
      store.getLatestSnapshot(project.id),
      store.listChangeRequests(project.id),
      getUnplannedWorkSummary(store, project.id),
      store.listAuditEvents(project.id),
      getStyleProfile(store),
    ])
      .then(([snapshot, requests, summary, events, style]) => {
        if (cancelled) return;
        setLatestSnapshot(snapshot);
        setChangeRequests(requests);
        setUnplannedSummary(summary);
        setAuditEvents(sortAuditEventsNewestFirst(events));
        setRoundingMode(style.rounding);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setErrorMessage(err instanceof Error ? err.message : 'Failed to load change log.');
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [store, project.id]);

  useEffect(() => {
    if (!scopeTraceStore) return;
    let cancelled = false;
    const isCancelled = (): boolean => cancelled;
    void scopeTraceStore
      .listEncryptedTraces(project.id)
      .then(async (rows) => {
        if (isCancelled() || rows.length === 0) return;
        const latest = [...rows].sort((a, b) => b.created_at - a.created_at)[0];
        if (!latest) return;
        const loaded = await loadAndReplayScopeAgentRun(scopeTraceStore, project.id, latest.id);
        if (!isCancelled() && loaded) {
          setScopeAgentRun(loaded.run);
        }
      })
      .catch(() => {
        // Keep screen usable if encrypted trace store is unavailable.
      });

    return () => {
      cancelled = true;
    };
  }, [scopeTraceStore, project.id]);

  const changePreview = useMemo(
    () =>
      calculateDeterministicChangePreview(
        hoursInput,
        project.hourly_rate,
        project.extra_round_fee,
        includeExtraRound,
        project.currency,
      ),
    [hoursInput, project.hourly_rate, project.extra_round_fee, includeExtraRound, project.currency],
  );

  const policyPreview = useMemo(() => {
    const rounds = Math.max(0, Math.floor(project.revision_rounds));
    if (project.extra_round_fee <= 0) {
      if (rounds > 0) {
        return `Includes ${pluralize(rounds, 'revision round')} · No extra-round fee set`;
      }
      return 'No extra-round fee set';
    }
    if (project.language === 'en') {
      return `Includes ${pluralize(rounds, 'revision round')}. Extra rounds billed at ${project.currency} ${String(project.extra_round_fee)} per round.`;
    }
    return revisionPolicy(rounds, project.extra_round_fee, project.currency, project.language);
  }, [project.revision_rounds, project.extra_round_fee, project.currency, project.language]);

  const snapshotConfirmedCount = useMemo(
    () =>
      latestSnapshot
        ? latestSnapshot.claims.filter((claim) => claim.label === 'Confirmed').length
        : 0,
    [latestSnapshot],
  );
  const snapshotTotalCount = latestSnapshot?.claims.length ?? 0;

  const latestAuditChainHead = useMemo(
    () =>
      governedAuditEntries.length > 0
        ? (governedAuditEntries[governedAuditEntries.length - 1]?.entryHash ?? GENESIS_HASH)
        : GENESIS_HASH,
    [governedAuditEntries],
  );

  const totalOrderCount = changeRequests.length + governedOrders.length;
  const approvedTotalAmount = useMemo(() => {
    const standardApproved = changeRequests
      .filter((cr) => cr.status === 'accepted')
      .reduce((sum, cr) => sum + cr.amount, 0);
    const governedApproved = governedOrders
      .filter(
        (order) =>
          order.state === 'approved' ||
          order.state === 'sent_to_client' ||
          order.state === 'accepted',
      )
      .reduce((sum, order) => sum + order.amount, 0);
    return standardApproved + governedApproved;
  }, [changeRequests, governedOrders]);

  const totalAuditCount = auditEvents.length + governedAuditEntries.length;

  const latestGovernedOrder: GovernedChangeOrder | null = governedOrders[0] ?? null;

  const exportPiiCheck = useMemo(() => {
    const texts: string[] = [
      project.name,
      project.client_label,
      ...governedOrders.flatMap((order) => [
        order.text,
        ...(order.clientReplyEvidence ? [order.clientReplyEvidence] : []),
        ...(order.returnNote ? [order.returnNote] : []),
        ...(order.withdrawReason ? [order.withdrawReason] : []),
      ]),
      ...auditEvents.map((ev) => formatAuditEventSummary(ev)),
    ];
    return runExportPreFlightPiiCheck(texts);
  }, [project.name, project.client_label, governedOrders, auditEvents]);

  function buildSignatureExportOptions(): Partial<ExportDocumentOptions> {
    const trimmedFreelancer = eSignature.freelancerName.trim();
    const trimmedClient = eSignature.clientOrCompanyName.trim();
    const trimmedTypedSig = eSignature.typedSignature.trim();
    return {
      signatureMode: eSignature.signatureMode,
      includeVerifiedSeal: eSignature.includeVerifiedSeal,
      generatedAtIso: new Date().toISOString(),
      ...(trimmedFreelancer.length > 0 ? { freelancerName: trimmedFreelancer } : {}),
      ...(trimmedClient.length > 0 ? { clientOrCompanyName: trimmedClient } : {}),
      ...(eSignature.signatureMode === 'typed' && trimmedTypedSig.length > 0
        ? { typedSignature: trimmedTypedSig }
        : {}),
      ...(eSignature.signatureMode === 'drawn' && eSignature.signatureImageDataUrl
        ? { signatureImageDataUrl: eSignature.signatureImageDataUrl }
        : {}),
    };
  }

  function buildExportOptions(): Partial<ExportDocumentOptions> {
    return {
      audienceMode: exportAudienceMode,
      includeQr: true,
      auditChainHead: latestAuditChainHead,
      coBranding: readCoBrandingConfig(),
      preFlightMaskPii: exportMaskPii,
      ...buildSignatureExportOptions(),
      ...(latestSnapshot ? { snapshotVersion: latestSnapshot.version } : {}),
    };
  }

  async function handleScopeCheck(): Promise<void> {
    const trimmed = newMessage.trim();
    if (trimmed.length === 0) {
      setErrorMessage('Paste a client message before running a scope check.');
      return;
    }

    setBusyAction('scope_check');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await checkScopeChange(store, {
        projectId: project.id,
        newMessage: trimmed,
        aiEnabled,
      });
      setScopeResult(result);

      if (result.verdict === 'out_of_scope') {
        setOrderItem(result.quote || trimmed.slice(0, 120));
        setOrderQuote(result.quote);
        setOrderReason(result.reason);
        setOrderVerdict('out_of_scope');
      }

      await refreshProjectChanges();
      setStatusMessage(
        `Scope check complete: ${getScopeVerdictText(result.verdict)} (against Snapshot v${String(result.snapshotVersion)}).`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Scope check failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleMarkAmbiguousInScope(): Promise<void> {
    if (!scopeResult) return;
    setBusyAction('mark_in_scope');
    setErrorMessage(null);
    try {
      await logAuditEvent(store, project.id, 'scope_checked', {
        verdict: 'in_scope',
        quote: scopeResult.quote,
        reason: `${scopeResult.reason} (Freelancer marked ambiguous item as in scope)`,
        snapshot_version: scopeResult.snapshotVersion,
      });
      setScopeResult({ ...scopeResult, verdict: 'in_scope' });
      await refreshProjectChanges();
      setStatusMessage('Marked ambiguous request as in scope and recorded audit event.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to log in-scope decision.');
    } finally {
      setBusyAction(null);
    }
  }

  function handlePrefillChangeOrderFromScope(): void {
    if (!scopeResult) return;
    setOrderItem(scopeResult.quote || newMessage.trim().slice(0, 120));
    setOrderQuote(scopeResult.quote);
    setOrderReason(scopeResult.reason);
    setOrderVerdict(scopeResult.verdict);
    setActiveTab('orders');
    setStatusMessage('Loaded scope check details into the change order builder.');
  }

  async function handleDraftChangeOrder(status: 'draft' | 'proposed'): Promise<void> {
    if (!changePreview.valid) {
      setErrorMessage(changePreview.error);
      return;
    }
    const trimmedItem = orderItem.trim();
    if (trimmedItem.length === 0) {
      setErrorMessage('Enter the requested item description for the change order.');
      return;
    }

    setBusyAction('draft_order');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const drafted = await draftChangeOrder(store, {
        projectId: project.id,
        item: trimmedItem,
        quote: orderQuote.trim(),
        reason: orderReason.trim() || 'Out of original scope snapshot',
        hoursEst: changePreview.hours,
        verdict: orderVerdict,
        includeExtraRound,
        status,
      });
      await refreshProjectChanges();
      onProjectUpdated?.();
      setStatusMessage(
        `Change order ${status === 'proposed' ? 'approved and proposed' : 'saved as draft'}: ${drafted.formula}`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to draft change order.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApproveDraftForClient(changeRequestId: string): Promise<void> {
    setBusyAction(`approve_${changeRequestId}`);
    setErrorMessage(null);
    try {
      await store.updateChangeRequest(project.id, changeRequestId, { status: 'proposed' });
      await refreshProjectChanges();
      onProjectUpdated?.();
      setStatusMessage('Change order approved by freelancer and marked proposed for client.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to approve change order.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRespondToChangeOrder(
    changeRequestId: string,
    accepted: boolean,
  ): Promise<void> {
    setBusyAction(`respond_${changeRequestId}`);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await respondToChangeOrder(store, {
        projectId: project.id,
        changeRequestId,
        accepted,
      });
      await refreshProjectChanges();
      onProjectUpdated?.();
      setStatusMessage(
        accepted
          ? `Client accepted change order. Saved Snapshot v${String(result.snapshot?.version ?? 0)}.`
          : 'Client rejected change order. Current snapshot kept unchanged.',
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to record client response.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLogUnplannedWork(): Promise<void> {
    const trimmedItem = unplannedItem.trim();
    if (trimmedItem.length === 0) {
      setErrorMessage('Describe the unplanned work item.');
      return;
    }
    const hours = Number(unplannedHoursInput.trim());
    if (!Number.isFinite(hours) || hours < 0) {
      setErrorMessage('Unplanned work hours must be a non-negative number.');
      return;
    }

    setBusyAction('unplanned');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const { summary } = await trackUnplannedWork(store, {
        projectId: project.id,
        item: trimmedItem,
        quote: unplannedQuote.trim(),
        estimatedHours: hours,
        paid: unplannedPaid,
      });
      setUnplannedItem('');
      setUnplannedQuote('');
      await refreshProjectChanges();
      onProjectUpdated?.();
      setStatusMessage(
        `Logged ${formatHours(hours)} unplanned (${unplannedPaid ? 'paid' : 'unpaid'}). Running unpaid total: ${formatHours(summary.unpaidHours)}.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to log unplanned work.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExportEvidence(): Promise<void> {
    setBusyAction('export_evidence');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (onExportEvidence) {
        await onExportEvidence();
        setStatusMessage('Evidence pack exported.');
        return;
      }
      const result = await exportEvidencePack(store, project.id);
      const options = buildExportOptions();
      const markdown = formatEvidenceMarkdown(result.pack, options);
      setEvidencePreview(markdown);
      try {
        const pdfFile = await exportEvidencePackDocument(result.pack, options);
        downloadFileInBrowser(pdfFile.filename, pdfFile.content, pdfFile.mimeType);
        setStatusMessage(
          `Evidence pack PDF exported with ${pluralize(result.pack.events.length, 'audit event')}.`,
        );
      } catch {
        triggerMarkdownDownload(`${project.name || 'project'}-evidence.md`, markdown);
        setStatusMessage(
          `Evidence pack Markdown downloaded (${pluralize(result.pack.events.length, 'audit event')}).`,
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export evidence pack.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExportEvidenceDocx(): Promise<void> {
    setBusyAction('export_evidence_docx');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await exportEvidencePack(store, project.id);
      const docxFile = await exportEvidencePackDocxDocument(result.pack, buildExportOptions());
      downloadFileInBrowser(docxFile.filename, docxFile.content, docxFile.mimeType);
      setStatusMessage(
        `Evidence pack DOCX exported with ${pluralize(result.pack.events.length, 'audit event')}.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export DOCX evidence pack.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExportEvidenceMarkdown(): Promise<void> {
    setBusyAction('export_evidence_md');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const result = await exportEvidencePack(store, project.id);
      const markdown = formatEvidenceMarkdown(result.pack, buildExportOptions());
      setEvidencePreview(markdown);
      triggerMarkdownDownload(`${project.name || 'project'}-evidence.md`, markdown);
      setStatusMessage(
        `Evidence pack Markdown downloaded (${pluralize(result.pack.events.length, 'audit event')}).`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export Markdown evidence.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExportChangeOrderPdf(order: GovernedChangeOrder): Promise<void> {
    setBusyAction(`export_co_pdf_${order.id}`);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const options: Partial<ExportDocumentOptions> = {
        ...buildExportOptions(),
        includeSignOff: exportIncludeSignOff,
        approvalStatus: order.state,
      };
      const pdfFile = await exportChangeOrderPdf(
        {
          ...order,
          projectName: project.name,
          clientLabel: project.client_label,
          auditChainHead: latestAuditChainHead,
          ...(latestSnapshot ? { snapshotVersion: latestSnapshot.version } : {}),
        },
        options,
      );
      downloadFileInBrowser(pdfFile.filename, pdfFile.content, pdfFile.mimeType);
      setStatusMessage(
        `Exported Change Order PDF for ${order.id} (${getGovernedStateLabel(order.state)}).`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export change order PDF.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateGovernedDraft(): Promise<void> {
    if (!governedService) {
      setErrorMessage('Governed change-order store is still initializing.');
      return;
    }
    if (!changePreview.valid) {
      setErrorMessage(changePreview.error);
      return;
    }
    const approvalLimit = Number(govApprovalLimitInput.trim());
    if (!Number.isFinite(approvalLimit) || approvalLimit < 0) {
      setErrorMessage('Approval limit must be a non-negative number.');
      return;
    }
    const draftText = orderItem.trim() || newMessage.trim();
    if (draftText.length === 0) {
      setErrorMessage('Enter a requested item or follow-up message to create a governed draft.');
      return;
    }
    const actor = govActorName.trim() || 'Freelancer';
    const extraFee = includeExtraRound ? project.extra_round_fee : 0;

    setBusyAction('gov_create');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const { changeOrder } = await governedService.createDraft({
        id: createLocalEventId('gco'),
        projectId: project.id,
        text: draftText,
        hours: changePreview.hours,
        hourlyRate: project.hourly_rate,
        extraRoundFee: extraFee,
        approvalLimit,
        currency: project.currency,
        createdAt: new Date().toISOString(),
        actor,
        eventId: createLocalEventId('gevt'),
      });
      await refreshGovernedData();
      setStatusMessage(
        `Created governed draft ${changeOrder.id} (${project.currency} ${String(changeOrder.amount)}).`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create governed draft.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleGovernedTransition(
    order: GovernedChangeOrder,
    actionType: 'submit' | 'approve' | 'return' | 'mark_sent' | 'accept' | 'reject' | 'withdraw',
  ): Promise<void> {
    if (!governedService) return;
    const now = new Date().toISOString();
    const actor =
      actionType === 'approve' || actionType === 'return'
        ? govApproverOne.trim() || govActorName.trim()
        : govActorName.trim();
    const eventId = createLocalEventId('gevt');

    const approvers: ChangeOrderApprover[] = [];
    if (govApproverOne.trim().length > 0) {
      approvers.push({ name: govApproverOne.trim(), role: 'Approver', approvedAt: now });
    }
    if (govApproverTwo.trim().length > 0) {
      approvers.push({ name: govApproverTwo.trim(), role: 'Co-approver', approvedAt: now });
    }

    setBusyAction(`gov_${actionType}_${order.id}`);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      let actionOutcome: Awaited<ReturnType<GovernedChangesService['transition']>>;
      switch (actionType) {
        case 'submit':
          actionOutcome = await governedService.transition(project.id, order.id, {
            type: 'submit',
            eventId,
            actor,
            timestamp: now,
          });
          break;
        case 'approve':
          actionOutcome = await governedService.transition(project.id, order.id, {
            type: 'approve',
            eventId,
            actor,
            approvers,
            timestamp: now,
          });
          break;
        case 'return':
          actionOutcome = await governedService.transition(project.id, order.id, {
            type: 'return',
            eventId,
            actor,
            note: govReturnNote,
            timestamp: now,
          });
          break;
        case 'mark_sent':
          actionOutcome = await governedService.transition(project.id, order.id, {
            type: 'mark_sent',
            eventId,
            actor,
            channelNote: 'Sent manually by freelancer (app sends nothing)',
            timestamp: now,
          });
          break;
        case 'accept':
          actionOutcome = await governedService.transition(project.id, order.id, {
            type: 'accept',
            eventId,
            actor,
            clientReplyEvidence: govClientEvidence,
            timestamp: now,
          });
          break;
        case 'reject':
          actionOutcome = await governedService.transition(project.id, order.id, {
            type: 'reject',
            eventId,
            actor,
            clientReplyEvidence: govClientEvidence,
            timestamp: now,
          });
          break;
        case 'withdraw':
          actionOutcome = await governedService.transition(project.id, order.id, {
            type: 'withdraw',
            eventId,
            actor,
            reason: govWithdrawReason.trim() || undefined,
            timestamp: now,
          });
          break;
      }

      await refreshGovernedData();
      if (actionOutcome.result.ok) {
        setStatusMessage(
          `Governed order ${order.id}: ${getGovernedStateLabel(actionOutcome.result.fromState)} → ${getGovernedStateLabel(actionOutcome.result.toState)} (logged seq #${String(actionOutcome.auditEntry.sequence)}).`,
        );
      } else {
        setErrorMessage(
          `Refused (${actionOutcome.result.code}): ${actionOutcome.result.reason} (logged seq #${String(actionOutcome.auditEntry.sequence)}).`,
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Governed transition failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyAuditChain(): Promise<void> {
    if (!governedService) return;
    setBusyAction('verify_chain');
    setErrorMessage(null);
    try {
      const result = await governedService.verifyAuditChain(project.id);
      setAuditVerification(result);
      if (result.ok) {
        if (result.length === 0) {
          setStatusMessage(
            'No governed approvals recorded yet — history starts when you create your first governed change order.',
          );
        } else {
          setStatusMessage(
            `Verified approval history intact: ${pluralize(result.length, 'entry', 'entries')}.`,
          );
        }
      } else {
        setErrorMessage(
          `Approval history verification failed at sequence #${String(result.brokenSequence)}: ${result.reason}`,
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to verify audit chain.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleVerifyOrderTextIntegrity(orderId: string): Promise<void> {
    if (!governedService) return;
    setBusyAction(`verify_text_${orderId}`);
    setErrorMessage(null);
    try {
      const result = await governedService.verifyChangeOrderText(project.id, orderId);
      setTextIntegrityResults((prev) => ({ ...prev, [orderId]: result }));
      if (result.ok) {
        setStatusMessage(`Approved text hash verified for ${orderId}.`);
      } else {
        setErrorMessage(`Approved text mismatch for ${orderId}: ${result.reason}`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Text integrity check failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExportAuditChainJson(): Promise<void> {
    if (!governedService) return;
    setBusyAction('export_chain');
    setErrorMessage(null);
    try {
      const bundle = await governedService.exportAuditBundle(project.id);
      triggerFileDownload(
        `${project.name || 'project'}-audit-chain.json`,
        JSON.stringify(bundle, null, 2),
        'application/json',
      );
      setStatusMessage(
        `Exported offline-verifiable audit chain (${String(bundle.entryCount)} entries).`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export audit chain.');
    } finally {
      setBusyAction(null);
    }
  }

  function handleExportTicketPack(order: GovernedChangeOrder, format: 'json' | 'csv'): void {
    setBusyAction(`ticket_${format}_${order.id}`);
    setErrorMessage(null);
    try {
      const pack = buildTicketExportPack({
        projectLabel: project.name || project.id,
        changeOrderId: order.id,
        state: order.state,
        approvedText: order.text,
        amount: order.amount,
        hours: order.hours,
        rate: order.hourlyRate,
        approvers: order.approvers.map((a) => ({
          name: a.name,
          role: a.role ?? 'Approver',
          approvedAt: a.approvedAt,
        })),
        auditChainHead: latestAuditChainHead,
        sourceMessageRefs: [
          {
            channel: 'paste',
            sender: project.client_label || 'Client',
            timestamp: order.createdAt,
            refId: order.id,
          },
        ],
      });

      if (format === 'json') {
        triggerFileDownload(
          `${order.id}-ticket-pack-v1.json`,
          JSON.stringify(pack, null, 2),
          'application/json',
        );
        setStatusMessage(`Exported Ticket Pack JSON v1 for ${order.id}.`);
      } else {
        const csv = formatTicketPackJiraCsv(pack);
        triggerFileDownload(`${order.id}-jira-import.csv`, csv, 'text/csv;charset=utf-8');
        setStatusMessage(`Exported Jira CSV for ${order.id}.`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export ticket pack.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRunScopeAgent(): Promise<void> {
    if (!scopeTraceStore) {
      setErrorMessage('Encrypted scope trace store is still initializing.');
      return;
    }
    const trimmed = newMessage.trim();
    if (trimmed.length === 0) {
      setErrorMessage('Paste a follow-up client message before running the traced scope agent.');
      return;
    }
    const hours = changePreview.valid ? changePreview.hours : 0;
    const autoDraftLimit = Number(govApprovalLimitInput.trim());
    const safeLimit = Number.isFinite(autoDraftLimit) && autoDraftLimit >= 0 ? autoDraftLimit : 0;

    setBusyAction('run_scope_agent');
    setErrorMessage(null);
    setStatusMessage(null);
    setScopeReplayResult(null);
    try {
      const snapshotClaims = (latestSnapshot?.claims ?? []).map((claim) => ({
        point: claim.point,
        label: claim.label,
        quote: claim.quote,
        ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
        reason: claim.reason,
        match_type: claim.match_type,
        span_start: null,
        span_end: null,
      }));
      const run = await executeAndStoreScopeAgentRun(scopeTraceStore, project.id, {
        runId: createLocalEventId('srun'),
        message: trimmed,
        snapshotClaims,
        language: project.language,
        hours,
        hourlyRate: project.hourly_rate,
        includeExtraRound,
        extraRoundFee: project.extra_round_fee,
        autoDraftLimit: safeLimit,
      });
      setScopeAgentRun(run);
      setStatusMessage(
        `Scope agent run complete: policy "${run.policyDecision.decision}" (rule ${String(run.policyDecision.rule)}), ${String(run.toolCallsUsed)}/6 tool calls.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Traced scope agent run failed.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReplayScopeRun(): Promise<void> {
    if (!scopeAgentRun || !scopeTraceStore) return;
    setBusyAction('replay_scope_agent');
    setErrorMessage(null);
    try {
      const loaded = await loadAndReplayScopeAgentRun(
        scopeTraceStore,
        project.id,
        scopeAgentRun.runId,
      );
      if (!loaded) {
        setErrorMessage('Stored encrypted scope agent run was not found.');
        return;
      }
      setScopeReplayResult(loaded.replay);
      setStatusMessage(
        loaded.replay.identical
          ? 'Replay verified: verdict, amount, and policy decision match identically.'
          : 'Replay mismatch detected against stored run.',
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Replay failed.');
    } finally {
      setBusyAction(null);
    }
  }

  const tabs: readonly BentoTabItem<ChangesTabId>[] = [
    {
      id: 'check',
      label: 'Check Message',
      icon: <ScanSearch size={15} aria-hidden="true" />,
    },
    {
      id: 'orders',
      label: 'Change Orders',
      icon: <GitPullRequest size={15} aria-hidden="true" />,
      count: totalOrderCount,
    },
    {
      id: 'unplanned',
      label: 'Unplanned Work',
      icon: <Clock size={15} aria-hidden="true" />,
      count: unplannedSummary.entries.length,
    },
    {
      id: 'exports',
      label: 'Reports & Exports',
      icon: <Download size={15} aria-hidden="true" />,
      count: totalAuditCount,
    },
  ];

  const tabMotionProps = reduceMotion
    ? {}
    : {
        initial: { opacity: 0, y: 8 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.18 },
      };

  const scopeVerdictUi = scopeResult ? getVerdictPresentation(scopeResult.verdict) : null;

  return (
    <section className="bento-page" aria-labelledby={headingId}>
      <div id={headingId}>
        <BentoPageHeader
          eyebrow="Scope Changes & Evidence"
          title={project.name}
          subtitle={`${project.client_label} · ${project.currency} ${String(project.hourly_rate)}/hr · ${policyPreview}`}
          badge={
            latestSnapshot ? (
              <TonePill
                tone="blue"
                icon={<Layers size={13} aria-hidden="true" />}
                label={`Snapshot v${String(latestSnapshot.version)}`}
              />
            ) : (
              <TonePill
                tone="neutral"
                icon={<Layers size={13} aria-hidden="true" />}
                label="No snapshot yet"
              />
            )
          }
          actions={
            <Button
              variant="primary"
              label="Reports & Exports"
              onClick={() => {
                setActiveTab('exports');
              }}
            />
          }
        />
      </div>

      {loading ? (
        <Banner
          status="info"
          role="status"
          title="Loading project change records..."
          collapsible={false}
        />
      ) : null}
      <AutoDismissBanner
        message={statusMessage}
        status="success"
        onDismiss={() => {
          setStatusMessage(null);
        }}
      />
      <AutoDismissBanner
        message={errorMessage}
        status="error"
        onDismiss={() => {
          setErrorMessage(null);
        }}
      />

      <div className="bento-grid-4" aria-label="Scope changes summary metrics">
        <BentoStatTile
          label="Snapshot Version"
          value={latestSnapshot ? `v${String(latestSnapshot.version)}` : 'None'}
          hint={
            latestSnapshot
              ? snapshotTotalCount === snapshotConfirmedCount
                ? `${String(snapshotConfirmedCount)} confirmed`
                : `${String(snapshotConfirmedCount)} confirmed · ${String(snapshotTotalCount)} total`
              : 'Checks still run'
          }
          infoTip="Confirmed counts only verified claims saved in this snapshot. Total includes unclear and missing points."
          tone="blue"
          icon={<Layers size={17} aria-hidden="true" />}
          onClick={() => {
            setActiveTab('check');
          }}
        />
        <BentoStatTile
          label="Change Orders"
          value={totalOrderCount}
          hint={`${project.currency} ${String(approvedTotalAmount)} approved`}
          tone="violet"
          icon={<GitPullRequest size={17} aria-hidden="true" />}
          onClick={() => {
            setActiveTab('orders');
          }}
        />
        <BentoStatTile
          label="Unplanned Work"
          value={formatHours(unplannedSummary.totalHours)}
          hint={`${String(unplannedSummary.unpaidHours)} unpaid ${unplannedSummary.unpaidHours === 1 ? 'hr' : 'hrs'} · ${String(unplannedSummary.paidHours)} paid`}
          tone="amber"
          icon={<Clock size={17} aria-hidden="true" />}
          onClick={() => {
            setActiveTab('unplanned');
          }}
        />
        <BentoStatTile
          label="Audit Trail Events"
          value={totalAuditCount}
          hint={
            governedAuditEntries.length === 0
              ? 'No verified entries yet'
              : pluralize(governedAuditEntries.length, 'verified entry', 'verified entries')
          }
          tone="green"
          icon={<ShieldCheck size={17} aria-hidden="true" />}
          onClick={() => {
            setActiveTab('exports');
          }}
        />
      </div>

      <BentoTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={setActiveTab}
        ariaLabel="Changes workspace sections"
      />

      {activeTab === 'check' ? (
        <motion.div
          key="tab-check"
          className="flex flex-col gap-5"
          role="tabpanel"
          aria-label="Check Message"
          {...tabMotionProps}
        >
          <BentoSectionCard
            tone="blue"
            icon={<ScanSearch size={18} aria-hidden="true" />}
            title="Check New Client Message Against Snapshot"
            description="Paste a follow-up WhatsApp message, email, or request to check if it fits your agreed scope."
            headerRight={
              <TonePill
                tone={latestSnapshot ? 'blue' : 'neutral'}
                icon={<Layers size={13} aria-hidden="true" />}
                label={
                  latestSnapshot
                    ? `Comparing vs v${String(latestSnapshot.version)}`
                    : 'No snapshot yet'
                }
              />
            }
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handleScopeCheck();
              }}
            >
              <VStack gap={3}>
                <TextArea
                  label="New client message"
                  rows={5}
                  width="100%"
                  value={newMessage}
                  placeholder="Paste a follow-up WhatsApp message, email, or request..."
                  onChange={setNewMessage}
                />
                <HStack gap={2} wrap="wrap">
                  <Button
                    type="submit"
                    variant="primary"
                    label="Check Against Scope"
                    isDisabled={busyAction !== null || newMessage.trim().length === 0}
                    isLoading={busyAction === 'scope_check'}
                  />
                </HStack>
              </VStack>
            </form>
          </BentoSectionCard>

          {scopeResult && scopeVerdictUi ? (
            <BentoSectionCard
              tone={scopeVerdictUi.tone}
              icon={scopeVerdictUi.icon}
              title={`Scope Check Result: ${scopeVerdictUi.badgeText}`}
              description={`Checked against Snapshot v${String(scopeResult.snapshotVersion)} · Verdict label: ${scopeVerdictUi.exactText}`}
              headerRight={
                <TonePill
                  tone={scopeVerdictUi.tone}
                  icon={scopeVerdictUi.icon}
                  label={scopeVerdictUi.badgeText}
                />
              }
              ariaLabel="Scope check verdict"
            >
              {scopeResult.quote ? (
                <Blockquote>
                  <Text>{scopeResult.quote}</Text>
                </Blockquote>
              ) : (
                <Text type="supporting" color="secondary">
                  Verified quote: No verified quote in message
                </Text>
              )}

              <Text>
                <Text weight="semibold">Reason:</Text> {scopeResult.reason}
              </Text>

              {scopeResult.aiNotice ? (
                <Banner
                  status="info"
                  role="status"
                  title={scopeResult.aiNotice}
                  collapsible={false}
                />
              ) : null}

              <HStack gap={2} wrap="wrap">
                <Button
                  label="Draft Change Order"
                  variant="primary"
                  isDisabled={busyAction !== null}
                  onClick={handlePrefillChangeOrderFromScope}
                />
                {scopeResult.verdict === 'ambiguous' ? (
                  <Button
                    label="Mark as in scope"
                    variant="secondary"
                    isDisabled={busyAction !== null}
                    isLoading={busyAction === 'mark_in_scope'}
                    onClick={() => {
                      void handleMarkAmbiguousInScope();
                    }}
                  />
                ) : null}
              </HStack>
            </BentoSectionCard>
          ) : null}

          {!latestSnapshot ? (
            <BentoSectionCard
              tone="neutral"
              icon={<Layers size={18} aria-hidden="true" />}
              title="No Scope Snapshot Saved Yet"
              description="Scope checks still run right now. A versioned snapshot is automatically created when you analyze a client request or accept a change order."
              headerRight={
                <Button
                  variant="secondary"
                  size="sm"
                  label="Go to Change Orders"
                  onClick={() => {
                    setActiveTab('orders');
                  }}
                />
              }
            >
              <Text type="supporting" color="secondary">
                Tip: After saving or accepting your first change order, future follow-up messages
                will be compared against the newest locked snapshot version.
              </Text>
            </BentoSectionCard>
          ) : null}

          <Card variant="muted" padding={3}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Collapsible
                defaultIsOpen={false}
                trigger={
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Activity size={15} aria-hidden="true" />
                    <Text type="label" weight="semibold">
                      Advanced: Automated Policy &amp; Scope Trace
                    </Text>
                  </HStack>
                }
              >
                <VStack gap={3}>
                  <Text type="supporting" color="secondary">
                    Optional local trace: intake → extraction → quote check → risk → deterministic
                    code pricing, stored encrypted with a 6-call tool budget.
                  </Text>

                  <HStack gap={2} wrap="wrap">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      label="Run traced scope agent"
                      isDisabled={busyAction !== null || newMessage.trim().length === 0}
                      isLoading={busyAction === 'run_scope_agent'}
                      onClick={() => {
                        void handleRunScopeAgent();
                      }}
                    />
                    {scopeAgentRun ? (
                      <Button
                        label="Replay stored run"
                        variant="secondary"
                        size="sm"
                        isDisabled={busyAction !== null}
                        isLoading={busyAction === 'replay_scope_agent'}
                        onClick={() => {
                          void handleReplayScopeRun();
                        }}
                      />
                    ) : null}
                  </HStack>

                  {scopeAgentRun ? (
                    <VStack gap={3}>
                      <div className="bento-grid-3">
                        <Card variant="muted" padding={3}>
                          <VStack gap={1}>
                            <Text type="label" color="secondary">
                              Policy decision
                            </Text>
                            <Text weight="bold">
                              {scopeAgentRun.policyDecision.decision} (rule{' '}
                              {String(scopeAgentRun.policyDecision.rule)})
                            </Text>
                          </VStack>
                        </Card>
                        <Card variant="muted" padding={3}>
                          <VStack gap={1}>
                            <Text type="label" color="secondary">
                              Tool calls used
                            </Text>
                            <Text weight="bold" hasTabularNumbers>
                              {String(scopeAgentRun.toolCallsUsed)} / 6
                            </Text>
                          </VStack>
                        </Card>
                        <Card variant="muted" padding={3}>
                          <VStack gap={1}>
                            <Text type="label" color="secondary">
                              Computed amount
                            </Text>
                            <Text weight="bold" hasTabularNumbers>
                              {project.currency} {String(scopeAgentRun.amount)}
                            </Text>
                          </VStack>
                        </Card>
                      </div>

                      <Text type="supporting" color="secondary">
                        {scopeAgentRun.policyDecision.reason}
                      </Text>

                      <Text type="supporting" color="secondary">
                        {formatScopeConfidenceDisplay(scopeAgentRun.confidenceDisplay)}
                      </Text>

                      {scopeReplayResult ? (
                        <Banner
                          status={scopeReplayResult.identical ? 'success' : 'error'}
                          role={scopeReplayResult.identical ? 'status' : 'alert'}
                          title={
                            scopeReplayResult.identical
                              ? `Replay identical: ${scopeReplayResult.verdict}, ${project.currency} ${String(scopeReplayResult.amount)}, ${scopeReplayResult.policyDecision.decision}`
                              : 'Replay diverged from stored run output.'
                          }
                          collapsible={false}
                        />
                      ) : null}

                      <Collapsible
                        defaultIsOpen={false}
                        trigger={
                          <Text type="label" weight="semibold">
                            Execution trace ({pluralize(scopeAgentRun.trace.length, 'step')})
                          </Text>
                        }
                      >
                        <List hasDividers edge="flush" density="compact">
                          {scopeAgentRun.trace.map((rec, index) => (
                            <ListItem
                              key={`${rec.step}-${rec.toolName}-${String(index)}`}
                              label={
                                <HStack gap={2} vAlign="center" wrap="wrap">
                                  <Code>{rec.step}</Code>
                                  <Text type="supporting">{rec.toolName}</Text>
                                  <Badge label={rec.status} variant="neutral" />
                                </HStack>
                              }
                              description={
                                <Text type="supporting" color="secondary" hasTabularNumbers>
                                  inputHash: {rec.inputHash.slice(0, 12)}… · calls:{' '}
                                  {String(rec.toolCallsUsed)} / 6 · {String(rec.durationMs)} ms
                                </Text>
                              }
                            />
                          ))}
                        </List>
                      </Collapsible>
                    </VStack>
                  ) : (
                    <Text type="supporting" color="secondary">
                      No traced run stored yet. Paste a follow-up message above and choose Run
                      traced scope agent to record an encrypted, replayable trace.
                    </Text>
                  )}
                </VStack>
              </Collapsible>
              <InfoTip
                size="xsm"
                label="About Automated Policy & Scope Trace"
                content="Runs an optional local step-by-step scope check (intake, extraction, quote check, risk policy, and code pricing) with a 6-call tool budget, saved encrypted on this device for replay."
              />
            </HStack>
          </Card>
        </motion.div>
      ) : null}

      {activeTab === 'orders' ? (
        <motion.div
          key="tab-orders"
          className="flex flex-col gap-5"
          role="tabpanel"
          aria-label="Change Orders"
          {...tabMotionProps}
        >
          <BentoSectionCard
            tone="violet"
            icon={<GitPullRequest size={18} aria-hidden="true" />}
            title="Change Orders"
            description="Every price is calculated deterministically by code: hours × rate (+ optional extra revision round fee)."
            headerRight={
              <TonePill
                tone="violet"
                icon={<GitPullRequest size={13} aria-hidden="true" />}
                label={`${String(changeRequests.length)} standard · ${String(governedOrders.length)} governed`}
              />
            }
            ariaLabel="Change orders and client responses"
          >
            {changeRequests.length === 0 ? (
              <VStack gap={2}>
                <Text color="secondary">
                  No standard change orders yet. Check a client message or fill out the New Change
                  Order card below.
                </Text>
                <HStack gap={2}>
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Check a Message First"
                    onClick={() => {
                      setActiveTab('check');
                    }}
                  />
                </HStack>
              </VStack>
            ) : (
              <VStack gap={3}>
                {changeRequests.map((cr) => {
                  const statusUi = getChangeStatusPresentation(cr.status);
                  const verdictUi = getVerdictPresentation(cr.verdict);
                  const formula = formatSavedChangeOrderFormula(cr, project);
                  return (
                    <BentoSectionCard
                      key={cr.id}
                      tone={statusUi.tone}
                      title={cr.item}
                      headerRight={
                        <HStack gap={2} wrap="wrap">
                          <TonePill
                            tone={statusUi.tone}
                            icon={statusUi.icon}
                            label={statusUi.text}
                          />
                          <TonePill
                            tone={verdictUi.tone}
                            icon={verdictUi.icon}
                            label={verdictUi.exactText}
                          />
                        </HStack>
                      }
                    >
                      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                        <Text size="lg" weight="bold" hasTabularNumbers>
                          {project.currency} {String(cr.amount)}
                        </Text>
                        <Code>{formula}</Code>
                      </HStack>

                      <Text type="supporting" color="secondary">
                        Quote: {cr.quote ? `"${cr.quote}"` : 'None'} · Paid:{' '}
                        {cr.paid ? 'Yes' : 'No'}
                      </Text>

                      {cr.order_text.trim().length > 0 ? (
                        <Collapsible
                          defaultIsOpen={false}
                          trigger={
                            <Text type="label" weight="medium">
                              Change order details
                            </Text>
                          }
                        >
                          <CodeBlock
                            code={cr.order_text}
                            language="plaintext"
                            isWrapped
                            width="100%"
                            hasCopyButton
                          />
                        </Collapsible>
                      ) : null}

                      <HStack gap={2} wrap="wrap">
                        {cr.status === 'draft' ? (
                          <Button
                            label="Approve for client"
                            variant="secondary"
                            size="sm"
                            isDisabled={busyAction !== null}
                            isLoading={busyAction === `approve_${cr.id}`}
                            onClick={() => {
                              void handleApproveDraftForClient(cr.id);
                            }}
                          />
                        ) : null}
                        {cr.status === 'proposed' ? (
                          <>
                            <Button
                              label="Record client acceptance"
                              variant="primary"
                              size="sm"
                              isDisabled={busyAction !== null}
                              isLoading={busyAction === `respond_${cr.id}`}
                              onClick={() => {
                                void handleRespondToChangeOrder(cr.id, true);
                              }}
                            />
                            <Button
                              label="Record client rejection"
                              variant="destructive"
                              size="sm"
                              isDisabled={busyAction !== null}
                              onClick={() => {
                                void handleRespondToChangeOrder(cr.id, false);
                              }}
                            />
                          </>
                        ) : null}
                      </HStack>
                    </BentoSectionCard>
                  );
                })}
              </VStack>
            )}
          </BentoSectionCard>

          <BentoSectionCard
            tone="neutral"
            icon={<PlusCircle size={18} aria-hidden="true" />}
            title="New Change Order"
            description={`Amount = hours × ${project.currency} ${String(project.hourly_rate)}/hr${project.extra_round_fee > 0 ? ` (+ optional ${project.currency} ${String(project.extra_round_fee)} extra round)` : ''}. AI never sets a price or number.`}
            ariaLabel="Change order builder"
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handleDraftChangeOrder('draft');
              }}
            >
              <VStack gap={3}>
                <div className="bento-grid-2">
                  <TextInput
                    label="Requested item"
                    width="100%"
                    value={orderItem}
                    placeholder="e.g. Add multilingual blog section"
                    onChange={setOrderItem}
                  />
                  <Selector
                    label="Scope verdict"
                    width="100%"
                    options={VERDICT_OPTIONS}
                    value={orderVerdict}
                    onChange={(val) => {
                      setOrderVerdict(val as ScopeVerdict);
                    }}
                  />
                </div>

                <div className="bento-grid-2">
                  <TextInput
                    label="Client quote"
                    width="100%"
                    value={orderQuote}
                    placeholder="Exact words from client message"
                    onChange={setOrderQuote}
                  />
                  <TextInput
                    label="Reason"
                    width="100%"
                    value={orderReason}
                    placeholder="Why this is outside original snapshot"
                    onChange={setOrderReason}
                  />
                </div>

                <div className="bento-grid-2">
                  <TextInput
                    id={hoursInputId}
                    label="Estimated hours (entered by freelancer)"
                    inputMode="decimal"
                    width="100%"
                    value={hoursInput}
                    status={
                      hoursInput.trim().length > 0 && !changePreview.valid
                        ? { type: 'error', message: changePreview.error }
                        : undefined
                    }
                    onChange={setHoursInput}
                  />
                  <div className="flex items-end pb-1">
                    {project.extra_round_fee > 0 ? (
                      <CheckboxInput
                        id={extraRoundId}
                        label={`Include extra revision round fee (${project.currency} ${String(project.extra_round_fee)})`}
                        value={includeExtraRound}
                        onChange={setIncludeExtraRound}
                      />
                    ) : (
                      <Text type="supporting" color="secondary">
                        No extra-round fee set for this project.
                      </Text>
                    )}
                  </div>
                </div>

                <output htmlFor={`${hoursInputId} ${extraRoundId}`}>
                  <Card
                    variant={
                      changePreview.valid || hoursInput.trim().length === 0 ? 'muted' : 'red'
                    }
                    padding={3}
                  >
                    {changePreview.valid ? (
                      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                        <VStack gap={1}>
                          <Text type="label" color="secondary">
                            Computed change order total
                          </Text>
                          <Text size="xl" weight="bold" hasTabularNumbers>
                            {project.currency} {String(changePreview.amount)}
                          </Text>
                        </VStack>
                        <VStack gap={1}>
                          <Text type="supporting" color="secondary">
                            Deterministic formula:
                          </Text>
                          <Code>{changePreview.formula}</Code>
                          {roundingMode !== 'none' ? (
                            <Text type="supporting" color="secondary" hasTabularNumbers>
                              (Display rounded to {roundingMode}: {project.currency}{' '}
                              {String(formatDisplayAmount(changePreview.amount, roundingMode))})
                            </Text>
                          ) : null}
                        </VStack>
                      </HStack>
                    ) : hoursInput.trim().length === 0 ? (
                      <Text type="supporting" color="secondary">
                        Enter your estimate to see the change order amount.
                      </Text>
                    ) : (
                      <HStack gap={2} vAlign="center">
                        <AlertCircle size={16} aria-hidden="true" />
                        <Text>{changePreview.error}</Text>
                      </HStack>
                    )}
                  </Card>
                </output>

                <HStack gap={2} wrap="wrap">
                  <Button
                    type="submit"
                    variant="secondary"
                    label="Create Draft"
                    isDisabled={busyAction !== null || !changePreview.valid}
                    isLoading={busyAction === 'draft_order'}
                  />
                  <Button
                    type="button"
                    variant="primary"
                    label="Approve & Propose"
                    isDisabled={busyAction !== null || !changePreview.valid}
                    onClick={() => {
                      void handleDraftChangeOrder('proposed');
                    }}
                  />
                </HStack>

                <Divider />

                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Collapsible
                    defaultIsOpen={false}
                    trigger={
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Scale size={14} aria-hidden="true" />
                        <Text type="label" weight="semibold">
                          Advanced: Governed Approval Controls
                        </Text>
                      </HStack>
                    }
                  >
                    <Card variant="muted" padding={3}>
                      <VStack gap={3}>
                        <Banner
                          status="info"
                          role="status"
                          title={SINGLE_DEVICE_LIMITATION_NOTE}
                          collapsible={false}
                        />
                        <div className="bento-grid-2">
                          <TextInput
                            label="Submitter / actor name"
                            width="100%"
                            value={govActorName}
                            onChange={setGovActorName}
                          />
                          <TextInput
                            label={`Approval limit (${project.currency}) — 2 approvers above this`}
                            inputMode="decimal"
                            width="100%"
                            value={govApprovalLimitInput}
                            onChange={setGovApprovalLimitInput}
                          />
                        </div>
                        <div className="bento-grid-2">
                          <TextInput
                            label="Approver 1 name"
                            width="100%"
                            value={govApproverOne}
                            placeholder="Required for approval (different from submitter)"
                            onChange={setGovApproverOne}
                          />
                          <TextInput
                            label="Approver 2 name (required above approval limit)"
                            width="100%"
                            value={govApproverTwo}
                            placeholder="Distinct second approver"
                            onChange={setGovApproverTwo}
                          />
                        </div>
                        <TextInput
                          label="Return note (for returning pending order to draft)"
                          width="100%"
                          value={govReturnNote}
                          onChange={setGovReturnNote}
                        />
                        <TextInput
                          label="Client reply evidence (required for accept or reject)"
                          width="100%"
                          value={govClientEvidence}
                          placeholder="Paste reference to client email or message"
                          onChange={setGovClientEvidence}
                        />
                        <TextInput
                          label="Withdraw reason (optional)"
                          width="100%"
                          value={govWithdrawReason}
                          onChange={setGovWithdrawReason}
                        />
                        <HStack gap={2} wrap="wrap">
                          <Button
                            type="button"
                            variant="secondary"
                            label="Create governed draft"
                            isDisabled={
                              busyAction !== null ||
                              !changePreview.valid ||
                              governedService === null
                            }
                            isLoading={busyAction === 'gov_create'}
                            onClick={() => {
                              void handleCreateGovernedDraft();
                            }}
                          />
                        </HStack>
                      </VStack>
                    </Card>
                  </Collapsible>
                  <InfoTip
                    size="xsm"
                    label="About Governed Approval Controls"
                    content="Optional multi-step approval workflow with frozen text integrity hashes, two-approver threshold checks, and verified approval history stored on this device."
                  />
                </HStack>
              </VStack>
            </form>
          </BentoSectionCard>

          <BentoSectionCard
            tone="violet"
            icon={<Scale size={18} aria-hidden="true" />}
            title="Governed Change Orders & Verified History"
            description="Multi-step approvals, frozen text integrity checks, evidence-backed client responses, and Ticket Pack / Jira CSV exports."
            headerRight={
              <TonePill
                tone="violet"
                icon={<Scale size={13} aria-hidden="true" />}
                label={pluralize(governedOrders.length, 'order')}
              />
            }
            ariaLabel="Governed change orders and verified approval history"
          >
            <Text type="supporting" color="secondary">
              Active controls — actor: {govActorName || 'Freelancer'} · limit: {project.currency}{' '}
              {govApprovalLimitInput || '0'}. Edit approver names, return notes, or client reply
              evidence under &ldquo;Advanced: Governed Approval Controls&rdquo; in New Change Order
              above.
            </Text>

            {governedOrders.length === 0 ? (
              <Text color="secondary">
                No governed change orders yet. Expand &ldquo;Advanced: Governed Approval
                Controls&rdquo; inside New Change Order above to create one.
              </Text>
            ) : (
              <VStack gap={3}>
                {governedOrders.map((order) => {
                  const stateUi = getGovernedStateMeta(order.state);
                  const integrity = textIntegrityResults[order.id];
                  const requiresTwoApprovers = order.amount > order.approvalLimit;
                  const orderFormula = formatChangeOrderFormula(
                    order.hours,
                    order.hourlyRate,
                    order.currency,
                    order.extraRoundFee,
                    order.extraRoundFee > 0,
                    order.amount,
                  );

                  return (
                    <BentoSectionCard
                      key={order.id}
                      tone={stateUi.tone}
                      title={order.id}
                      description={order.text}
                      headerRight={
                        <TonePill tone={stateUi.tone} icon={stateUi.icon} label={stateUi.label} />
                      }
                    >
                      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                        <Text size="lg" weight="bold" hasTabularNumbers>
                          {order.currency} {String(order.amount)}
                        </Text>
                        <Code>{orderFormula}</Code>
                      </HStack>

                      <Text type="supporting" color="secondary">
                        Approval limit: {order.currency} {String(order.approvalLimit)}
                        {requiresTwoApprovers ? ' · 2 distinct approvers required' : ''} ·
                        Approvers:{' '}
                        {order.approvers.length > 0
                          ? order.approvers.map((a) => a.name).join(', ')
                          : 'None yet'}
                      </Text>

                      {order.approvedTextHash ? (
                        <Collapsible
                          defaultIsOpen={false}
                          trigger={
                            <Text type="label" weight="medium">
                              Technical integrity hash
                            </Text>
                          }
                        >
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            Frozen SHA-256: <Code>{order.approvedTextHash}</Code>
                          </Text>
                        </Collapsible>
                      ) : null}

                      {integrity ? (
                        <Banner
                          status={integrity.ok ? 'success' : 'error'}
                          role={integrity.ok ? 'status' : 'alert'}
                          title={
                            integrity.ok
                              ? `Approved text hash intact (${integrity.actualHash.slice(0, 12)}…)`
                              : `Approved text mismatch: ${integrity.reason}`
                          }
                          collapsible={false}
                        />
                      ) : null}

                      <HStack gap={2} wrap="wrap">
                        {order.state === 'draft' ? (
                          <>
                            <Button
                              label="Submit for approval"
                              variant="primary"
                              size="sm"
                              isDisabled={busyAction !== null}
                              onClick={() => {
                                void handleGovernedTransition(order, 'submit');
                              }}
                            />
                            <Button
                              label="Withdraw"
                              variant="secondary"
                              size="sm"
                              isDisabled={busyAction !== null}
                              onClick={() => {
                                void handleGovernedTransition(order, 'withdraw');
                              }}
                            />
                          </>
                        ) : null}
                        {order.state === 'pending_approval' ? (
                          <>
                            <Button
                              label="Approve"
                              variant="primary"
                              size="sm"
                              isDisabled={busyAction !== null}
                              onClick={() => {
                                void handleGovernedTransition(order, 'approve');
                              }}
                            />
                            <Button
                              label="Return with note"
                              variant="secondary"
                              size="sm"
                              isDisabled={busyAction !== null}
                              onClick={() => {
                                void handleGovernedTransition(order, 'return');
                              }}
                            />
                          </>
                        ) : null}
                        {order.state === 'approved' ? (
                          <Button
                            label="Mark sent (app sends nothing)"
                            variant="primary"
                            size="sm"
                            isDisabled={busyAction !== null}
                            onClick={() => {
                              void handleGovernedTransition(order, 'mark_sent');
                            }}
                          />
                        ) : null}
                        {order.state === 'sent_to_client' ? (
                          <>
                            <Button
                              label="Accept (with evidence)"
                              variant="primary"
                              size="sm"
                              isDisabled={busyAction !== null}
                              onClick={() => {
                                void handleGovernedTransition(order, 'accept');
                              }}
                            />
                            <Button
                              label="Reject (with evidence)"
                              variant="destructive"
                              size="sm"
                              isDisabled={busyAction !== null}
                              onClick={() => {
                                void handleGovernedTransition(order, 'reject');
                              }}
                            />
                          </>
                        ) : null}
                        {order.approvedTextHash ? (
                          <Button
                            label="Check text integrity"
                            variant="secondary"
                            size="sm"
                            isDisabled={busyAction !== null}
                            onClick={() => {
                              void handleVerifyOrderTextIntegrity(order.id);
                            }}
                          />
                        ) : null}
                        <Button
                          label="Export Change Order PDF"
                          variant="secondary"
                          size="sm"
                          isDisabled={busyAction !== null}
                          isLoading={busyAction === `export_co_pdf_${order.id}`}
                          onClick={() => {
                            void handleExportChangeOrderPdf(order);
                          }}
                        />
                        <Button
                          label="Export Ticket Pack (JSON v1)"
                          variant="secondary"
                          size="sm"
                          isDisabled={busyAction !== null}
                          onClick={() => {
                            handleExportTicketPack(order, 'json');
                          }}
                        />
                        <Button
                          label="Export Jira CSV"
                          variant="secondary"
                          size="sm"
                          isDisabled={busyAction !== null}
                          onClick={() => {
                            handleExportTicketPack(order, 'csv');
                          }}
                        />
                      </HStack>
                    </BentoSectionCard>
                  );
                })}
              </VStack>
            )}
          </BentoSectionCard>
        </motion.div>
      ) : null}

      {activeTab === 'unplanned' ? (
        <motion.div
          key="tab-unplanned"
          className="flex flex-col gap-5"
          role="tabpanel"
          aria-label="Unplanned Work"
          {...tabMotionProps}
        >
          <div className="bento-grid-3" aria-label="Unplanned work hours summary">
            <BentoStatTile
              label="Total Unplanned Hours"
              value={formatHours(unplannedSummary.totalHours)}
              hint={pluralize(unplannedSummary.entries.length, 'logged item')}
              tone="amber"
              icon={<Clock size={18} aria-hidden="true" />}
            />
            <BentoStatTile
              label="Unpaid Hours"
              value={formatHours(unplannedSummary.unpaidHours)}
              hint="Extra effort not yet billed"
              tone="red"
              icon={<AlertCircle size={18} aria-hidden="true" />}
            />
            <BentoStatTile
              label="Paid Hours"
              value={formatHours(unplannedSummary.paidHours)}
              hint="Covered by client agreement"
              tone="green"
              icon={<CheckCircle2 size={18} aria-hidden="true" />}
            />
          </div>

          <BentoSectionCard
            tone="amber"
            icon={<PlusCircle size={18} aria-hidden="true" />}
            title="Log Unplanned Work"
            description="Keep a clean record of small extra tweaks or favours so scope creep never goes invisible."
            ariaLabel="Unplanned work tracker"
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handleLogUnplannedWork();
              }}
            >
              <VStack gap={3}>
                <div className="bento-grid-2">
                  <TextInput
                    label="Unplanned work item"
                    width="100%"
                    value={unplannedItem}
                    placeholder="e.g. Extra mobile browser check"
                    onChange={setUnplannedItem}
                  />
                  <TextInput
                    label="Estimated hours"
                    inputMode="decimal"
                    width="100%"
                    value={unplannedHoursInput}
                    onChange={setUnplannedHoursInput}
                  />
                </div>
                <TextInput
                  label="Client quote or reference"
                  width="100%"
                  value={unplannedQuote}
                  placeholder="Optional quote or WhatsApp timestamp"
                  onChange={setUnplannedQuote}
                />
                <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                  <CheckboxInput
                    label="Paid unplanned work"
                    value={unplannedPaid}
                    onChange={setUnplannedPaid}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    label="Log unplanned work"
                    isDisabled={busyAction !== null}
                    isLoading={busyAction === 'unplanned'}
                  />
                </HStack>
              </VStack>
            </form>
          </BentoSectionCard>

          <BentoSectionCard
            tone="neutral"
            icon={<ListChecks size={18} aria-hidden="true" />}
            title="Logged Unplanned Work"
            headerRight={
              <TonePill
                tone={unplannedSummary.entries.length > 0 ? 'amber' : 'neutral'}
                icon={<Clock size={13} aria-hidden="true" />}
                label={pluralize(unplannedSummary.entries.length, 'item')}
              />
            }
          >
            {unplannedSummary.entries.length === 0 ? (
              <Text color="secondary">
                No unplanned work items logged yet. Use the compact form above whenever an
                out-of-plan tweak comes in.
              </Text>
            ) : (
              <div className="bento-grid-2">
                {unplannedSummary.entries.map((entry) => (
                  <BentoSectionCard
                    key={entry.id}
                    tone={entry.paid ? 'green' : 'amber'}
                    title={entry.item}
                    headerRight={
                      <TonePill
                        tone={entry.paid ? 'green' : 'amber'}
                        icon={
                          entry.paid ? (
                            <CheckCircle2 size={13} aria-hidden="true" />
                          ) : (
                            <AlertCircle size={13} aria-hidden="true" />
                          )
                        }
                        label={entry.paid ? 'Paid' : 'Unpaid'}
                      />
                    }
                  >
                    <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
                      <Text size="lg" weight="bold" hasTabularNumbers>
                        {formatHours(entry.hours_est)}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {formatShortDate(entry.created_at)}
                      </Text>
                    </HStack>
                    {entry.quote ? (
                      <Text type="supporting" color="secondary">
                        Quote: &ldquo;{entry.quote}&rdquo;
                      </Text>
                    ) : (
                      <Text type="supporting" color="secondary">
                        No client quote recorded
                      </Text>
                    )}
                  </BentoSectionCard>
                ))}
              </div>
            )}
          </BentoSectionCard>
        </motion.div>
      ) : null}

      {activeTab === 'exports' ? (
        <motion.div
          key="tab-exports"
          className="flex flex-col gap-5"
          role="tabpanel"
          aria-label="Reports & Exports"
          {...tabMotionProps}
        >
          {exportPiiCheck.hasPii ? (
            <Banner
              status="warning"
              role="status"
              title={`Private info check: detected ${pluralize(exportPiiCheck.totalMatches, 'item')} in project change records.`}
              collapsible={false}
            >
              <CheckboxInput
                label="Mask before exporting"
                value={exportMaskPii}
                onChange={setExportMaskPii}
              />
            </Banner>
          ) : null}

          <div className="bento-grid-3" aria-label="One-click report downloads">
            <BentoActionTile
              title="Evidence Pack PDF"
              description="Full chronological record of scope checks, change orders, and audit events formatted for sharing."
              icon={<FileCheck2 size={22} aria-hidden="true" />}
              tone="green"
              badgeText={pluralize(auditEvents.length, 'event')}
              ctaLabel="Download Evidence PDF"
              disabled={busyAction !== null}
              loading={busyAction === 'export_evidence'}
              onClick={() => {
                void handleExportEvidence();
              }}
            />
            <BentoActionTile
              title="Evidence Pack DOCX"
              description="Editable Word version of the chronological evidence pack with financial totals and audit notes."
              icon={<FileCheck2 size={22} aria-hidden="true" />}
              tone="blue"
              badgeText=".docx"
              ctaLabel="Download Evidence DOCX"
              disabled={busyAction !== null}
              loading={busyAction === 'export_evidence_docx'}
              onClick={() => {
                void handleExportEvidenceDocx();
              }}
            />
            <BentoActionTile
              title="Change Order PDF"
              description={
                latestGovernedOrder
                  ? `Exports latest governed order ${latestGovernedOrder.id} (${getGovernedStateLabel(latestGovernedOrder.state)}) with optional sign-off.`
                  : 'Create a governed change order in the Change Orders tab to generate a signed Change Order PDF.'
              }
              icon={<FileSignature size={22} aria-hidden="true" />}
              tone="violet"
              badgeText={
                latestGovernedOrder
                  ? getGovernedStateLabel(latestGovernedOrder.state)
                  : 'No order yet'
              }
              ctaLabel={latestGovernedOrder ? 'Download PDF' : 'Go to Change Orders'}
              disabled={busyAction !== null}
              loading={
                latestGovernedOrder !== null &&
                busyAction === `export_co_pdf_${latestGovernedOrder.id}`
              }
              onClick={() => {
                if (latestGovernedOrder) {
                  void handleExportChangeOrderPdf(latestGovernedOrder);
                } else {
                  setActiveTab('orders');
                }
              }}
            />
            <BentoActionTile
              title="Evidence Markdown"
              description="Lightweight plain-text Markdown (.md) copy of the complete evidence pack for emails, Notion, or Git."
              icon={<FileText size={22} aria-hidden="true" />}
              tone="blue"
              badgeText=".md"
              ctaLabel="Download Markdown"
              disabled={busyAction !== null}
              loading={busyAction === 'export_evidence_md'}
              onClick={() => {
                void handleExportEvidenceMarkdown();
              }}
            />
            <BentoActionTile
              title="Audit Chain JSON"
              description="Offline-verifiable approval history bundle proving the local order of governed approvals."
              icon={<FileJson size={22} aria-hidden="true" />}
              tone="blue"
              badgeText={
                governedAuditEntries.length === 0
                  ? '0 entries'
                  : pluralize(governedAuditEntries.length, 'entry', 'entries')
              }
              ctaLabel="Download Audit JSON"
              disabled={busyAction !== null || governedService === null}
              loading={busyAction === 'export_chain'}
              onClick={() => {
                void handleExportAuditChainJson();
              }}
            />
            <BentoActionTile
              title="Ticket Pack (JSON)"
              description={
                latestGovernedOrder
                  ? `Structured Ticket Pack JSON v1 for ${latestGovernedOrder.id} with approvers and source references.`
                  : 'Create a governed change order in the Change Orders tab to export a structured Ticket Pack JSON.'
              }
              icon={<FileJson size={22} aria-hidden="true" />}
              tone="violet"
              badgeText={latestGovernedOrder ? 'JSON v1' : 'No order yet'}
              ctaLabel={latestGovernedOrder ? 'Download Ticket Pack' : 'Go to Change Orders'}
              disabled={busyAction !== null}
              loading={
                latestGovernedOrder !== null &&
                busyAction === `ticket_json_${latestGovernedOrder.id}`
              }
              onClick={() => {
                if (latestGovernedOrder) {
                  handleExportTicketPack(latestGovernedOrder, 'json');
                } else {
                  setActiveTab('orders');
                }
              }}
            />
            <BentoActionTile
              title="Jira CSV"
              description={
                latestGovernedOrder
                  ? `Ready-to-import Jira CSV for ${latestGovernedOrder.id} with amount, hours, state, and source links.`
                  : 'Create a governed change order in the Change Orders tab to export a Jira CSV.'
              }
              icon={<FileSpreadsheet size={22} aria-hidden="true" />}
              tone="amber"
              badgeText={latestGovernedOrder ? '.csv' : 'No order yet'}
              ctaLabel={latestGovernedOrder ? 'Download Jira CSV' : 'Go to Change Orders'}
              disabled={busyAction !== null}
              loading={
                latestGovernedOrder !== null &&
                busyAction === `ticket_csv_${latestGovernedOrder.id}`
              }
              onClick={() => {
                if (latestGovernedOrder) {
                  handleExportTicketPack(latestGovernedOrder, 'csv');
                } else {
                  setActiveTab('orders');
                }
              }}
            />
          </div>

          {governedOrders.length > 0 ? (
            <BentoSectionCard
              tone="violet"
              icon={<FileSpreadsheet size={18} aria-hidden="true" />}
              title="Per-Order Exports"
              description="Export a PDF, Ticket Pack JSON v1, or Jira CSV for any specific governed change order."
            >
              <List hasDividers edge="flush" density="compact">
                {governedOrders.map((order) => (
                  <ListItem
                    key={order.id}
                    label={
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Text weight="semibold">{order.id}</Text>
                        <TonePill
                          tone={getGovernedStateMeta(order.state).tone}
                          icon={getGovernedStateMeta(order.state).icon}
                          label={getGovernedStateMeta(order.state).label}
                        />
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {order.currency} {String(order.amount)}
                        </Text>
                      </HStack>
                    }
                    description={
                      <HStack gap={2} wrap="wrap">
                        <Button
                          label="Export Change Order PDF"
                          variant="secondary"
                          size="sm"
                          isDisabled={busyAction !== null}
                          isLoading={busyAction === `export_co_pdf_${order.id}`}
                          onClick={() => {
                            void handleExportChangeOrderPdf(order);
                          }}
                        />
                        <Button
                          label="Export Ticket Pack (JSON v1)"
                          variant="secondary"
                          size="sm"
                          isDisabled={busyAction !== null}
                          onClick={() => {
                            handleExportTicketPack(order, 'json');
                          }}
                        />
                        <Button
                          label="Export Jira CSV"
                          variant="secondary"
                          size="sm"
                          isDisabled={busyAction !== null}
                          onClick={() => {
                            handleExportTicketPack(order, 'csv');
                          }}
                        />
                      </HStack>
                    }
                  />
                ))}
              </List>
            </BentoSectionCard>
          ) : null}

          <BentoSectionCard
            tone="neutral"
            icon={<SlidersHorizontal size={18} aria-hidden="true" />}
            title="PDF Export Options & E-Signature"
            description="Control audience mode, sign-off block, private info masking, and local verification stamp before downloading."
          >
            <Collapsible
              defaultIsOpen={false}
              trigger={
                <Text type="label" weight="semibold">
                  PDF Export Options (
                  {exportAudienceMode === 'client_safe' ? 'Client-Safe' : 'Internal Audit'}
                  {exportIncludeSignOff ? ' · Sign-Off' : ''}
                  {exportMaskPii ? ' · Private info masked' : ''}
                  {eSignature.includeVerifiedSeal ? ' · Stamp Seal' : ''})
                </Text>
              }
            >
              <VStack gap={3}>
                <Card variant="muted" padding={3}>
                  <VStack gap={3}>
                    <Selector
                      label="Audience mode"
                      options={EXPORT_AUDIENCE_OPTIONS}
                      value={exportAudienceMode}
                      onChange={(val) => {
                        if (val === 'client_safe' || val === 'internal_audit') {
                          setExportAudienceMode(val);
                        }
                      }}
                    />
                    <CheckboxInput
                      label="Include Sign-Off Block on Change Order PDFs"
                      value={exportIncludeSignOff}
                      onChange={setExportIncludeSignOff}
                    />
                  </VStack>
                </Card>
                <Divider />
                <ESignatureControls
                  value={eSignature}
                  onChange={setESignature}
                  defaultClientName={project.client_label}
                />
              </VStack>
            </Collapsible>
          </BentoSectionCard>

          {evidencePreview ? (
            <BentoSectionCard
              tone="blue"
              icon={<FileText size={18} aria-hidden="true" />}
              title="Evidence Pack Markdown Preview"
            >
              <CodeBlock
                code={evidencePreview}
                language="markdown"
                isWrapped
                width="100%"
                hasCopyButton
                maxHeight={320}
              />
            </BentoSectionCard>
          ) : null}

          <BentoSectionCard
            tone="green"
            icon={<ShieldCheck size={18} aria-hidden="true" />}
            title="Audit Log & Verified History"
            description="Chronological record of scope checks, change orders, and local verified approvals."
            headerRight={
              <HStack gap={2} wrap="wrap">
                <Button
                  label="Verify approval history"
                  variant="secondary"
                  size="sm"
                  isDisabled={busyAction !== null || governedService === null}
                  isLoading={busyAction === 'verify_chain'}
                  onClick={() => {
                    void handleVerifyAuditChain();
                  }}
                />
                <Button
                  label="Export audit chain (.json)"
                  variant="secondary"
                  size="sm"
                  isDisabled={busyAction !== null || governedService === null}
                  isLoading={busyAction === 'export_chain'}
                  onClick={() => {
                    void handleExportAuditChainJson();
                  }}
                />
              </HStack>
            }
            ariaLabel="Audit log and verified approval history"
          >
            {auditVerification ? (
              <VStack gap={2}>
                <Banner
                  status={
                    auditVerification.ok
                      ? auditVerification.length === 0
                        ? 'info'
                        : 'success'
                      : 'error'
                  }
                  role={auditVerification.ok ? 'status' : 'alert'}
                  title={
                    auditVerification.ok
                      ? auditVerification.length === 0
                        ? 'No governed approvals recorded yet — history starts when you create your first governed change order.'
                        : `Verified approval history intact: ${pluralize(auditVerification.length, 'entry', 'entries')}.`
                      : `Verification failed at sequence #${String(auditVerification.brokenSequence)}: ${auditVerification.reason}`
                  }
                  collapsible={false}
                />
                {auditVerification.ok ? (
                  <Collapsible
                    defaultIsOpen={false}
                    trigger={
                      <Text type="label" weight="medium">
                        Technical hash details
                      </Text>
                    }
                  >
                    <Text type="supporting" color="secondary" hasTabularNumbers>
                      Verified SHA-256 chain head: <Code>{auditVerification.headHash}</Code> (
                      {pluralize(auditVerification.length, 'entry', 'entries')})
                    </Text>
                  </Collapsible>
                ) : null}
              </VStack>
            ) : governedAuditEntries.length === 0 ? (
              <Text type="supporting" color="secondary">
                No governed approvals recorded yet — history starts when you create your first
                governed change order.
              </Text>
            ) : null}

            <Divider />

            {auditEvents.length === 0 ? (
              <Text color="secondary">No audit events recorded yet.</Text>
            ) : (
              <List hasDividers edge="flush" density="compact">
                {auditEvents.map((ev) => (
                  <ListItem
                    key={ev.id}
                    label={
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Code>{ev.type}</Code>
                        <Text type="supporting" color="secondary" hasTabularNumbers>
                          {new Date(ev.created_at).toISOString()}
                        </Text>
                      </HStack>
                    }
                    description={
                      <Text type="supporting" color="secondary">
                        {formatAuditEventSummary(ev)}
                      </Text>
                    }
                  />
                ))}
              </List>
            )}
          </BentoSectionCard>
        </motion.div>
      ) : null}
    </section>
  );
}
