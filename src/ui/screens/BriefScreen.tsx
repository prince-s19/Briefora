import { useEffect, useId, useMemo, useState } from 'react';
import type { AnalyzeRequestResult } from '@/services/analysis';
import type { createProject } from '@/services/project';
import { createClientLink } from '@/services/share';
import {
  recordDraftEditSignal,
  respondToStyleProposal,
  type StyleUpdateProposal,
} from '@/services/style';

/* TODO(ui-brief): awaiting user instructions (AGENTS.md §2.9, Q-001) */

type BrieforaStore = Parameters<typeof createProject>[0];
type DecryptedProject = Awaited<ReturnType<typeof createProject>>;
export type ComposedBriefView = AnalyzeRequestResult['brief'];
export type BriefExportFormat = 'md' | 'txt' | 'pdf' | 'docx';

export const TO_BE_CONFIRMED_LABEL = 'To be confirmed';
export const MAX_CLIENT_LINK_QUESTIONS = 20;

export interface BriefScreenProps {
  store: BrieforaStore;
  project: DecryptedProject;
  analysis: AnalyzeRequestResult | null;
  onExportBrief?: (format: BriefExportFormat, brief: ComposedBriefView) => Promise<void>;
  onCopyText?: (text: string) => Promise<void>;
  onOpenClientLink?: (url: string) => void;
}

/**
 * Pure helper: initializes editable brief state from Confirmed claims only,
 * preserving "To be confirmed" for missing/unclear slots (BP §9.1, §20.2).
 */
export function createInitialBriefState(brief: ComposedBriefView): ComposedBriefView {
  return {
    projectTitle: brief.projectTitle,
    clientLabel: brief.clientLabel,
    scopeConfirmed: [...brief.scopeConfirmed],
    paymentConfirmed: [...brief.paymentConfirmed],
    timeline: brief.timeline.trim().length > 0 ? brief.timeline : TO_BE_CONFIRMED_LABEL,
    clientResponsibilities: [...brief.clientResponsibilities],
    styleNotes: brief.styleNotes.trim().length > 0 ? brief.styleNotes : TO_BE_CONFIRMED_LABEL,
    otherNotes: [...brief.otherNotes],
    checklist: brief.checklist.map((item) => ({ ...item })),
    questions: brief.questions.map((q) => ({ ...q })),
    readiness: brief.readiness,
  };
}

/**
 * Pure helper: splits multiline editor text into confirmed entries while filtering out
 * blank lines and "To be confirmed" placeholder text.
 */
export function parseEditableLines(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) => line.length > 0 && line.toLowerCase() !== TO_BE_CONFIRMED_LABEL.toLowerCase(),
    );
}

/**
 * Pure helper: orders questions with price/date-affecting items first while keeping relative order.
 */
export function getRankedQuestions(
  questions: ComposedBriefView['questions'],
): ComposedBriefView['questions'] {
  const indexed = questions.map((q, idx) => ({ q, idx }));
  indexed.sort((a, b) => {
    if (a.q.impactsPriceOrDate !== b.q.impactsPriceOrDate) {
      return a.q.impactsPriceOrDate ? -1 : 1;
    }
    return a.idx - b.idx;
  });
  return indexed.map((entry) => entry.q);
}

/**
 * Pure helper: maps quote readiness enum to explicit text (never conveyed by colour alone).
 */
export function getReadinessText(readiness: ComposedBriefView['readiness']): string {
  if (readiness === 'ready_to_quote') {
    return 'Ready to quote';
  }
  if (readiness === 'partly_ready') {
    return 'Partly ready to quote';
  }
  return 'Not ready to quote';
}

/**
 * Pure helper: returns checklist items that are still Unclear or Missing (F24).
 */
export function getPendingChecklistItems(
  checklist: ComposedBriefView['checklist'],
): ComposedBriefView['checklist'] {
  return checklist.filter((item) => item.status !== 'confirmed');
}

/**
 * Pure helper: formats editable brief + ranked questions into WhatsApp/Word-friendly plain text (F13).
 */
