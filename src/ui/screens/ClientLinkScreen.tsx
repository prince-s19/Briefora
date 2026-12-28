import { useEffect, useId, useMemo, useState, type SyntheticEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Eye, Link2, QrCode, ShieldCheck, Sparkles } from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import {
  ClientClarificationWizard,
  type ClientWizardAnswerEntry,
} from '@/app/form-wizard/ClientClarificationWizard';
import { StampSeal } from '@/components/ui/stamp-seal';
import { createTranslator } from '@/i18n';
import type { AnalyzeRequestResult } from '@/services/analysis';
import { copyTextToClipboard, readCoBrandingConfig } from '@/services/runtime';
import {
  applyClientReply,
  buildClientReplyCode,
  CLIENT_LINK_PRIVACY_WARNING,
  createClientLink,
  decodeClientLinkFromHash,
  deriveQuestionOptions,
  getFormSubmissionRecord,
  markFormSubmitted,
  MAX_CLIENT_QUESTIONS,
  type BrieforaStore,
  type ClientLinkPayload,
  type DecryptedProject,
  type FormSubmissionRecord,
} from '@/services/share';
import type { UiLanguage } from '@/shared/schemas';
import { BentoPageHeader, BentoSectionCard, pluralize } from '@/ui/components/BentoKit';
import { ClientSharePanel } from '@/ui/components/ClientSharePanel';

export interface ClientLinkScreenProps {
  store: BrieforaStore | null;
  project: DecryptedProject | null;
  initialHash: string;
  /** True when rendered directly from a `#q=` browser tab outside AppShell/SideNav. */
  isStandalone?: boolean;
  /** Optional latest project analysis used to prefill a new link in freelancer mode. */
  analysis?: AnalyzeRequestResult | null;
  onReplyApplied?: () => void;
  onAnalyzeReplyWithAi?: (formattedPrompt: string) => void;
  onNotify?: (message: string, kind: 'success' | 'error') => void;
  uiLanguage?: UiLanguage;
}

interface ReplyCodeOutput {
  parts: string[];
  totalParts: number;
  fullCode: string;
  submittedAtIso: string;
}

interface ActiveLinkState {
  url: string;
  questionCount: number;
  revision: number;
  privacyWarning: string;
}

function shouldAutoDecodeHash(rawHash: string): boolean {
  const trimmed = rawHash.trim();
  if (trimmed.length === 0) {
    return false;
  }
  if (trimmed.startsWith('#share=') || trimmed.startsWith('share=')) {
    return false;
  }
  return true;
}

function decodeInitialState(rawHash: string): {
  payload: ClientLinkPayload | null;
  error: string | null;
} {
  if (!shouldAutoDecodeHash(rawHash)) {
    return { payload: null, error: null };
  }
  const result = decodeClientLinkFromHash(rawHash);
  if (result.ok) {
    return { payload: result.data, error: null };
  }
  return { payload: null, error: result.error };
}

function formatDateTimeLabel(isoOrUndefined?: string): string {
  const date = isoOrUndefined ? new Date(isoOrUndefined) : new Date();
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function buildReplyWhatsAppUrl(projectName: string, replyText: string): string {
  const message = `Hi! I've submitted my answers for "${projectName}" on Briefora.\n\nReply code:\n${replyText}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

function buildReplyEmailUrl(projectName: string, replyText: string): string {
  const subject = `Client answers for ${projectName}`;
  const body = `Hi,\n\nI've submitted my clarification answers for "${projectName}".\n\nPlease paste the reply code below into Briefora:\n\n${replyText}\n`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm5.8 14.1c-.24.68-1.42 1.3-1.95 1.38-.5.07-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.93-4.37-.14-.19-1.18-1.57-1.18-3 0-1.43.75-2.13 1.01-2.42.26-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.15.07.14.12.31.02.5-.1.19-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.12.59.17.29.75 1.24 1.61 2 1.11.99 2.04 1.3 2.33 1.44.29.14.46.12.63-.07.17-.19.72-.84.91-1.13.19-.29.39-.24.65-.14.26.1 1.69.8 1.98.94.29.14.48.22.55.34.07.12.07.7-.17 1.38Z" />
    </svg>
  );
}

function EmailIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4 shrink-0"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

