import {
  ClaimLabelSchema,
  SupportedLanguageSchema,
  TemplateSlotSchema,
  type ClaimLabel,
  type ExtractedPoint,
  type SupportedLanguage,
  type TemplateSlot,
} from '@/shared/schemas';
import enLexiconRaw from './lexicon/en.json';
import hiLexiconRaw from './lexicon/hi.json';
import hinglishLexiconRaw from './lexicon/hinglish.json';
import taLexiconRaw from './lexicon/ta.json';
import tanglishLexiconRaw from './lexicon/tanglish.json';

/**
 * F07 (labelPoints) and F09 (flagVagueTerms).
 * Governing spec: BP §7 (F07, F09), §9, §10, Fig 4.
 *
 * Pure TypeScript. No DOM, network, or storage imports.
 */

export const ALL_TEMPLATE_SLOTS: readonly TemplateSlot[] = TemplateSlotSchema.options;

export interface LexiconEntry {
  word: string;
  language: SupportedLanguage;
  label: ClaimLabel;
  slot?: TemplateSlot;
  variants: string[];
  question?: string;
}

export interface VagueTermFlag {
  term: string;
  matchedText: string;
  start: number;
  end: number;
  language: SupportedLanguage;
  slot?: TemplateSlot;
  question: string;
  kind: 'vague_word' | 'relative_date';
}

export type CandidatePoint = ExtractedPoint;

export interface LabeledPoint extends ExtractedPoint {
  vagueFlags: VagueTermFlag[];
}

export interface LabelPointsOptions {
  language?: SupportedLanguage;
  includeMissingSlots?: boolean;
}

interface RawLexiconRow {
  word: string;
  language: string;
  label: string;
  slot?: string;
  variants: string[];
  question?: string;
}

function parseLexicon(rows: readonly RawLexiconRow[]): LexiconEntry[] {
  const result: LexiconEntry[] = [];
  for (const row of rows) {
    const language = SupportedLanguageSchema.parse(row.language);
    const label = ClaimLabelSchema.parse(row.label);
    const slot = row.slot !== undefined ? TemplateSlotSchema.parse(row.slot) : undefined;
    result.push({
      word: row.word,
      language,
      label,
      ...(slot !== undefined ? { slot } : {}),
      variants: [...row.variants],
      ...(row.question !== undefined ? { question: row.question } : {}),
    });
  }
  return result;
}

const LEXICON_BY_LANG: Record<SupportedLanguage, readonly LexiconEntry[]> = {
  en: parseLexicon(enLexiconRaw),
  ta: parseLexicon(taLexiconRaw),
  tanglish: parseLexicon(tanglishLexiconRaw),
  hi: parseLexicon(hiLexiconRaw),
  hinglish: parseLexicon(hinglishLexiconRaw),
};

const ALL_LEXICON_ENTRIES: readonly LexiconEntry[] = [
  ...LEXICON_BY_LANG.en,
  ...LEXICON_BY_LANG.ta,
  ...LEXICON_BY_LANG.tanglish,
  ...LEXICON_BY_LANG.hi,
  ...LEXICON_BY_LANG.hinglish,
];

const DEFAULT_VAGUE_QUESTION = 'Could you clarify this with a specific requirement or reference?';
const DEFAULT_DATE_QUESTION = 'What exact calendar date do you need this?';

const RELATIVE_DATE_PATTERNS: readonly { pattern: RegExp; term: string; question: string }[] = [
  {
    pattern:
      /\b(?:next|this|coming)\s+(?:week|month|year|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
    term: 'relative date',
    question: DEFAULT_DATE_QUESTION,
  },
  {
    pattern: /\bin\s+\d+\s+(?:days?|weeks?|months?)\b/gi,
    term: 'relative duration',
    question: DEFAULT_DATE_QUESTION,
  },
  {
    pattern:
      /\b(?:before|after|around|by)\s+(?:diwali|deepavali|pongal|eid|christmas|holi|onam|navratri|new\s+year)\b/gi,
    term: 'festival date',
    question: 'Festival dates shift every year—what exact calendar date is the launch target?',
  },
  {
    pattern: /\b(?:day\s+after\s+tomorrow|tomorrow|end\s+of\s+(?:the\s+)?(?:week|month))\b/gi,
    term: 'relative date',
    question: DEFAULT_DATE_QUESTION,
  },
];

const EXPLICIT_CALENDAR_DATE_RE =
  /\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+\d{4})?|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?)\b/i;

const EXPLICIT_CURRENCY_RE =
  /(?:₹|\$|€|£|\b(?:inr|rs\.?|rupees?|usd|dollars?|eur|euros?|gbp|pounds?|rooba|roobai|rubai|rupaiye|rupaye|rupya)\b|ரூபாய்|ரூ|रुपये|रुपए)/i;

