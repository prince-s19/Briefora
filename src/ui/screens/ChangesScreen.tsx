import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Blockquote } from '@astryxdesign/core/Blockquote';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Code } from '@astryxdesign/core/Code';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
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
import { getStyleProfile } from '@/services/style';

type BrieforaStore = Parameters<typeof createProject>[0];
type DecryptedProject = Awaited<ReturnType<typeof createProject>>;
type DecryptedSnapshot = AnalyzeRequestResult['snapshot'];
type DecryptedChangeRequest = DraftChangeOrderResult['changeRequest'];
type DecryptedAuditEvent = Awaited<ReturnType<typeof logAuditEvent>>;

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

function triggerMarkdownDownload(filename: string, content: string): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const blob = new Blob([content], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function getVerdictMeta(verdict: ScopeVerdict) {
  if (verdict === 'in_scope') {
    return {
      variant: 'green' as const,
      icon: 'success' as const,
      color: 'success' as const,
      text: getScopeVerdictText(verdict),
    };
  }
  if (verdict === 'out_of_scope') {
    return {
      variant: 'red' as const,
      icon: 'error' as const,
      color: 'error' as const,
      text: getScopeVerdictText(verdict),
    };
  }
  return {
    variant: 'yellow' as const,
    icon: 'warning' as const,
    color: 'warning' as const,
    text: getScopeVerdictText(verdict),
  };
}

function getChangeStatusMeta(status: DecryptedChangeRequest['status']) {
  if (status === 'accepted') {
    return { icon: 'success' as const, color: 'success' as const, text: 'Accepted' };
  }
  if (status === 'rejected') {
    return { icon: 'error' as const, color: 'error' as const, text: 'Rejected' };
  }
  if (status === 'proposed') {
    return { icon: 'info' as const, color: 'info' as const, text: 'Proposed' };
  }
  return { icon: 'clock' as const, color: 'secondary' as const, text: 'Draft' };
}

function VerdictIndicator({ verdict }: { verdict: ScopeVerdict }) {
  const meta = getVerdictMeta(verdict);
  return (
    <Card variant={meta.variant} padding={1}>
      <HStack gap={1} vAlign="center">
        <Icon icon={meta.icon} color={meta.color} size="sm" />
        <Text type="label" weight="semibold">
          {meta.text}
        </Text>
      </HStack>
    </Card>
  );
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
  const [hoursInput, setHoursInput] = useState<string>('1');
  const [includeExtraRound, setIncludeExtraRound] = useState<boolean>(false);

  const [unplannedItem, setUnplannedItem] = useState<string>('');
  const [unplannedQuote, setUnplannedQuote] = useState<string>('');
  const [unplannedHoursInput, setUnplannedHoursInput] = useState<string>('1');
  const [unplannedPaid, setUnplannedPaid] = useState<boolean>(false);

  const [evidencePreview, setEvidencePreview] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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

  const policyPreview = useMemo(
    () =>
      revisionPolicy(
        project.revision_rounds,
        project.extra_round_fee,
        project.currency,
        project.language,
      ),
    [project.revision_rounds, project.extra_round_fee, project.currency, project.language],
  );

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
        `Logged ${String(hours)} unplanned hrs (${unplannedPaid ? 'paid' : 'unpaid'}). Running unpaid total: ${String(summary.unpaidHours)} hrs.`,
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
      setEvidencePreview(result.markdown);
      triggerMarkdownDownload(`${project.name || 'project'}-evidence.md`, result.markdown);
      setStatusMessage(
        `Evidence pack prepared with ${String(result.pack.events.length)} audit event(s).`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to export evidence pack.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <VStack as="section" gap={5} aria-labelledby={headingId}>
      <VStack as="header" gap={2}>
        <Heading level={2} id={headingId}>
          Scope Changes &amp; Evidence — {project.name}
        </Heading>
        <MetadataList orientation="horizontal" aria-label="Project pricing summary">
          <MetadataListItem label="Client">
            <Text weight="semibold">{project.client_label}</Text>
          </MetadataListItem>
          <MetadataListItem label="Hourly rate">
            <Text weight="semibold" hasTabularNumbers>
              {project.currency} {String(project.hourly_rate)}/hr
            </Text>
          </MetadataListItem>
          <MetadataListItem label="Active snapshot">
            <Text weight="semibold">
              {latestSnapshot
                ? `v${String(latestSnapshot.version)}`
                : 'None yet (check still runs)'}
            </Text>
          </MetadataListItem>
        </MetadataList>
      </VStack>

      {loading ? (
        <Banner
          status="info"
          role="status"
          title="Loading project change records..."
          collapsible={false}
        />
      ) : null}
      {statusMessage ? (
        <Banner status="success" role="status" title={statusMessage} collapsible={false} />
      ) : null}
      {errorMessage ? (
        <Banner status="error" role="alert" title={errorMessage} collapsible={false} />
      ) : null}

      <Card padding={4} aria-label="Scope change check">
        <VStack gap={3}>
          <Heading level={3}>Check New Client Message Against Snapshot</Heading>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleScopeCheck();
            }}
          >
            <VStack gap={3}>
              <TextArea
                label="New client message"
                rows={4}
                width="100%"
                value={newMessage}
                placeholder="Paste a follow-up WhatsApp message, email, or request..."
                onChange={setNewMessage}
              />
              <HStack gap={2}>
                <Button
                  type="submit"
                  variant="primary"
                  label="Check scope"
                  isDisabled={busyAction !== null || newMessage.trim().length === 0}
                  isLoading={busyAction === 'scope_check'}
                />
              </HStack>
            </VStack>
          </form>

          {scopeResult ? (
            <Card
              variant={getVerdictMeta(scopeResult.verdict).variant}
              padding={3}
              role="region"
              aria-label="Scope check verdict"
            >
              <VStack gap={2}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Text weight="semibold">Verdict:</Text>
                  <VerdictIndicator verdict={scopeResult.verdict} />
                  <Text type="supporting" color="secondary">
                    (Snapshot v{String(scopeResult.snapshotVersion)})
                  </Text>
                </HStack>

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

                {scopeResult.verdict === 'ambiguous' ? (
                  <VStack gap={2}>
                    <Text type="label" weight="semibold">
                      Freelancer decision required (ambiguous):
                    </Text>
                    <HStack gap={2} wrap="wrap">
                      <Button
                        label="Mark as in scope"
                        variant="secondary"
                        isDisabled={busyAction !== null}
                        isLoading={busyAction === 'mark_in_scope'}
                        onClick={() => {
                          void handleMarkAmbiguousInScope();
                        }}
                      />
                      <Button
                        label="Draft change order"
                        variant="primary"
                        isDisabled={busyAction !== null}
                        onClick={handlePrefillChangeOrderFromScope}
                      />
                    </HStack>
                  </VStack>
                ) : null}
              </VStack>
            </Card>
          ) : null}
        </VStack>
      </Card>

      <Card padding={4} aria-label="Change order builder">
        <VStack gap={3}>
          <VStack gap={1}>
            <Heading level={3}>Change Order Builder</Heading>
            <Text type="supporting" color="secondary">
              Amount is computed deterministically as hours × project hourly rate
              {project.extra_round_fee > 0
                ? ` (+ optional ${project.currency} ${String(project.extra_round_fee)} extra round fee)`
                : ''}
              . AI never sets a price or number.
            </Text>
            <Text type="supporting" color="secondary">
              Revision policy: {policyPreview}
            </Text>
          </VStack>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleDraftChangeOrder('draft');
            }}
          >
            <VStack gap={3}>
              <TextInput
                label="Requested item"
                width="100%"
                value={orderItem}
                onChange={setOrderItem}
              />

              <TextInput
                label="Client quote"
                width="100%"
                value={orderQuote}
                onChange={setOrderQuote}
              />

              <TextInput
                label="Reason"
                width="100%"
                value={orderReason}
                onChange={setOrderReason}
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

              <TextInput
                id={hoursInputId}
                label="Estimated hours (entered by freelancer)"
                inputMode="decimal"
                width="100%"
                value={hoursInput}
                status={
                  !changePreview.valid ? { type: 'error', message: changePreview.error } : undefined
                }
                onChange={setHoursInput}
              />

              <CheckboxInput
                id={extraRoundId}
                label={`Include extra revision round fee (${project.currency} ${String(project.extra_round_fee)})`}
                value={includeExtraRound}
                onChange={setIncludeExtraRound}
              />

              <output htmlFor={`${hoursInputId} ${extraRoundId}`}>
                <Card variant={changePreview.valid ? 'muted' : 'red'} padding={3}>
                  {changePreview.valid ? (
                    <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                      <HStack gap={2} vAlign="center">
                        <Text type="label" color="secondary">
                          Amount
                        </Text>
                        <Text size="lg" weight="bold" hasTabularNumbers>
                          {project.currency} {String(changePreview.amount)}
                        </Text>
                      </HStack>
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Text type="supporting" color="secondary">
                          Formula:
                        </Text>
                        <Code>{changePreview.formula}</Code>
                        {roundingMode !== 'none' ? (
                          <Text type="supporting" color="secondary" hasTabularNumbers>
                            (Display rounded to {roundingMode}: {project.currency}{' '}
                            {String(formatDisplayAmount(changePreview.amount, roundingMode))})
                          </Text>
                        ) : null}
                      </HStack>
                    </HStack>
                  ) : (
                    <HStack gap={2} vAlign="center">
                      <Icon icon="error" color="error" size="sm" />
                      <Text>{changePreview.error}</Text>
                    </HStack>
                  )}
                </Card>
              </output>

              <HStack gap={2} wrap="wrap">
                <Button
                  type="submit"
                  variant="secondary"
                  label="Save draft change order"
                  isDisabled={busyAction !== null || !changePreview.valid}
                  isLoading={busyAction === 'draft_order'}
                />
                <Button
                  variant="primary"
                  label="Approve & propose change order"
                  isDisabled={busyAction !== null || !changePreview.valid}
                  onClick={() => {
                    void handleDraftChangeOrder('proposed');
                  }}
                />
              </HStack>
            </VStack>
          </form>
        </VStack>
      </Card>

      <Card padding={4} aria-label="Change orders and client responses">
        <VStack gap={3}>
          <HStack gap={2} vAlign="center">
            <Heading level={3}>Change Orders</Heading>
            <Badge label={String(changeRequests.length)} variant="neutral" />
          </HStack>

          {changeRequests.length === 0 ? (
            <Text color="secondary">No change orders or unplanned items logged yet.</Text>
          ) : (
            <List hasDividers edge="flush">
              {changeRequests.map((cr) => {
                const statusMeta = getChangeStatusMeta(cr.status);
                const formula = formatSavedChangeOrderFormula(cr, project);
                return (
                  <ListItem
                    key={cr.id}
                    align="start"
                    label={
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Text weight="semibold">{cr.item}</Text>
                        <HStack gap={1} vAlign="center">
                          <Icon icon={statusMeta.icon} color={statusMeta.color} size="sm" />
                          <Text type="label" weight="semibold">
                            {statusMeta.text}
                          </Text>
                        </HStack>
                        <VerdictIndicator verdict={cr.verdict} />
                      </HStack>
                    }
                    description={
                      <VStack gap={2}>
                        <Text type="supporting" color="secondary">
                          Quote: {cr.quote ? `"${cr.quote}"` : 'None'} · Paid:{' '}
                          {cr.paid ? 'Yes' : 'No'}
                        </Text>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Text size="sm" weight="bold" hasTabularNumbers>
                            {project.currency} {String(cr.amount)}
                          </Text>
                          <Code>{formula}</Code>
                        </HStack>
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
                          {cr.status === 'draft' || cr.status === 'proposed' ? (
                            <>
                              <Button
                                label="Client accepted"
                                variant="primary"
                                size="sm"
                                isDisabled={busyAction !== null}
                                isLoading={busyAction === `respond_${cr.id}`}
                                onClick={() => {
                                  void handleRespondToChangeOrder(cr.id, true);
                                }}
                              />
                              <Button
                                label="Client rejected"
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
                      </VStack>
                    }
                  />
                );
              })}
            </List>
          )}
        </VStack>
      </Card>

      <Card padding={4} aria-label="Unplanned work tracker">
        <VStack gap={3}>
          <Heading level={3}>Unplanned Work Tracker</Heading>
          <MetadataList orientation="horizontal" aria-label="Unplanned work hours summary">
            <MetadataListItem label="Unpaid unplanned hours">
              <Text weight="semibold" hasTabularNumbers>
                {String(unplannedSummary.unpaidHours)}
              </Text>
            </MetadataListItem>
            <MetadataListItem label="Paid unplanned hours">
              <Text weight="semibold" hasTabularNumbers>
                {String(unplannedSummary.paidHours)}
              </Text>
            </MetadataListItem>
            <MetadataListItem label="Total unplanned hours">
              <Text weight="semibold" hasTabularNumbers>
                {String(unplannedSummary.totalHours)}
              </Text>
            </MetadataListItem>
          </MetadataList>

          <Divider />

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleLogUnplannedWork();
            }}
          >
            <VStack gap={3}>
              <TextInput
                label="Unplanned work item"
                width="100%"
                value={unplannedItem}
                onChange={setUnplannedItem}
              />
              <TextInput
                label="Client quote or reference"
                width="100%"
                value={unplannedQuote}
                onChange={setUnplannedQuote}
              />
              <TextInput
                label="Estimated hours"
                inputMode="decimal"
                width="100%"
                value={unplannedHoursInput}
                onChange={setUnplannedHoursInput}
              />
              <CheckboxInput
                label="Paid unplanned work"
                value={unplannedPaid}
                onChange={setUnplannedPaid}
              />
              <HStack gap={2}>
                <Button
                  type="submit"
                  variant="secondary"
                  label="Log unplanned work"
                  isDisabled={busyAction !== null}
                  isLoading={busyAction === 'unplanned'}
                />
              </HStack>
            </VStack>
          </form>
        </VStack>
      </Card>

      <Card padding={4} aria-label="Audit log and evidence pack">
        <VStack gap={3}>
          <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
            <HStack gap={2} vAlign="center">
              <Heading level={3}>Audit Log &amp; Evidence Pack</Heading>
              <Badge label={String(auditEvents.length)} variant="neutral" />
            </HStack>
            <Button
              label="Export evidence pack"
              variant="secondary"
              isDisabled={busyAction !== null}
              isLoading={busyAction === 'export_evidence'}
              onClick={() => {
                void handleExportEvidence();
              }}
            />
          </HStack>

          {evidencePreview ? (
            <VStack gap={2}>
              <Heading level={4}>Evidence Pack Markdown Preview</Heading>
              <CodeBlock
                code={evidencePreview}
                language="markdown"
                isWrapped
                width="100%"
                hasCopyButton
                maxHeight={320}
              />
            </VStack>
          ) : null}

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
        </VStack>
      </Card>
    </VStack>
  );
}