export function formatBriefAndQuestionsText(
  brief: ComposedBriefView,
  selectedQuestionIndices?: readonly number[],
): string {
  const rankedQuestions = getRankedQuestions(brief.questions);
  const selectedSet = selectedQuestionIndices ? new Set(selectedQuestionIndices) : null;
  const questionsToInclude = rankedQuestions.filter((_, idx) =>
    selectedSet ? selectedSet.has(idx) : true,
  );

  const formatList = (items: readonly string[]): string[] =>
    items.length > 0 ? items.map((item) => `- ${item}`) : [`- ${TO_BE_CONFIRMED_LABEL}`];

  const lines: string[] = [
    `PROJECT BRIEF: ${brief.projectTitle} (${brief.clientLabel})`,
    `Quote readiness: ${getReadinessText(brief.readiness)}`,
    '',
    'CONFIRMED SCOPE:',
    ...formatList(brief.scopeConfirmed),
    '',
    'CONFIRMED PAYMENT:',
    ...formatList(brief.paymentConfirmed),
    '',
    `TIMELINE: ${brief.timeline.trim() || TO_BE_CONFIRMED_LABEL}`,
    '',
    'CLIENT RESPONSIBILITIES:',
    ...formatList(brief.clientResponsibilities),
    '',
    `STYLE: ${brief.styleNotes.trim() || TO_BE_CONFIRMED_LABEL}`,
    '',
    'OTHER (REVISIONS, HOSTING, DOMAIN, SIGN-OFF):',
    ...formatList(brief.otherNotes),
    '',
    'QUESTIONS FOR CLIENT:',
    ...(questionsToInclude.length > 0
      ? questionsToInclude.map(
          (q, idx) =>
            `${String(idx + 1)}. ${q.question}${q.impactsPriceOrDate ? ' (affects price or date)' : ''}`,
        )
      : ['None']),
  ];

  return lines.join('\n');
}

/**
 * Pure helper: formats editable brief as Markdown when no external exporter callback is provided (F14).
 */
export function formatBriefMarkdown(brief: ComposedBriefView): string {
  const rankedQuestions = getRankedQuestions(brief.questions);
  const formatList = (items: readonly string[]): string[] =>
    items.length > 0 ? items.map((item) => `- ${item}`) : [`- ${TO_BE_CONFIRMED_LABEL}`];

  return [
    `# Project Brief: ${brief.projectTitle}`,
    '',
    `- **Client:** ${brief.clientLabel}`,
    `- **Quote readiness:** ${getReadinessText(brief.readiness)}`,
    '',
    '## Confirmed Scope',
    ...formatList(brief.scopeConfirmed),
    '',
    '## Confirmed Payment',
    ...formatList(brief.paymentConfirmed),
    '',
    '## Timeline',
    brief.timeline.trim() || TO_BE_CONFIRMED_LABEL,
    '',
    '## Client Responsibilities',
    ...formatList(brief.clientResponsibilities),
    '',
    '## Style',
    brief.styleNotes.trim() || TO_BE_CONFIRMED_LABEL,
    '',
    '## Other (Revisions, Hosting, Domain, Sign-off)',
    ...formatList(brief.otherNotes),
    '',
    '## Questions for Client',
    ...(rankedQuestions.length > 0
      ? rankedQuestions.map(
          (q, idx) =>
            `${String(idx + 1)}. ${q.question}${q.impactsPriceOrDate ? ' *(affects price/date)*' : ''}`,
        )
      : ['None']),
  ].join('\n');
}

/**
 * Pure helper: prepares up to 20 ranked questions for `createClientLink` (BP §13.2).
 */
export function prepareClientLinkQuestions(
  questions: ComposedBriefView['questions'],
  selectedIndices?: readonly number[],
): Array<{ id: string; text: string }> {
  const ranked = getRankedQuestions(questions);
  const selectedSet = selectedIndices ? new Set(selectedIndices) : null;

  return ranked
    .filter((q, idx) => (selectedSet ? selectedSet.has(idx) : true) && q.question.trim().length > 0)
    .slice(0, MAX_CLIENT_LINK_QUESTIONS)
    .map((q, idx) => ({
      id: `q-${String(idx + 1)}`,
      text: q.question.trim().slice(0, 500),
    }));
}

