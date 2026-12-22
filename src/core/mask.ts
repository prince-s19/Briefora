/**
 * F04: maskPersonalData
 * Governing spec: BP §7 (F04), §18, Fig 1, Fig 2.
 *
 * Pure on-device PII masker. Masks phone numbers, emails, bank/account numbers,
 * and government/personal IDs with deterministic placeholders while preserving
 * exact offset mappings. Zero DOM, network, or storage dependencies.
 */

export type MaskCategory = 'email' | 'phone' | 'bank_account' | 'id';

export interface MaskEntry {
  placeholder: string;
  category: MaskCategory;
  originalStart: number;
  originalEnd: number;
  maskedStart: number;
  maskedEnd: number;
}

export interface MaskResult {
  maskedText: string;
  entries: MaskEntry[];
  counts: Record<MaskCategory, number>;
  hasPii: boolean;
}

interface CandidateMatch {
  start: number;
  end: number;
  category: MaskCategory;
  priority: number;
}

const PREFIX_MAP: Record<MaskCategory, string> = {
  email: 'EMAIL',
  phone: 'PHONE',
  bank_account: 'ACCOUNT',
  id: 'ID',
};

const CURRENCY_PREFIX_RE = /(?:rs\.?|inr|usd|eur|gbp|rupees?|dollars?|₹|\$|€|£)\s*$/i;
const DATE_LIKE_RE = /^(?:\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2})$/;

function collectRegexMatches(
  text: string,
  regex: RegExp,
  category: MaskCategory,
  priority: number,
  groupIndex = 0,
  accept?: (matched: string, start: number, end: number) => boolean,
): CandidateMatch[] {
  const results: CandidateMatch[] = [];
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);

  let match = re.exec(text);
  while (match !== null) {
    const full = match[0];
    const target = groupIndex === 0 ? full : match[groupIndex];
    if (target !== undefined && target.length > 0) {
      const relativeOffset = groupIndex === 0 ? 0 : full.lastIndexOf(target);
      if (relativeOffset >= 0) {
        const start = match.index + relativeOffset;
        const end = start + target.length;
        if (!accept || accept(target, start, end)) {
          results.push({ start, end, category, priority });
        }
      }
    }
    if (full.length === 0) {
      re.lastIndex += 1;
    }
    match = re.exec(text);
  }
  return results;
}

function countDigits(s: string): number {
  let count = 0;
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      count += 1;
    }
  }
  return count;
}

