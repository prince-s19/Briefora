import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { getBriefStatus } from '@/core';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Copy,
  Download,
  Edit3,
  FileCode2,
  FileDown,
  FileText,
  FileType,
  HelpCircle,
  Info,
  LayoutGrid,
  Link2,
  MessageSquare,
  Plus,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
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
import type { AnalyzeRequestResult } from '@/services/analysis';
import type { createProject } from '@/services/project';
import {
  DEFAULT_EXPORT_DOCUMENT_OPTIONS,
  buildWhatsAppBriefTemplate,
  copyTextToClipboard,
  detectIndicScripts,
  readCoBrandingConfig,
  resolveEffectiveBilingualLang,
  runExportPreFlightPiiCheck,
  type BilingualSecondLanguage,
  type ExportAudienceMode,
  type ExportConfidenceEntry,
  type ExportDocumentOptions,
  type ExportDroppedClaim,
  type ProvenanceEntry,
} from '@/services/runtime';
import { createClientLink } from '@/services/share';
import {
  recordDraftEditSignal,
  respondToStyleProposal,
  type StyleUpdateProposal,
} from '@/services/style';
import {
  ActionFeedbackPopup,
  type ActionFeedbackKind,
  type ActionFeedbackState,
} from '@/ui/components/ActionFeedbackPopup';
import { AnalysisInsightsCard } from '@/ui/components/AnalysisInsightsCard';
import {
  BentoActionTile,
  BentoPageHeader,
  BentoSectionCard,
  BentoStatTile,
  BentoTabs,
  pluralize,
  ScopeHealthBar,
  type BentoTabItem,
  type BentoTone,
} from '@/ui/components/BentoKit';
import { ClientSharePanel, type ClientShareLinkInfo } from '@/ui/components/ClientSharePanel';
import { ESignatureControls, type ESignatureValue } from '@/ui/components/ESignatureControls';

type BrieforaStore = Parameters<typeof createProject>[0];
type DecryptedProject = Awaited<ReturnType<typeof createProject>>;
export type ComposedBriefView = AnalyzeRequestResult['brief'];
export type BriefExportFormat = 'md' | 'txt' | 'pdf' | 'docx';
type BriefTabId = 'overview' | 'edit' | 'questions' | 'exports';

export const TO_BE_CONFIRMED_LABEL = 'To be confirmed';
export const MAX_CLIENT_LINK_QUESTIONS = 20;

const AUDIENCE_MODE_OPTIONS: Array<{ value: ExportAudienceMode; label: string }> = [
  { value: 'client_safe', label: 'Client-Safe (hides internal scores & rates)' },
  { value: 'internal_audit', label: 'Internal Audit (includes drops & scores)' },
];

const BILINGUAL_OPTIONS: Array<{ value: BilingualSecondLanguage; label: string }> = [
  { value: 'none', label: 'None (English only)' },
  { value: 'ta', label: 'Tamil (English + தமிழ்)' },
  { value: 'hi', label: 'Hindi (English + हिन्दी)' },
];

const WHATSAPP_LANG_OPTIONS: Array<{ value: 'en' | 'ta' | 'hi'; label: string }> = [
  { value: 'en', label: 'EN' },
  { value: 'ta', label: 'TA' },
  { value: 'hi', label: 'HI' },
];

export interface BriefScreenProps {
  store: BrieforaStore;
  project: DecryptedProject;
  analysis: AnalyzeRequestResult | null;
  onExportBrief?: (
    format: BriefExportFormat,
    brief: ComposedBriefView,
    options?: Partial<ExportDocumentOptions>,
  ) => Promise<void>;
  onCopyText?: (text: string) => Promise<void>;
  onOpenClientLink?: (url: string) => void;
  onOpenChat?: () => void;
  onAnalyzeReplyWithAi?: (formattedPrompt: string) => void;
}

/**
 * Pure helper: initializes editable brief state from Confirmed claims only,
 * preserving "To be confirmed" for missing/unclear slots (BP §9.1, §20.2).
 */
export function createInitialBriefState(
  brief: ComposedBriefView,
  claims?: readonly AnalyzeRequestResult['claims'][number][],
): ComposedBriefView {
  const status = claims ? getBriefStatus(claims) : null;
  const derivedScope =
    brief.scopeConfirmed.length > 0
      ? [...brief.scopeConfirmed]
      : status
        ? status.fields
            .filter(
              (f) =>
                (f.id === 'pages' || f.id === 'features') &&
                f.status === 'Confirmed' &&
                Boolean(f.value),
            )
            .map((f) => `${f.value ?? f.label}${f.quote ? ` ("${f.quote}")` : ''}`)
        : [];
  const derivedPayment =
    brief.paymentConfirmed.length > 0
      ? [...brief.paymentConfirmed]
      : status
        ? status.fields
            .filter(
              (f) =>
                (f.id === 'budget_amount' ||
                  f.id === 'budget_currency' ||
                  f.id === 'payment_advance' ||
                  f.id === 'payment_balance') &&
                f.status === 'Confirmed' &&
                Boolean(f.value),
            )
            .map((f) => `${f.value ?? f.label}${f.quote ? ` ("${f.quote}")` : ''}`)
        : [];

  return {
    projectTitle: brief.projectTitle,
    clientLabel: brief.clientLabel,
    scopeConfirmed: derivedScope,
    paymentConfirmed: derivedPayment,
    timeline: brief.timeline.trim().length > 0 ? brief.timeline : TO_BE_CONFIRMED_LABEL,
    clientResponsibilities: [...brief.clientResponsibilities],
    styleNotes: brief.styleNotes.trim().length > 0 ? brief.styleNotes : TO_BE_CONFIRMED_LABEL,
    otherNotes: [...brief.otherNotes],
    checklist: brief.checklist.map((item) => ({ ...item })),
    questions: brief.questions.map((q) => ({ ...q })),
    readiness: status ? status.readiness : brief.readiness,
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

const DOUBT_STOPWORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'what',
  'when',
  'where',
  'which',
  'who',
  'how',
  'are',
  'you',
  'your',
  'will',
  'want',
  'need',
  'does',
  'have',
  'from',
  'into',
  'about',
  'exact',
  'please',
  'confirm',
  'clarify',
  'client',
]);

function tokenizeForMatch(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !DOUBT_STOPWORDS.has(token));
}