const UNDEFINED_REFERENCE_RE =
  /\b(?:my\s+(?:cousin|friend|brother|sister|uncle|partner)|someone\s+else|somebody|same\s+as\s+(?:before|last\s+time)|like\s+(?:that|their|his|her)\s+(?:site|website|app))\b/i;

const HEDGED_CUE_RE =
  /\b(?:might|maybe|possibly|perhaps|probably|could\s+also|thinking\s+(?:of|about)|if\s+possible|not\s+(?:100%\s+)?sure|still\s+deciding|let\s+us\s+see|we(?:'ll|\s+will)\s+see)\b/i;

const MISSING_SLOT_INFO: Record<TemplateSlot, { point: string; reason: string }> = {
  pages: {
    point: 'No pages listed',
    reason: 'Template slot "pages" has no matching claim in the request',
  },
  features: {
    point: 'No features listed',
    reason: 'Template slot "features" has no matching claim in the request',
  },
  content_owner: {
    point: 'No content owner named',
    reason: 'Template slot "content_owner" has no matching claim in the request',
  },
  deadline: {
    point: 'No launch deadline stated',
    reason: 'Template slot "deadline" has no matching claim in the request',
  },
  revisions: {
    point: 'No revision rounds stated',
    reason: 'Template slot "revisions" has no matching claim in the request',
  },
  sign_off: {
    point: 'No sign-off owner stated',
    reason: 'Template slot "sign_off" has no matching claim in the request',
  },
  hosting: {
    point: 'No hosting owner stated',
    reason: 'Template slot "hosting" has no matching claim in the request',
  },
  domain: {
    point: 'No domain ownership stated',
    reason: 'Template slot "domain" has no matching claim in the request',
  },
  currency: {
    point: 'No currency stated',
    reason: 'Template slot "currency" has no matching claim in the request',
  },
  payment_trigger: {
    point: 'No payment trigger stated',
    reason: 'Template slot "payment_trigger" has no matching claim in the request',
  },
};

/**
 * Return lexicon entries for a given language, or all languages if omitted.
 */
export function getLexicon(language?: SupportedLanguage): readonly LexiconEntry[] {
  if (language !== undefined) {
    return LEXICON_BY_LANG[language];
  }
  return ALL_LEXICON_ENTRIES;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAsciiTerm(term: string): boolean {
  return /^[\x20-\x7E]+$/.test(term);
}

function buildTermRegex(term: string): RegExp {
  const escaped = escapeRegExp(term);
  if (isAsciiTerm(term)) {
    return new RegExp(`(?<![a-zA-Z0-9])${escaped}(?![a-zA-Z0-9])`, 'gi');
  }
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}`, 'giu');
}

function classifyKind(entry: LexiconEntry): 'vague_word' | 'relative_date' {
  if (entry.slot === 'deadline') {
    return 'relative_date';
  }
  return 'vague_word';
}

/**
 * F09: Flag vague terms and relative dates in `text` using the multilingual lexicons.
 * Checks the specified language plus English (for mixed-language requests), or all 5 lexicons when omitted.
 */
export function flagVagueTerms(text: string, language?: SupportedLanguage): VagueTermFlag[] {
  if (text.trim().length === 0) {
    return [];
  }

  const entries: LexiconEntry[] = [];
  if (language !== undefined) {
    entries.push(...LEXICON_BY_LANG[language]);
    if (language !== 'en') {
      entries.push(...LEXICON_BY_LANG.en);
    }
  } else {
    entries.push(...ALL_LEXICON_ENTRIES);
  }

  const rawFlags: VagueTermFlag[] = [];

  for (const entry of entries) {
    if (entry.label !== 'Unclear') continue;
    const forms = [entry.word, ...entry.variants];
    for (const form of forms) {
      if (form.trim().length === 0) continue;
      const re = buildTermRegex(form);
      let match = re.exec(text);
      while (match !== null) {
        const matchedText = match[0];
        rawFlags.push({
          term: entry.word,
          matchedText,
          start: match.index,
          end: match.index + matchedText.length,
          language: entry.language,
          ...(entry.slot !== undefined ? { slot: entry.slot } : {}),
          question: entry.question ?? DEFAULT_VAGUE_QUESTION,
          kind: classifyKind(entry),
        });
        if (matchedText.length === 0) {
          re.lastIndex += 1;
        }
        match = re.exec(text);
      }
    }
  }

  for (const rel of RELATIVE_DATE_PATTERNS) {
    const re = new RegExp(rel.pattern.source, rel.pattern.flags);
    let match = re.exec(text);
    while (match !== null) {
      const matchedText = match[0];
      rawFlags.push({
        term: rel.term,
        matchedText,
        start: match.index,
        end: match.index + matchedText.length,
        language: language ?? 'en',
        slot: 'deadline',
        question: rel.question,
        kind: 'relative_date',
      });
      if (matchedText.length === 0) {
        re.lastIndex += 1;
      }
      match = re.exec(text);
    }
  }

  // Deduplicate overlapping spans (prefer longer match, then earlier start)
  rawFlags.sort((a, b) => {
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  const accepted: VagueTermFlag[] = [];
  for (const flag of rawFlags) {
    const overlaps = accepted.some((f) => flag.start < f.end && flag.end > f.start);
    if (!overlaps) {
      accepted.push(flag);
    }
  }

  return accepted.sort((a, b) => a.start - b.start);
}

/**
 * Return true if the text contains an explicit calendar date (day + month, or numeric date).
 */
export function hasExplicitCalendarDate(text: string): boolean {
  return EXPLICIT_CALENDAR_DATE_RE.test(text);
}

/**
 * Return true if the text contains an explicit currency code, symbol, or unit.
 */
export function hasExplicitCurrency(text: string): boolean {
  return EXPLICIT_CURRENCY_RE.test(text);
}

/**
 * Return true if the text contains an undefined third-party or back-reference.
 */
export function hasUndefinedReference(text: string): boolean {
  return UNDEFINED_REFERENCE_RE.test(text);
}

/**
 * Return true if the text contains hedged or tentative phrasing
 * (e.g. "might", "maybe", "possibly", "could also", "thinking of", "if possible").
 */
export function hasHedgedCue(text: string): boolean {
  return HEDGED_CUE_RE.test(text);
}

/**
 * F07: Label candidate points as Confirmed, Unclear, or Missing using BP §9 rules.
 * Never upgrades an Unclear or Missing claim. Adds Missing entries for uncovered template slots.
 */
export function labelPoints(
  candidates: readonly CandidatePoint[],
  _originalText: string,
  options: LabelPointsOptions = {},
): LabeledPoint[] {
  const { language, includeMissingSlots = true } = options;
  const labeled: LabeledPoint[] = [];
  const coveredSlots = new Set<TemplateSlot>();

  for (const cand of candidates) {
    if (cand.slot !== undefined && cand.label !== 'Missing') {
      coveredSlots.add(cand.slot);
    }

    const vagueFlags = cand.quote.trim().length > 0 ? flagVagueTerms(cand.quote, language) : [];

    // Preserve Missing / Unclear without ever upgrading
    if (cand.label === 'Missing') {
      labeled.push({ ...cand, vagueFlags });
      continue;
    }

    if (cand.label === 'Unclear') {
      labeled.push({ ...cand, vagueFlags });
      continue;
    }

    // Candidate wants Confirmed -> enforce BP §9 rules
    if (cand.quote.trim().length === 0) {
      labeled.push({
        ...cand,
        label: 'Unclear',
        reason: 'no quote',
        vagueFlags,
      });
      continue;
    }

    if (vagueFlags.length > 0) {
      const terms = Array.from(new Set(vagueFlags.map((f) => f.matchedText))).join(', ');
      labeled.push({
        ...cand,
        label: 'Unclear',
        reason: `${cand.reason}; flagged vague/relative wording: ${terms}`,
        vagueFlags,
      });
      continue;
    }

    if (hasUndefinedReference(cand.quote)) {
      labeled.push({
        ...cand,
        label: 'Unclear',
        reason: `${cand.reason}; undefined reference in quote`,
        vagueFlags,
      });
      continue;
    }

    if (hasHedgedCue(cand.quote)) {
      const hedgeMatch = cand.quote.match(HEDGED_CUE_RE);
      const hedgeTerm = hedgeMatch?.[0] ?? 'tentative wording';
      labeled.push({
        ...cand,
        label: 'Unclear',
        reason: `${cand.reason}; hedged wording (${hedgeTerm}) requires confirmation`,
        vagueFlags,
      });
      continue;
    }

    if (cand.slot === 'currency' && !hasExplicitCurrency(cand.quote)) {
      labeled.push({
        ...cand,
        label: 'Unclear',
        reason: 'Budget amount stated without currency',
        vagueFlags,
      });
      continue;
    }

    if (cand.slot === 'deadline' && !hasExplicitCalendarDate(cand.quote)) {
      labeled.push({
        ...cand,
        label: 'Unclear',
        reason: 'Deadline has no explicit calendar date',
        vagueFlags,
      });
      continue;
    }

    labeled.push({
      ...cand,
      label: 'Confirmed',
      vagueFlags,
    });
  }

  if (includeMissingSlots) {
    for (const slot of ALL_TEMPLATE_SLOTS) {
      if (!coveredSlots.has(slot)) {
        const info = MISSING_SLOT_INFO[slot];
        labeled.push({
          point: info.point,
          label: 'Missing',
          quote: '',
          slot,
          reason: info.reason,
          vagueFlags: [],
        });
      }
    }
  }

  return labeled;
}
