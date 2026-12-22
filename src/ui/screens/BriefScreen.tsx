import { useEffect, useId, useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import type { AnalyzeRequestResult } from '@/services/analysis';
import type { createProject } from '@/services/project';
import { copyTextToClipboard } from '@/services/runtime';
import { createClientLink } from '@/services/share';
import {
  recordDraftEditSignal,
  respondToStyleProposal,
  type StyleUpdateProposal,
} from '@/services/style';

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
  onOpenChat?: () => void;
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

function getReadinessCardVariant(readiness: ComposedBriefView['readiness']) {
  if (readiness === 'ready_to_quote') return 'green' as const;
  if (readiness === 'partly_ready') return 'yellow' as const;
  return 'red' as const;
}

function getReadinessIcon(readiness: ComposedBriefView['readiness']) {
  if (readiness === 'ready_to_quote') return 'success' as const;
  if (readiness === 'partly_ready') return 'warning' as const;
  return 'error' as const;
}

function getReadinessIconColor(readiness: ComposedBriefView['readiness']) {
  if (readiness === 'ready_to_quote') return 'success' as const;
  if (readiness === 'partly_ready') return 'warning' as const;
  return 'error' as const;
}

function getChecklistStatusMeta(status: ComposedBriefView['checklist'][number]['status']) {
  if (status === 'confirmed') {
    return {
      variant: 'green' as const,
      icon: 'success' as const,
      color: 'success' as const,
      text: 'Confirmed',
    };
  }
  if (status === 'unclear') {
    return {
      variant: 'yellow' as const,
      icon: 'warning' as const,
      color: 'warning' as const,
      text: 'Unclear',
    };
  }
  return {
    variant: 'red' as const,
    icon: 'error' as const,
    color: 'error' as const,
    text: 'Missing',
  };
}

function ToBeConfirmedBox({ slotName }: { slotName: string }) {
  return (
    <Card
      variant="transparent"
      padding={2}
      className="border border-dashed border-strong rounded-lg"
      role="note"
      aria-label={`${slotName}: ${TO_BE_CONFIRMED_LABEL}`}
    >
      <HStack gap={2} vAlign="center">
        <Icon icon="info" color="secondary" size="sm" />
        <Text type="supporting" color="secondary">
          {slotName}: {TO_BE_CONFIRMED_LABEL}
        </Text>
      </HStack>
    </Card>
  );
}

function ChecklistStatusIndicator({
  status,
}: {
  status: ComposedBriefView['checklist'][number]['status'];
}) {
  const meta = getChecklistStatusMeta(status);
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

export function BriefScreen({
  store,
  project,
  analysis,
  onExportBrief,
  onCopyText,
  onOpenClientLink,
  onOpenChat,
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
    await copyTextToClipboard(text);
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
      <VStack as="section" gap={4} aria-labelledby={headingId}>
        <Heading level={2} id={headingId}>
          Project Brief — {project.name}
        </Heading>
        <Card variant="muted" padding={4}>
          <VStack gap={3} role="status" hAlign="start">
            <HStack gap={2} vAlign="center">
              <Icon icon="info" color="secondary" size="sm" />
              <Text weight="semibold">No analysed request yet</Text>
            </HStack>
            <Text color="secondary">
              No analysed request yet for {project.name} ({project.client_label}). Analyse a client
              request first to compose a verified brief, checklist, and ranked questions.
            </Text>
            {onOpenChat ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                icon={<Icon icon="upload" size="sm" />}
                label="Go to Chat"
                onClick={onOpenChat}
              />
            ) : null}
          </VStack>
        </Card>
      </VStack>
    );
  }

  const timelineEmpty =
    brief.timeline.trim().length === 0 ||
    brief.timeline.trim().toLowerCase() === TO_BE_CONFIRMED_LABEL.toLowerCase();
  const styleEmpty =
    brief.styleNotes.trim().length === 0 ||
    brief.styleNotes.trim().toLowerCase() === TO_BE_CONFIRMED_LABEL.toLowerCase();

  return (
    <VStack as="section" gap={5} aria-labelledby={headingId}>
      <VStack as="header" gap={2}>
        <Heading level={2} id={headingId}>
          Project Brief — {brief.projectTitle}
        </Heading>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Text color="secondary">
            Client:{' '}
            <Text weight="semibold" color="primary">
              {brief.clientLabel}
            </Text>
          </Text>
          <Card variant={getReadinessCardVariant(brief.readiness)} padding={1}>
            <HStack gap={1} vAlign="center">
              <Icon
                icon={getReadinessIcon(brief.readiness)}
                color={getReadinessIconColor(brief.readiness)}
                size="sm"
              />
              <Text type="label" weight="semibold">
                {getReadinessText(brief.readiness)}
              </Text>
            </HStack>
          </Card>
        </HStack>
        {analysis.aiNotice ? (
          <Banner status="info" role="status" title={analysis.aiNotice} collapsible={false} />
        ) : null}
      </VStack>

      {statusMessage ? (
        <Banner status="success" role="status" title={statusMessage} collapsible={false} />
      ) : null}
      {errorMessage ? (
        <Banner status="error" role="alert" title={errorMessage} collapsible={false} />
      ) : null}

      {styleProposal ? (
        <VStack as="aside" role="status" aria-label="Style profile suggestion">
          <Banner
            status="info"
            title="Style profile suggestion"
            description={styleProposal.reason}
            collapsible={false}
          >
            <HStack gap={2} wrap="wrap">
              <Button
                label="Accept style suggestion"
                variant="primary"
                isDisabled={busyAction !== null}
                onClick={() => {
                  void handleRespondStyleProposal(true);
                }}
              />
              <Button
                label="Dismiss suggestion"
                variant="secondary"
                isDisabled={busyAction !== null}
                onClick={() => {
                  void handleRespondStyleProposal(false);
                }}
              />
            </HStack>
          </Banner>
        </VStack>
      ) : null}

      <Card padding={4} aria-label="Quote readiness summary">
        <VStack gap={3}>
          <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
            <HStack gap={2} vAlign="center">
              <Heading level={3}>Quote Readiness</Heading>
              <Badge
                label={String(pendingChecklist.length)}
                variant={pendingChecklist.length > 0 ? 'warning' : 'success'}
              />
            </HStack>
            <Card variant={getReadinessCardVariant(brief.readiness)} padding={1.5}>
              <HStack gap={1} vAlign="center">
                <Icon
                  icon={getReadinessIcon(brief.readiness)}
                  color={getReadinessIconColor(brief.readiness)}
                  size="sm"
                />
                <Text type="label" weight="semibold">
                  {getReadinessText(brief.readiness)}
                </Text>
              </HStack>
            </Card>
          </HStack>

          {pendingChecklist.length > 0 ? (
            <VStack gap={2}>
              <Text type="supporting" color="secondary">
                Missing or unclear items before quoting:
              </Text>
              <List hasDividers edge="flush" density="compact">
                {pendingChecklist.map((item, idx) => (
                  <ListItem
                    key={`${item.label}-${String(idx)}`}
                    label={item.label}
                    startContent={<ChecklistStatusIndicator status={item.status} />}
                  />
                ))}
              </List>
            </VStack>
          ) : (
            <HStack gap={2} vAlign="center">
              <Icon icon="success" color="success" size="sm" />
              <Text>All checklist items are confirmed.</Text>
            </HStack>
          )}
        </VStack>
      </Card>

      <Card padding={4} aria-label="Editable brief">
        <VStack gap={4}>
          <VStack gap={1}>
            <Heading level={3}>Editable Brief</Heading>
            <Text type="supporting" color="secondary">
              Confirmed items only. Unconfirmed slots show &ldquo;{TO_BE_CONFIRMED_LABEL}&rdquo;.
            </Text>
          </VStack>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleSaveEdits();
            }}
          >
            <VStack gap={4}>
              <TextInput
                label="Project title"
                value={brief.projectTitle}
                width="100%"
                onChange={(val) => {
                  setBrief({ ...brief, projectTitle: val });
                }}
              />

              <TextInput
                label="Client label"
                value={brief.clientLabel}
                width="100%"
                onChange={(val) => {
                  setBrief({ ...brief, clientLabel: val });
                }}
              />

              <VStack gap={2}>
                <TextArea
                  label="Confirmed scope (one item per line)"
                  rows={4}
                  width="100%"
                  value={scopeRaw}
                  placeholder={TO_BE_CONFIRMED_LABEL}
                  onChange={(nextRaw) => {
                    setScopeRaw(nextRaw);
                    setBrief({ ...brief, scopeConfirmed: parseEditableLines(nextRaw) });
                  }}
                />
                {brief.scopeConfirmed.length === 0 ? (
                  <ToBeConfirmedBox slotName="Scope status" />
                ) : null}
              </VStack>

              <VStack gap={2}>
                <TextArea
                  label="Confirmed payment (one item per line)"
                  rows={3}
                  width="100%"
                  value={paymentRaw}
                  placeholder={TO_BE_CONFIRMED_LABEL}
                  onChange={(nextRaw) => {
                    setPaymentRaw(nextRaw);
                    setBrief({ ...brief, paymentConfirmed: parseEditableLines(nextRaw) });
                  }}
                />
                {brief.paymentConfirmed.length === 0 ? (
                  <ToBeConfirmedBox slotName="Payment status" />
                ) : null}
              </VStack>

              <VStack gap={2}>
                <TextInput
                  label="Timeline"
                  width="100%"
                  value={brief.timeline}
                  placeholder={TO_BE_CONFIRMED_LABEL}
                  onChange={(val) => {
                    setBrief({ ...brief, timeline: val });
                  }}
                />
                {timelineEmpty ? <ToBeConfirmedBox slotName="Timeline status" /> : null}
              </VStack>

              <VStack gap={2}>
                <TextArea
                  label="Client responsibilities (one item per line)"
                  rows={3}
                  width="100%"
                  value={responsibilitiesRaw}
                  placeholder={TO_BE_CONFIRMED_LABEL}
                  onChange={(nextRaw) => {
                    setResponsibilitiesRaw(nextRaw);
                    setBrief({ ...brief, clientResponsibilities: parseEditableLines(nextRaw) });
                  }}
                />
                {brief.clientResponsibilities.length === 0 ? (
                  <ToBeConfirmedBox slotName="Client responsibilities status" />
                ) : null}
              </VStack>

              <VStack gap={2}>
                <TextInput
                  label="Style notes"
                  width="100%"
                  value={brief.styleNotes}
                  placeholder={TO_BE_CONFIRMED_LABEL}
                  onChange={(val) => {
                    setBrief({ ...brief, styleNotes: val });
                  }}
                />
                {styleEmpty ? <ToBeConfirmedBox slotName="Style notes status" /> : null}
              </VStack>

              <VStack gap={2}>
                <TextArea
                  label="Other notes: revisions, hosting, domain, sign-off (one item per line)"
                  rows={3}
                  width="100%"
                  value={otherNotesRaw}
                  placeholder={TO_BE_CONFIRMED_LABEL}
                  onChange={(nextRaw) => {
                    setOtherNotesRaw(nextRaw);
                    setBrief({ ...brief, otherNotes: parseEditableLines(nextRaw) });
                  }}
                />
                {brief.otherNotes.length === 0 ? (
                  <ToBeConfirmedBox slotName="Other notes status" />
                ) : null}
              </VStack>

              <HStack gap={2}>
                <Button
                  type="submit"
                  variant="primary"
                  label="Save brief edits"
                  isDisabled={busyAction !== null}
                  isLoading={busyAction === 'save'}
                />
              </HStack>
            </VStack>
          </form>
        </VStack>
      </Card>

      <Card padding={4} aria-label="Deliverables checklist">
        <VStack gap={3}>
          <HStack gap={2} vAlign="center">
            <Heading level={3}>Deliverables Checklist</Heading>
            <Badge label={String(brief.checklist.length)} variant="neutral" />
          </HStack>
          {brief.checklist.length === 0 ? (
            <Text color="secondary">No checklist items generated.</Text>
          ) : (
            <List hasDividers edge="flush">
              {brief.checklist.map((item, idx) => (
                <ListItem
                  key={`${item.label}-${String(idx)}`}
                  align="start"
                  startContent={<ChecklistStatusIndicator status={item.status} />}
                  label={<Text weight="medium">{item.label}</Text>}
                  description={
                    item.quote ? (
                      <Text type="supporting" color="secondary">
                        Quote: &ldquo;{item.quote}&rdquo;
                      </Text>
                    ) : undefined
                  }
                />
              ))}
            </List>
          )}
        </VStack>
      </Card>

      <Card padding={4} aria-label="Ranked client questions">
        <VStack gap={3}>
          <HStack gap={2} vAlign="center">
            <Heading level={3}>Ranked Client Questions</Heading>
            <Badge label={String(rankedQuestions.length)} variant="neutral" />
          </HStack>
          <Text type="supporting" color="secondary">
            Questions affecting price or date are placed first.
          </Text>

          {rankedQuestions.length === 0 ? (
            <Text color="secondary">No open client questions.</Text>
          ) : (
            <List hasDividers listStyle="decimal" edge="flush">
              {rankedQuestions.map((q, idx) => {
                const checked = selectedQuestionIndices.includes(idx);
                return (
                  <ListItem
                    key={`${q.question}-${String(idx)}`}
                    label={
                      <CheckboxInput
                        label={q.question}
                        description={q.impactsPriceOrDate ? 'Affects price or date' : undefined}
                        value={checked}
                        onChange={() => {
                          handleToggleQuestion(idx);
                        }}
                      />
                    }
                  />
                );
              })}
            </List>
          )}

          <Divider />

          <VStack gap={3}>
            <TextInput
              label="Add question"
              value={customQuestionText}
              width="100%"
              placeholder="Ask the client to clarify a missing detail..."
              onChange={setCustomQuestionText}
              onEnter={handleAddQuestion}
            />
            <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
              <CheckboxInput
                label="Affects price or date"
                value={customQuestionPriceOrDate}
                onChange={setCustomQuestionPriceOrDate}
              />
              <Button
                label="Add question"
                variant="secondary"
                isDisabled={customQuestionText.trim().length === 0}
                onClick={handleAddQuestion}
              />
            </HStack>
          </VStack>
        </VStack>
      </Card>

      <Card padding={4} aria-label="Copy, export, and client link actions">
        <VStack gap={3}>
          <Heading level={3}>Copy, Export, and Client Link</Heading>
          <HStack gap={2} wrap="wrap">
            <Button
              label="Copy brief"
              variant="primary"
              icon={<Icon icon="copy" size="sm" />}
              isDisabled={busyAction !== null}
              isLoading={busyAction === 'copy'}
              onClick={() => {
                void handleCopyBriefAndQuestions();
              }}
            />
            <Button
              label="Export Markdown (.md)"
              variant="secondary"
              isDisabled={busyAction !== null}
              isLoading={busyAction === 'export_md'}
              onClick={() => {
                void handleExport('md');
              }}
            />
            <Button
              label="Export Text (.txt)"
              variant="secondary"
              isDisabled={busyAction !== null}
              isLoading={busyAction === 'export_txt'}
              onClick={() => {
                void handleExport('txt');
              }}
            />
            <Button
              label="Export PDF (.pdf)"
              variant="secondary"
              isDisabled={busyAction !== null}
              isLoading={busyAction === 'export_pdf'}
              onClick={() => {
                void handleExport('pdf');
              }}
            />
            <Button
              label="Export DOCX (.docx)"
              variant="secondary"
              isDisabled={busyAction !== null}
              isLoading={busyAction === 'export_docx'}
              onClick={() => {
                void handleExport('docx');
              }}
            />
            <Button
              label="Create client link"
              variant="secondary"
              icon={<Icon icon="externalLink" size="sm" />}
              isDisabled={busyAction !== null || rankedQuestions.length === 0}
              isLoading={busyAction === 'client_link'}
              onClick={() => {
                void handleCreateClientLink();
              }}
            />
          </HStack>

          {rankedQuestions.length > MAX_CLIENT_LINK_QUESTIONS ? (
            <Banner
              status="warning"
              title={`Only the first ${String(MAX_CLIENT_LINK_QUESTIONS)} selected questions will be included in the client link.`}
              collapsible={false}
            />
          ) : null}

          {clientLink ? (
            <Card variant="muted" padding={3} role="region" aria-label="Generated client link">
              <VStack gap={3}>
                <Banner
                  status="warning"
                  title="Privacy notice"
                  description={clientLink.privacyWarning}
                  collapsible={false}
                />
                <TextInput
                  label={`Client link (${String(clientLink.questionCount)} questions)`}
                  value={clientLink.url}
                  width="100%"
                  isReadOnly
                />
                <HStack gap={2} wrap="wrap">
                  <Button
                    label="Copy client link"
                    variant="secondary"
                    icon={<Icon icon="copy" size="sm" />}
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
                  />
                  {onOpenClientLink ? (
                    <Button
                      label="Open client link"
                      variant="primary"
                      icon={<Icon icon="externalLink" size="sm" />}
                      onClick={() => {
                        onOpenClientLink(clientLink.url);
                      }}
                    />
                  ) : null}
                </HStack>
              </VStack>
            </Card>
          ) : null}
        </VStack>
      </Card>

      <Card padding={4} aria-label="Original client request">
        <VStack gap={3}>
          <Heading level={3}>Original Request Text (Source Reference)</Heading>
          <CodeBlock
            code={analysis.originalText}
            language="plaintext"
            isWrapped
            width="100%"
            hasCopyButton
            maxHeight={320}
          />
        </VStack>
      </Card>
    </VStack>
  );
}