function enrichQuestionsWithDoubts(
  questions: Array<{ id: string; text: string }>,
  claims: AnalyzeRequestResult['claims'],
): Array<{
  id: string;
  text: string;
  slot?: string;
  doubtPhrase?: string;
  doubtReason?: string;
}> {
  const openClaims = claims.filter((claim) => claim.label !== 'Confirmed');
  return questions.map((question) => {
    const qTokens = new Set(tokenizeForMatch(question.text));
    let bestClaim: AnalyzeRequestResult['claims'][number] | undefined;
    let bestScore = 0;

    for (const claim of openClaims) {
      const cTokens = tokenizeForMatch(`${claim.slot ?? ''} ${claim.point} ${claim.quote}`);
      let score = 0;
      for (const token of cTokens) {
        if (qTokens.has(token)) {
          score += 1;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestClaim = claim;
      }
    }

    if (!bestClaim || bestScore === 0) {
      return question;
    }

    const doubtPhrase = bestClaim.quote.trim();
    const doubtReason = bestClaim.reason.trim();
    return {
      ...question,
      ...(bestClaim.slot !== undefined ? { slot: bestClaim.slot } : {}),
      ...(doubtPhrase.length > 0 ? { doubtPhrase: doubtPhrase.slice(0, 300) } : {}),
      ...(doubtReason.length > 0 ? { doubtReason: doubtReason.slice(0, 300) } : {}),
    };
  });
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

function getReadinessTone(readiness: ComposedBriefView['readiness']): BentoTone {
  if (readiness === 'ready_to_quote') return 'green';
  if (readiness === 'partly_ready') return 'amber';
  return 'red';
}

function getReadinessBadgeVariant(readiness: ComposedBriefView['readiness']) {
  if (readiness === 'ready_to_quote') return 'success' as const;
  if (readiness === 'partly_ready') return 'warning' as const;
  return 'error' as const;
}

function getReadinessIcon(readiness: ComposedBriefView['readiness']) {
  if (readiness === 'ready_to_quote') return <CheckCircle2 size={15} aria-hidden="true" />;
  if (readiness === 'partly_ready') return <AlertTriangle size={15} aria-hidden="true" />;
  return <AlertCircle size={15} aria-hidden="true" />;
}

function getChecklistStatusMeta(status: ComposedBriefView['checklist'][number]['status']) {
  if (status === 'confirmed') {
    return {
      badgeVariant: 'success' as const,
      icon: <CheckCircle2 size={14} aria-hidden="true" />,
      text: 'Confirmed',
    };
  }
  if (status === 'unclear') {
    return {
      badgeVariant: 'warning' as const,
      icon: <AlertTriangle size={14} aria-hidden="true" />,
      text: 'Unclear',
    };
  }
  return {
    badgeVariant: 'error' as const,
    icon: <AlertCircle size={14} aria-hidden="true" />,
    text: 'Missing',
  };
}

function ToBeConfirmedBox({ slotName }: { slotName: string }) {
  return (
    <Card
      variant="transparent"
      padding={2}
      className="w-full min-w-0 max-w-full box-border rounded-lg border border-dashed border-strong"
      role="note"
      aria-label={`${slotName}: ${TO_BE_CONFIRMED_LABEL}`}
    >
      <div className="flex w-full min-w-0 items-start gap-2">
        <Info size={15} aria-hidden="true" className="mt-0.5 shrink-0 opacity-70" />
        <div className="min-w-0 flex-1 break-words">
          <Text type="supporting" color="secondary">
            {slotName}: {TO_BE_CONFIRMED_LABEL}
          </Text>
        </div>
      </div>
    </Card>
  );
}

function ChecklistStatusChip({
  status,
}: {
  status: ComposedBriefView['checklist'][number]['status'];
}) {
  const meta = getChecklistStatusMeta(status);
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      <Badge label={meta.text} variant={meta.badgeVariant} icon={meta.icon} />
    </span>
  );
}

export function BriefScreen({
  store,
  project,
  analysis,
  onExportBrief,
  onCopyText,
  onOpenChat,
  onAnalyzeReplyWithAi,
}: BriefScreenProps) {
  const headingId = useId();
  const reduceMotion = useReducedMotion();
  const [activeTab, setActiveTab] = useState<BriefTabId>('overview');
  const [brief, setBrief] = useState<ComposedBriefView | null>(() =>
    analysis ? createInitialBriefState(analysis.brief, analysis.claims) : null,
  );
  const [scopeRaw, setScopeRaw] = useState<string>(() =>
    analysis
      ? createInitialBriefState(analysis.brief, analysis.claims).scopeConfirmed.join('\n')
      : '',
  );
  const [paymentRaw, setPaymentRaw] = useState<string>(() =>
    analysis
      ? createInitialBriefState(analysis.brief, analysis.claims).paymentConfirmed.join('\n')
      : '',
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
  const [clientLink, setClientLink] = useState<ClientShareLinkInfo | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackPopup, setFeedbackPopup] = useState<ActionFeedbackState | null>(null);

  function showActionFeedback(kind: ActionFeedbackKind, title: string, subtitle?: string): void {
    setFeedbackPopup({
      id: Date.now() + Math.random(),
      kind,
      title,
      ...(subtitle !== undefined ? { subtitle } : {}),
    });
  }

  const dismissFeedback = useCallback(() => {
    setFeedbackPopup(null);
  }, []);

  // Export options (#1–#12)
  const [audienceMode, setAudienceMode] = useState<ExportAudienceMode>(
    DEFAULT_EXPORT_DOCUMENT_OPTIONS.audienceMode,
  );
  const [proposalMode, setProposalMode] = useState<boolean>(
    DEFAULT_EXPORT_DOCUMENT_OPTIONS.proposalMode,
  );
  const [bilingualLang, setBilingualLang] = useState<BilingualSecondLanguage>(
    DEFAULT_EXPORT_DOCUMENT_OPTIONS.bilingualLang,
  );
  const [includeProvenance, setIncludeProvenance] = useState<boolean>(
    DEFAULT_EXPORT_DOCUMENT_OPTIONS.includeProvenance,
  );
  const [includeSignOff, setIncludeSignOff] = useState<boolean>(
    DEFAULT_EXPORT_DOCUMENT_OPTIONS.includeSignOff,
  );
  const [includeRisksBox, setIncludeRisksBox] = useState<boolean>(
    DEFAULT_EXPORT_DOCUMENT_OPTIONS.includeRisksBox,
  );
  const [includeQr, setIncludeQr] = useState<boolean>(DEFAULT_EXPORT_DOCUMENT_OPTIONS.includeQr);
  const [preFlightMaskPii, setPreFlightMaskPii] = useState<boolean>(false);
  const [hasUserToggledMask, setHasUserToggledMask] = useState<boolean>(false);
  const [whatsAppLang, setWhatsAppLang] = useState<'en' | 'ta' | 'hi'>('en');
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
      setActiveTab('overview');
      return;
    }

    const initial = createInitialBriefState(analysis.brief, analysis.claims);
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
    setHasUserToggledMask(false);
    setPreFlightMaskPii(false);
    setActiveTab('overview');
  }, [project.id, analysis]);

  const rankedQuestions = useMemo(
    () => (brief ? getRankedQuestions(brief.questions) : []),
    [brief],
  );

  const pendingChecklist = useMemo(
    () => (brief ? getPendingChecklistItems(brief.checklist) : []),
    [brief],
  );

  const checklistCounts = useMemo(() => {
    if (!brief) {
      return { confirmed: 0, unclear: 0, missing: 0 };
    }
    let confirmed = 0;
    let unclear = 0;
    let missing = 0;
    for (const item of brief.checklist) {
      if (item.status === 'confirmed') confirmed += 1;
      else if (item.status === 'unclear') unclear += 1;
      else missing += 1;
    }
    return { confirmed, unclear, missing };
  }, [brief]);

  const briefScripts = useMemo(() => {
    if (!brief) {
      return { hasTamil: false, hasHindi: false };
    }
    const texts: Array<string | undefined> = [
      brief.projectTitle,
      brief.clientLabel,
      ...brief.scopeConfirmed,
      ...brief.paymentConfirmed,
      brief.timeline,
      ...brief.clientResponsibilities,
      brief.styleNotes,
      ...brief.otherNotes,
      ...brief.checklist.flatMap((item) => [item.label, item.quote]),
      ...rankedQuestions.map((q) => q.question),
      ...(analysis ? analysis.claims.flatMap((c) => [c.point, c.quote]) : []),
    ];
    return detectIndicScripts(texts);
  }, [brief, rankedQuestions, analysis]);

  const availableBilingualOptions = useMemo(
    () =>
      BILINGUAL_OPTIONS.filter((opt) => {
        if (opt.value === 'none') return true;
        if (opt.value === 'ta') return briefScripts.hasTamil;
        return briefScripts.hasHindi;
      }),
    [briefScripts.hasTamil, briefScripts.hasHindi],
  );

  const availableWhatsAppOptions = useMemo(
    () =>
      WHATSAPP_LANG_OPTIONS.filter((opt) => {
        if (opt.value === 'en') return true;
        if (opt.value === 'ta') return briefScripts.hasTamil;
        return briefScripts.hasHindi;
      }),
    [briefScripts.hasTamil, briefScripts.hasHindi],
  );

  useEffect(() => {
    if (
      (bilingualLang === 'ta' && !briefScripts.hasTamil) ||
      (bilingualLang === 'hi' && !briefScripts.hasHindi)
    ) {
      setBilingualLang('none');
    }
    if (
      (whatsAppLang === 'ta' && !briefScripts.hasTamil) ||
      (whatsAppLang === 'hi' && !briefScripts.hasHindi)
    ) {
      setWhatsAppLang('en');
    }
  }, [bilingualLang, whatsAppLang, briefScripts.hasTamil, briefScripts.hasHindi]);

  // Pre-flight PII scan across brief export fields (#11)
  const piiCheck = useMemo(() => {
    if (!brief) {
      return { hasPii: false, totalMatches: 0, counts: {}, maskedTexts: [] as string[] };
    }
    const textsToScan: string[] = [
      brief.projectTitle,
      brief.clientLabel,
      ...brief.scopeConfirmed,
      ...brief.paymentConfirmed,
      brief.timeline,
      ...brief.clientResponsibilities,
      brief.styleNotes,
      ...brief.otherNotes,
      ...brief.checklist.flatMap((item) => (item.quote ? [item.label, item.quote] : [item.label])),
      ...rankedQuestions.map((q) => q.question),
    ];
    return runExportPreFlightPiiCheck(textsToScan);
  }, [brief, rankedQuestions]);

  useEffect(() => {
    if (!hasUserToggledMask && audienceMode === 'client_safe' && piiCheck.hasPii) {
      setPreFlightMaskPii(true);
    }
  }, [hasUserToggledMask, audienceMode, piiCheck.hasPii]);

  const piiSummaryText = useMemo(() => {
    const parts: string[] = [];
    for (const [kind, count] of Object.entries(piiCheck.counts)) {
      if (count > 0) {
        if (kind === 'email') parts.push(pluralize(count, 'email'));
        else if (kind === 'phone') parts.push(pluralize(count, 'phone'));
        else if (kind === 'bank_account') parts.push(pluralize(count, 'bank account'));
        else if (kind === 'id') parts.push(pluralize(count, 'ID', 'IDs'));
        else parts.push(pluralize(count, kind.replace('_', ' ')));
      }
    }
    return parts.join(', ');
  }, [piiCheck.counts]);

  function buildExportOptions(): Partial<ExportDocumentOptions> {
    const provenanceEntries: ProvenanceEntry[] = analysis
      ? analysis.claims
          .filter((claim) => claim.label === 'Confirmed' && claim.quote.trim().length > 0)
          .map((claim) => ({
            point: claim.point,
            quote: claim.quote,
            spanStart: claim.span_start >= 0 ? claim.span_start : null,
            spanEnd: claim.span_end > claim.span_start ? claim.span_end : null,
          }))
      : [];

    const droppedClaims: ExportDroppedClaim[] = analysis
      ? analysis.dropLog.map((entry) => ({
          point: entry.point,
          originalLabel: entry.originalLabel,
          reason: entry.reason,
          quote: entry.quote,
        }))
      : [];

    const confidenceEntries: ExportConfidenceEntry[] = analysis
      ? analysis.claims
          .filter((claim) => claim.confidence !== null)
          .map((claim) => ({
            point: claim.point,
            score: claim.confidence as number,
            note: 'Review before relying on automated score',
          }))
      : [];

    const trimmedFreelancer = eSignature.freelancerName.trim();
    const trimmedClient = eSignature.clientOrCompanyName.trim();
    const trimmedTypedSig = eSignature.typedSignature.trim();

    const effectiveBilingualLang = resolveEffectiveBilingualLang(bilingualLang, [
      brief?.projectTitle,
      brief?.clientLabel,
      ...(brief?.scopeConfirmed ?? []),
      ...(brief?.paymentConfirmed ?? []),
      brief?.timeline,
      ...(brief?.clientResponsibilities ?? []),
      brief?.styleNotes,
      ...(brief?.otherNotes ?? []),
      ...(brief?.checklist.flatMap((item) => [item.label, item.quote]) ?? []),
      ...rankedQuestions.map((q) => q.question),
      ...provenanceEntries.flatMap((p) => [p.point, p.quote]),
    ]);

    return {
      audienceMode,
      proposalMode,
      freelancerTerms: {
        currency: project.currency,
        hourlyRate: project.hourly_rate,
        includedRevisions: project.revision_rounds,
        extraRoundFee: project.extra_round_fee,
        source: 'default',
      },
      bilingualLang: effectiveBilingualLang,
      includeProvenance,
      includeSignOff,
      includeRisksBox,
      includeQr,
      preFlightMaskPii,
      currency: project.currency,
      revisionLimit: pluralize(project.revision_rounds, 'included round'),
      coBranding: readCoBrandingConfig(),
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
      ...(analysis ? { snapshotVersion: analysis.snapshot.version } : {}),
      ...(clientLink?.url ? { clientLinkUrl: clientLink.url } : {}),
      ...(provenanceEntries.length > 0 ? { provenanceEntries } : {}),
      ...(droppedClaims.length > 0 ? { droppedClaims } : {}),
      ...(confidenceEntries.length > 0 ? { confidenceEntries } : {}),
    };
  }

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

  async function writeTextToClipboard(text: string): Promise<void> {
    if (onCopyText) {
      await onCopyText(text);
      return;
    }
    await copyTextToClipboard(text);
  }

  async function handleCopyForWhatsApp(): Promise<void> {
    if (!brief) return;
    setBusyAction('copy_whatsapp');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await recordPendingEditsIfChanged(brief);
      const mask = (text: string): string =>
        preFlightMaskPii ? (runExportPreFlightPiiCheck([text]).maskedTexts[0] ?? text) : text;
      const waText = buildWhatsAppBriefTemplate(
        {
          projectTitle: mask(brief.projectTitle),
          clientLabel: mask(brief.clientLabel),
          scopeConfirmed: brief.scopeConfirmed.map(mask),
          paymentConfirmed: brief.paymentConfirmed.map(mask),
          timeline: mask(brief.timeline),
          questions: rankedQuestions.map((q) => ({
            question: mask(q.question),
            impactsPriceOrDate: q.impactsPriceOrDate,
          })),
          readiness: brief.readiness,
        },
        whatsAppLang,
        clientLink?.url,
      );
      await writeTextToClipboard(waText);
      const maskedNote = preFlightMaskPii ? ' (private info masked)' : '';
      setStatusMessage(`Copied WhatsApp brief (${whatsAppLang.toUpperCase()})${maskedNote}.`);
      showActionFeedback(
        'copy',
        'Copied to Clipboard!',
        `WhatsApp message (${whatsAppLang.toUpperCase()})${maskedNote} is ready to paste.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy WhatsApp brief.');
    } finally {
      setBusyAction(null);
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
      showActionFeedback(
        'copy',
        'Copied to Clipboard!',
        'Brief and selected questions are ready to paste.',
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to copy brief.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleExport(
    format: BriefExportFormat,
    proposalModeOverride?: boolean,
  ): Promise<void> {
    if (!brief) return;
    const busyKey = proposalModeOverride === true ? 'export_proposal_pdf' : `export_${format}`;
    setBusyAction(busyKey);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await recordPendingEditsIfChanged(brief);
      const baseOptions = buildExportOptions();
      const exportOptions: Partial<ExportDocumentOptions> =
        proposalModeOverride !== undefined
          ? { ...baseOptions, proposalMode: proposalModeOverride }
          : baseOptions;

      if (onExportBrief) {
        await onExportBrief(format, brief, exportOptions);
        const label = proposalModeOverride === true ? 'Proposal PDF' : format.toUpperCase();
        setStatusMessage(`Exported brief as ${label}.`);
        showActionFeedback(
          'download',
          `${label} Downloaded!`,
          'Your file has been saved to your device.',
        );
        return;
      }
      if (format === 'md') {
        const md = formatBriefMarkdown(brief);
        triggerTextDownload(`${brief.projectTitle || 'brief'}.md`, md, 'text/markdown');
        setStatusMessage('Downloaded brief Markdown (.md).');
        showActionFeedback(
          'download',
          'Markdown Downloaded!',
          'Your .md brief file has been saved to your device.',
        );
        return;
      }
      if (format === 'txt') {
        const txt = formatBriefAndQuestionsText(brief, selectedQuestionIndices);
        triggerTextDownload(`${brief.projectTitle || 'brief'}.txt`, txt, 'text/plain');
        setStatusMessage('Downloaded brief text (.txt).');
        showActionFeedback(
          'download',
          'Text File Downloaded!',
          'Your .txt brief file has been saved to your device.',
        );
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
    if (!brief || !analysis) return;
    setBusyAction('client_link');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await recordPendingEditsIfChanged(brief);
      const baseQuestions = prepareClientLinkQuestions(rankedQuestions, selectedQuestionIndices);
      if (baseQuestions.length === 0) {
        setErrorMessage('Select or add at least one question before creating a client link.');
        return;
      }
      const questionsForLink = enrichQuestionsWithDoubts(baseQuestions, analysis.claims);
      const coBranding = readCoBrandingConfig();
      const effectiveClientName =
        eSignature.clientOrCompanyName.trim() || brief.clientLabel || project.client_label;
      const effectiveFreelancerName = eSignature.freelancerName.trim();
      const effectiveCompanyName = coBranding.studioName.trim();
      const trimmedTimeline = brief.timeline.trim();
      const hasTimeline =
        trimmedTimeline.length > 0 &&
        trimmedTimeline.toLowerCase() !== TO_BE_CONFIRMED_LABEL.toLowerCase();
      const paymentNotes = brief.paymentConfirmed.join(' · ').trim();
      const summary = `${getReadinessText(brief.readiness)} — ${pluralize(brief.scopeConfirmed.length, 'confirmed scope item')}, ${pluralize(questionsForLink.length, 'question')} to confirm.`;

      const created = await createClientLink(store, {
        projectId: project.id,
        baseUrl: getDefaultClientLinkBaseUrl(),
        clientName: effectiveClientName,
        ...(effectiveFreelancerName.length > 0 ? { freelancerName: effectiveFreelancerName } : {}),
        ...(effectiveCompanyName.length > 0 ? { companyName: effectiveCompanyName } : {}),
        projectSummary: summary,
        ...(brief.scopeConfirmed.length > 0 ? { confirmedScope: [...brief.scopeConfirmed] } : {}),
        ...(hasTimeline ? { timeline: trimmedTimeline } : {}),
        ...(paymentNotes.length > 0 ? { paymentNotes } : {}),
        questions: questionsForLink,
      });
      setClientLink({
        url: created.url,
        privacyWarning: created.privacyWarning,
        questionCount: created.questionCount,
        revision: created.revision,
        createdAtIso: created.createdAtIso,
      });
      setActiveTab('exports');
      setStatusMessage(
        `Client link created for ${pluralize(created.questionCount, 'question')}. No server storage used.`,
      );
      showActionFeedback(
        'link',
        'Client Link Ready!',
        `Private form link created for ${pluralize(created.questionCount, 'question')}.`,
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

  const tabs: readonly BentoTabItem<BriefTabId>[] = useMemo(
    () => [
      { id: 'overview', label: 'Overview', icon: <LayoutGrid size={15} aria-hidden="true" /> },
      { id: 'edit', label: 'Edit Brief', icon: <Edit3 size={15} aria-hidden="true" /> },
      {
        id: 'questions',
        label: 'Questions',
        icon: <HelpCircle size={15} aria-hidden="true" />,
        count: rankedQuestions.length,
      },
      {
        id: 'exports',
        label: 'Downloads & Share',
        icon: <Download size={15} aria-hidden="true" />,
      },
    ],
    [rankedQuestions.length],
  );

  if (!analysis || !brief) {
    return (
      <section className="bento-page" aria-labelledby={headingId}>
        <BentoPageHeader
          eyebrow={`Brief & Exports · ${project.client_label}`}
          title={`Project Brief — ${project.name}`}
          subtitle="Analyse a client request first to compose a quote-backed brief, checklist, ranked questions, and ready-to-share exports."
        />
        <BentoSectionCard
          tone="neutral"
          title="No analysed request yet"
          description={`Start by pasting a WhatsApp chat, email, or document for ${project.name} (${project.client_label}).`}
          icon={<Info size={18} aria-hidden="true" />}
        >
          <HStack gap={2} role="status">
            {onOpenChat ? (
              <Button type="button" variant="primary" label="Go to Chat" onClick={onOpenChat} />
            ) : (
              <Text color="secondary">
                Open the Chat workspace to run an analysis before viewing the brief.
              </Text>
            )}
          </HStack>
        </BentoSectionCard>
      </section>
    );
  }

  const timelineEmpty =
    brief.timeline.trim().length === 0 ||
    brief.timeline.trim().toLowerCase() === TO_BE_CONFIRMED_LABEL.toLowerCase();
  const styleEmpty =
    brief.styleNotes.trim().length === 0 ||
    brief.styleNotes.trim().toLowerCase() === TO_BE_CONFIRMED_LABEL.toLowerCase();
  const hasSecondaryNotes =
    brief.clientResponsibilities.length > 0 || !styleEmpty || brief.otherNotes.length > 0;
  const readinessTone = getReadinessTone(brief.readiness);
  const priceDateQuestionCount = rankedQuestions.filter((q) => q.impactsPriceOrDate).length;

  const panelMotion = reduceMotion
    ? {}
    : {
        initial: { opacity: 0, y: 6 },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -4 },
        transition: { duration: 0.16 },
      };

  return (
    <section className="bento-page" aria-labelledby={headingId}>
      <BentoPageHeader
        eyebrow={`Brief & Exports · Client: ${brief.clientLabel}`}
        title={`Project Brief — ${brief.projectTitle}`}
        subtitle="Verified scope summary, ranked questions, and one-click client-ready downloads."
        badge={
          <Badge
            label={getReadinessText(brief.readiness)}
            variant={getReadinessBadgeVariant(brief.readiness)}
            icon={getReadinessIcon(brief.readiness)}
          />
        }
        actions={
          <>
            <Button
              type="button"
              label="Copy Brief"
              variant="secondary"
              icon={<Copy size={15} aria-hidden="true" />}
              isDisabled={busyAction !== null}
              isLoading={busyAction === 'copy'}
              onClick={() => {
                void handleCopyBriefAndQuestions();
              }}
            />
            <Button
              type="button"
              label="Downloads & Share"
              variant="primary"
              icon={<Download size={15} aria-hidden="true" />}
              onClick={() => {
                setActiveTab('exports');
              }}
            />
          </>
        }
      />

      {analysis.aiNotice ? (
        <Banner status="info" role="status" title={analysis.aiNotice} collapsible={false} />
      ) : null}
      {statusMessage ? (
        <Banner status="success" role="status" title={statusMessage} collapsible={false} />
      ) : null}
      {errorMessage ? (
        <Banner status="error" role="alert" title={errorMessage} collapsible={false} />
      ) : null}

      {styleProposal ? (
        <aside role="status" aria-label="Style profile suggestion">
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
        </aside>
      ) : null}

      {/* Top KPI Row + Visual Scope Health */}
      <div className="bento-grid-4">
        <BentoStatTile
          label="Confirmed"
          value={checklistCounts.confirmed}
          hint="Verified with quotes"
          tone="green"
          icon={<CheckCircle2 size={18} aria-hidden="true" />}
          onClick={() => {
            setActiveTab('overview');
          }}
        />
        <BentoStatTile
          label="Unclear"
          value={checklistCounts.unclear}
          hint="Needs clarification"
          tone="amber"
          icon={<AlertTriangle size={18} aria-hidden="true" />}
          onClick={() => {
            setActiveTab('questions');
          }}
        />
        <BentoStatTile
          label="Missing"
          value={checklistCounts.missing}
          hint="Not in client text"
          tone="red"
          icon={<AlertCircle size={18} aria-hidden="true" />}
          onClick={() => {
            setActiveTab('questions');
          }}
        />
        <BentoStatTile
          label="Open Questions"
          value={rankedQuestions.length}
          hint={
            priceDateQuestionCount > 0
              ? `${String(priceDateQuestionCount)} affect price/date`
              : 'Ready for client link'
          }
          tone="blue"
          icon={<HelpCircle size={18} aria-hidden="true" />}
          onClick={() => {
            setActiveTab('questions');
          }}
        />
      </div>

      <AnalysisInsightsCard
        compact
        title="Brief Confidence & Scope Breakdown"
        subtitle="Live rates across your Deliverables Checklist items."
        confirmed={checklistCounts.confirmed}
        unclear={checklistCounts.unclear}
        missing={checklistCounts.missing}
      />

      <BentoSectionCard tone={readinessTone} ariaLabel="Quote readiness health">
        <ScopeHealthBar
          confirmed={checklistCounts.confirmed}
          unclear={checklistCounts.unclear}
          missing={checklistCounts.missing}
          label={`Quote readiness: ${getReadinessText(brief.readiness)}`}
        />
      </BentoSectionCard>

      <BentoTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={setActiveTab}
        ariaLabel="Project brief sections"
      />

      <AnimatePresence mode="wait">
        {activeTab === 'overview' ? (
          <motion.div
            key="overview"
            role="tabpanel"
            aria-label="Overview"
            className="flex flex-col gap-5"
            {...panelMotion}
          >
            {/* Scannable Read-Only Summary Bento Grid */}
            <div className="bento-grid-2">
              <BentoSectionCard
                tone="green"
                title="Confirmed Scope"
                description="Quote-backed deliverables only. Nothing assumed."
                icon={<ClipboardCheck size={18} aria-hidden="true" />}
                headerRight={
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    label="Edit"
                    onClick={() => {
                      setActiveTab('edit');
                    }}
                  />
                }
              >
                {brief.scopeConfirmed.length === 0 ? (
                  <ToBeConfirmedBox slotName="Scope" />
                ) : (
                  <List hasDividers edge="flush" density="compact">
                    {brief.scopeConfirmed.map((item, idx) => (
                      <ListItem
                        key={`${item}-${String(idx)}`}
                        label={<Text weight="medium">{item}</Text>}
                        startContent={<CheckCircle2 size={15} aria-hidden="true" />}
                      />
                    ))}
                  </List>
                )}
              </BentoSectionCard>

              <BentoSectionCard
                tone="blue"
                title="Payment & Timeline"
                description={`Currency: ${project.currency} · ${pluralize(project.revision_rounds, 'included revision round')}.`}
                icon={<CalendarClock size={18} aria-hidden="true" />}
                headerRight={
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    label="Edit"
                    onClick={() => {
                      setActiveTab('edit');
                    }}
                  />
                }
              >
                <VStack gap={3}>
                  <VStack gap={1.5}>
                    <Text type="label" weight="semibold" color="secondary">
                      Confirmed Payment
                    </Text>
                    {brief.paymentConfirmed.length === 0 ? (
                      <ToBeConfirmedBox slotName="Payment" />
                    ) : (
                      <List hasDividers edge="flush" density="compact">
                        {brief.paymentConfirmed.map((item, idx) => (
                          <ListItem
                            key={`${item}-${String(idx)}`}
                            label={<Text weight="medium">{item}</Text>}
                          />
                        ))}
                      </List>
                    )}
                  </VStack>
                  <Divider />
                  <VStack gap={1.5}>
                    <Text type="label" weight="semibold" color="secondary">
                      Timeline
                    </Text>
                    {timelineEmpty ? (
                      <ToBeConfirmedBox slotName="Timeline" />
                    ) : (
                      <Text weight="semibold">{brief.timeline}</Text>
                    )}
                  </VStack>
                </VStack>
              </BentoSectionCard>

              <BentoSectionCard
                tone="neutral"
                title="Deliverables Checklist"
                description={`${String(checklistCounts.confirmed)} of ${pluralize(brief.checklist.length, 'item')} confirmed with quotes.`}
                icon={<ClipboardList size={18} aria-hidden="true" />}
                headerRight={
                  <Badge
                    label={String(brief.checklist.length)}
                    variant={pendingChecklist.length > 0 ? 'warning' : 'success'}
                  />
                }
              >
                {brief.checklist.length === 0 ? (
                  <Text color="secondary">No checklist items generated.</Text>
                ) : (
                  <List hasDividers edge="flush" density="compact">
                    {brief.checklist.map((item, idx) => (
                      <ListItem
                        key={`${item.label}-${String(idx)}`}
                        align="start"
                        startContent={<ChecklistStatusChip status={item.status} />}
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
              </BentoSectionCard>

              <BentoSectionCard
                tone="amber"
                title="Ranked Client Questions"
                description="Questions affecting price or date appear first."
                icon={<HelpCircle size={18} aria-hidden="true" />}
                headerRight={
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    label="Manage"
                    icon={<ArrowRight size={14} aria-hidden="true" />}
                    onClick={() => {
                      setActiveTab('questions');
                    }}
                  />
                }
              >
                {rankedQuestions.length === 0 ? (
                  <HStack gap={2} vAlign="center">
                    <CheckCircle2 size={15} aria-hidden="true" />
                    <Text color="secondary">No open client questions.</Text>
                  </HStack>
                ) : (
                  <List hasDividers listStyle="decimal" edge="flush" density="compact">
                    {rankedQuestions.slice(0, 6).map((q, idx) => (
                      <ListItem
                        key={`${q.question}-${String(idx)}`}
                        label={<Text weight="medium">{q.question}</Text>}
                        endContent={
                          q.impactsPriceOrDate ? (
                            <Badge label="Price / Date" variant="warning" />
                          ) : undefined
                        }
                      />
                    ))}
                  </List>
                )}
                {rankedQuestions.length > 6 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    label={`View all ${String(rankedQuestions.length)} questions`}
                    onClick={() => {
                      setActiveTab('questions');
                    }}
                  />
                ) : null}
              </BentoSectionCard>
            </div>

            <BentoSectionCard
              tone="neutral"
              title="Your terms (not from client)"
              description="These come from your project rate and revision settings, not the client's message."
              icon={<FileText size={18} aria-hidden="true" />}
            >
              <HStack gap={2} wrap="wrap" vAlign="center">
                <Badge
                  label={`Your default: ${project.currency} ${String(project.hourly_rate)}/hr`}
                  variant="neutral"
                />
                <Badge
                  label={`Your default: ${String(project.revision_rounds)} included revisions`}
                  variant="neutral"
                />
              </HStack>
            </BentoSectionCard>

            {hasSecondaryNotes ? (
              <BentoSectionCard
                tone="neutral"
                title="Responsibilities, Style & Other Notes"
                icon={<FileText size={18} aria-hidden="true" />}
                headerRight={
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    label="Edit Brief"
                    onClick={() => {
                      setActiveTab('edit');
                    }}
                  />
                }
              >
                <div className="bento-grid-3 w-full min-w-0">
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <Text type="label" weight="semibold" color="secondary">
                      Client Responsibilities
                    </Text>
                    {brief.clientResponsibilities.length === 0 ? (
                      <ToBeConfirmedBox slotName="Responsibilities" />
                    ) : (
                      <ul className="m-0 flex min-w-0 list-none flex-col gap-1.5 p-0">
                        {brief.clientResponsibilities.map((item, idx) => (
                          <li
                            key={`${item}-${String(idx)}`}
                            className="min-w-0 break-words text-sm leading-relaxed text-primary"
                          >
                            {item}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <Text type="label" weight="semibold" color="secondary">
                      Style Notes
                    </Text>
                    {styleEmpty ? (
                      <ToBeConfirmedBox slotName="Style" />
                    ) : (
                      <p className="m-0 min-w-0 break-words text-sm leading-relaxed text-primary">
                        {brief.styleNotes}
                      </p>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <Text type="label" weight="semibold" color="secondary">
                      Other Notes
                    </Text>
                    {brief.otherNotes.length === 0 ? (
                      <ToBeConfirmedBox slotName="Other notes" />
                    ) : (
                      <ul className="m-0 flex min-w-0 list-none flex-col gap-1.5 p-0">
                        {brief.otherNotes.map((item, idx) => (
                          <li
                            key={`${item}-${String(idx)}`}
                            className="min-w-0 break-words text-sm leading-relaxed text-primary"
                          >
                            {item}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </BentoSectionCard>
            ) : null}

            {/* Prominent Download & Share Quick Row */}
            <BentoSectionCard
              tone="blue"
              title="Quick Downloads & Client Share"
              description="One-click client-ready exports and no-server-storage answer links."
              icon={<Download size={18} aria-hidden="true" />}
              headerRight={
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  label="All formats & options"
                  icon={<ArrowRight size={14} aria-hidden="true" />}
                  onClick={() => {
                    setActiveTab('exports');
                  }}
                />
              }
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <BentoActionTile
                  title="PDF Brief"
                  description="Clean, printable scope brief with quote checks."
                  icon={<FileText size={20} aria-hidden="true" />}
                  tone="violet"
                  badgeText="PDF"
                  ctaLabel="Download PDF"
                  disabled={busyAction !== null}
                  loading={busyAction === 'export_pdf'}
                  onClick={() => {
                    void handleExport('pdf', false);
                  }}
                />
                <BentoActionTile
                  title="DOCX Brief"
                  description="Editable Word document ready for proposals."
                  icon={<FileDown size={20} aria-hidden="true" />}
                  tone="neutral"
                  badgeText="Word"
                  ctaLabel="Download DOCX"
                  disabled={busyAction !== null}
                  loading={busyAction === 'export_docx'}
                  onClick={() => {
                    void handleExport('docx');
                  }}
                />
                <BentoActionTile
                  title="WhatsApp Copy"
                  description="Concise message formatted for instant client paste."
                  icon={<MessageSquare size={20} aria-hidden="true" />}
                  tone="green"
                  badgeText={whatsAppLang.toUpperCase()}
                  ctaLabel="Copy message"
                  disabled={busyAction !== null}
                  loading={busyAction === 'copy_whatsapp'}
                  onClick={() => {
                    void handleCopyForWhatsApp();
                  }}
                />
                <BentoActionTile
                  title={busyAction === 'client_link' ? 'Building link…' : 'Create client link'}
                  description={
                    busyAction === 'client_link'
                      ? 'Preparing your private client question link…'
                      : clientLink
                        ? `Link ready (Rev ${String(clientLink.revision ?? 1)} · ${pluralize(clientLink.questionCount, 'question')}). Regenerate anytime.`
                        : `Share ${pluralize(selectedQuestionIndices.length, 'question')} in a private link.`
                  }
                  icon={<Link2 size={20} aria-hidden="true" />}
                  tone="blue"
                  badgeText={clientLink ? 'Active' : 'Private Link'}
                  ctaLabel={clientLink ? 'Open share link' : 'Generate link'}
                  disabled={busyAction !== null || rankedQuestions.length === 0}
                  loading={busyAction === 'client_link'}
                  onClick={() => {
                    void handleCreateClientLink();
                  }}
                />
              </div>
            </BentoSectionCard>

            <Card padding={4} aria-label="Original client request">
              <Collapsible
                defaultIsOpen={false}
                trigger={
                  <Text type="label" weight="semibold">
                    Original Request Text (Source Reference)
                  </Text>
                }
              >
                <div className="pt-3">
                  <CodeBlock
                    code={analysis.originalText}
                    language="plaintext"
                    isWrapped
                    width="100%"
                    hasCopyButton
                    maxHeight={320}
                  />
                </div>
              </Collapsible>
            </Card>
          </motion.div>
        ) : null}

        {activeTab === 'edit' ? (
          <motion.div
            key="edit"
            role="tabpanel"
            aria-label="Edit Brief"
            className="flex flex-col gap-5"
            {...panelMotion}
          >
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void handleSaveEdits();
              }}
              className="flex flex-col gap-5"
            >
              <BentoSectionCard
                tone="neutral"
                title="Project Details"
                description={`Confirmed items only. Empty slots display "${TO_BE_CONFIRMED_LABEL}".`}
                icon={<Edit3 size={18} aria-hidden="true" />}
                headerRight={
                  <Button
                    type="submit"
                    variant="primary"
                    label="Save brief edits"
                    isDisabled={busyAction !== null}
                    isLoading={busyAction === 'save'}
                  />
                }
              >
                <div className="bento-grid-2">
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
                </div>
              </BentoSectionCard>

              <div className="bento-grid-2">
                <BentoSectionCard
                  tone="green"
                  title="Scope & Payment"
                  description="List one confirmed item per line."
                  icon={<ClipboardCheck size={18} aria-hidden="true" />}
                >
                  <VStack gap={4}>
                    <VStack gap={2}>
                      <TextArea
                        label="Confirmed scope (one item per line)"
                        rows={5}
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
                  </VStack>
                </BentoSectionCard>

                <BentoSectionCard
                  tone="blue"
                  title="Timeline & Responsibilities"
                  description="Deadlines and items the client must provide."
                  icon={<CalendarClock size={18} aria-hidden="true" />}
                >
                  <VStack gap={4}>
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
                        rows={5}
                        width="100%"
                        value={responsibilitiesRaw}
                        placeholder={TO_BE_CONFIRMED_LABEL}
                        onChange={(nextRaw) => {
                          setResponsibilitiesRaw(nextRaw);
                          setBrief({
                            ...brief,
                            clientResponsibilities: parseEditableLines(nextRaw),
                          });
                        }}
                      />
                      {brief.clientResponsibilities.length === 0 ? (
                        <ToBeConfirmedBox slotName="Client responsibilities status" />
                      ) : null}
                    </VStack>
                  </VStack>
                </BentoSectionCard>
              </div>

              <BentoSectionCard
                tone="neutral"
                title="Style & Other Notes"
                description="Visual direction, revisions, hosting, domain, and sign-off details."
                icon={<FileText size={18} aria-hidden="true" />}
              >
                <div className="bento-grid-2">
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
                </div>

                <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                  <Button
                    type="button"
                    variant="secondary"
                    label="Manage questions"
                    icon={<HelpCircle size={15} aria-hidden="true" />}
                    onClick={() => {
                      setActiveTab('questions');
                    }}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    label="Save brief edits"
                    isDisabled={busyAction !== null}
                    isLoading={busyAction === 'save'}
                  />
                </HStack>
              </BentoSectionCard>
            </form>

            {pendingChecklist.length > 0 ? (
              <BentoSectionCard
                tone="amber"
                title="Still Unclear or Missing Before Quoting"
                description="These checklist items still need confirmation from the client."
                icon={<AlertTriangle size={18} aria-hidden="true" />}
                headerRight={<Badge label={String(pendingChecklist.length)} variant="warning" />}
              >
                <List hasDividers edge="flush" density="compact">
                  {pendingChecklist.map((item, idx) => (
                    <ListItem
                      key={`${item.label}-${String(idx)}`}
                      label={item.label}
                      startContent={<ChecklistStatusChip status={item.status} />}
                    />
                  ))}
                </List>
              </BentoSectionCard>
            ) : null}
          </motion.div>
        ) : null}

        {activeTab === 'questions' ? (
          <motion.div
            key="questions"
            role="tabpanel"
            aria-label="Questions"
            className="flex flex-col gap-5"
            {...panelMotion}
          >
            <BentoSectionCard
              tone="amber"
              title="Ranked Client Questions"
              description="Questions affecting price or date are placed first. Select which ones to include in your copy or client link."
              icon={<HelpCircle size={18} aria-hidden="true" />}
              headerRight={
                <HStack gap={2} wrap="wrap">
                  <Badge
                    label={`${String(selectedQuestionIndices.length)} / ${String(rankedQuestions.length)} selected`}
                    variant="neutral"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    label={busyAction === 'client_link' ? 'Building link…' : 'Create client link'}
                    icon={<Link2 size={15} aria-hidden="true" />}
                    isDisabled={busyAction !== null || rankedQuestions.length === 0}
                    isLoading={busyAction === 'client_link'}
                    onClick={() => {
                      void handleCreateClientLink();
                    }}
                  />
                </HStack>
              }
            >
              {rankedQuestions.length > MAX_CLIENT_LINK_QUESTIONS ? (
                <Banner
                  status="warning"
                  title={`Only the first ${String(MAX_CLIENT_LINK_QUESTIONS)} selected questions will be included in the client link.`}
                  collapsible={false}
                />
              ) : null}

              {rankedQuestions.length === 0 ? (
                <HStack gap={2} vAlign="center">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <Text color="secondary">
                    No open client questions. Add one below if anything needs confirmation.
                  </Text>
                </HStack>
              ) : (
                <>
                  <HStack gap={2} wrap="wrap">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      label="Select all"
                      onClick={() => {
                        setSelectedQuestionIndices(rankedQuestions.map((_, idx) => idx));
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      label="Clear selection"
                      onClick={() => {
                        setSelectedQuestionIndices([]);
                      }}
                    />
                  </HStack>

                  <List hasDividers listStyle="decimal" edge="flush">
                    {rankedQuestions.map((q, idx) => {
                      const checked = selectedQuestionIndices.includes(idx);
                      return (
                        <ListItem
                          key={`${q.question}-${String(idx)}`}
                          label={
                            <CheckboxInput
                              label={q.question}
                              description={
                                q.impactsPriceOrDate ? 'Affects price or date' : undefined
                              }
                              value={checked}
                              onChange={() => {
                                handleToggleQuestion(idx);
                              }}
                            />
                          }
                          endContent={
                            q.impactsPriceOrDate ? (
                              <Badge label="Price / Date" variant="warning" />
                            ) : undefined
                          }
                        />
                      );
                    })}
                  </List>
                </>
              )}
            </BentoSectionCard>

            <BentoSectionCard
              tone="neutral"
              title="Add Question"
              description="Add a custom question to clarify scope, budget, assets, or deadline."
              icon={<Plus size={18} aria-hidden="true" />}
            >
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
                    type="button"
                    label="Add question"
                    variant="secondary"
                    icon={<Plus size={15} aria-hidden="true" />}
                    isDisabled={customQuestionText.trim().length === 0}
                    onClick={handleAddQuestion}
                  />
                </HStack>
              </VStack>
            </BentoSectionCard>
          </motion.div>
        ) : null}

        {activeTab === 'exports' ? (
          <motion.div
            key="exports"
            role="tabpanel"
            aria-label="Downloads & Share"
            className="flex flex-col gap-5"
            {...panelMotion}
          >
            {piiCheck.hasPii ? (
              <Banner
                status="warning"
                role="status"
                title={`Found ${pluralize(piiCheck.totalMatches, 'private item')}${piiSummaryText ? ` (${piiSummaryText})` : ''} in this brief.`}
                collapsible={false}
              >
                <CheckboxInput
                  label="Mask before exporting"
                  value={preFlightMaskPii}
                  onChange={(checked) => {
                    setHasUserToggledMask(true);
                    setPreFlightMaskPii(checked);
                  }}
                />
              </Banner>
            ) : null}

            <BentoSectionCard
              tone="neutral"
              title="Download & Copy Brief"
              description="Pick a ready-made format below. Every file is generated locally on this device."
              icon={<Download size={18} aria-hidden="true" />}
              headerRight={
                <Badge
                  label={
                    audienceMode === 'internal_audit'
                      ? 'Internal Audit'
                      : piiCheck.hasPii && !preFlightMaskPii
                        ? 'Contains private info'
                        : 'Client-Safe'
                  }
                  variant={
                    audienceMode === 'client_safe' && piiCheck.hasPii && !preFlightMaskPii
                      ? 'warning'
                      : 'neutral'
                  }
                />
              }
            >
              <div className="bento-grid-3">
                <BentoActionTile
                  title="Brief PDF"
                  description="Structured scope summary with confirmed quotes and open questions."
                  icon={<FileText size={22} aria-hidden="true" />}
                  tone="violet"
                  badgeText="PDF"
                  ctaLabel="Export PDF (.pdf)"
                  disabled={busyAction !== null}
                  loading={busyAction === 'export_pdf'}
                  onClick={() => {
                    void handleExport('pdf', false);
                  }}
                />
                <BentoActionTile
                  title="Proposal PDF"
                  description="Client-facing quotation layout with scope, timeline, and sign-off."
                  icon={<Sparkles size={22} aria-hidden="true" />}
                  tone="amber"
                  badgeText="Quotation"
                  ctaLabel="Export Proposal PDF"
                  disabled={busyAction !== null}
                  loading={busyAction === 'export_proposal_pdf'}
                  onClick={() => {
                    void handleExport('pdf', true);
                  }}
                />
                <BentoActionTile
                  title="Word DOCX"
                  description="Editable document for Microsoft Word or Google Docs."
                  icon={<FileDown size={22} aria-hidden="true" />}
                  tone="blue"
                  badgeText="DOCX"
                  ctaLabel="Export DOCX (.docx)"
                  disabled={busyAction !== null}
                  loading={busyAction === 'export_docx'}
                  onClick={() => {
                    void handleExport('docx');
                  }}
                />
                <BentoActionTile
                  title="WhatsApp Template"
                  description={`Ready-to-paste summary in ${whatsAppLang.toUpperCase()}${preFlightMaskPii ? ' (private info masked)' : ''}.`}
                  icon={<MessageSquare size={22} aria-hidden="true" />}
                  tone="green"
                  badgeText={whatsAppLang.toUpperCase()}
                  ctaLabel="Copy for WhatsApp"
                  disabled={busyAction !== null}
                  loading={busyAction === 'copy_whatsapp'}
                  onClick={() => {
                    void handleCopyForWhatsApp();
                  }}
                />
                <BentoActionTile
                  title="Markdown (.md)"
                  description="Clean Markdown for Notion, GitHub, or docs."
                  icon={<FileCode2 size={22} aria-hidden="true" />}
                  tone="neutral"
                  badgeText=".md"
                  ctaLabel="Export Markdown (.md)"
                  disabled={busyAction !== null}
                  loading={busyAction === 'export_md'}
                  onClick={() => {
                    void handleExport('md');
                  }}
                />
                <BentoActionTile
                  title="Plain Text (.txt)"
                  description="Universal text copy with selected client questions."
                  icon={<FileType size={22} aria-hidden="true" />}
                  tone="neutral"
                  badgeText=".txt"
                  ctaLabel="Export Text (.txt)"
                  disabled={busyAction !== null}
                  loading={busyAction === 'export_txt'}
                  onClick={() => {
                    void handleExport('txt');
                  }}
                />
              </div>
            </BentoSectionCard>

            <BentoSectionCard
              tone="neutral"
              title="Export Options"
              description={`Current mode: ${audienceMode === 'client_safe' ? (piiCheck.hasPii && !preFlightMaskPii ? 'Client-Safe (unmasked)' : 'Client-Safe') : 'Internal Audit'}${proposalMode ? ' · Proposal' : ''}${bilingualLang !== 'none' ? ` · EN+${bilingualLang.toUpperCase()}` : ''}${preFlightMaskPii ? ' · Private Info Masked' : ''}`}
              icon={<ShieldAlert size={18} aria-hidden="true" />}
            >
              <Collapsible
                defaultIsOpen={false}
                trigger={
                  <Text type="label" weight="semibold">
                    Customize audience mode, bilingual layout, and document sections
                  </Text>
                }
              >
                <div className="pt-4">
                  <VStack gap={4}>
                    <div className="bento-grid-3">
                      <Selector
                        label="Audience mode"
                        options={AUDIENCE_MODE_OPTIONS}
                        value={audienceMode}
                        onChange={(val) => {
                          if (val === 'client_safe' || val === 'internal_audit') {
                            setAudienceMode(val);
                          }
                        }}
                      />
                      <Selector
                        label="Bilingual second language"
                        options={availableBilingualOptions}
                        value={bilingualLang}
                        onChange={(val) => {
                          if (val === 'none' || val === 'ta' || val === 'hi') {
                            setBilingualLang(val);
                          }
                        }}
                      />
                      <Selector
                        label="WhatsApp language"
                        options={availableWhatsAppOptions}
                        value={whatsAppLang}
                        onChange={(val) => {
                          if (val === 'en' || val === 'ta' || val === 'hi') {
                            setWhatsAppLang(val);
                          }
                        }}
                      />
                    </div>

                    {!briefScripts.hasTamil && !briefScripts.hasHindi ? (
                      <Text type="supporting" color="secondary">
                        English only — Tamil or Hindi headings appear only when your project uses
                        Tamil or Hindi.
                      </Text>
                    ) : null}

                    <div className="bento-grid-2">
                      <CheckboxInput
                        label="Proposal / Quotation Summary mode"
                        value={proposalMode}
                        onChange={setProposalMode}
                      />
                      <CheckboxInput
                        label="Quote-Provenance Appendix (last page)"
                        value={includeProvenance}
                        onChange={setIncludeProvenance}
                      />
                      <CheckboxInput
                        label="Sign-Off Block & Client Answer QR"
                        value={includeSignOff}
                        onChange={setIncludeSignOff}
                      />
                      <CheckboxInput
                        label="Unresolved Risks / Not Included Box"
                        value={includeRisksBox}
                        onChange={setIncludeRisksBox}
                      />
                      <CheckboxInput
                        label="Include Audit / Verification QR"
                        value={includeQr}
                        onChange={setIncludeQr}
                      />
                      <CheckboxInput
                        label="Mask private info before exporting"
                        value={preFlightMaskPii}
                        onChange={(checked) => {
                          setHasUserToggledMask(true);
                          setPreFlightMaskPii(checked);
                        }}
                      />
                    </div>
                  </VStack>
                </div>
              </Collapsible>
            </BentoSectionCard>

            <ESignatureControls
              value={eSignature}
              onChange={setESignature}
              defaultClientName={brief.clientLabel || project.client_label}
            />

            <BentoSectionCard
              tone="blue"
              title="Client Answer Link & QR Poster"
              description="Share a simple question form with your client. Nothing is uploaded or stored on a server."
              icon={<Link2 size={18} aria-hidden="true" />}
              headerRight={
                <HStack gap={2} vAlign="center">
                  <InfoTip
                    size="sm"
                    label="How private links work"
                    content="Questions are packed inside the link address after the # symbol, so browsers never send them to a server."
                  />
                  <Button
                    type="button"
                    label={busyAction === 'client_link' ? 'Building link…' : 'Create client link'}
                    variant="primary"
                    icon={<Link2 size={15} aria-hidden="true" />}
                    isDisabled={busyAction !== null || rankedQuestions.length === 0}
                    isLoading={busyAction === 'client_link'}
                    onClick={() => {
                      void handleCreateClientLink();
                    }}
                  />
                </HStack>
              }
            >
              {busyAction === 'client_link' ? (
                <Banner status="info" role="status" title="Building link…" collapsible={false} />
              ) : null}
              {rankedQuestions.length > MAX_CLIENT_LINK_QUESTIONS ? (
                <Banner
                  status="warning"
                  title={`Only the first ${String(MAX_CLIENT_LINK_QUESTIONS)} selected questions will be included in the client link.`}
                  collapsible={false}
                />
              ) : null}

              <ClientSharePanel
                store={store}
                project={project}
                initialLink={clientLink}
                projectTitle={brief.projectTitle}
                clientName={
                  eSignature.clientOrCompanyName.trim() || brief.clientLabel || project.client_label
                }
                freelancerName={eSignature.freelancerName.trim() || undefined}
                companyName={readCoBrandingConfig().studioName.trim() || undefined}
                onLinkUpdated={(updated) => {
                  setClientLink({
                    url: updated.url,
                    questionCount: updated.questionCount,
                    revision: updated.revision,
                    privacyWarning: updated.privacyWarning,
                  });
                }}
                onAnalyzeReplyWithAi={onAnalyzeReplyWithAi}
                onNotify={(message, kind) => {
                  if (kind === 'success') {
                    setErrorMessage(null);
                    setStatusMessage(message);
                    const lower = message.toLowerCase();
                    if (lower.includes('download')) {
                      showActionFeedback('download', 'Downloaded!', message);
                    } else if (lower.includes('copi')) {
                      showActionFeedback('copy', 'Copied to Clipboard!', message);
                    }
                  } else {
                    setStatusMessage(null);
                    setErrorMessage(message);
                  }
                }}
              />
            </BentoSectionCard>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <ActionFeedbackPopup feedback={feedbackPopup} onDismiss={dismissFeedback} />
    </section>
  );
}
