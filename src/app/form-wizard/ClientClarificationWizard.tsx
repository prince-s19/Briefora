import { useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Field } from '@astryxdesign/core/Field';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Step, Stepper } from '@astryxdesign/core/Stepper';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import {
  deriveQuestionOptions,
  MAX_CLIENT_QUESTIONS,
  type ClientLinkPayload,
  type ClientQuestionItem,
} from '@/services/share';

/**
 * Adapted Astryx `form-wizard` component for the standalone client clarification form.
 * Pattern: horizontal Stepper, free backward step navigation, derived review step,
 * validate-on-leave (`attempted` set), and crisp white-surface styling.
 *
 * Governing spec: BP §7 (F19), §13.2, §13.3, §20.1, §20.2; Fig 7.
 */

export interface ClientWizardAnswerEntry {
  questionId: string;
  question: string;
  answer: string;
  slot?: string;
}

export interface ClientClarificationWizardProps {
  payload: ClientLinkPayload;
  /** Optional header action shown in standalone/preview context (e.g., Change link). */
  headerEndContent?: React.ReactNode;
  /** Primary submit label shown on the final review step. */
  submitLabel?: string;
  /** Inline error surfaced above the submit action if building the reply code fails. */
  submitError?: string | null;
  /** Called with non-empty answers and optional confirmed client name/email. */
  onSubmit: (result: {
    answers: ClientWizardAnswerEntry[];
    clientName?: string;
    clientEmail?: string;
  }) => void;
  /** Optional callback to clear external submit errors when user edits an answer. */
  onAnswerChange?: () => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Balanced footer zones from the Astryx `form-wizard` template so the step counter stays centered.
const footerZoneStyle: CSSProperties = { flexBasis: 0 };
const footerActionsZoneStyle: CSSProperties = { flexBasis: 0, minWidth: 'fit-content' };

function formatCombinedAnswer(selectedOptions: string[], customNote: string): string {
  const cleanOptions = selectedOptions.map((o) => o.trim()).filter((o) => o.length > 0);
  const cleanNote = customNote.trim();
  if (cleanOptions.length > 0 && cleanNote.length > 0) {
    return `${cleanOptions.join(', ')} — ${cleanNote}`;
  }
  if (cleanOptions.length > 0) {
    return cleanOptions.join(', ');
  }
  return cleanNote;
}

function getQuestionHelperText(slot: string | undefined, questionText: string): string {
  const s = slot?.trim().toLowerCase();
  if (s === 'sign_off') {
    return 'Let us know who gives final approval so nothing stalls near launch.';
  }
  if (s === 'hosting') {
    return 'Tell us whether you already have hosting or want us to set it up for you.';
  }
  if (s === 'domain') {
    return 'Let us know if you already own a web address (like yourbakery.in) or need one.';
  }
  if (s === 'deadline') {
    return 'A rough target is completely fine — pick an option below or write your preferred date.';
  }
  if (s === 'currency' || s === 'payment_trigger') {
    return 'Share a comfortable budget/currency or payment split, or let us know if you want a quote first.';
  }
  if (s === 'content_owner') {
    return 'Let us know whether you have text, logo, and photos ready or would like help creating them.';
  }
  if (s === 'revisions') {
    return 'Helps keep expectations aligned — pick how many feedback rounds work best.';
  }
  if (s === 'pages' || s === 'features') {
    return 'Plain English is great — pick any options that fit or describe your must-haves.';
  }

  const haystack = questionText.toLowerCase();
  if (/sign[- ]?off|approve|approval/.test(haystack)) {
    return 'Let us know who gives final approval so nothing stalls near launch.';
  }
  if (/host|hosting|server/.test(haystack)) {
    return 'Tell us whether you already have hosting or want us to set it up for you.';
  }
  if (/domain|url|dns/.test(haystack)) {
    return 'Let us know if you already own a web address or need a new one.';
  }
  if (/deadline|date|timeline|launch|when|delivery/.test(haystack)) {
    return 'A rough target is completely fine — pick an option below or write your preferred date.';
  }
  if (/budget|price|cost|pay|advance|rate|deposit|currency/.test(haystack)) {
    return 'Share a comfortable range or let us know if you would like a quote first.';
  }
  if (/logo|brand|image|photo|content|copy|text|asset/.test(haystack)) {
    return 'Let us know whether you have these ready or would like help creating them.';
  }
  if (/revision|change|round|edit/.test(haystack)) {
    return 'Helps keep expectations aligned — pick how many feedback rounds work best.';
  }
  if (/deliverable|page|feature|scope|include/.test(haystack)) {
    return 'Plain English is great — pick any options that fit or describe your must-haves.';
  }
  return 'Pick one or more options below, write your own response, or both.';
}

function getQuestionOptions(question: ClientQuestionItem): string[] {
  if (question.options && question.options.length > 0) {
    return question.options.map((opt) => opt.trim()).filter((opt) => opt.length > 0);
  }
  return deriveQuestionOptions(question.text, question.slot, question.doubtPhrase);
}

function hasPrefilledContext(payload: ClientLinkPayload): boolean {
  return Boolean(
    payload.projectTitle?.trim() ||
    payload.clientName?.trim() ||
    payload.companyName?.trim() ||
    payload.freelancerName?.trim() ||
    payload.timeline?.trim() ||
    payload.paymentNotes?.trim() ||
    payload.projectSummary?.trim() ||
    (payload.confirmedScope && payload.confirmedScope.length > 0),
  );
}

function CheckIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    >
      <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
    </svg>
  );
}

function QuoteMarkIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4 shrink-0"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="8" />
      <path d="M10 9.5V13.5" />
      <circle cx="10" cy="6.5" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ClientClarificationWizard({
  payload,
  headerEndContent,
  submitLabel = 'Submit Response',
  submitError,
  onSubmit,
  onAnswerChange,
}: ClientClarificationWizardProps) {
  const baseId = useId();
  const isNarrow = useMediaQuery('(max-width: 640px)', false);
  const prefersReducedMotion = useReducedMotion() ?? false;
  const emailInputRef = useRef<HTMLInputElement>(null);

  const visibleQuestions = useMemo(
    () => payload.questions.slice(0, MAX_CLIENT_QUESTIONS),
    [payload.questions],
  );
  const totalQuestions = visibleQuestions.length;
  const reviewStepIndex = totalQuestions;

  const [step, setStep] = useState<number>(0);
  const [attempted, setAttempted] = useState<ReadonlySet<number>>(() => new Set());
  const [selectedOptionsById, setSelectedOptionsById] = useState<Record<string, string[]>>({});
  const [customNotesById, setCustomNotesById] = useState<Record<string, string>>({});
  const [clientName, setClientName] = useState<string>(payload.clientName ?? '');
  const [clientEmail, setClientEmail] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);

  const isReviewStep = step >= totalQuestions;
  const activeQuestion = !isReviewStep ? visibleQuestions[step] : undefined;

  const combinedAnswersById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const q of visibleQuestions) {
      map[q.id] = formatCombinedAnswer(
        selectedOptionsById[q.id] ?? [],
        customNotesById[q.id] ?? '',
      );
    }
    return map;
  }, [visibleQuestions, selectedOptionsById, customNotesById]);

  const answeredCount = useMemo(
    () => visibleQuestions.filter((q) => (combinedAnswersById[q.id] ?? '').length > 0).length,
    [visibleQuestions, combinedAnswersById],
  );

  const activeOptions = useMemo(
    () => (activeQuestion ? getQuestionOptions(activeQuestion) : []),
    [activeQuestion],
  );

  const emailError = useMemo(() => {
    const trimmed = clientEmail.trim();
    if (!attempted.has(reviewStepIndex) || trimmed.length === 0) {
      return undefined;
    }
    return EMAIL_PATTERN.test(trimmed) ? undefined : 'Enter a valid email address or leave blank.';
  }, [attempted, clientEmail, reviewStepIndex]);

  const progressValue =
    totalQuestions === 0 ? 0 : isReviewStep ? totalQuestions : Math.min(step + 1, totalQuestions);

  const showStepper = totalQuestions <= 6 && !isNarrow;

  const handleToggleOption = (questionId: string, optionLabel: string) => {
    setSelectedOptionsById((prev) => {
      const current = prev[questionId] ?? [];
      const exists = current.includes(optionLabel);
      const next = exists
        ? current.filter((item) => item !== optionLabel)
        : [...current, optionLabel];
      return { ...prev, [questionId]: next };
    });
    setLocalError(null);
    onAnswerChange?.();
  };

  const handleCustomNoteChange = (questionId: string, value: string) => {
    setCustomNotesById((prev) => ({ ...prev, [questionId]: value }));
    setLocalError(null);
    onAnswerChange?.();
  };

  const goToStep = (nextStep: number) => {
    const clamped = Math.max(0, Math.min(reviewStepIndex, nextStep));
    setStep(clamped);
    setLocalError(null);
  };

  const handleNext = () => {
    setAttempted((prev) => {
      const next = new Set(prev);
      next.add(step);
      return next;
    });
    goToStep(step + 1);
  };

  const handleSkip = () => {
    goToStep(step + 1);
  };

  const handleFinalSubmit = () => {
    setAttempted((prev) => {
      const next = new Set(prev);
      next.add(reviewStepIndex);
      return next;
    });

    const trimmedEmail = clientEmail.trim();
    if (trimmedEmail.length > 0 && !EMAIL_PATTERN.test(trimmedEmail)) {
      emailInputRef.current?.focus();
      return;
    }

    const answerEntries: ClientWizardAnswerEntry[] = visibleQuestions
      .map((q) => ({
        questionId: q.id,
        question: q.text,
        answer: (combinedAnswersById[q.id] ?? '').trim(),
        ...(q.slot !== undefined ? { slot: q.slot } : {}),
      }))
      .filter((entry) => entry.answer.length > 0);

    if (answerEntries.length === 0) {
      setLocalError('Please answer at least one question before submitting.');
      return;
    }

    setLocalError(null);
    onSubmit({
      answers: answerEntries,
      ...(clientName.trim().length > 0 ? { clientName: clientName.trim() } : {}),
      ...(trimmedEmail.length > 0 ? { clientEmail: trimmedEmail } : {}),
    });
  };

  const handleStepKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      const target = event.target;
      if (target instanceof HTMLTextAreaElement || target instanceof HTMLButtonElement) {
        return;
      }
      event.preventDefault();
      if (!isReviewStep) {
        handleNext();
      }
    }
  };

  const confirmedScope = payload.confirmedScope ?? [];
  const effectiveError = localError ?? submitError ?? null;

  return (
    <VStack gap={6} width="100%">
      {/* Prefilled Project Context Summary Card */}
      {hasPrefilledContext(payload) ? (
        <section
          aria-labelledby={`${baseId}-context-heading`}
          style={{
            borderRadius: 16,
            border: '1px solid #E5E7EB',
            backgroundColor: '#F9FAFB',
            padding: isNarrow ? 18 : 24,
          }}
        >
          <VStack gap={4}>
            <HStack hAlign="between" vAlign="start" gap={3} wrap="wrap">
              <VStack gap={1} className="min-w-0 flex-1">
                <Text type="supporting" style={{ color: '#6B7280' }}>
                  Project Brief Summary
                </Text>
                <Heading level={2} id={`${baseId}-context-heading`} style={{ color: '#111827' }}>
                  {payload.projectTitle ?? payload.projectId}
                </Heading>
                {payload.projectSummary ? (
                  <Text as="p" type="supporting" style={{ color: '#4B5563' }}>
                    {payload.projectSummary}
                  </Text>
                ) : null}
              </VStack>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Badge
                  label={`${String(answeredCount)}/${String(totalQuestions)}`}
                  variant="info"
                />
                {payload.revision !== undefined && payload.revision > 1 ? (
                  <Badge label={`Updated Rev ${String(payload.revision)}`} variant="neutral" />
                ) : null}
                {headerEndContent}
              </HStack>
            </HStack>

            <MetadataList>
              {payload.clientName ? (
                <MetadataListItem label="Client">{payload.clientName}</MetadataListItem>
              ) : null}
              {payload.companyName ? (
                <MetadataListItem label="Company / Studio">{payload.companyName}</MetadataListItem>
              ) : null}
              {payload.freelancerName ? (
                <MetadataListItem label="Prepared by">{payload.freelancerName}</MetadataListItem>
              ) : null}
              {payload.timeline ? (
                <MetadataListItem label="Timeline">{payload.timeline}</MetadataListItem>
              ) : null}
              {payload.paymentNotes ? (
                <MetadataListItem label="Payment notes">{payload.paymentNotes}</MetadataListItem>
              ) : null}
            </MetadataList>

            {confirmedScope.length > 0 ? (
              <VStack gap={2}>
                <Divider />
                <Text type="supporting" weight="semibold" style={{ color: '#111827' }}>
                  Confirmed Scope
                </Text>
                <ul
                  style={{
                    margin: 0,
                    padding: 0,
                    listStyle: 'none',
                    display: 'grid',
                    gap: 8,
                    gridTemplateColumns: isNarrow ? '1fr' : 'repeat(auto-fit, minmax(220px, 1fr))',
                  }}
                >
                  {confirmedScope.map((point, idx) => (
                    <li
                      key={`${String(idx)}-${point.slice(0, 16)}`}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 8,
                        color: '#1F2937',
                        fontSize: 13.5,
                        lineHeight: 1.45,
                      }}
                    >
                      <span style={{ color: '#15803D', marginTop: 3 }}>
                        <CheckIcon />
                      </span>
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </VStack>
            ) : null}
          </VStack>
        </section>
      ) : (
        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
          <Heading level={2}>{payload.projectTitle ?? payload.projectId}</Heading>
          <HStack gap={2} vAlign="center">
            <Badge label={`${String(answeredCount)}/${String(totalQuestions)}`} variant="info" />
            {headerEndContent}
          </HStack>
        </HStack>
      )}

      {/* Wizard Stepper + Progress Bar */}
      <VStack gap={3} width="100%">
        {showStepper ? (
          <Stepper
            orientation="horizontal"
            activeStep={step}
            onStepClick={(targetIndex) => {
              goToStep(targetIndex);
            }}
          >
            {visibleQuestions.map((q, idx) => (
              <Step
                key={q.id}
                step={idx}
                label={
                  q.slot ? q.slot.charAt(0).toUpperCase() + q.slot.slice(1) : `Q${String(idx + 1)}`
                }
                isOptional
              />
            ))}
            <Step step={reviewStepIndex} label="Review" />
          </Stepper>
        ) : null}

        <ProgressBar
          label={
            isReviewStep
              ? 'All questions reviewed'
              : `Question ${String(step + 1)} of ${String(totalQuestions)}`
          }
          value={progressValue}
          max={Math.max(1, totalQuestions)}
          hasValueLabel
          formatValueLabel={(val, max) =>
            isReviewStep ? 'Ready to submit' : `${String(val)} / ${String(max)}`
          }
        />
      </VStack>

      <Divider />

      {/* Active Step Panel (one panel, one step — Astryx form-wizard pattern) */}
      <AnimatePresence mode="wait" initial={false}>
        {activeQuestion ? (
          <motion.div
            key={activeQuestion.id}
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: 'easeOut' }}
            onKeyDown={handleStepKeyDown}
          >
            <VStack gap={5} width="100%">
              <VStack gap={2}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Badge
                    label={`Question ${String(step + 1)} of ${String(totalQuestions)}`}
                    variant="neutral"
                  />
                </HStack>

                <Heading level={2} textWrap="pretty" style={{ color: '#111827', lineHeight: 1.3 }}>
                  {activeQuestion.text}
                </Heading>

                <Text type="supporting" style={{ color: '#4B5563' }}>
                  {getQuestionHelperText(activeQuestion.slot, activeQuestion.text)}
                </Text>
              </VStack>

              {/* "Why we're asking" callout quoting the client's exact unclear phrase */}
              {activeQuestion.doubtPhrase || activeQuestion.doubtReason ? (
                <div
                  role="note"
                  style={{
                    borderRadius: 12,
                    border: '1px solid #E5E7EB',
                    borderLeft: '3px solid #111827',
                    backgroundColor: '#F8FAFC',
                    padding: '12px 16px',
                  }}
                >
                  <VStack gap={1}>
                    <HStack gap={1.5} vAlign="center" style={{ color: '#111827' }}>
                      <QuoteMarkIcon />
                      <Text type="supporting" weight="semibold" style={{ color: '#111827' }}>
                        Why we&apos;re asking
                      </Text>
                    </HStack>
                    {activeQuestion.doubtPhrase ? (
                      <Text as="p" type="supporting" style={{ color: '#374151' }}>
                        You wrote:{' '}
                        <span
                          style={{
                            fontStyle: 'italic',
                            backgroundColor: '#EEF2FF',
                            color: '#1E1B4B',
                            padding: '1px 6px',
                            borderRadius: 4,
                          }}
                        >
                          &ldquo;{activeQuestion.doubtPhrase}&rdquo;
                        </span>
                      </Text>
                    ) : null}
                    {activeQuestion.doubtReason ? (
                      <Text as="p" type="supporting" style={{ color: '#4B5563' }}>
                        {activeQuestion.doubtReason}
                      </Text>
                    ) : null}
                  </VStack>
                </div>
              ) : null}

              {/* Selectable Answer Option Chips/Cards */}
              {activeOptions.length > 0 ? (
                <VStack gap={2}>
                  <Text type="supporting" weight="semibold" style={{ color: '#374151' }}>
                    Choose option(s)
                  </Text>
                  <div
                    role="group"
                    aria-label="Suggested answers"
                    style={{
                      display: 'grid',
                      gap: 10,
                      gridTemplateColumns: isNarrow ? '1fr' : 'repeat(2, minmax(0, 1fr))',
                    }}
                  >
                    {activeOptions.map((option) => {
                      const isSelected = (selectedOptionsById[activeQuestion.id] ?? []).includes(
                        option,
                      );
                      return (
                        <button
                          key={option}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            handleToggleOption(activeQuestion.id, option);
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            textAlign: 'left',
                            padding: '12px 14px',
                            borderRadius: 12,
                            border: isSelected ? '1.5px solid #111827' : '1px solid #D1D5DB',
                            backgroundColor: isSelected ? '#111827' : '#FFFFFF',
                            color: isSelected ? '#FFFFFF' : '#111827',
                            fontSize: 14,
                            fontWeight: isSelected ? 600 : 500,
                            lineHeight: 1.35,
                            cursor: 'pointer',
                            transition: prefersReducedMotion
                              ? 'none'
                              : 'background-color 140ms ease, border-color 140ms ease, color 140ms ease',
                          }}
                        >
                          <span>{option}</span>
                          <span
                            aria-hidden="true"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 20,
                              height: 20,
                              borderRadius: 9999,
                              flexShrink: 0,
                              border: isSelected ? '1.5px solid #FFFFFF' : '1.5px solid #9CA3AF',
                              backgroundColor: isSelected ? '#FFFFFF' : 'transparent',
                              color: '#111827',
                            }}
                          >
                            {isSelected ? <CheckIcon /> : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </VStack>
              ) : null}

              {/* Custom Response Textarea underneath */}
              <Field
                label="Write your own response (optional)"
                inputID={`${baseId}-${activeQuestion.id}-custom`}
                width="100%"
              >
                <TextArea
                  id={`${baseId}-${activeQuestion.id}-custom`}
                  label="Write your own response (optional)"
                  isLabelHidden
                  rows={3}
                  width="100%"
                  value={customNotesById[activeQuestion.id] ?? ''}
                  onChange={(value) => {
                    handleCustomNoteChange(activeQuestion.id, value);
                  }}
                  placeholder="Add details, a specific date, or write your own answer in your own words…"
                />
              </Field>
            </VStack>
          </motion.div>
        ) : (
          <motion.div
            key="review-step"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: -8 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: 'easeOut' }}
          >
            <VStack gap={5} width="100%">
              <VStack gap={1}>
                <Heading level={2} style={{ color: '#111827' }}>
                  Review &amp; Submit
                </Heading>
                <Text type="supporting" style={{ color: '#4B5563' }}>
                  Double-check your answers below. You can click Edit on any question before
                  submitting.
                </Text>
              </VStack>

              <VStack gap={3} width="100%">
                {visibleQuestions.map((question, idx) => {
                  const answerText = combinedAnswersById[question.id] ?? '';
                  return (
                    <Card key={question.id} padding={3} width="100%">
                      <HStack hAlign="between" vAlign="start" gap={3}>
                        <VStack gap={1} className="min-w-0 flex-1">
                          <Text type="supporting" weight="semibold" style={{ color: '#111827' }}>
                            {String(idx + 1)}. {question.text}
                          </Text>
                          <Text
                            as="p"
                            type="supporting"
                            style={{
                              color: answerText.length > 0 ? '#111827' : '#6B7280',
                              fontStyle: answerText.length > 0 ? 'normal' : 'italic',
                            }}
                          >
                            {answerText.length > 0 ? answerText : 'Skipped — can discuss later'}
                          </Text>
                        </VStack>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          label="Edit"
                          onClick={() => {
                            goToStep(idx);
                          }}
                        />
                      </HStack>
                    </Card>
                  );
                })}
              </VStack>

              <Divider />

              <FormLayout>
                <Grid columns={isNarrow ? 1 : 2} gap={4}>
                  <TextInput
                    label="Your name (optional)"
                    value={clientName}
                    width="100%"
                    onChange={(value) => {
                      setClientName(value);
                    }}
                    placeholder="e.g., Meera"
                  />
                  <TextInput
                    ref={emailInputRef}
                    label="Your email (optional)"
                    type="email"
                    value={clientEmail}
                    width="100%"
                    {...(emailError
                      ? { status: { type: 'error' as const, message: emailError } }
                      : {})}
                    onChange={(value) => {
                      setClientEmail(value);
                    }}
                    placeholder="e.g., meera@example.com"
                  />
                </Grid>
              </FormLayout>

              {effectiveError ? (
                <Banner status="error" role="alert" title={effectiveError} collapsible={false} />
              ) : null}
            </VStack>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Wizard Footer — Balanced 3-zone Astryx form-wizard layout */}
      <div
        style={{
          borderTop: '1px solid #E5E7EB',
          paddingTop: 18,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={isNarrow ? undefined : footerZoneStyle}>
          <Button
            type="button"
            variant="ghost"
            label="Back"
            isDisabled={step === 0}
            onClick={() => {
              goToStep(step - 1);
            }}
          />
        </div>

        {!isNarrow ? (
          <Text type="supporting" style={{ color: '#6B7280', whiteSpace: 'nowrap' }}>
            {isReviewStep
              ? 'Review & send'
              : `Question ${String(step + 1)} of ${String(totalQuestions)}`}
          </Text>
        ) : null}

        <div
          style={{
            ...(isNarrow ? {} : footerActionsZoneStyle),
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          {!isReviewStep ? (
            <>
              <Button type="button" variant="secondary" label="Skip" onClick={handleSkip} />
              <Button
                type="button"
                variant="primary"
                label={step + 1 >= totalQuestions ? 'Review & Submit' : 'Next'}
                onClick={handleNext}
              />
            </>
          ) : (
            <Button
              type="button"
              variant="primary"
              label={submitLabel}
              onClick={handleFinalSubmit}
            />
          )}
        </div>
      </div>
    </VStack>
  );
}

export default ClientClarificationWizard;
