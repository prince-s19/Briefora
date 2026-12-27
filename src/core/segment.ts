import type { SupportedLanguage } from '@/shared/schemas';
import hinglishLexicon from './lexicon/hinglish.json';
import tanglishLexicon from './lexicon/tanglish.json';

/**
 * F05: segment & per-sentence script/language detection.
 * Governing spec: BP §7 (F05), §10, Fig 2.
 *
 * Pure TypeScript. Splits text into sentences with exact `start` and `end`
 * character offsets such that `originalText.slice(start, end) === segment.text`.
 */

export interface Segment {
  index: number;
  text: string;
  start: number;
  end: number;
  language: SupportedLanguage;
}

interface RawLexiconItem {
  word: string;
  variants: string[];
}

function buildRomanisedTermSet(entries: readonly RawLexiconItem[]): Set<string> {
  const terms = new Set<string>();
  for (const entry of entries) {
    terms.add(entry.word.toLowerCase());
    for (const variant of entry.variants) {
      terms.add(variant.toLowerCase());
    }
  }
  return terms;
}

const TANGLISH_TERMS = buildRomanisedTermSet(tanglishLexicon);
const HINGLISH_TERMS = buildRomanisedTermSet(hinglishLexicon);

// High-precision romanised grammar/function words used solely for per-sentence language
// detection (WP-5). These do NOT trigger Unclear/Confirmed labelling rules.
const TANGLISH_MARKERS: ReadonlySet<string> = new Set([
  'ku',
  'naanga',
  'namma',
  'enga',
  'unga',
  'kitta',
  'iruku',
  'irukku',
  'irukum',
  'irukkum',
  'anupuvom',
  'anupuren',
  'panna',
  'pannalam',
  'pannanum',
  'pannunga',
  'venum',
  'venam',
  'vaynum',
  'la',
  'oda',
  'kooda',
  'romba',
  'konjam',
  'illa',
  'illai',
  'thaan',
  'dhan',
  'oru',
  'indha',
  'andha',
  'eppo',
  'aana',
  'aprom',
  'appuram',
  'mattum',
  'podhum',
  'sollunga',
  'varum',
  'kudukuren',
  'kodukuren',
  'paarkalam',
  'mudiyum',
  'vendaam',
]);

const HINGLISH_MARKERS: ReadonlySet<string> = new Set([
  'aur',
  'hai',
  'hain',
  'pe',
  'bhejenge',
  'bhejna',
  'bhej',
  'dega',
  'degi',
  'denge',
  'dijiye',
  'nahi',
  'nahin',
  'mein',
  'mera',
  'meri',
  'mere',
  'hamara',
  'humara',
  'hamari',
  'humari',
  'aapka',
  'aapki',
  'kya',
  'kab',
  'kaise',
  'karna',
  'karo',
  'karke',
  'karein',
  'wala',
  'wali',
  'bhi',
  'toh',
  'bahut',
  'thoda',
  'abhi',
  'baad',
  'saath',
  'liye',
  'hoga',
  'hogi',
  'honge',
  'chahiye',
  'chaiye',
  'rakhna',
  'milega',
  'milegi',
  'zaroor',
  'bilkul',
]);

function countMarkerHits(sentence: string, markers: ReadonlySet<string>): number {
  const tokens = sentence.toLowerCase().match(/[a-z]+/g) ?? [];
  let hits = 0;
  for (const token of tokens) {
    if (markers.has(token)) {
      hits += 1;
    }
  }
  return hits;
}

const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'rs',
  'no',
  'st',
  'etc',
  'vs',
  'approx',
  'fig',
  'bp',
  'e.g',
  'i.e',
  'dept',
  'est',
]);

function countRomanisedHits(sentence: string, terms: ReadonlySet<string>): number {
  const lower = sentence.toLowerCase();
  let hits = 0;

  // Check multi-word phrases and hyphenated terms first
  for (const term of terms) {
    if (term.includes(' ') || term.includes('-')) {
      if (lower.includes(term)) {
        hits += 2;
      }
    }
  }

  // Check individual word tokens
  const tokens = lower.match(/[a-z]+(?:-[a-z]+)*/g) ?? [];
  for (const token of tokens) {
    if (terms.has(token)) {
      hits += 1;
    }
  }

  return hits;
}

/**
 * Detect per-sentence language per BP §10:
 * - Tamil script: U+0B80..U+0BFF
 * - Devanagari script: U+0900..U+097F
 * - Latin script: refined via Tanglish & Hinglish romanised lexicons, else English.
 * Mixed sentences use the dominant script.
 */
