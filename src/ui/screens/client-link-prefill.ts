import type { ClaimLabel, TemplateSlot } from '@/shared/schemas';
import { deriveQuestionOptions, MAX_CLIENT_QUESTIONS } from '@/services/share';

interface ClientLinkPrefillQuestion {
  id?: string;
  question: string;
  slot?: TemplateSlot;
  sourceLabel?: 'Unclear' | 'Missing';
  sourceQuote?: string;
}

interface ClientLinkPrefillClaim {
  label: ClaimLabel;
  point: string;
  quote: string;
  reason: string;
  slot?: TemplateSlot;
}

export function buildPrefilledQuestionsFromAnalysis(
  questions: readonly ClientLinkPrefillQuestion[],
  claims: readonly ClientLinkPrefillClaim[],
) {
  const unresolvedClaims = claims.filter(
    (claim) =>
      (claim.label === 'Unclear' || claim.label === 'Missing') &&
      (claim.quote.trim().length > 0 || claim.reason.trim().length > 0),
  );

  return questions.slice(0, MAX_CLIENT_QUESTIONS).map((question, index) => {
    const questionText = question.question.trim();
    const sourceQuote = question.sourceQuote?.trim();
    const matchingClaim =
      sourceQuote && sourceQuote.length > 0
        ? unresolvedClaims.find(
            (claim) =>
              claim.quote.trim() === sourceQuote &&
              (question.slot === undefined || claim.slot === question.slot) &&
              (question.sourceLabel === undefined || claim.label === question.sourceLabel),
          )
        : question.slot !== undefined
          ? unresolvedClaims.find(
              (claim) =>
                claim.slot === question.slot &&
                (question.sourceLabel === undefined || claim.label === question.sourceLabel),
            )
          : undefined;

    const doubtPhrase = matchingClaim?.quote.trim() ?? '';
    const doubtReason = matchingClaim?.reason.trim() ?? '';
    const slot = question.slot ?? matchingClaim?.slot;
    const options = deriveQuestionOptions(questionText, slot, doubtPhrase);

    return {
      id: question.id ?? `q${String(index + 1)}`,
      text: questionText,
      ...(slot !== undefined ? { slot } : {}),
      ...(doubtPhrase.length > 0 ? { doubtPhrase } : {}),
      ...(doubtReason.length > 0 ? { doubtReason } : {}),
      ...(options.length > 0 ? { options } : {}),
    };
  });
}
