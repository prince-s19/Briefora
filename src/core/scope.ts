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
  'was',
  'were',
  'be',
  'we',
  'i',
  'you',
  'my',
  'our',
  'your',
  'this',
  'that',
  'these',
  'those',
  'can',
  'could',
  'would',
  'should',
  'will',
  'please',
  'need',
  'want',
  'also',
  'add',
  'added',
  'hey',
  'hi',
  'hello',
  'thanks',
  'thank',
  'from',
  'into',
  'same',
  'about',
  'after',
  'before',
  'actually',
  'few',
  'some',
  'just',
  'have',
  'been',
  'without',
  'while',
  'where',
  'when',
  'what',
  'which',
]);

const NEW_ADDITION_CUE_RE =
  /\b(?:also\s+add|add\s+(?:a|an|new)|added\s+into|include\s+(?:a|an|new)|extra|additional|one\s+more|can\s+we\s+add|can\s+we\s+squeeze|we\s+also\s+need|instead\s+of|change\s+the|new\s+(?:page|feature|section|module)|venum|chahiye)\b/i;

const BARE_GREETING_RE =
  /^(?:(?:hey|hi|hello|hiya|yo|dear\s+[a-z]+|good\s+(?:morning|afternoon|evening)|namaste|vanakkam|thanks|thank\s+you|thx|cheers|regards|ok|okay|sure|got\s+it|sounds\s+good)\b[\s,!.]*)+$/i;

const SCOPE_METADATA_LINE_RE =
  /^(?:from|to|subject|cc|bcc|sent|date|follow-?up\s+message|scope\s+change\s+reference)\s*(?:[:(]|$)/i;

const LIST_ITEM_MARKER_RE = /^(?:\d{1,2}[.)]\s+|[-*•–—]\s+)/;
const INLINE_NUMBERED_START_RE = /(?:^|[\n\r]+|\s+)(?=\d{1,2}[.)]\s+\S)/g;

interface ScopeItemSpan {
  text: string;
  start: number;
  end: number;
  isListItem: boolean;
}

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

function isGreetingOrMetadata(text: string): boolean {
  const t = text.trim();
  return t.length === 0 || BARE_GREETING_RE.test(t) || SCOPE_METADATA_LINE_RE.test(t);
}

/**
 * Extract numbered (`1. ...`, `2) ...`) and bulleted (`- ...`, `* ...`, `• ...`) items
 * from `text` with exact `[start, end)` offsets, supporting both multiline and inline lists.
 */
function extractListItems(text: string): ScopeItemSpan[] {
  const items: ScopeItemSpan[] = [];
  let lineStart = 0;

  while (lineStart < text.length) {
    const newlineIdx = text.indexOf('\n', lineStart);
    const lineEnd = newlineIdx === -1 ? text.length : newlineIdx;
    const rawLine = text.slice(lineStart, lineEnd);
    const leadWs = rawLine.length - rawLine.trimStart().length;
    const trimmedLine = rawLine.trim();

    if (trimmedLine.length > 0) {
      const contentStart = lineStart + leadWs;
      const contentEnd = contentStart + trimmedLine.length;

      // Find any numbered item markers (`1. `, `2) `, etc.) on the line, even after intro text
      // such as "Hello! 1. Razorpay payment gateway 2. WhatsApp cart".
      const numberedStarts: number[] = [];
      const re = new RegExp(INLINE_NUMBERED_START_RE.source, 'g');
      let match = re.exec(trimmedLine);
      while (match !== null) {
        const pos = match.index + match[0].length;
        numberedStarts.push(pos);
        if (match[0].length === 0) {
          re.lastIndex += 1;
        }
        match = re.exec(trimmedLine);
      }

      if (numberedStarts.length >= 2 || (numberedStarts.length === 1 && numberedStarts[0] === 0)) {
        const boundaries = [...numberedStarts, trimmedLine.length];
        for (let i = 0; i < boundaries.length - 1; i += 1) {
          const relStart = boundaries[i] ?? 0;
          const relEnd = boundaries[i + 1] ?? trimmedLine.length;
          const slice = trimmedLine.slice(relStart, relEnd);
          const subLead = slice.length - slice.trimStart().length;
          const subTrim = slice.trim();
          if (subTrim.length > 0 && LIST_ITEM_MARKER_RE.test(subTrim)) {
            items.push({
              text: subTrim,
              start: contentStart + relStart + subLead,
              end: contentStart + relStart + subLead + subTrim.length,
              isListItem: true,
            });
          }
        }
      } else if (LIST_ITEM_MARKER_RE.test(trimmedLine)) {
        items.push({
          text: trimmedLine,
          start: contentStart,
          end: contentEnd,
          isListItem: true,
        });
      }
    }

    lineStart = newlineIdx === -1 ? text.length : newlineIdx + 1;
  }

  return items;
}