function collectCandidates(text: string): CandidateMatch[] {
  const candidates: CandidateMatch[] = [];

  // 1. Emails (highest priority)
  candidates.push(
    ...collectRegexMatches(text, /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, 'email', 100),
  );

  // 2. Indian UPI handles (e.g., merchant@okaxis, 9876543210@ybl)
  candidates.push(
    ...collectRegexMatches(
      text,
      /\b[a-zA-Z0-9._-]{2,}@(?:upi|ybl|okaxis|okicici|okhdfcbank|oksbi|paytm|ibl|axl|apl|fbl|icici|sbi|hdfcbank|kotak|axisbank|barodampay)\b/gi,
      'bank_account',
      95,
    ),
  );

  // 3. Labeled Aadhaar (12 digits)
  candidates.push(
    ...collectRegexMatches(
      text,
      /\b(?:aadhaar|aadhar|uid)(?:\s*(?:no\.?|number|#|:|-))*\s*(\d{4}[\s-]?\d{4}[\s-]?\d{4})\b/gi,
      'id',
      93,
      1,
    ),
  );

  // 4. Labeled bank account / card / IBAN
  candidates.push(
    ...collectRegexMatches(
      text,
      /\b(?:bank\s*(?:account|a\/c|acc|acct)|account|a\/c|acct|acc)(?:\s*(?:no\.?|number|#|:|-))*\s*(\d[\d\s-]{6,22}\d)\b/gi,
      'bank_account',
      92,
      1,
      (val) => {
        const digits = countDigits(val);
        return digits >= 8 && digits <= 20 && !DATE_LIKE_RE.test(val.trim());
      },
    ),
  );

  // 5. Labeled PAN (case-insensitive when preceded by PAN keyword)
  candidates.push(
    ...collectRegexMatches(
      text,
      /\b(?:pan(?:\s*(?:no\.?|number|card|#|:|-))*\s*)([a-zA-Z]{5}[0-9]{4}[a-zA-Z])\b/gi,
      'id',
      91,
      1,
    ),
  );

  // 6. Standard uppercase PAN & GSTIN
  candidates.push(...collectRegexMatches(text, /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, 'id', 90));
  candidates.push(
    ...collectRegexMatches(text, /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g, 'id', 89),
  );

  // 7. 16-digit payment cards & IFSC & IBAN
  candidates.push(
    ...collectRegexMatches(
      text,
      /(?<!\d)\d{4}[\s-]\d{4}[\s-]\d{4}[\s-]\d{4}(?!\d)/g,
      'bank_account',
      87,
    ),
  );
  candidates.push(...collectRegexMatches(text, /\b[A-Z]{4}0[A-Z0-9]{6}\b/g, 'bank_account', 85));
  candidates.push(
    ...collectRegexMatches(text, /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, 'bank_account', 84),
  );

  // 8. Unlabeled Aadhaar (4-4-4 digits starting 2-9, never stealing +91 phones or alphanumeric IDs)
  candidates.push(
    ...collectRegexMatches(
      text,
      /(?<![+\dA-Za-z])[2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4}(?![\dA-Za-z])/g,
      'id',
      82,
      0,
      (val) => countDigits(val) === 12,
    ),
  );

  // 9. Labeled phone numbers
  candidates.push(
    ...collectRegexMatches(
      text,
      /\b(?:phone|ph|mob|mobile|whatsapp|wa|tel|cell|contact\s*(?:no\.?|number)?)(?:\s*(?:no\.?|number|#|:|-))*\s*(\+?\d[\d\s().-]{6,18}\d)\b/gi,
      'phone',
      81,
      1,
      (val) => {
        const digits = countDigits(val);
        return digits >= 7 && digits <= 15 && !DATE_LIKE_RE.test(val.trim());
      },
    ),
  );

  // 10. Indian mobile numbers (+91 / 91 / 0 / bare 10-digit starting 6-9) & STD landlines
  candidates.push(
    ...collectRegexMatches(
      text,
      /(?<!\d)(?:\+91[\s.-]?|91[\s.-]|0)[6-9]\d{4}[\s.-]?\d{5}(?!\d)/g,
      'phone',
      83,
    ),
  );
  candidates.push(
    ...collectRegexMatches(
      text,
      /(?<!\d)(?:\+91[\s.-]?|91[\s.-]|0)?[6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g,
      'phone',
      83,
    ),
  );
  candidates.push(
    ...collectRegexMatches(text, /(?<!\d)(?:\+91[\s.-]?|0)?[6-9]\d{9}(?!\d)/g, 'phone', 83),
  );
  candidates.push(
    ...collectRegexMatches(text, /(?<!\d)0\d{2,4}[\s.-]\d{6,8}(?!\d)/g, 'phone', 79, 0, (val) => {
      const digits = countDigits(val);
      return digits >= 10 && digits <= 12;
    }),
  );

  // 11. International & formatted North American phones
  candidates.push(
    ...collectRegexMatches(
      text,
      /(?<!\w)\+[1-9]\d{0,2}[\s.-]?(?:\(\d{1,4}\)|\d{1,4})(?:[\s.-]?\d{2,5}){1,4}(?!\d)/g,
      'phone',
      79,
      0,
      (val) => {
        const digits = countDigits(val);
        return digits >= 7 && digits <= 15;
      },
    ),
  );
  candidates.push(
    ...collectRegexMatches(text, /(?<!\d)\(\d{3}\)[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/g, 'phone', 79),
  );
  candidates.push(
    ...collectRegexMatches(text, /(?<!\d)\d{3}[-.]\d{3}[-.]\d{4}(?!\d)/g, 'phone', 79),
  );

  // 12. US SSN & labeled generic IDs
  candidates.push(...collectRegexMatches(text, /(?<!\d)\d{3}-\d{2}-\d{4}(?!\d)/g, 'id', 78));
  candidates.push(
    ...collectRegexMatches(
      text,
      /\b(?:passport|dl|driving\s*licen[cs]e|voter\s*id|national\s*id|tax\s*id|ein|ssn|tin|id\s*(?:no\.?|number|#)|emp(?:loyee)?\s*id|customer\s*id)(?:\s*(?:#|:|-))*\s*([A-Z0-9][A-Z0-9-]{4,19})\b/gi,
      'id',
      91,
      1,
      (val) => /\d/.test(val),
    ),
  );

  // 13. Unlabeled standalone bank account numbers (9-18 digits, not preceded by currency)
  candidates.push(
    ...collectRegexMatches(text, /(?<!\d)\d{9,18}(?!\d)/g, 'bank_account', 70, 0, (_val, start) => {
      const prefix = text.slice(Math.max(0, start - 16), start);
      return !CURRENCY_PREFIX_RE.test(prefix);
    }),
  );

  return candidates;
}

function selectNonOverlapping(candidates: CandidateMatch[]): CandidateMatch[] {
  const sorted = [...candidates].sort((a, b) => {
    if (a.priority !== b.priority) return b.priority - a.priority;
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    return a.start - b.start;
  });

  const accepted: CandidateMatch[] = [];
  for (const cand of sorted) {
    const overlaps = accepted.some(
      (existing) => cand.start < existing.end && cand.end > existing.start,
    );
    if (!overlaps) {
      accepted.push(cand);
    }
  }

  return accepted.sort((a, b) => a.start - b.start);
}

/**
 * Mask personal data (phones, emails, bank/account numbers, IDs) on device
 * using deterministic placeholders while recording exact original and masked offsets.
 */
export function maskPersonalData(text: string): MaskResult {
  const counts: Record<MaskCategory, number> = {
    email: 0,
    phone: 0,
    bank_account: 0,
    id: 0,
  };

  if (text.length === 0) {
    return { maskedText: '', entries: [], counts, hasPii: false };
  }

  const chosen = selectNonOverlapping(collectCandidates(text));
  if (chosen.length === 0) {
    return { maskedText: text, entries: [], counts, hasPii: false };
  }

  const valueToPlaceholder = new Map<string, string>();
  const entries: MaskEntry[] = [];
  let maskedText = '';
  let cursor = 0;

  for (const span of chosen) {
    const raw = text.slice(span.start, span.end);
    const key = `${span.category}:${raw}`;
    let placeholder = valueToPlaceholder.get(key);
    if (placeholder === undefined) {
      counts[span.category] += 1;
      placeholder = `[${PREFIX_MAP[span.category]}_${String(counts[span.category])}]`;
      valueToPlaceholder.set(key, placeholder);
    }

    maskedText += text.slice(cursor, span.start);
    const maskedStart = maskedText.length;
    maskedText += placeholder;
    const maskedEnd = maskedText.length;

    entries.push({
      placeholder,
      category: span.category,
      originalStart: span.start,
      originalEnd: span.end,
      maskedStart,
      maskedEnd,
    });

    cursor = span.end;
  }

  maskedText += text.slice(cursor);

  return {
    maskedText,
    entries,
    counts,
    hasPii: entries.length > 0,
  };
}

/**
 * Remap a character offset in maskedText back to the nearest corresponding offset in originalText.
 */
export function remapMaskedOffsetToOriginal(
  maskedOffset: number,
  entries: readonly MaskEntry[],
): number {
  let delta = 0;
  for (const entry of entries) {
    if (maskedOffset <= entry.maskedStart) {
      break;
    }
    if (maskedOffset < entry.maskedEnd) {
      return entry.originalStart;
    }
    delta += entry.originalEnd - entry.originalStart - (entry.maskedEnd - entry.maskedStart);
  }
  return Math.max(0, maskedOffset + delta);
}

/**
 * Remap a [maskedStart, maskedEnd) span back to [start, end) in originalText.
 */
export function remapMaskedSpanToOriginal(
  maskedStart: number,
  maskedEnd: number,
  entries: readonly MaskEntry[],
): { start: number; end: number } {
  let startDelta = 0;
  let endDelta = 0;

  for (const entry of entries) {
    const diff = entry.originalEnd - entry.originalStart - (entry.maskedEnd - entry.maskedStart);
    if (maskedStart >= entry.maskedEnd) {
      startDelta += diff;
    } else if (maskedStart > entry.maskedStart) {
      return {
        start: entry.originalStart,
        end: Math.max(entry.originalEnd, maskedEnd + diff),
      };
    }

    if (maskedEnd >= entry.maskedEnd) {
      endDelta += diff;
    } else if (maskedEnd > entry.maskedStart) {
      endDelta += entry.originalEnd - entry.maskedEnd;
    }
  }

  return {
    start: Math.max(0, maskedStart + startDelta),
    end: Math.max(0, maskedEnd + endDelta),
  };
}