function getDefaultClientLinkBaseUrl(): string {
  if (typeof window !== 'undefined') {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return 'https://briefora.app/';
}

function triggerTextDownload(filename: string, content: string, mimeType: string): void {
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

export function BriefScreen({
  store,
  project,
  analysis,
  onExportBrief,
  onCopyText,
  onOpenClientLink,
}: BriefScreenProps) {
  const headingId = useId();
  const [brief, setBrief] = useState<ComposedBriefView | null>(() =>
    analysis ? createInitialBriefState(analysis.brief) : null,
  );
  const [scopeRaw, setScopeRaw] = useState<string>(() =>
    analysis ? analysis.brief.scopeConfirmed.join('\n') : '',
  );
  const [paymentRaw, setPaymentRaw] = useState<string>(() =>
    analysis ? analysis.brief.paymentConfirmed.join('\n') : '',
  );
  const [responsibilitiesRaw, setResponsibilitiesRaw] = useState<string>(() =>
    analysis ? analysis.brief.clientResponsibilities.join('\n') : '',
  );
  const [otherNotesRaw, setOtherNotesRaw] = useState<string>(() =>
    analysis ? analysis.brief.otherNotes.join('\n') : '',
  );
  const [selectedQuestionIndices, setSelectedQuestionIndices] = useState<number[]>(() =>
    analysis ? analysis.brief.questions.map((_, idx) => idx) : [],
  );
  const [customQuestionText, setCustomQuestionText] = useState('');
  const [customQuestionPriceOrDate, setCustomQuestionPriceOrDate] = useState(true);
  const [baselineDraftText, setBaselineDraftText] = useState<string>(() =>
    analysis ? formatBriefAndQuestionsText(createInitialBriefState(analysis.brief)) : '',
  );
  const [styleProposal, setStyleProposal] = useState<StyleUpdateProposal | null>(null);
  const [clientLink, setClientLink] = useState<{
    url: string;
    privacyWarning: string;
    questionCount: number;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!analysis) {
      setBrief(null);
      setScopeRaw('');
      setPaymentRaw('');
      setResponsibilitiesRaw('');
      setOtherNotesRaw('');
      setSelectedQuestionIndices([]);
      setBaselineDraftText('');
      setClientLink(null);
      setStyleProposal(null);
      setStatusMessage(null);
      setErrorMessage(null);
      return;
    }

    const initial = createInitialBriefState(analysis.brief);
    const ranked = getRankedQuestions(initial.questions);
    const normalized: ComposedBriefView = { ...initial, questions: ranked };
    setBrief(normalized);
    setScopeRaw(normalized.scopeConfirmed.join('\n'));
    setPaymentRaw(normalized.paymentConfirmed.join('\n'));
    setResponsibilitiesRaw(normalized.clientResponsibilities.join('\n'));
    setOtherNotesRaw(normalized.otherNotes.join('\n'));
    setSelectedQuestionIndices(ranked.map((_, idx) => idx));
    setBaselineDraftText(formatBriefAndQuestionsText(normalized));
    setClientLink(null);
    setStyleProposal(null);
    setStatusMessage(null);
    setErrorMessage(null);
  }, [project.id, analysis]);

  const rankedQuestions = useMemo(
    () => (brief ? getRankedQuestions(brief.questions) : []),
    [brief],
  );

  const pendingChecklist = useMemo(
    () => (brief ? getPendingChecklistItems(brief.checklist) : []),
    [brief],
  );

  async function recordPendingEditsIfChanged(currentBrief: ComposedBriefView): Promise<void> {
    const currentText = formatBriefAndQuestionsText(currentBrief, selectedQuestionIndices);
    if (currentText.trim() === baselineDraftText.trim()) {
      return;
    }
    const { proposal } = await recordDraftEditSignal(store, baselineDraftText, currentText);
    setBaselineDraftText(currentText);
    if (proposal) {
      setStyleProposal(proposal);
    }
  }

  async function handleSaveEdits(): Promise<void> {
    if (!brief) return;
    setBusyAction('save');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const currentText = formatBriefAndQuestionsText(brief, selectedQuestionIndices);
      if (currentText.trim() === baselineDraftText.trim()) {
        setStatusMessage('No brief edits to save.');
        return;
      }
      const { proposal } = await recordDraftEditSignal(store, baselineDraftText, currentText);
      setBaselineDraftText(currentText);
      if (proposal) {
        setStyleProposal(proposal);
      }
      setStatusMessage('Brief edits saved and edit signal recorded.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save brief edits.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRespondStyleProposal(accept: boolean): Promise<void> {
    if (!styleProposal) return;
    setBusyAction('style');
    setErrorMessage(null);
    try {
      await respondToStyleProposal(store, styleProposal, accept);
      setStatusMessage(
        accept
          ? `Style preference updated (${styleProposal.field}: ${styleProposal.suggestedValue}).`
          : 'Style suggestion dismissed.',
      );
      setStyleProposal(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to update style preference.');
    } finally {
      setBusyAction(null);
    }
  }

  async function writeTextToClipboard(text: string): Promise<void> {
    if (onCopyText) {
      await onCopyText(text);
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return;
    }
    throw new Error('Clipboard is unavailable in this browser context.');
  }

  async function handleCopyBriefAndQuestions(): Promise<void> {
    if (!brief) return;
    setBusyAction('copy');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await recordPendingEditsIfChanged(brief);
      const text = formatBriefAndQuestionsText(brief, selectedQuestionIndices);
      await writeTextToClipboard(text);
      setStatusMessage('Brief and questions copied to clipboard.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy brief.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExport(format: BriefExportFormat): Promise<void> {
    if (!brief) return;
    setBusyAction(`export_${format}`);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await recordPendingEditsIfChanged(brief);
      if (onExportBrief) {
        await onExportBrief(format, brief);
        setStatusMessage(`Exported brief as ${format.toUpperCase()}.`);
        return;
      }
      if (format === 'md') {
        const md = formatBriefMarkdown(brief);
        triggerTextDownload(`${brief.projectTitle || 'brief'}.md`, md, 'text/markdown');
        setStatusMessage('Downloaded brief Markdown (.md).');
        return;
      }
      if (format === 'txt') {
        const txt = formatBriefAndQuestionsText(brief, selectedQuestionIndices);
        triggerTextDownload(`${brief.projectTitle || 'brief'}.txt`, txt, 'text/plain');
        setStatusMessage('Downloaded brief text (.txt).');
        return;
      }
      setErrorMessage(`${format.toUpperCase()} export handler is not configured.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : `Failed to export ${format}.`);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateClientLink(): Promise<void> {
    if (!brief) return;
    setBusyAction('client_link');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await recordPendingEditsIfChanged(brief);
      const questionsForLink = prepareClientLinkQuestions(rankedQuestions, selectedQuestionIndices);
      if (questionsForLink.length === 0) {
        setErrorMessage('Select or add at least one question before creating a client link.');
        return;
      }
      const created = await createClientLink(store, {
        projectId: project.id,
        baseUrl: getDefaultClientLinkBaseUrl(),
        questions: questionsForLink,
      });
      setClientLink({
        url: created.url,
        privacyWarning: created.privacyWarning,
        questionCount: created.questionCount,
      });
      setStatusMessage(
        `Client link created for ${String(created.questionCount)} question(s). No server storage used.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to create client link.');
    } finally {
      setBusyAction(null);
    }
  }

  function handleToggleQuestion(index: number): void {
    setSelectedQuestionIndices((prev) =>
      prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index],
    );
  }

  function handleAddQuestion(): void {
    if (!brief) return;
    const trimmed = customQuestionText.trim();
    if (trimmed.length === 0) return;
    const nextQuestions = getRankedQuestions([
      ...brief.questions,
      { question: trimmed, impactsPriceOrDate: customQuestionPriceOrDate },
    ]);
    setBrief({ ...brief, questions: nextQuestions });
    setSelectedQuestionIndices(nextQuestions.map((_, idx) => idx));
    setCustomQuestionText('');
  }

  if (!analysis || !brief) {
    return (
      <section aria-labelledby={headingId}>
        <h2 id={headingId}>Project Brief — {project.name}</h2>
        <p>TODO(ui-brief): awaiting user instructions</p>
        <p role="status">
          No analysed request yet for {project.name} ({project.client_label}). Analyse a client
          request first to compose a verified brief, checklist, and ranked questions.
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby={headingId}>
      <header>
        <h2 id={headingId}>Project Brief — {brief.projectTitle}</h2>
        <p>TODO(ui-brief): awaiting user instructions</p>
        <p>
          Client: <strong>{brief.clientLabel}</strong> | Quote readiness:{' '}
          <strong>{getReadinessText(brief.readiness)}</strong>
        </p>
        {analysis.aiNotice ? <p role="status">{analysis.aiNotice}</p> : null}
      </header>

      {statusMessage ? <p role="status">{statusMessage}</p> : null}
      {errorMessage ? <p role="alert">{errorMessage}</p> : null}

      {styleProposal ? (
        <aside role="status" aria-label="Style profile suggestion">
          <p>{styleProposal.reason}</p>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleRespondStyleProposal(true);
            }}
          >
            Accept style suggestion
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleRespondStyleProposal(false);
            }}
          >
            Dismiss suggestion
          </button>
        </aside>
      ) : null}

      <section aria-label="Quote readiness summary">
        <h3>Quote Readiness: {getReadinessText(brief.readiness)}</h3>
        {pendingChecklist.length > 0 ? (
          <div>
            <p>Missing or unclear items before quoting:</p>
            <ul>
              {pendingChecklist.map((item, idx) => (
                <li key={`${item.label}-${String(idx)}`}>
                  [{item.status.toUpperCase()}] {item.label}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p>All checklist items are confirmed.</p>
        )}
      </section>

      <section aria-label="Editable brief">
        <h3>Editable Brief (Confirmed items only; unconfirmed slots show To be confirmed)</h3>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSaveEdits();
          }}
        >
          <div>
            <label htmlFor="brief-project-title">Project title</label>
            <input
              id="brief-project-title"
              type="text"
              value={brief.projectTitle}
              onChange={(e) => {
                setBrief({ ...brief, projectTitle: e.target.value });
              }}
            />
          </div>

          <div>
            <label htmlFor="brief-client-label">Client label</label>
            <input
              id="brief-client-label"
              type="text"
              value={brief.clientLabel}
              onChange={(e) => {
                setBrief({ ...brief, clientLabel: e.target.value });
              }}
            />
          </div>

          <div>
            <label htmlFor="brief-scope-confirmed">Confirmed scope (one item per line)</label>
            <textarea
              id="brief-scope-confirmed"
              rows={4}
              value={scopeRaw}
              placeholder={TO_BE_CONFIRMED_LABEL}
              onChange={(e) => {
                const nextRaw = e.target.value;
                setScopeRaw(nextRaw);
                setBrief({ ...brief, scopeConfirmed: parseEditableLines(nextRaw) });
              }}
            />
            {brief.scopeConfirmed.length === 0 ? (
              <p>Scope status: {TO_BE_CONFIRMED_LABEL}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="brief-payment-confirmed">Confirmed payment (one item per line)</label>
            <textarea
              id="brief-payment-confirmed"
              rows={3}
              value={paymentRaw}
              placeholder={TO_BE_CONFIRMED_LABEL}
              onChange={(e) => {
                const nextRaw = e.target.value;
                setPaymentRaw(nextRaw);
                setBrief({ ...brief, paymentConfirmed: parseEditableLines(nextRaw) });
              }}
            />
            {brief.paymentConfirmed.length === 0 ? (
              <p>Payment status: {TO_BE_CONFIRMED_LABEL}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="brief-timeline">Timeline</label>
            <input
              id="brief-timeline"
              type="text"
              value={brief.timeline}
              onChange={(e) => {
                setBrief({ ...brief, timeline: e.target.value });
              }}
            />
          </div>

          <div>
            <label htmlFor="brief-client-responsibilities">
              Client responsibilities (one item per line)
            </label>
            <textarea
              id="brief-client-responsibilities"
              rows={3}
              value={responsibilitiesRaw}
              placeholder={TO_BE_CONFIRMED_LABEL}
              onChange={(e) => {
                const nextRaw = e.target.value;
                setResponsibilitiesRaw(nextRaw);
                setBrief({ ...brief, clientResponsibilities: parseEditableLines(nextRaw) });
              }}
            />
            {brief.clientResponsibilities.length === 0 ? (
              <p>Client responsibilities status: {TO_BE_CONFIRMED_LABEL}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="brief-style-notes">Style notes</label>
            <input
              id="brief-style-notes"
              type="text"
              value={brief.styleNotes}
              onChange={(e) => {
                setBrief({ ...brief, styleNotes: e.target.value });
              }}
            />
          </div>

          <div>
            <label htmlFor="brief-other-notes">
              Other notes: revisions, hosting, domain, sign-off (one item per line)
            </label>
            <textarea
              id="brief-other-notes"
              rows={3}
              value={otherNotesRaw}
              placeholder={TO_BE_CONFIRMED_LABEL}
              onChange={(e) => {
                const nextRaw = e.target.value;
                setOtherNotesRaw(nextRaw);
                setBrief({ ...brief, otherNotes: parseEditableLines(nextRaw) });
              }}
            />
            {brief.otherNotes.length === 0 ? (
              <p>Other notes status: {TO_BE_CONFIRMED_LABEL}</p>
            ) : null}
          </div>

          <button type="submit" disabled={busyAction !== null}>
            Save brief edits
          </button>
        </form>
      </section>

      <section aria-label="Deliverables checklist">
        <h3>Deliverables Checklist</h3>
        {brief.checklist.length === 0 ? (
          <p>No checklist items generated.</p>
        ) : (
          <ul>
            {brief.checklist.map((item, idx) => (
              <li key={`${item.label}-${String(idx)}`}>
                <strong>[{item.status.toUpperCase()}]</strong> {item.label}
                {item.quote ? <span> — Quote: &ldquo;{item.quote}&rdquo;</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Ranked client questions">
        <h3>Ranked Client Questions (price and date first)</h3>
        {rankedQuestions.length === 0 ? (
          <p>No open client questions.</p>
        ) : (
          <ol>
            {rankedQuestions.map((q, idx) => {
              const checked = selectedQuestionIndices.includes(idx);
              const checkboxId = `brief-question-${String(idx)}`;
              return (
                <li key={`${q.question}-${String(idx)}`}>
                  <input
                    id={checkboxId}
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      handleToggleQuestion(idx);
                    }}
                  />
                  <label htmlFor={checkboxId}>
                    {q.question}
                    {q.impactsPriceOrDate ? ' [Affects price or date]' : ''}
                  </label>
                </li>
              );
            })}
          </ol>
        )}

        <div>
          <label htmlFor="brief-add-question">Add question</label>
          <input
            id="brief-add-question"
            type="text"
            value={customQuestionText}
            onChange={(e) => {
              setCustomQuestionText(e.target.value);
            }}
          />
          <input
            id="brief-add-question-price-date"
            type="checkbox"
            checked={customQuestionPriceOrDate}
            onChange={(e) => {
              setCustomQuestionPriceOrDate(e.target.checked);
            }}
          />
          <label htmlFor="brief-add-question-price-date">Affects price or date</label>
          <button type="button" onClick={handleAddQuestion}>
            Add question
          </button>
        </div>
      </section>

      <section aria-label="Copy, export, and client link actions">
        <h3>Copy, Export, and Client Link</h3>
        <div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleCopyBriefAndQuestions();
            }}
          >
            Copy brief + questions
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleExport('md');
            }}
          >
            Export Markdown (.md)
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleExport('txt');
            }}
          >
            Export Text (.txt)
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleExport('pdf');
            }}
          >
            Export PDF (.pdf)
          </button>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleExport('docx');
            }}
          >
            Export DOCX (.docx)
          </button>
          <button
            type="button"
            disabled={busyAction !== null || rankedQuestions.length === 0}
            onClick={() => {
              void handleCreateClientLink();
            }}
          >
            Create client link
          </button>
        </div>

        {rankedQuestions.length > MAX_CLIENT_LINK_QUESTIONS ? (
          <p>
            Only the first {String(MAX_CLIENT_LINK_QUESTIONS)} selected questions will be included
            in the client link.
          </p>
        ) : null}

        {clientLink ? (
          <div role="region" aria-label="Generated client link">
            <p role="note">{clientLink.privacyWarning}</p>
            <label htmlFor="brief-generated-client-link">
              Client link ({String(clientLink.questionCount)} questions)
            </label>
            <input id="brief-generated-client-link" type="text" readOnly value={clientLink.url} />
            <button
              type="button"
              onClick={() => {
                void writeTextToClipboard(clientLink.url)
                  .then(() => {
                    setStatusMessage('Client link copied to clipboard.');
                  })
                  .catch((err: unknown) => {
                    setErrorMessage(
                      err instanceof Error ? err.message : 'Failed to copy client link.',
                    );
                  });
              }}
            >
              Copy client link
            </button>
            {onOpenClientLink ? (
              <button
                type="button"
                onClick={() => {
                  onOpenClientLink(clientLink.url);
                }}
              >
                Open client link
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      <section aria-label="Original client request">
        <h3>Original Request Text (Source Reference)</h3>
        <pre>{analysis.originalText}</pre>
      </section>
    </section>
  );
}