function AnimatedCheckPopup({
  open,
  projectName,
  replyOutput,
  copyStatus,
  onCopy,
  onClose,
}: {
  open: boolean;
  projectName: string;
  replyOutput: ReplyCodeOutput | null;
  copyStatus: string | null;
  onCopy: (text: string) => void;
  onClose: () => void;
}) {
  const headingId = useId();
  const prefersReducedMotion = useReducedMotion() ?? false;

  const sharePayloadText = replyOutput
    ? replyOutput.totalParts === 1
      ? replyOutput.fullCode
      : replyOutput.parts.join('\n')
    : '';

  return (
    <AnimatePresence>
      {open && replyOutput ? (
        <motion.div
          key="submit-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby={headingId}
          initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
          transition={{ duration: prefersReducedMotion ? 0 : 0.18 }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            backgroundColor: 'rgba(17, 24, 39, 0.52)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <motion.div
            initial={prefersReducedMotion ? { scale: 1, opacity: 1 } : { scale: 0.92, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { scale: 0.96, opacity: 0 }}
            transition={{
              duration: prefersReducedMotion ? 0 : 0.24,
              ease: [0.22, 1, 0.36, 1],
            }}
            style={{
              width: '100%',
              maxWidth: 520,
              maxHeight: '90dvh',
              overflowY: 'auto',
              borderRadius: 20,
              backgroundColor: '#FFFFFF',
              color: '#111827',
              border: '1px solid #E5E7EB',
              boxShadow: '0 24px 60px rgba(17, 24, 39, 0.18)',
              padding: '28px 24px',
            }}
          >
            <VStack gap={4} hAlign="center" width="100%">
              {/* Animated SVG Circle + Checkmark Path Draw */}
              <svg
                viewBox="0 0 72 72"
                width={72}
                height={72}
                fill="none"
                aria-hidden="true"
                style={{ display: 'block' }}
              >
                <motion.circle
                  cx="36"
                  cy="36"
                  r="31"
                  stroke="#15803D"
                  strokeWidth="3.5"
                  fill="#ECFDF5"
                  initial={
                    prefersReducedMotion
                      ? { pathLength: 1, opacity: 1 }
                      : { pathLength: 0, opacity: 0.4 }
                  }
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.45, ease: 'easeOut' }}
                />
                <motion.path
                  d="M23 36.5L32 45.5L49.5 27.5"
                  stroke="#15803D"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={prefersReducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{
                    duration: prefersReducedMotion ? 0 : 0.32,
                    delay: prefersReducedMotion ? 0 : 0.28,
                    ease: 'easeOut',
                  }}
                />
              </svg>

              <VStack gap={1} hAlign="center">
                <Heading level={2} id={headingId} style={{ color: '#111827', textAlign: 'center' }}>
                  Response Submitted
                </Heading>
                <Text as="p" type="supporting" style={{ color: '#4B5563', textAlign: 'center' }}>
                  Send the reply code below back to your freelancer so they can lock in your brief.
                </Text>
                <Text type="supporting" style={{ color: '#6B7280', fontSize: 12 }}>
                  Submitted {formatDateTimeLabel(replyOutput.submittedAtIso)}
                </Text>
              </VStack>

              <div
                style={{
                  width: '100%',
                  borderRadius: 12,
                  border: '1px solid #E5E7EB',
                  backgroundColor: '#F9FAFB',
                  padding: 14,
                }}
              >
                <VStack gap={2} width="100%">
                  <HStack hAlign="between" vAlign="center" gap={2} width="100%">
                    <Text type="supporting" weight="semibold" style={{ color: '#111827' }}>
                      Reply Code
                    </Text>
                    {replyOutput.totalParts > 1 ? (
                      <Badge label={`${String(replyOutput.totalParts)} parts`} variant="info" />
                    ) : null}
                  </HStack>

                  {replyOutput.totalParts === 1 ? (
                    <TextArea
                      label="Reply Code"
                      isLabelHidden
                      isReadOnly
                      rows={3}
                      width="100%"
                      value={replyOutput.fullCode}
                    />
                  ) : (
                    <List listStyle="decimal" hasDividers edge="flush">
                      {replyOutput.parts.map((part, idx) => (
                        <ListItem
                          key={String(idx + 1)}
                          label={
                            <VStack gap={1.5}>
                              <TextArea
                                label={`Part ${String(idx + 1)} of ${String(replyOutput.totalParts)}`}
                                isReadOnly
                                rows={2}
                                width="100%"
                                value={part}
                              />
                              <Button
                                size="sm"
                                variant="secondary"
                                icon={<Icon icon="copy" size="sm" />}
                                label={`Copy part ${String(idx + 1)}`}
                                onClick={() => {
                                  onCopy(part);
                                }}
                              />
                            </VStack>
                          }
                        />
                      ))}
                    </List>
                  )}

                  <Button
                    type="button"
                    variant="primary"
                    width="100%"
                    icon={<Icon icon="copy" size="sm" />}
                    label={replyOutput.totalParts === 1 ? 'Copy Reply Code' : 'Copy All Parts'}
                    onClick={() => {
                      onCopy(sharePayloadText);
                    }}
                  />
                </VStack>
              </div>

              <div
                style={{
                  width: '100%',
                  display: 'grid',
                  gap: 10,
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                }}
              >
                <a
                  href={buildReplyWhatsAppUrl(projectName, sharePayloadText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    padding: '10px 14px',
                    borderRadius: 10,
                    backgroundColor: '#15803D',
                    color: '#FFFFFF',
                    fontSize: 14,
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  <WhatsAppIcon />
                  Send back via WhatsApp
                </a>

                <a
                  href={buildReplyEmailUrl(projectName, sharePayloadText)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    padding: '10px 14px',
                    borderRadius: 10,
                    backgroundColor: '#111827',
                    color: '#FFFFFF',
                    fontSize: 14,
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  <EmailIcon />
                  Send back via Email
                </a>
              </div>

              {copyStatus ? (
                <Banner status="success" role="status" title={copyStatus} collapsible={false} />
              ) : null}

              <Button type="button" variant="ghost" label="Done" onClick={onClose} />
            </VStack>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function buildPrefilledQuestionsFromAnalysis(analysis: AnalyzeRequestResult) {
  const unresolvedClaims = analysis.claims.filter(
    (c) =>
      (c.label === 'Unclear' || c.label === 'Missing') &&
      (c.quote.trim().length > 0 || c.reason.trim().length > 0),
  );

  return analysis.brief.questions.slice(0, MAX_CLIENT_QUESTIONS).map((q, idx) => {
    const qText = q.question.trim();
    const qLower = qText.toLowerCase();
    const qWords = qLower
      .split(/\W+/)
      .filter(
        (w) =>
          w.length >= 4 &&
          ![
            'what',
            'when',
            'which',
            'would',
            'could',
            'there',
            'their',
            'about',
            'please',
            'confirm',
            'clarify',
            'specify',
          ].includes(w),
      );

    const matchingClaim = unresolvedClaims.find((c) => {
      const haystack = `${c.point} ${c.quote} ${c.reason} ${c.slot ?? ''}`.toLowerCase();
      return (
        haystack.includes(qLower.slice(0, 20)) || qWords.some((word) => haystack.includes(word))
      );
    });

    const doubtPhrase = matchingClaim?.quote.trim() ?? '';
    const doubtReason = matchingClaim?.reason.trim() ?? '';
    const options = deriveQuestionOptions(qText, matchingClaim?.slot, doubtPhrase);

    return {
      id: `q${String(idx + 1)}`,
      text: qText,
      ...(matchingClaim?.slot !== undefined ? { slot: matchingClaim.slot } : {}),
      ...(doubtPhrase.length > 0 ? { doubtPhrase } : {}),
      ...(doubtReason.length > 0 ? { doubtReason } : {}),
      ...(options.length > 0 ? { options } : {}),
    };
  });
}

/**
 * Client Answer Link Screen:
 * - Standalone white-themed `#q=` full-page client clarification wizard (zero sidebar/theme clutter)
 *   with verified StampSeal header, prefilled project context, one-time submission guard, and
 *   animated checkmark tick popup on submit.
 * - Freelancer mode (inside Briefora without standalone `#q=`): renders `<ClientSharePanel />`.
 *
 * Governing spec: BP §7 (F19, F20), §13.2, §13.3, §20.1, §20.2; Fig 7.
 */
export function ClientLinkScreen({
  store,
  project,
  initialHash,
  isStandalone = false,
  analysis = null,
  onReplyApplied,
  onAnalyzeReplyWithAi,
  onNotify,
  uiLanguage = 'en',
}: ClientLinkScreenProps) {
  const tr = createTranslator(uiLanguage);
  const baseId = useId();
  const isNarrow = useMediaQuery('(max-width: 640px)', false);

  const [decodedPayload, setDecodedPayload] = useState<ClientLinkPayload | null>(
    () => decodeInitialState(initialHash).payload,
  );
  const [decodeError, setDecodeError] = useState<string | null>(
    () => decodeInitialState(initialHash).error,
  );
  const [hashInput, setHashInput] = useState<string>(() =>
    shouldAutoDecodeHash(initialHash) ? initialHash : '',
  );

  // One-time submission guard state (keyed by formId + revision)
  const [submissionRecord, setSubmissionRecord] = useState<FormSubmissionRecord | null>(() => {
    const initial = decodeInitialState(initialHash).payload;
    if (!initial || typeof window === 'undefined') {
      return null;
    }
    const formId = initial.formId ?? initial.projectId;
    return getFormSubmissionRecord(formId, initial.revision ?? 1);
  });

  const [replyOutput, setReplyOutput] = useState<ReplyCodeOutput | null>(null);
  const [isPopupOpen, setIsPopupOpen] = useState<boolean>(false);
  const [replyBuildError, setReplyBuildError] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  // Freelancer mode state
  const [activeLink, setActiveLink] = useState<ActiveLinkState | null>(null);
  const [isCreatingLink, setIsCreatingLink] = useState<boolean>(false);
  const [createLinkError, setCreateLinkError] = useState<string | null>(null);

  // Legacy collapsible freelancer importer (kept when non-standalone #q= hash is viewed)
  const [replyCodeInput, setReplyCodeInput] = useState<string>('');
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applyStatus, setApplyStatus] = useState<string | null>(null);
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [isFreelancerOpen, setIsFreelancerOpen] = useState<boolean>(false);

  const coBranding = useMemo(() => {
    if (typeof window === 'undefined') {
      return { enabled: false, studioName: '' };
    }
    try {
      return readCoBrandingConfig();
    } catch {
      return { enabled: false, studioName: '' };
    }
  }, []);

  useEffect(() => {
    if (!shouldAutoDecodeHash(initialHash)) {
      return;
    }
    setHashInput(initialHash);
    const next = decodeInitialState(initialHash);
    setDecodedPayload(next.payload);
    setDecodeError(next.error);
    setReplyOutput(null);
    setIsPopupOpen(false);
    setReplyBuildError(null);
    if (next.payload) {
      const formId = next.payload.formId ?? next.payload.projectId;
      setSubmissionRecord(getFormSubmissionRecord(formId, next.payload.revision ?? 1));
    } else {
      setSubmissionRecord(null);
    }
  }, [initialHash]);

  const handleCopyText = async (text: string) => {
    try {
      await copyTextToClipboard(text);
      setCopyStatus(tr('common.copied'));
      onNotify?.(tr('common.copied'), 'success');
    } catch {
      setCopyStatus(tr('common.copyUnavailable'));
      onNotify?.(tr('common.copyUnavailable'), 'error');
    }
  };

  const handleWizardSubmit = (result: {
    answers: ClientWizardAnswerEntry[];
    clientName?: string;
    clientEmail?: string;
  }) => {
    if (!decodedPayload) {
      return;
    }
    setCopyStatus(null);
    setReplyBuildError(null);

    const answeredAt = Date.now();
    const submittedAtIso = new Date(answeredAt).toISOString();
    const formId = decodedPayload.formId ?? decodedPayload.projectId;
    const revision = decodedPayload.revision ?? 1;

    try {
      const encoded = buildClientReplyCode({
        v: 1,
        projectId: decodedPayload.projectId,
        formId,
        revision,
        ...(result.clientName !== undefined ? { clientName: result.clientName } : {}),
        ...(result.clientEmail !== undefined ? { clientEmail: result.clientEmail } : {}),
        answeredAt,
        answers: result.answers,
      });
      const output: ReplyCodeOutput = { ...encoded, submittedAtIso };
      setReplyOutput(output);
      const record = markFormSubmitted(formId, revision, submittedAtIso, encoded.fullCode);
      setSubmissionRecord(record);
      setIsPopupOpen(true);
    } catch (error) {
      setReplyOutput(null);
      setReplyBuildError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleLoadQuestions = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCopyStatus(null);
    setReplyOutput(null);
    setIsPopupOpen(false);
    setReplyBuildError(null);

    const result = decodeClientLinkFromHash(hashInput);
    if (result.ok) {
      setDecodedPayload(result.data);
      setDecodeError(null);
      const formId = result.data.formId ?? result.data.projectId;
      setSubmissionRecord(getFormSubmissionRecord(formId, result.data.revision ?? 1));
    } else {
      setDecodedPayload(null);
      setDecodeError(result.error);
      setSubmissionRecord(null);
    }
  };

  const handleApplyReplyCode = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setApplyError(null);
    setApplyStatus(null);

    if (!store || !project) {
      setApplyError(tr('clientLink.freelancerNoProject'));
      return;
    }

    setIsApplying(true);
    try {
      const result = await applyClientReply(store, project.id, replyCodeInput);
      setApplyStatus(
        tr('clientLink.applyReplySuccess', {
          count: result.appliedAnswersCount,
          version: result.snapshot.version,
        }),
      );
      setReplyCodeInput('');
      onReplyApplied?.();
    } catch (error) {
      setApplyError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsApplying(false);
    }
  };

  const handleCreateLinkFromAnalysis = async () => {
    if (!store || !project || !analysis || analysis.brief.questions.length === 0) {
      return;
    }
    setIsCreatingLink(true);
    setCreateLinkError(null);
    try {
      const baseUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}${window.location.pathname}`
          : 'https://briefora.app/client';
      const questions = buildPrefilledQuestionsFromAnalysis(analysis);
      const freelancerName = coBranding.enabled ? coBranding.studioName.trim() : undefined;
      const created = await createClientLink(store, {
        projectId: project.id,
        baseUrl,
        clientName: project.client_label,
        ...(freelancerName ? { freelancerName, companyName: freelancerName } : {}),
        confirmedScope: analysis.brief.scopeConfirmed,
        timeline: analysis.brief.timeline,
        paymentNotes: analysis.brief.paymentConfirmed.join(' · '),
        questions,
      });
      setActiveLink({
        url: created.url,
        questionCount: created.questionCount,
        revision: created.revision,
        privacyWarning: created.privacyWarning,
      });
      onNotify?.('Client clarification link ready to share.', 'success');
    } catch (error) {
      setCreateLinkError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsCreatingLink(false);
    }
  };

  // ── Render Standalone / Decoded Client Form ─────────────────────────────────
  const renderClientFormExperience = () => {
    const freelancerDisplay =
      decodedPayload?.freelancerName?.trim() || decodedPayload?.companyName?.trim() || '';
    const verifiedCaption =
      freelancerDisplay.length > 0
        ? `Verified by ${freelancerDisplay} with Briefora`
        : 'Verified with Briefora';
    const headerTimestamp = formatDateTimeLabel(decodedPayload?.createdAtIso);
    const projectName =
      decodedPayload?.projectTitle ?? decodedPayload?.projectId ?? 'Project Brief';

    return (
      <div
        data-color-scheme="light"
        data-theme="light"
        style={{
          minHeight: isStandalone ? '100dvh' : undefined,
          width: '100%',
          backgroundColor: '#FFFFFF',
          color: '#111827',
        }}
      >
        <div
          style={{
            maxWidth: 820,
            margin: '0 auto',
            padding: isStandalone ? (isNarrow ? '20px 16px 48px' : '32px 28px 64px') : '8px 0 24px',
          }}
        >
          <VStack gap={6} width="100%">
            {/* Official Standalone Client Header */}
            <header
              style={{
                borderBottom: '1px solid #E5E7EB',
                paddingBottom: 20,
                display: 'flex',
                flexDirection: isNarrow ? 'column' : 'row',
                alignItems: isNarrow ? 'flex-start' : 'center',
                justifyContent: 'space-between',
                gap: 16,
              }}
            >
              <VStack gap={1.5}>
                <img
                  src="/assets/brand/briefora_combination_transparent.png"
                  width={4968}
                  height={1044}
                  alt="Briefora"
                  draggable={false}
                  style={{ height: isNarrow ? 26 : 32, width: 'auto', display: 'block' }}
                />
                <Text type="supporting" style={{ color: '#4B5563', fontSize: 13 }}>
                  {verifiedCaption}
                </Text>
                {headerTimestamp ? (
                  <Text type="supporting" style={{ color: '#6B7280', fontSize: 12 }}>
                    {headerTimestamp}
                  </Text>
                ) : null}
              </VStack>

              <div style={{ flexShrink: 0, paddingRight: isNarrow ? 0 : 4 }}>
                <StampSeal
                  text="VERIFIED"
                  subtext="BRIEF"
                  footer="BRIEFORA"
                  tone="primary"
                  rotate={-8}
                  className="w-20 h-auto sm:w-24"
                />
              </div>
            </header>

            {decodeError ? (
              <Card padding={5} width="100%">
                <VStack gap={3}>
                  <Banner status="error" role="alert" title={decodeError} collapsible={false} />
                  {!isStandalone ? (
                    <form onSubmit={handleLoadQuestions}>
                      <VStack gap={3}>
                        <TextInput
                          label={tr('clientLink.hashInputLabel')}
                          value={hashInput}
                          width="100%"
                          onChange={setHashInput}
                          placeholder="#q=..."
                        />
                        <Button
                          type="submit"
                          variant="primary"
                          label={tr('clientLink.loadButton')}
                        />
                      </VStack>
                    </form>
                  ) : (
                    <Text as="p" type="supporting" style={{ color: '#4B5563' }}>
                      Please ask your freelancer to send you a fresh clarification link.
                    </Text>
                  )}
                </VStack>
              </Card>
            ) : decodedPayload && submissionRecord && !isPopupOpen ? (
              /* One-Time Submission Guard: Locked Confirmation Card */
              <section
                aria-labelledby={`${baseId}-submitted-heading`}
                style={{
                  borderRadius: 18,
                  border: '1px solid #E5E7EB',
                  backgroundColor: '#F9FAFB',
                  padding: isNarrow ? 24 : 36,
                }}
              >
                <VStack gap={4} hAlign="center" width="100%">
                  <div
                    aria-hidden="true"
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: 9999,
                      backgroundColor: '#ECFDF5',
                      border: '2px solid #15803D',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#15803D',
                    }}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="h-7 w-7"
                    >
                      <path d="M5 13l4 4L19 7" />
                    </svg>
                  </div>

                  <VStack gap={1} hAlign="center">
                    <Heading
                      level={2}
                      id={`${baseId}-submitted-heading`}
                      style={{ color: '#111827', textAlign: 'center' }}
                    >
                      Your response has been shared
                    </Heading>
                    <Text
                      as="p"
                      type="supporting"
                      style={{ color: '#4B5563', textAlign: 'center' }}
                    >
                      Submitted for <strong>{projectName}</strong> on{' '}
                      {formatDateTimeLabel(submissionRecord.submittedAtIso)}.
                    </Text>
                  </VStack>

                  {submissionRecord.replyCode ? (
                    <div
                      style={{
                        width: '100%',
                        maxWidth: 520,
                        borderRadius: 12,
                        border: '1px solid #E5E7EB',
                        backgroundColor: '#FFFFFF',
                        padding: 16,
                      }}
                    >
                      <VStack gap={3} width="100%">
                        <Text type="supporting" weight="semibold" style={{ color: '#111827' }}>
                          Your Reply Code Reminder
                        </Text>
                        <TextArea
                          label="Reply Code"
                          isLabelHidden
                          isReadOnly
                          rows={3}
                          width="100%"
                          value={submissionRecord.replyCode}
                        />
                        <Button
                          type="button"
                          variant="primary"
                          width="100%"
                          icon={<Icon icon="copy" size="sm" />}
                          label="Copy Reply Code"
                          onClick={() => {
                            void handleCopyText(submissionRecord.replyCode ?? '');
                          }}
                        />
                        <div
                          style={{
                            display: 'grid',
                            gap: 8,
                            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                          }}
                        >
                          <a
                            href={buildReplyWhatsAppUrl(projectName, submissionRecord.replyCode)}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 8,
                              padding: '9px 12px',
                              borderRadius: 10,
                              backgroundColor: '#15803D',
                              color: '#FFFFFF',
                              fontSize: 13.5,
                              fontWeight: 600,
                              textDecoration: 'none',
                            }}
                          >
                            <WhatsAppIcon />
                            WhatsApp
                          </a>
                          <a
                            href={buildReplyEmailUrl(projectName, submissionRecord.replyCode)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 8,
                              padding: '9px 12px',
                              borderRadius: 10,
                              backgroundColor: '#111827',
                              color: '#FFFFFF',
                              fontSize: 13.5,
                              fontWeight: 600,
                              textDecoration: 'none',
                            }}
                          >
                            <EmailIcon />
                            Email
                          </a>
                        </div>
                        {copyStatus ? (
                          <Banner
                            status="success"
                            role="status"
                            title={copyStatus}
                            collapsible={false}
                          />
                        ) : null}
                      </VStack>
                    </div>
                  ) : null}

                  <Text
                    as="p"
                    type="supporting"
                    style={{ color: '#6B7280', textAlign: 'center', maxWidth: 460 }}
                  >
                    Ask your freelancer to send an updated link if you need to edit your answers.
                  </Text>
                </VStack>
              </section>
            ) : decodedPayload ? (
              <ClientClarificationWizard
                payload={decodedPayload}
                submitError={replyBuildError}
                onAnswerChange={() => {
                  setReplyBuildError(null);
                }}
                onSubmit={handleWizardSubmit}
                headerEndContent={
                  !isStandalone ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      label="Change link"
                      onClick={() => {
                        setDecodedPayload(null);
                        setReplyOutput(null);
                        setIsPopupOpen(false);
                        setReplyBuildError(null);
                        setIsFreelancerOpen(true);
                      }}
                    />
                  ) : undefined
                }
              />
            ) : null}

            {/* Zero-server privacy note */}
            <footer
              style={{
                borderTop: '1px solid #F3F4F6',
                paddingTop: 16,
                textAlign: 'center',
              }}
            >
              <Text type="supporting" style={{ color: '#6B7280', fontSize: 12 }}>
                {CLIENT_LINK_PRIVACY_WARNING}
              </Text>
            </footer>

            {/* Non-standalone fallback: keep freelancer reply importer accessible */}
            {!isStandalone && decodedPayload ? (
              <Card padding={4} width="100%" aria-labelledby={`${baseId}-freelancer-heading`}>
                <Collapsible
                  isOpen={isFreelancerOpen}
                  onOpenChange={setIsFreelancerOpen}
                  trigger={
                    <Heading level={3} id={`${baseId}-freelancer-heading`}>
                      {tr('clientLink.freelancerSectionTitle')}
                    </Heading>
                  }
                >
                  <VStack gap={3} paddingBlockStart={3}>
                    {!store || !project ? (
                      <Banner
                        status="info"
                        title={tr('clientLink.freelancerNoProject')}
                        collapsible={false}
                      />
                    ) : null}
                    <form
                      onSubmit={(event) => {
                        void handleApplyReplyCode(event);
                      }}
                    >
                      <VStack gap={3}>
                        <TextArea
                          label={tr('clientLink.replyCodeInputLabel')}
                          rows={4}
                          width="100%"
                          value={replyCodeInput}
                          onChange={setReplyCodeInput}
                          placeholder="BR1:..."
                        />
                        {isApplying ? (
                          <Skeleton height={36} width="100%" radius={2} index={0} />
                        ) : null}
                        <Button
                          type="submit"
                          variant="primary"
                          label={tr('clientLink.applyReplyButton')}
                          isDisabled={!store || !project || isApplying}
                          isLoading={isApplying}
                        />
                      </VStack>
                    </form>
                    {applyError ? (
                      <Banner status="error" role="alert" title={applyError} collapsible={false} />
                    ) : null}
                    {applyStatus ? (
                      <Banner
                        status="success"
                        role="status"
                        title={applyStatus}
                        collapsible={false}
                      />
                    ) : null}
                  </VStack>
                </Collapsible>
              </Card>
            ) : null}
          </VStack>
        </div>

        <AnimatedCheckPopup
          open={isPopupOpen}
          projectName={projectName}
          replyOutput={replyOutput}
          copyStatus={copyStatus}
          onCopy={(text) => {
            void handleCopyText(text);
          }}
          onClose={() => {
            setIsPopupOpen(false);
          }}
        />
      </div>
    );
  };

  if (isStandalone || decodedPayload !== null || decodeError !== null) {
    return renderClientFormExperience();
  }

  // ── Freelancer View inside Briefora (no standalone #q= fragment) ────────────
  const freelancerName = coBranding.enabled ? coBranding.studioName.trim() : undefined;
  const availableQuestionsCount = analysis?.brief.questions.length ?? 0;

  return (
    <section className="bento-page" aria-labelledby={`${baseId}-title`}>
      <div id={`${baseId}-title`} className="sr-only">
        Client Clarification Form
      </div>

      <BentoPageHeader
        eyebrow="Client Question Form"
        title="Client Question Form"
        subtitle="Share a simple question form with your client. No login or server storage needed."
        infoTip="Your questions stay inside the link address after the # symbol, so browsers never upload them to a server."
        badge={project ? <Badge label={project.name} variant="info" /> : undefined}
      />

      <div className="bento-grid-3">
        <div className="bento-card bento-tone-blue">
          <div className="bento-action-top">
            <span className="bento-icon-chip">
              <QrCode size={17} aria-hidden="true" />
            </span>
            <span className="bento-pill">QR &amp; Link</span>
          </div>
          <div className="bento-action-title">Scan or Share QR Poster</div>
          <div className="bento-action-desc">
            Send a private question link over WhatsApp or email, or download a printable QR poster.
          </div>
        </div>

        <div className="bento-card bento-tone-green">
          <div className="bento-action-top">
            <span className="bento-icon-chip">
              <ShieldCheck size={17} aria-hidden="true" />
            </span>
            <span className="bento-pill">Verified</span>
          </div>
          <div className="bento-action-title">One-Time Client Submit</div>
          <div className="bento-action-desc">
            Clients complete a clean step-by-step form, lock their response, and receive a reply
            code to send back.
          </div>
        </div>

        <div className="bento-card bento-tone-violet">
          <div className="bento-action-top">
            <span className="bento-icon-chip">
              <Sparkles size={17} aria-hidden="true" />
            </span>
            <span className="bento-pill">AI Review</span>
          </div>
          <div className="bento-action-title">Review Answers with AI</div>
          <div className="bento-action-desc">
            Paste the reply code your client sent back to update your scope or review answers inside
            AI chat.
          </div>
        </div>
      </div>

      <Banner
        status="info"
        title={tr('clientLink.privacyHeading')}
        description={CLIENT_LINK_PRIVACY_WARNING}
        collapsible={false}
      />

      <Card padding={3}>
        <Collapsible
          defaultIsOpen={false}
          trigger={
            <Text type="supporting" color="secondary" weight="medium">
              How private links work
            </Text>
          }
        >
          <div style={{ paddingTop: 8 }}>
            <Text type="supporting" color="secondary">
              Your questions are packed inside the link address after the # symbol (<code>#q=</code>
              ). Browsers never send anything after # to a server, so Briefora does not store your
              client&rsquo;s questions or answers. Anyone with the link can read the questions in
              it.
            </Text>
          </div>
        </Collapsible>
      </Card>

      {!activeLink && project && availableQuestionsCount > 0 ? (
        <BentoSectionCard
          tone="blue"
          title={`Create link for ${pluralize(Math.min(availableQuestionsCount, MAX_CLIENT_QUESTIONS), 'open question')}`}
          description="Prefills project summary, confirmed scope, timeline, payment notes, and exact quotes from your latest review."
          icon={<Link2 size={18} aria-hidden="true" />}
          headerRight={
            <Button
              type="button"
              variant="primary"
              icon={<Link2 size={16} aria-hidden="true" />}
              isLoading={isCreatingLink}
              isDisabled={!store || isCreatingLink}
              label={isCreatingLink ? 'Building link…' : 'Create Client Link'}
              onClick={() => {
                void handleCreateLinkFromAnalysis();
              }}
            />
          }
        >
          {isCreatingLink ? (
            <Banner status="info" role="status" title="Building link…" collapsible={false} />
          ) : null}
          {createLinkError ? (
            <Banner status="error" role="alert" title={createLinkError} collapsible={false} />
          ) : null}
        </BentoSectionCard>
      ) : null}

      <ClientSharePanel
        store={store}
        project={project}
        initialLink={activeLink}
        {...(project ? { projectTitle: project.name, clientName: project.client_label } : {})}
        {...(freelancerName ? { freelancerName, companyName: freelancerName } : {})}
        createdAtLabel={formatDateTimeLabel()}
        uiLanguage={uiLanguage}
        onLinkUpdated={(next) => {
          setActiveLink(next);
        }}
        onReplyApplied={() => {
          onReplyApplied?.();
        }}
        {...(onAnalyzeReplyWithAi ? { onAnalyzeReplyWithAi } : {})}
        {...(onNotify ? { onNotify } : {})}
      />

      <BentoSectionCard
        tone="neutral"
        title="Preview a Client Link"
        description="Paste a client link below to preview how your client will see the form."
        icon={<Eye size={18} aria-hidden="true" />}
        ariaLabel="Preview or open a client link here"
      >
        <Collapsible
          defaultIsOpen={false}
          trigger={<span id={`${baseId}-preview-heading`}>Open link previewer</span>}
        >
          <VStack gap={3} paddingBlockStart={3}>
            <Text type="supporting" color="secondary">
              Paste a client link (starting with <code>#q=...</code> or a full URL) below to preview
              the question form.
            </Text>
            <form onSubmit={handleLoadQuestions}>
              <VStack gap={3}>
                <TextInput
                  label={tr('clientLink.hashInputLabel')}
                  value={hashInput}
                  width="100%"
                  onChange={setHashInput}
                  placeholder="#q=..."
                />
                <HStack gap={2}>
                  <Button type="submit" variant="secondary" label={tr('clientLink.loadButton')} />
                </HStack>
              </VStack>
            </form>
          </VStack>
        </Collapsible>
      </BentoSectionCard>
    </section>
  );
}
