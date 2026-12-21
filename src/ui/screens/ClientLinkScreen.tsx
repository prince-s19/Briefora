import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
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

export function ClientLinkScreen({
  store,
  project,
  initialHash,
  onReplyApplied,
  uiLanguage = 'en',
}: ClientLinkScreenProps) {
  const tr = createTranslator(uiLanguage);
  const baseId = useId();

  const [hashInput, setHashInput] = useState<string>(() =>
    shouldAutoDecodeHash(initialHash) ? initialHash : '',
  );
  const [decodedPayload, setDecodedPayload] = useState<ClientLinkPayload | null>(
    () => decodeInitialState(initialHash).payload,
  );
  const [decodeError, setDecodeError] = useState<string | null>(
    () => decodeInitialState(initialHash).error,
  );

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [replyBuildError, setReplyBuildError] = useState<string | null>(null);
  const [replyOutput, setReplyOutput] = useState<ReplyCodeOutput | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const [replyCodeInput, setReplyCodeInput] = useState<string>('');
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applyStatus, setApplyStatus] = useState<string | null>(null);
  const [isApplying, setIsApplying] = useState<boolean>(false);

  useEffect(() => {
    if (!shouldAutoDecodeHash(initialHash)) {
      return;
    }
    setHashInput(initialHash);
    const next = decodeInitialState(initialHash);
    setDecodedPayload(next.payload);
    setDecodeError(next.error);
    setAnswers({});
    setReplyOutput(null);
    setReplyBuildError(null);
  }, [initialHash]);

  const handleLoadQuestions = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCopyStatus(null);
    setReplyOutput(null);
    setReplyBuildError(null);

    const result = decodeClientLinkFromHash(hashInput);
    if (result.ok) {
      setDecodedPayload(result.data);
      setDecodeError(null);
      setAnswers({});
    } else {
      setDecodedPayload(null);
      setDecodeError(result.error);
    }
  };

  const handleBuildReplyCode = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCopyStatus(null);
    setReplyBuildError(null);

    if (!decodedPayload) {
      return;
    }

    const visibleQuestions = decodedPayload.questions.slice(0, MAX_CLIENT_QUESTIONS);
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

  const visibleQuestions = decodedPayload
    ? decodedPayload.questions.slice(0, MAX_CLIENT_QUESTIONS)
    : [];

  return (
    <VStack as="section" gap={5} aria-labelledby={`${baseId}-title`}>
      <VStack as="header" gap={2}>
        <Heading level={2} id={`${baseId}-title`}>
          {tr('clientLink.title')}
        </Heading>
        <Text color="secondary">{tr('clientLink.subtitle')}</Text>
      </VStack>

      <VStack as="aside" aria-labelledby={`${baseId}-privacy-heading`}>
        <Banner
          status="warning"
          title={tr('clientLink.privacyHeading')}
          description={CLIENT_LINK_PRIVACY_WARNING}
          collapsible={false}
        >
          <Text type="supporting">{tr('clientLink.privacyBody')}</Text>
        </Banner>
      </VStack>

      <Card padding={4} aria-labelledby={`${baseId}-load-heading`}>
        <VStack gap={4}>
          <Heading level={3} id={`${baseId}-load-heading`}>
            {tr('clientLink.loadSectionTitle')}
          </Heading>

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

          {!decodedPayload && !decodeError ? (
            <Card variant="muted" padding={3}>
              <HStack gap={2} vAlign="center">
                <Icon icon="info" color="secondary" size="sm" />
                <Text color="secondary">{tr('clientLink.emptyLinkInfo')}</Text>
              </HStack>
            </Card>
          ) : null}

          {decodedPayload ? (
            <form onSubmit={handleBuildReplyCode}>
              <VStack as="fieldset" gap={4}>
                <VStack gap={2}>
                  <legend>
                    <Text as="h3" type="large" weight="semibold">
                      {decodedPayload.projectTitle
                        ? `${tr('clientLink.projectTitleLabel')}: ${decodedPayload.projectTitle}`
                        : `${tr('clientLink.projectTitleLabel')}: ${decodedPayload.projectId}`}
                    </Text>
                  </legend>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Badge label={String(visibleQuestions.length)} variant="info" />
                    <Text type="supporting" color="secondary">
                      {tr('clientLink.questionCountLabel', {
                        count: visibleQuestions.length,
                        max: MAX_CLIENT_QUESTIONS,
                      })}
                    </Text>
                  </HStack>
                </VStack>

                <VStack gap={3}>
                  {visibleQuestions.map((question, index) => (
                    <TextArea
                      key={question.id}
                      label={`${String(index + 1)}. ${question.text}`}
                      description={
                        question.slot
                          ? tr('clientLink.slotLabel', { slot: question.slot })
                          : undefined
                      }
                      rows={2}
                      width="100%"
                      value={answers[question.id] ?? ''}
                      onChange={(value) => {
                        setAnswers((prev) => ({
                          ...prev,
                          [question.id]: value,
                        }));
                      }}
                      placeholder={tr('clientLink.answerPlaceholder')}
                    />
                  ))}
                </VStack>

                {replyBuildError ? (
                  <Banner status="error" role="alert" title={replyBuildError} collapsible={false} />
                ) : null}

                <HStack gap={2}>
                  <Button
                    type="submit"
                    variant="primary"
                    label={tr('clientLink.buildReplyButton')}
                  />
                </HStack>
              </VStack>
            </form>
          ) : null}

          {replyOutput ? (
            <Card variant="muted" padding={3} aria-labelledby={`${baseId}-reply-result-heading`}>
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

      <Card padding={4} aria-labelledby={`${baseId}-freelancer-heading`}>
        <VStack gap={3}>
          <Heading level={3} id={`${baseId}-freelancer-heading`}>
            {tr('clientLink.freelancerSectionTitle')}
          </Heading>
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
      </Card>
    </VStack>
  );
}
