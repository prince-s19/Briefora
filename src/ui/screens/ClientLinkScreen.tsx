import {
  useEffect,
  useId,
  useMemo,
  useState,
  type KeyboardEvent,
  type SyntheticEvent,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { createTranslator } from '@/i18n';
import { copyTextToClipboard } from '@/services/runtime';
import {
  applyClientReply,
  buildClientReplyCode,
  CLIENT_LINK_PRIVACY_WARNING,
  decodeClientLinkFromHash,
  MAX_CLIENT_QUESTIONS,
  type BrieforaStore,
  type ClientLinkPayload,
  type DecryptedProject,
} from '@/services/share';
import type { UiLanguage } from '@/shared/schemas';

export interface ClientLinkScreenProps {
  store: BrieforaStore | null;
  project: DecryptedProject | null;
  initialHash: string;
  onReplyApplied?: () => void;
  uiLanguage?: UiLanguage;
}

interface ReplyCodeOutput {
  parts: string[];
  totalParts: number;
  fullCode: string;
}

// TODO(i18n): move Grill-Me wizard copy and quick-reply chips into src/i18n/{en,ta,hi}.json once translated.
function getPlainHelperText(slot: string | undefined, questionText: string): string {
  const haystack = `${slot ?? ''} ${questionText}`.toLowerCase();
  if (/deadline|date|timeline|launch|when|delivery/.test(haystack)) {
    return 'A rough target is totally fine — pick a quick option below or type a date.';
  }
  if (/budget|price|cost|pay|advance|rate|deposit/.test(haystack)) {
    return 'Share a comfortable range or say if you prefer a quote first.';
  }
  if (/logo|brand|image|photo|content|copy|text|asset/.test(haystack)) {
    return 'Let us know whether you already have these ready or need help creating them.';
  }
  if (/revision|change|round|edit/.test(haystack)) {
    return 'Helps avoid surprises later — how many rounds of tweaks feel right?';
  }
  if (/deliverable|page|feature|scope|include/.test(haystack)) {
    return 'List the must-haves in your own words. No technical terms needed.';
  }
  return 'A short, plain answer is all we need. You can also skip and decide on a call.';
}

function getQuickReplySuggestions(slot: string | undefined, questionText: string): string[] {
  const haystack = `${slot ?? ''} ${questionText}`.toLowerCase();
  if (/deadline|date|timeline|launch|when|delivery/.test(haystack)) {
    return ['Within 1 week', 'Within 2 weeks', 'End of this month', 'Flexible — no rush'];
  }
  if (/budget|price|cost|pay|advance|rate|deposit/.test(haystack)) {
    return ['Please share a quote', '50% advance is fine', 'Flexible depending on scope'];
  }
  if (/logo|brand|image|photo|content|copy|text|asset/.test(haystack)) {
    return ['I will send these soon', 'Already ready to share', 'Please help create them'];
  }
  if (/revision|change|round|edit/.test(haystack)) {
    return ['2 rounds is fine', '3 rounds preferred', 'Let us discuss'];
  }
  if (/confirm|agree|approve|want|need|include|\?$/.test(haystack)) {
    return ['Yes, please include this', 'No, not needed right now', 'Not sure yet — let us talk'];
  }
  return ['Yes', 'No', 'Not sure yet'];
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

/**
 * Client Answer Link — Conversational "Grill-Me"-style step-by-step wizard for layman clients
 * (one question at a time, quick-tap suggestions, zero server storage) plus a collapsible
 * freelancer reply-code importer.
 *
 * Governing spec: BP §7 (F19), §13.3, §20.1, §20.2; Fig 7; docs/ui-brief.md.
 */
export function ClientLinkScreen({
  store,
  project,
  initialHash,
  onReplyApplied,
  uiLanguage = 'en',
}: ClientLinkScreenProps) {
  const tr = createTranslator(uiLanguage);
  const baseId = useId();
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)', false);

  const [hashInput, setHashInput] = useState<string>(() =>
    shouldAutoDecodeHash(initialHash) ? initialHash : '',
  );
  const [decodedPayload, setDecodedPayload] = useState<ClientLinkPayload | null>(
    () => decodeInitialState(initialHash).payload,
  );
  const [decodeError, setDecodeError] = useState<string | null>(
    () => decodeInitialState(initialHash).error,
  );

  // Grill-Me wizard state: 0..visibleQuestions.length-1 = active question, visibleQuestions.length = review summary.
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [replyBuildError, setReplyBuildError] = useState<string | null>(null);
  const [replyOutput, setReplyOutput] = useState<ReplyCodeOutput | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const [replyCodeInput, setReplyCodeInput] = useState<string>('');
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applyStatus, setApplyStatus] = useState<string | null>(null);
  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [isFreelancerOpen, setIsFreelancerOpen] = useState<boolean>(
    () => decodeInitialState(initialHash).payload === null,
  );

  useEffect(() => {
    if (!shouldAutoDecodeHash(initialHash)) {
      return;
    }
    setHashInput(initialHash);
    const next = decodeInitialState(initialHash);
    setDecodedPayload(next.payload);
    setDecodeError(next.error);
    setCurrentStep(0);
    setAnswers({});
    setReplyOutput(null);
    setReplyBuildError(null);
    if (next.payload !== null) {
      setIsFreelancerOpen(false);
    }
  }, [initialHash]);

  const visibleQuestions = useMemo(
    () => (decodedPayload ? decodedPayload.questions.slice(0, MAX_CLIENT_QUESTIONS) : []),
    [decodedPayload],
  );
  const totalQuestions = visibleQuestions.length;
  const isReviewStep = decodedPayload !== null && currentStep >= totalQuestions;
  const activeQuestion =
    decodedPayload !== null && currentStep < totalQuestions
      ? visibleQuestions[currentStep]
      : undefined;

  const answeredCount = useMemo(
    () => visibleQuestions.filter((q) => (answers[q.id] ?? '').trim().length > 0).length,
    [visibleQuestions, answers],
  );

  const handleLoadQuestions = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCopyStatus(null);
    setReplyOutput(null);
    setReplyBuildError(null);

    const result = decodeClientLinkFromHash(hashInput);
    if (result.ok) {
      setDecodedPayload(result.data);
      setDecodeError(null);
      setCurrentStep(0);
      setAnswers({});
      setIsFreelancerOpen(false);
    } else {
      setDecodedPayload(null);
      setDecodeError(result.error);
    }
  };

  const handleBuildReplyCode = () => {
    setCopyStatus(null);
    setReplyBuildError(null);

    if (!decodedPayload) {
      return;
    }

    const answeredItems = visibleQuestions
      .map((q) => ({
        questionId: q.id,
        question: q.text,
        answer: (answers[q.id] ?? '').trim(),
        ...(q.slot !== undefined ? { slot: q.slot } : {}),
      }))
      .filter((item) => item.answer.length > 0);

    if (answeredItems.length === 0) {
      setReplyOutput(null);
      setReplyBuildError(tr('clientLink.noAnswersError'));
      return;
    }

    try {
      const encoded = buildClientReplyCode({
        v: 1,
        projectId: decodedPayload.projectId,
        answeredAt: Date.now(),
        answers: answeredItems,
      });
      setReplyOutput(encoded);
    } catch (error) {
      setReplyOutput(null);
      setReplyBuildError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleCopyText = async (text: string) => {
    try {
      await copyTextToClipboard(text);
      setCopyStatus(tr('common.copied'));
    } catch {
      setCopyStatus(tr('common.copyUnavailable'));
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

  const handleStepKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (currentStep < totalQuestions) {
        setCurrentStep((prev) => prev + 1);
      }
    }
  };

  const progressValue =
    totalQuestions === 0
      ? 0
      : isReviewStep
        ? totalQuestions
        : Math.min(currentStep + 1, totalQuestions);

  return (
    <VStack
      as="section"
      gap={5}
      maxWidth={720}
      width="100%"
      className="mx-auto"
      aria-labelledby={`${baseId}-title`}
    >
      <VStack as="header" gap={1.5}>
        <Heading level={2} id={`${baseId}-title`}>
          {tr('clientLink.title')}
        </Heading>
        <Text color="secondary">{tr('clientLink.subtitle')}</Text>
      </VStack>

      <Banner
        status="info"
        title={tr('clientLink.privacyHeading')}
        description={CLIENT_LINK_PRIVACY_WARNING}
        collapsible={false}
      />

      {!decodedPayload ? (
        <Card padding={4} aria-labelledby={`${baseId}-load-heading`}>
          <VStack gap={3}>
            <Heading level={3} id={`${baseId}-load-heading`}>
              {tr('clientLink.loadSectionTitle')}
            </Heading>
            <Text type="supporting" color="secondary">
              Open a link shared by your freelancer, or paste the `#q=...` link below to answer one
              simple question at a time.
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
                  <Button type="submit" variant="primary" label={tr('clientLink.loadButton')} />
                </HStack>
              </VStack>
            </form>

            {decodeError ? (
              <Banner status="error" role="alert" title={decodeError} collapsible={false} />
            ) : null}
          </VStack>
        </Card>
      ) : (
        <Card padding={5} aria-labelledby={`${baseId}-wizard-heading`}>
          <VStack gap={4}>
            <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
              <VStack gap={0.5}>
                <Text type="supporting" color="secondary">
                  {tr('clientLink.projectTitleLabel')}
                </Text>
                <Heading level={3} id={`${baseId}-wizard-heading`}>
                  {decodedPayload.projectTitle ?? decodedPayload.projectId}
                </Heading>
              </VStack>
              <HStack gap={2} vAlign="center">
                <Badge
                  label={`${String(answeredCount)}/${String(totalQuestions)}`}
                  variant="info"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  label="Change link"
                  onClick={() => {
                    setDecodedPayload(null);
                    setReplyOutput(null);
                    setReplyBuildError(null);
                    setIsFreelancerOpen(true);
                  }}
                />
              </HStack>
            </HStack>

            <ProgressBar
              label={
                isReviewStep
                  ? 'All questions reviewed'
                  : `Question ${String(currentStep + 1)} of ${String(totalQuestions)}`
              }
              value={progressValue}
              max={Math.max(1, totalQuestions)}
              hasValueLabel
              formatValueLabel={(val, max) =>
                isReviewStep ? 'Ready to send' : `${String(val)} / ${String(max)}`
              }
            />

            <Divider />

            <AnimatePresence mode="wait" initial={false}>
              {activeQuestion ? (
                <motion.div
                  key={activeQuestion.id}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -10 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: 'easeOut' }}
                  onKeyDown={handleStepKeyDown}
                >
                  <VStack gap={4}>
                    <VStack gap={1.5}>
                      {activeQuestion.slot ? (
                        <Text type="supporting" color="secondary" weight="medium">
                          {tr('clientLink.slotLabel', { slot: activeQuestion.slot })}
                        </Text>
                      ) : null}
                      <Heading level={3} textWrap="pretty">
                        {activeQuestion.text}
                      </Heading>
                      <Text type="supporting" color="secondary" textWrap="pretty">
                        {getPlainHelperText(activeQuestion.slot, activeQuestion.text)}
                      </Text>
                    </VStack>

                    <VStack gap={1.5}>
                      <Text type="supporting" color="secondary" weight="medium">
                        Quick answers
                      </Text>
                      <HStack gap={2} wrap="wrap">
                        {getQuickReplySuggestions(activeQuestion.slot, activeQuestion.text).map(
                          (suggestion) => {
                            const isPicked =
                              (answers[activeQuestion.id] ?? '').trim() === suggestion;
                            return (
                              <Button
                                key={suggestion}
                                type="button"
                                size="sm"
                                variant={isPicked ? 'primary' : 'secondary'}
                                label={suggestion}
                                onClick={() => {
                                  setAnswers((prev) => ({
                                    ...prev,
                                    [activeQuestion.id]: suggestion,
                                  }));
                                  setReplyBuildError(null);
                                }}
                              />
                            );
                          },
                        )}
                      </HStack>
                    </VStack>

                    <TextArea
                      label="Your answer"
                      isLabelHidden
                      rows={3}
                      width="100%"
                      value={answers[activeQuestion.id] ?? ''}
                      onChange={(value) => {
                        setAnswers((prev) => ({
                          ...prev,
                          [activeQuestion.id]: value,
                        }));
                        setReplyBuildError(null);
                      }}
                      placeholder="Tap a quick option above or type in your own words…"
                    />

                    <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                      <Button
                        type="button"
                        variant="ghost"
                        label="Back"
                        isDisabled={currentStep === 0}
                        onClick={() => {
                          setCurrentStep((prev) => Math.max(0, prev - 1));
                        }}
                      />
                      <HStack gap={2}>
                        <Button
                          type="button"
                          variant="secondary"
                          label="Skip"
                          onClick={() => {
                            setCurrentStep((prev) => Math.min(totalQuestions, prev + 1));
                          }}
                        />
                        <Button
                          type="button"
                          variant="primary"
                          label={
                            currentStep + 1 >= totalQuestions ? 'Review answers' : 'Next question'
                          }
                          onClick={() => {
                            setCurrentStep((prev) => Math.min(totalQuestions, prev + 1));
                          }}
                        />
                      </HStack>
                    </HStack>
                  </VStack>
                </motion.div>
              ) : (
                <motion.div
                  key="review-step"
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -10 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: 'easeOut' }}
                >
                  <VStack gap={4}>
                    <VStack gap={1}>
                      <Heading level={3}>Quick check before sending</Heading>
                      <Text type="supporting" color="secondary">
                        Review your answers below, edit any item if needed, then create your reply
                        code to send back.
                      </Text>
                    </VStack>

                    <List hasDividers edge="flush">
                      {visibleQuestions.map((question, idx) => {
                        const value = (answers[question.id] ?? '').trim();
                        return (
                          <ListItem
                            key={question.id}
                            itemKey={question.id}
                            label={question.text}
                            description={value.length > 0 ? value : 'Skipped (can discuss later)'}
                            endContent={
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                label="Edit"
                                onClick={() => {
                                  setCurrentStep(idx);
                                  setReplyOutput(null);
                                }}
                              />
                            }
                          />
                        );
                      })}
                    </List>

                    {replyBuildError ? (
                      <Banner
                        status="error"
                        role="alert"
                        title={replyBuildError}
                        collapsible={false}
                      />
                    ) : null}

                    <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                      <Button
                        type="button"
                        variant="ghost"
                        label="Back"
                        onClick={() => {
                          setCurrentStep(Math.max(0, totalQuestions - 1));
                        }}
                      />
                      <Button
                        type="button"
                        variant="primary"
                        label={tr('clientLink.buildReplyButton')}
                        onClick={handleBuildReplyCode}
                      />
                    </HStack>
                  </VStack>
                </motion.div>
              )}
            </AnimatePresence>

            {replyOutput ? (
              <Card variant="muted" padding={4} aria-labelledby={`${baseId}-reply-result-heading`}>
                <VStack gap={3}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Heading level={4} id={`${baseId}-reply-result-heading`}>
                      {tr('clientLink.replyResultHeading')}
                    </Heading>
                    <Badge label={String(replyOutput.totalParts)} variant="info" />
                  </HStack>

                  {replyOutput.totalParts === 1 ? (
                    <VStack gap={3}>
                      <Text type="supporting" color="secondary">
                        {tr('clientLink.singlePartNote')}
                      </Text>
                      <TextArea
                        label={tr('clientLink.replyResultHeading')}
                        isLabelHidden
                        isReadOnly
                        rows={3}
                        width="100%"
                        value={replyOutput.fullCode}
                      />
                      <HStack gap={2}>
                        <Button
                          variant="primary"
                          icon={<Icon icon="copy" size="sm" />}
                          label={tr('clientLink.copyFullCode')}
                          onClick={() => {
                            void handleCopyText(replyOutput.fullCode);
                          }}
                        />
                      </HStack>
                    </VStack>
                  ) : (
                    <VStack gap={3}>
                      <Text type="supporting" color="secondary">
                        {tr('clientLink.multiPartNote', {
                          total: replyOutput.totalParts,
                        })}
                      </Text>
                      <HStack gap={2}>
                        <Button
                          variant="primary"
                          icon={<Icon icon="copy" size="sm" />}
                          label={tr('clientLink.copyAllParts')}
                          onClick={() => {
                            void handleCopyText(replyOutput.parts.join('\n'));
                          }}
                        />
                      </HStack>
                      <List listStyle="decimal" hasDividers edge="flush">
                        {replyOutput.parts.map((part, idx) => {
                          const partNum = idx + 1;
                          return (
                            <ListItem
                              key={partNum}
                              label={
                                <VStack gap={2}>
                                  <TextArea
                                    label={tr('clientLink.partLabel', {
                                      index: partNum,
                                      total: replyOutput.totalParts,
                                    })}
                                    isReadOnly
                                    rows={2}
                                    width="100%"
                                    value={part}
                                  />
                                  <HStack gap={2}>
                                    <Button
                                      variant="secondary"
                                      size="sm"
                                      icon={<Icon icon="copy" size="sm" />}
                                      label={tr('clientLink.copyPart', {
                                        index: partNum,
                                        total: replyOutput.totalParts,
                                      })}
                                      onClick={() => {
                                        void handleCopyText(part);
                                      }}
                                    />
                                  </HStack>
                                </VStack>
                              }
                            />
                          );
                        })}
                      </List>
                    </VStack>
                  )}

                  {copyStatus ? (
                    <Banner status="success" role="status" title={copyStatus} collapsible={false} />
                  ) : null}
                </VStack>
              </Card>
            ) : null}
          </VStack>
        </Card>
      )}

      <Card padding={4} aria-labelledby={`${baseId}-freelancer-heading`}>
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
                {isApplying ? <Skeleton height={36} width="100%" radius={2} index={0} /> : null}
                <HStack gap={2}>
                  <Button
                    type="submit"
                    variant="primary"
                    label={tr('clientLink.applyReplyButton')}
                    isDisabled={!store || !project || isApplying}
                    isLoading={isApplying}
                  />
                </HStack>
              </VStack>
            </form>

            {applyError ? (
              <Banner status="error" role="alert" title={applyError} collapsible={false} />
            ) : null}
            {applyStatus ? (
              <Banner status="success" role="status" title={applyStatus} collapsible={false} />
            ) : null}
          </VStack>
        </Collapsible>
      </Card>
    </VStack>
  );
}
