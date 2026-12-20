import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import { createTranslator } from '@/i18n';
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

/* TODO(ui-brief): awaiting user instructions (AGENTS.md §2.9) */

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
    if (typeof navigator === 'undefined' || typeof navigator.clipboard.writeText !== 'function') {
      setCopyStatus(tr('common.copyUnavailable'));
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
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
    <section aria-labelledby={`${baseId}-title`}>
      {/* TODO(ui-brief): awaiting user instructions */}
      <header>
        <h2 id={`${baseId}-title`}>{tr('clientLink.title')}</h2>
        <p>{tr('clientLink.subtitle')}</p>
      </header>

      <aside aria-labelledby={`${baseId}-privacy-heading`}>
        <h3 id={`${baseId}-privacy-heading`}>{tr('clientLink.privacyHeading')}</h3>
        <p>{CLIENT_LINK_PRIVACY_WARNING}</p>
        <p>{tr('clientLink.privacyBody')}</p>
      </aside>

      <section aria-labelledby={`${baseId}-load-heading`}>
        <h3 id={`${baseId}-load-heading`}>{tr('clientLink.loadSectionTitle')}</h3>
        <form onSubmit={handleLoadQuestions}>
          <div>
            <label htmlFor={`${baseId}-hash-input`}>{tr('clientLink.hashInputLabel')}</label>
            <input
              id={`${baseId}-hash-input`}
              type="text"
              value={hashInput}
              onChange={(event) => {
                setHashInput(event.target.value);
              }}
              placeholder="#q=..."
            />
          </div>
          <button type="submit">{tr('clientLink.loadButton')}</button>
        </form>

        {decodeError ? <p role="alert">{decodeError}</p> : null}
        {!decodedPayload && !decodeError ? <p>{tr('clientLink.emptyLinkInfo')}</p> : null}

        {decodedPayload ? (
          <form onSubmit={handleBuildReplyCode}>
            <fieldset>
              <legend>
                {decodedPayload.projectTitle
                  ? `${tr('clientLink.projectTitleLabel')}: ${decodedPayload.projectTitle}`
                  : `${tr('clientLink.projectTitleLabel')}: ${decodedPayload.projectId}`}
              </legend>
              <p>
                {tr('clientLink.questionCountLabel', {
                  count: visibleQuestions.length,
                  max: MAX_CLIENT_QUESTIONS,
                })}
              </p>

              {visibleQuestions.map((question, index) => {
                const inputId = `${baseId}-q-${question.id}`;
                return (
                  <div key={question.id}>
                    <label htmlFor={inputId}>
                      <span>{`${String(index + 1)}. ${question.text}`}</span>
                      {question.slot ? (
                        <span>{` (${tr('clientLink.slotLabel', { slot: question.slot })})`}</span>
                      ) : null}
                    </label>
                    <textarea
                      id={inputId}
                      rows={2}
                      value={answers[question.id] ?? ''}
                      onChange={(event) => {
                        const value = event.target.value;
                        setAnswers((prev) => ({
                          ...prev,
                          [question.id]: value,
                        }));
                      }}
                      placeholder={tr('clientLink.answerPlaceholder')}
                    />
                  </div>
                );
              })}
            </fieldset>

            {replyBuildError ? <p role="alert">{replyBuildError}</p> : null}

            <button type="submit">{tr('clientLink.buildReplyButton')}</button>
          </form>
        ) : null}

        {replyOutput ? (
          <section aria-labelledby={`${baseId}-reply-result-heading`}>
            <h4 id={`${baseId}-reply-result-heading`}>{tr('clientLink.replyResultHeading')}</h4>
            {replyOutput.totalParts === 1 ? (
              <div>
                <p>{tr('clientLink.singlePartNote')}</p>
                <textarea
                  aria-label={tr('clientLink.replyResultHeading')}
                  readOnly
                  rows={3}
                  value={replyOutput.fullCode}
                />
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyText(replyOutput.fullCode);
                  }}
                >
                  {tr('clientLink.copyFullCode')}
                </button>
              </div>
            ) : (
              <div>
                <p>
                  {tr('clientLink.multiPartNote', {
                    total: replyOutput.totalParts,
                  })}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyText(replyOutput.parts.join('\n'));
                  }}
                >
                  {tr('clientLink.copyAllParts')}
                </button>
                <ol>
                  {replyOutput.parts.map((part, idx) => {
                    const partNum = idx + 1;
                    return (
                      <li key={partNum}>
                        <label htmlFor={`${baseId}-part-${String(partNum)}`}>
                          {tr('clientLink.partLabel', {
                            index: partNum,
                            total: replyOutput.totalParts,
                          })}
                        </label>
                        <textarea
                          id={`${baseId}-part-${String(partNum)}`}
                          readOnly
                          rows={2}
                          value={part}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            void handleCopyText(part);
                          }}
                        >
                          {tr('clientLink.copyPart', {
                            index: partNum,
                            total: replyOutput.totalParts,
                          })}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
            {copyStatus ? <p role="status">{copyStatus}</p> : null}
          </section>
        ) : null}
      </section>

      <section aria-labelledby={`${baseId}-freelancer-heading`}>
        <h3 id={`${baseId}-freelancer-heading`}>{tr('clientLink.freelancerSectionTitle')}</h3>
        {!store || !project ? <p>{tr('clientLink.freelancerNoProject')}</p> : null}
        <form
          onSubmit={(event) => {
            void handleApplyReplyCode(event);
          }}
        >
          <div>
            <label htmlFor={`${baseId}-reply-code-input`}>
              {tr('clientLink.replyCodeInputLabel')}
            </label>
            <textarea
              id={`${baseId}-reply-code-input`}
              rows={4}
              value={replyCodeInput}
              onChange={(event) => {
                setReplyCodeInput(event.target.value);
              }}
              placeholder="BR1:..."
            />
          </div>
          <button type="submit" disabled={!store || !project || isApplying}>
            {tr('clientLink.applyReplyButton')}
          </button>
        </form>
        {applyError ? <p role="alert">{applyError}</p> : null}
        {applyStatus ? <p role="status">{applyStatus}</p> : null}
      </section>
    </section>
  );
}