export function detectLanguage(
  sentence: string,
  defaultLanguage: SupportedLanguage = 'en',
): SupportedLanguage {
  let tamilCount = 0;
  let devanagariCount = 0;
  let latinCount = 0;

  for (let i = 0; i < sentence.length; i += 1) {
    const code = sentence.charCodeAt(i);
    if (code >= 0x0b80 && code <= 0x0bff) {
      tamilCount += 1;
    } else if (code >= 0x0900 && code <= 0x097f) {
      devanagariCount += 1;
    } else if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      latinCount += 1;
    }
  }

  if (tamilCount > 0 && tamilCount >= devanagariCount && tamilCount >= latinCount) {
    return 'ta';
  }
  if (devanagariCount > 0 && devanagariCount > tamilCount && devanagariCount >= latinCount) {
    return 'hi';
  }
  if (latinCount === 0) {
    return defaultLanguage;
  }

  const tanglishHits =
    countRomanisedHits(sentence, TANGLISH_TERMS) + countMarkerHits(sentence, TANGLISH_MARKERS);
  const hinglishHits =
    countRomanisedHits(sentence, HINGLISH_TERMS) + countMarkerHits(sentence, HINGLISH_MARKERS);

  if (tanglishHits > hinglishHits && tanglishHits > 0) {
    return 'tanglish';
  }
  if (hinglishHits > tanglishHits && hinglishHits > 0) {
    return 'hinglish';
  }
  if (tanglishHits > 0 && tanglishHits === hinglishHits) {
    if (defaultLanguage === 'tanglish' || defaultLanguage === 'hinglish') {
      return defaultLanguage;
    }
    return 'tanglish';
  }

  return 'en';
}

function isWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\v' || ch === '\f';
}

function isDigit(ch: string | undefined): boolean {
  if (ch === undefined) return false;
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function isAsciiLetter(ch: string | undefined): boolean {
  if (ch === undefined) return false;
  const code = ch.charCodeAt(0);
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isAbbreviationBeforeDot(text: string, dotIndex: number): boolean {
  let start = dotIndex - 1;
  while (
    start >= 0 &&
    (isAsciiLetter(text[start]) || isDigit(text[start]) || text[start] === '.')
  ) {
    start -= 1;
  }
  const token = text.slice(start + 1, dotIndex).toLowerCase();
  if (ABBREVIATIONS.has(token)) {
    return true;
  }
  // Numbered list prefix at start of line or sentence (e.g. "1. Homepage")
  if (/^\d{1,2}$/.test(token)) {
    const beforeNum = start;
    if (beforeNum < 0 || text[beforeNum] === '\n' || isWhitespace(text[beforeNum] ?? '')) {
      return true;
    }
  }
  return false;
}

function shouldBreakAt(text: string, idx: number): number {
  const ch = text[idx];
  if (ch === undefined) return -1;

  // Line breaks always end a segment
  if (ch === '\n') {
    return idx;
  }
  if (ch === '\r') {
    return text[idx + 1] === '\n' ? idx + 1 : idx;
  }

  const isTerminator =
    ch === '.' || ch === '!' || ch === '?' || ch === '\u0964' || ch === '\u0965' || ch === ';';
  if (!isTerminator) {
    return -1;
  }

  const prev = text[idx - 1];
  const next = text[idx + 1];

  if (ch === '.') {
    // Decimal number like 15.5
    if (isDigit(prev) && isDigit(next)) {
      return -1;
    }
    // Domain / email / extension like example.com or .com
    if (isAsciiLetter(next)) {
      return -1;
    }
    // Ellipsis ...
    if (next === '.') {
      return -1;
    }
    if (isAbbreviationBeforeDot(text, idx)) {
      return -1;
    }
  }

  // Consume optional closing quote/bracket immediately after sentence punctuation
  let end = idx + 1;
  while (end < text.length && (text[end] === '"' || text[end] === "'" || text[end] === ')')) {
    end += 1;
  }

  // Break only if followed by whitespace or end of string
  if (end >= text.length || isWhitespace(text[end] ?? '')) {
    return end;
  }

  return -1;
}

function pushTrimmedSegment(
  segments: Segment[],
  originalText: string,
  rawStart: number,
  rawEnd: number,
  defaultLanguage: SupportedLanguage,
): void {
  let start = rawStart;
  let end = rawEnd;

  while (start < end && isWhitespace(originalText[start] ?? '')) {
    start += 1;
  }
  while (end > start && isWhitespace(originalText[end - 1] ?? '')) {
    end -= 1;
  }

  if (start < end) {
    const slice = originalText.slice(start, end);
    segments.push({
      index: segments.length + 1,
      text: slice,
      start,
      end,
      language: detectLanguage(slice, defaultLanguage),
    });
  }
}

/**
 * Split input text into sentences while preserving exact [start, end) offsets
 * into `originalText` and detecting per-sentence language.
 */
export function segment(
  originalText: string,
  defaultLanguage: SupportedLanguage = 'en',
): Segment[] {
  if (originalText.length === 0) {
    return [];
  }

  const segments: Segment[] = [];
  let segStart = 0;

  for (let i = 0; i < originalText.length; i += 1) {
    const breakEnd = shouldBreakAt(originalText, i);
    if (breakEnd !== -1) {
      if (originalText[i] === '\r' || originalText[i] === '\n') {
        pushTrimmedSegment(segments, originalText, segStart, i, defaultLanguage);
        segStart = breakEnd + 1;
        i = breakEnd;
      } else {
        pushTrimmedSegment(segments, originalText, segStart, breakEnd, defaultLanguage);
        segStart = breakEnd;
        i = breakEnd - 1;
      }
    }
  }

  if (segStart < originalText.length) {
    pushTrimmedSegment(segments, originalText, segStart, originalText.length, defaultLanguage);
  }

  return segments;
}