function summarizeListItem(itemText: string): string {
  return itemText
    .replace(LIST_ITEM_MARKER_RE, '')
    .replace(/\s+/g, ' ')
    .replace(/[.!?;]+$/g, '')
    .trim()
    .slice(0, 72);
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
  const meaningfulSegments = segments.filter((s) => !isGreetingOrMetadata(s.text));
  const listItems = extractListItems(trimmed);
  const hasAdditionCue = NEW_ADDITION_CUE_RE.test(trimmed);

  // Evaluate every numbered/bulleted item independently so multi-item additions are all caught
  const addedListItems: ScopeItemSpan[] = [];
  for (const item of listItems) {
    const itemBody = item.text.replace(LIST_ITEM_MARKER_RE, '').trim();
    if (isGreetingOrMetadata(itemBody)) continue;

    const itemKeywords = tokenizeKeywords(itemBody);
    if (itemKeywords.size === 0) continue;

    let itemOverlap = 0;
    const itemNovel: string[] = [];
    for (const kw of itemKeywords) {
      if (snapshotKeywords.has(kw)) {
        itemOverlap += 1;
      } else {
        itemNovel.push(kw);
      }
    }

    const itemSegments = segment(itemBody, language);
    const itemExtracted = extractPoints(itemSegments, language);
    const itemHasNewDeliverable = itemExtracted.some(
      (p) =>
        (p.slot === 'pages' || p.slot === 'features' || p.point.startsWith('Deliverable:')) &&
        [...tokenizeKeywords(p.quote)].some((kw) => !snapshotKeywords.has(kw)),
    );
    const itemHasAdditionCue = NEW_ADDITION_CUE_RE.test(itemBody);
    const mostlyNovel = itemNovel.length >= 2 && itemNovel.length / itemKeywords.size >= 0.5;

    if (
      itemNovel.length > 0 &&
      (itemOverlap === 0 ||
        itemHasAdditionCue ||
        itemHasNewDeliverable ||
        (hasAdditionCue && mostlyNovel) ||
        mostlyNovel)
    ) {
      addedListItems.push(item);
    }
  }

  // Pick a meaningful fallback quote — never a bare greeting ("Hey!", "Hi", "Thanks")
  // when meaningful requirement text exists in the message.
  const firstMeaningfulSegment = meaningfulSegments[0] ?? segments[0];
  const defaultQuote = firstMeaningfulSegment ? firstMeaningfulSegment.text : trimmed;

  const extracted = extractPoints(
    meaningfulSegments.length > 0 ? meaningfulSegments : segments,
    language,
  );
  const analysisText =
    meaningfulSegments.length > 0 ? meaningfulSegments.map((s) => s.text).join(' ') : trimmed;
  const vague = flagVagueTerms(analysisText, language);
  const msgKeywords = tokenizeKeywords(analysisText);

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
  let quote = defaultQuote;
  let reason: string;

  const firstAddedItem = addedListItems[0];
  const lastAddedItem = addedListItems[addedListItems.length - 1];
  if (firstAddedItem !== undefined && lastAddedItem !== undefined) {
    verdict = 'out_of_scope';
    const combinedSpan = trimmed.slice(firstAddedItem.start, lastAddedItem.end);
    quote = combinedSpan.length <= 360 ? combinedSpan : firstAddedItem.text;
    const itemSummaries = addedListItems.map((item) => summarizeListItem(item.text));
    const singleSummary = itemSummaries[0] ?? summarizeListItem(firstAddedItem.text);
    reason =
      addedListItems.length === 1
        ? `Message requests addition not present in the confirmed snapshot: ${singleSummary}.`
        : `Message requests ${String(addedListItems.length)} additions not present in the confirmed snapshot: ${itemSummaries.join('; ')}.`;
  } else if (
    (hasAdditionCue || (hasNewDeliverable && overlapCount === 0)) &&
    novelKeywords.length > 0
  ) {
    verdict = 'out_of_scope';
    const additionSegment =
      meaningfulSegments.find((s) => NEW_ADDITION_CUE_RE.test(s.text)) ??
      meaningfulSegments.find((s) =>
        [...tokenizeKeywords(s.text)].some((kw) => !snapshotKeywords.has(kw)),
      );
    quote = additionSegment ? additionSegment.text : defaultQuote;
    reason = `Message requests additions not present in the confirmed snapshot (${novelKeywords.slice(0, 8).join(', ')}).`;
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
