import type { ScopeTaskOutput, ScopeVerdict, SupportedLanguage } from '@/shared/schemas';
import { extractPoints } from './extract';
import { flagVagueTerms } from './label';
import { segment } from './segment';
import type { VerifiedClaim } from './verify';

/**
 * F17 (checkScopeChange), F18 (computeChangeOrderAmount, draftChangeOrder), F25 (revisionPolicy).
 * Governing spec: BP §7 (F17, F18, F25), §13.1, Fig 6.
 *
 * Change order pricing is strictly deterministic code:
 * `hours * hourlyRate + (includeExtraRound ? extraRoundFee : 0)`.
 * AI never sets a price or number.
 */

export interface ChangeOrderAmountInput {
  hours: number;
  hourlyRate: number;
  includeExtraRound?: boolean;
  extraRoundFee?: number;
}

export interface ChangeOrderAmountResult {
  hours: number;
  hourlyRate: number;
  baseAmount: number;
  extraRoundFee: number;
  totalAmount: number;
  formula: string;
}

export interface RevisionPolicyInput {
  revisionRounds: number;
  extraRoundFee: number;
  currency?: string;
  language?: SupportedLanguage;
}

export interface DraftChangeOrderInput {
  item: string;
  quote: string;
  hours: number;
  hourlyRate: number;
  currency: string;
  includeExtraRound?: boolean;
  extraRoundFee?: number;
  revisionRounds?: number;
  language?: SupportedLanguage;
}

export interface ChangeOrderDraft {
  item: string;
  quote: string;
  currency: string;
  amount: ChangeOrderAmountResult;
  revisionPolicyText?: string;
  text: string;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'for',
  'to',
  'of',
  'in',
  'on',
  'with',
  'is',
  'are',
  'we',
  'i',
  'you',
  'my',
  'our',
  'this',
  'that',
  'can',
  'please',
  'need',
  'want',
  'also',
  'add',
]);

const NEW_ADDITION_CUE_RE =
  /\b(?:also\s+add|add\s+(?:a|an|new)|include\s+(?:a|an|new)|extra|additional|one\s+more|can\s+we\s+add|we\s+also\s+need|instead\s+of|change\s+the|new\s+(?:page|feature|section|module)|venum|chahiye)\b/i;

function assertValidNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite non-negative number`);
  }
}

/**
 * F18: Compute change order amount deterministically:
 * `hours * hourlyRate + (includeExtraRound ? extraRoundFee : 0)`
 */
export function computeChangeOrderAmount(input: ChangeOrderAmountInput): ChangeOrderAmountResult {
  const { hours, hourlyRate, includeExtraRound = false, extraRoundFee = 0 } = input;
  assertValidNonNegative(hours, 'hours');
  assertValidNonNegative(hourlyRate, 'hourlyRate');
  assertValidNonNegative(extraRoundFee, 'extraRoundFee');

  const baseAmount = hours * hourlyRate;
  const appliedExtraFee = includeExtraRound ? extraRoundFee : 0;
  const totalAmount = baseAmount + appliedExtraFee;

  const formula = includeExtraRound
    ? `${String(hours)} hrs × ${String(hourlyRate)} + ${String(appliedExtraFee)} (extra round) = ${String(totalAmount)}`
    : `${String(hours)} hrs × ${String(hourlyRate)} = ${String(totalAmount)}`;

  return {
    hours,
    hourlyRate,
    baseAmount,
    extraRoundFee: appliedExtraFee,
    totalAmount,
    formula,
  };
}

/**
 * F25: Build standard revision policy text in the selected language.
 */
export function revisionPolicy(input: RevisionPolicyInput): string {
  const { revisionRounds, extraRoundFee, currency = 'INR', language = 'en' } = input;
  assertValidNonNegative(revisionRounds, 'revisionRounds');
  assertValidNonNegative(extraRoundFee, 'extraRoundFee');

  if (language === 'ta') {
    return `இதில் ${String(revisionRounds)} சுற்று திருத்தங்கள் (revisions) அடங்கும். கூடுதல் சுற்றுகளுக்கு ஒரு சுற்றுக்கு ${currency} ${String(extraRoundFee)} கட்டணம் வசூலிக்கப்படும்.`;
  }
  if (language === 'hi') {
    return `इसमें ${String(revisionRounds)} राउंड के संशोधन (revisions) शामिल हैं। अतिरिक्त राउंड के लिए ${currency} ${String(extraRoundFee)} प्रति राउंड शुल्क लगेगा।`;
  }
  if (language === 'tanglish') {
    return `Idhula ${String(revisionRounds)} rounds revisions serndhadhu. Extra round venum na ${currency} ${String(extraRoundFee)} per round aagum.`;
  }
  if (language === 'hinglish') {
    return `Ismein ${String(revisionRounds)} rounds revisions shamil hain. Extra round ke liye ${currency} ${String(extraRoundFee)} per round charge lagega.`;
  }

  return `Includes ${String(revisionRounds)} rounds of revisions. Additional rounds are billed at ${currency} ${String(extraRoundFee)} per round.`;
}

/**
 * F18: Draft a localized change order text using deterministic arithmetic.
 */
export function draftChangeOrder(input: DraftChangeOrderInput): ChangeOrderDraft {
  const language = input.language ?? 'en';
  const amount = computeChangeOrderAmount({
    hours: input.hours,
    hourlyRate: input.hourlyRate,
    ...(input.includeExtraRound !== undefined
      ? { includeExtraRound: input.includeExtraRound }
      : {}),
    ...(input.extraRoundFee !== undefined ? { extraRoundFee: input.extraRoundFee } : {}),
  });

  const revisionText =
    input.revisionRounds !== undefined && input.extraRoundFee !== undefined
      ? revisionPolicy({
          revisionRounds: input.revisionRounds,
          extraRoundFee: input.extraRoundFee,
          currency: input.currency,
          language,
        })
      : undefined;

  let text: string;
  if (language === 'ta') {
    text = [
      `மாற்றக் கோரிக்கை (Change Order): ${input.item}`,
      `மேற்கோள்: "${input.quote}"`,
      `மதிப்பீடு: ${input.currency} ${String(amount.totalAmount)} (${amount.formula})`,
      ...(revisionText !== undefined ? [revisionText] : []),
    ].join('\n');
  } else if (language === 'hi') {
    text = [
      `चेंज ऑर्डर (Change Order): ${input.item}`,
      `क्लाइंट संदेश: "${input.quote}"`,
      `कुल राशि: ${input.currency} ${String(amount.totalAmount)} (${amount.formula})`,
      ...(revisionText !== undefined ? [revisionText] : []),
    ].join('\n');
  } else if (language === 'tanglish') {
    text = [
      `Change Order: ${input.item}`,
      `Client quote: "${input.quote}"`,
      `Amount: ${input.currency} ${String(amount.totalAmount)} (${amount.formula})`,
      ...(revisionText !== undefined ? [revisionText] : []),
    ].join('\n');
  } else if (language === 'hinglish') {
    text = [
      `Change Order: ${input.item}`,
      `Client quote: "${input.quote}"`,
      `Amount: ${input.currency} ${String(amount.totalAmount)} (${amount.formula})`,
      ...(revisionText !== undefined ? [revisionText] : []),
    ].join('\n');
  } else {
    text = [
      `Change Order: ${input.item}`,
      `Client request quote: "${input.quote}"`,
      `Amount: ${input.currency} ${String(amount.totalAmount)} (${amount.formula})`,
      ...(revisionText !== undefined ? [revisionText] : []),
    ].join('\n');
  }

  return {
    item: input.item,
    quote: input.quote,
    currency: input.currency,
    amount,
    ...(revisionText !== undefined ? { revisionPolicyText: revisionText } : {}),
    text,
  };
}

function tokenizeKeywords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const out = new Set<string>();
  for (const w of words) {
    if (w.length >= 3 && !STOP_WORDS.has(w)) {
      out.add(w);
    }
  }
  return out;
}

/**
 * F17: Offline rule-based check comparing a new client message against the latest
 * agreed scope snapshot. Returns a verdict, a verbatim quote from `newMessage`, and reason.
 */
export function checkScopeChange(
  newMessage: string,
  snapshotClaims: readonly VerifiedClaim[],
  language: SupportedLanguage = 'en',
): ScopeTaskOutput {
  const trimmed = newMessage.trim();
  if (trimmed.length === 0) {
    return {
      verdict: 'ambiguous',
      quote: '',
      reason: 'Empty message cannot be evaluated against the scope snapshot.',
    };
  }

  const confirmedSnapshot = snapshotClaims.filter((c) => c.label === 'Confirmed');
  const snapshotKeywords = new Set<string>();
  for (const claim of confirmedSnapshot) {
    for (const kw of tokenizeKeywords(`${claim.point} ${claim.quote}`)) {
      snapshotKeywords.add(kw);
    }
  }

  const segments = segment(trimmed, language);
  const firstSegment = segments[0];
  const quote = firstSegment ? firstSegment.text : trimmed;

  const extracted = extractPoints(segments, language);
  const vague = flagVagueTerms(trimmed, language);
  const msgKeywords = tokenizeKeywords(trimmed);

  let overlapCount = 0;
  const novelKeywords: string[] = [];
  for (const kw of msgKeywords) {
    if (snapshotKeywords.has(kw)) {
      overlapCount += 1;
    } else {
      novelKeywords.push(kw);
    }
  }

  const hasNewDeliverable = extracted.some(
    (p) =>
      (p.slot === 'pages' || p.slot === 'features' || p.point.startsWith('Deliverable:')) &&
      [...tokenizeKeywords(p.quote)].some((kw) => !snapshotKeywords.has(kw)),
  );

  let verdict: ScopeVerdict;
  let reason: string;

  const hasAdditionCue = NEW_ADDITION_CUE_RE.test(trimmed);
  if (
    (hasAdditionCue || (hasNewDeliverable && overlapCount === 0)) &&
    novelKeywords.length > 0
  ) {
    verdict = 'out_of_scope';
    reason = `Message requests additions not present in the confirmed snapshot (${novelKeywords.slice(0, 5).join(', ')}).`;
  } else if (vague.length > 0 && overlapCount === 0) {
    verdict = 'ambiguous';
    reason = `Message uses vague wording (${vague.map((f) => f.matchedText).join(', ')}) without clear mapping to snapshot scope.`;
  } else if (overlapCount > 0 && !hasAdditionCue) {
    verdict = 'in_scope';
    reason = 'Message aligns with items already confirmed in the scope snapshot.';
  } else {
    verdict = 'ambiguous';
    reason = 'Message does not clearly match confirmed scope; freelancer decision needed.';
  }

  return {
    verdict,
    quote,
    reason,
  };
}
