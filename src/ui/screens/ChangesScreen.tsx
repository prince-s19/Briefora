import { useCallback, useEffect, useId, useMemo, useState } from 'react';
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

/* TODO(ui-brief): awaiting user instructions (AGENTS.md §2.9, Q-001) */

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

export function ChangesScreen({
  store,
  project,
  aiEnabled,
  onExportEvidence,
  onProjectUpdated,
}: ChangesScreenProps) {
  const headingId = useId();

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
    <section aria-labelledby={headingId}>
      <header>
        <h2 id={headingId}>Scope Changes &amp; Evidence — {project.name}</h2>
        <p>TODO(ui-brief): awaiting user instructions</p>
        <p>
          Client: <strong>{project.client_label}</strong> | Hourly rate:{' '}
          <strong>
            {project.currency} {String(project.hourly_rate)}/hr
          </strong>{' '}
          | Active snapshot:{' '}
          <strong>
            {latestSnapshot ? `v${String(latestSnapshot.version)}` : 'None yet (check still runs)'}
          </strong>
        </p>
      </header>

      {loading ? <p role="status">Loading project change records...</p> : null}
      {statusMessage ? <p role="status">{statusMessage}</p> : null}
      {errorMessage ? <p role="alert">{errorMessage}</p> : null}

      <section aria-label="Scope change check">
        <h3>Check New Client Message Against Snapshot</h3>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleScopeCheck();
          }}
        >
          <div>
            <label htmlFor="changes-new-message">New client message</label>
            <textarea
              id="changes-new-message"
              rows={4}
              value={newMessage}
              onChange={(e) => {
                setNewMessage(e.target.value);
              }}
            />
          </div>
          <button type="submit" disabled={busyAction !== null || newMessage.trim().length === 0}>
            Check scope
          </button>
        </form>

        {scopeResult ? (
          <div role="region" aria-label="Scope check verdict">
            <p>
              Verdict: <strong>[{getScopeVerdictText(scopeResult.verdict)}]</strong> (
              {scopeResult.verdict})
            </p>
            <p>
              Verified quote:{' '}
              {scopeResult.quote ? `"${scopeResult.quote}"` : 'No verified quote in message'}
            </p>
            <p>Reason: {scopeResult.reason}</p>
            {scopeResult.aiNotice ? <p role="status">{scopeResult.aiNotice}</p> : null}

            {scopeResult.verdict === 'ambiguous' ? (
              <div>
                <p>Freelancer decision required (ambiguous):</p>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => {
                    void handleMarkAmbiguousInScope();
                  }}
                >
                  Mark as in scope
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handlePrefillChangeOrderFromScope}
                >
                  Draft change order
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section aria-label="Change order builder">
        <h3>Change Order Builder (Deterministic Formula)</h3>
        <p>
          Amount is computed in code as hours × project hourly rate
          {project.extra_round_fee > 0
            ? ` (+ optional ${project.currency} ${String(project.extra_round_fee)} extra round fee)`
            : ''}
          . AI never sets a price or number.
        </p>
        <p>Revision policy: {policyPreview}</p>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleDraftChangeOrder('draft');
          }}
        >
          <div>
            <label htmlFor="change-order-item">Requested item</label>
            <input
              id="change-order-item"
              type="text"
              value={orderItem}
              onChange={(e) => {
                setOrderItem(e.target.value);
              }}
            />
          </div>

          <div>
            <label htmlFor="change-order-quote">Client quote</label>
            <input
              id="change-order-quote"
              type="text"
              value={orderQuote}
              onChange={(e) => {
                setOrderQuote(e.target.value);
              }}
            />
          </div>

          <div>
            <label htmlFor="change-order-reason">Reason</label>
            <input
              id="change-order-reason"
              type="text"
              value={orderReason}
              onChange={(e) => {
                setOrderReason(e.target.value);
              }}
            />
          </div>

          <div>
            <label htmlFor="change-order-verdict">Scope verdict</label>
            <select
              id="change-order-verdict"
              value={orderVerdict}
              onChange={(e) => {
                setOrderVerdict(e.target.value as ScopeVerdict);
              }}
            >
              <option value="out_of_scope">Out of scope</option>
              <option value="ambiguous">Ambiguous</option>
              <option value="in_scope">In scope</option>
            </select>
          </div>

          <div>
            <label htmlFor="change-order-hours">Estimated hours (entered by freelancer)</label>
            <input
              id="change-order-hours"
              type="number"
              min="0"
              step="0.25"
              value={hoursInput}
              onChange={(e) => {
                setHoursInput(e.target.value);
              }}
            />
          </div>

          <div>
            <input
              id="change-order-extra-round"
              type="checkbox"
              checked={includeExtraRound}
              onChange={(e) => {
                setIncludeExtraRound(e.target.checked);
              }}
            />
            <label htmlFor="change-order-extra-round">
              Include extra revision round fee ({project.currency} {String(project.extra_round_fee)}
              )
            </label>
          </div>

          <output htmlFor="change-order-hours change-order-extra-round">
            {changePreview.valid ? (
              <span>
                Amount:{' '}
                <strong>
                  {project.currency} {String(changePreview.amount)}
                </strong>{' '}
                — Formula: <code>{changePreview.formula}</code>
                {roundingMode !== 'none'
                  ? ` (Display rounded to ${roundingMode}: ${project.currency} ${String(formatDisplayAmount(changePreview.amount, roundingMode))})`
                  : ''}
              </span>
            ) : (
              <span>{changePreview.error}</span>
            )}
          </output>

          <div>
            <button type="submit" disabled={busyAction !== null || !changePreview.valid}>
              Save draft change order
            </button>
            <button
              type="button"
              disabled={busyAction !== null || !changePreview.valid}
              onClick={() => {
                void handleDraftChangeOrder('proposed');
              }}
            >
              Approve &amp; propose change order
            </button>
          </div>
        </form>
      </section>

      <section aria-label="Change orders and client responses">
        <h3>Change Orders ({String(changeRequests.length)})</h3>
        {changeRequests.length === 0 ? (
          <p>No change orders or unplanned items logged yet.</p>
        ) : (
          <ul>
            {changeRequests.map((cr) => (
              <li key={cr.id}>
                <p>
                  <strong>{cr.item}</strong> — Status: <strong>[{cr.status.toUpperCase()}]</strong>{' '}
                  | Verdict: [{getScopeVerdictText(cr.verdict)}]
                </p>
                <p>
                  Quote: {cr.quote ? `"${cr.quote}"` : 'None'} | Estimate:{' '}
                  {formatSavedChangeOrderFormula(cr, project)} | Paid: {cr.paid ? 'Yes' : 'No'}
                </p>
                {cr.order_text.trim().length > 0 ? (
                  <details>
                    <summary>Change order details</summary>
                    <pre>{cr.order_text}</pre>
                  </details>
                ) : null}
                <div>
                  {cr.status === 'draft' ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => {
                        void handleApproveDraftForClient(cr.id);
                      }}
                    >
                      Approve for client
                    </button>
                  ) : null}
                  {cr.status === 'draft' || cr.status === 'proposed' ? (
                    <>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => {
                          void handleRespondToChangeOrder(cr.id, true);
                        }}
                      >
                        Client accepted
                      </button>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => {
                          void handleRespondToChangeOrder(cr.id, false);
                        }}
                      >
                        Client rejected
                      </button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Unplanned work tracker">
        <h3>Unplanned Work Tracker</h3>
        <dl>
          <dt>Unpaid unplanned hours</dt>
          <dd>{String(unplannedSummary.unpaidHours)}</dd>
          <dt>Paid unplanned hours</dt>
          <dd>{String(unplannedSummary.paidHours)}</dd>
          <dt>Total unplanned hours</dt>
          <dd>{String(unplannedSummary.totalHours)}</dd>
        </dl>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleLogUnplannedWork();
          }}
        >
          <div>
            <label htmlFor="unplanned-work-item">Unplanned work item</label>
            <input
              id="unplanned-work-item"
              type="text"
              value={unplannedItem}
              onChange={(e) => {
                setUnplannedItem(e.target.value);
              }}
            />
          </div>
          <div>
            <label htmlFor="unplanned-work-quote">Client quote or reference</label>
            <input
              id="unplanned-work-quote"
              type="text"
              value={unplannedQuote}
              onChange={(e) => {
                setUnplannedQuote(e.target.value);
              }}
            />
          </div>
          <div>
            <label htmlFor="unplanned-work-hours">Estimated hours</label>
            <input
              id="unplanned-work-hours"
              type="number"
              min="0"
              step="0.25"
              value={unplannedHoursInput}
              onChange={(e) => {
                setUnplannedHoursInput(e.target.value);
              }}
            />
          </div>
          <div>
            <input
              id="unplanned-work-paid"
              type="checkbox"
              checked={unplannedPaid}
              onChange={(e) => {
                setUnplannedPaid(e.target.checked);
              }}
            />
            <label htmlFor="unplanned-work-paid">Paid unplanned work</label>
          </div>
          <button type="submit" disabled={busyAction !== null}>
            Log unplanned work
          </button>
        </form>
      </section>

      <section aria-label="Audit log and evidence pack">
        <h3>Audit Log ({String(auditEvents.length)}) &amp; Evidence Pack</h3>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => {
            void handleExportEvidence();
          }}
        >
          Export evidence pack
        </button>

        {evidencePreview ? (
          <div>
            <h4>Evidence Pack Markdown Preview</h4>
            <pre>{evidencePreview}</pre>
          </div>
        ) : null}

        {auditEvents.length === 0 ? (
          <p>No audit events recorded yet.</p>
        ) : (
          <ul>
            {auditEvents.map((ev) => (
              <li key={ev.id}>
                <span>{new Date(ev.created_at).toISOString()}</span> — <strong>[{ev.type}]</strong>{' '}
                — {formatAuditEventSummary(ev)}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
