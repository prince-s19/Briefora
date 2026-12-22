import type { ClaimLabel, MatchType, SupportedLanguage, TemplateSlot } from '@/shared/schemas';
import { flagVagueTerms, type CandidatePoint } from './label';

/**
 * F08: verifyQuotes (Quote-or-Drop verifier).
 * Governing spec: BP §7 (F08), §9.1, Fig 5.
 *
 * Hard invariant: NO Confirmed claim may survive without a verified exact or
 * >=95% fuzzy quote on a real span of `originalText`, free of vague words or
 * relative dates. The verifier may downgrade or drop, and NEVER upgrades a label.
 */

export interface VerifiedClaim {
  point: string;
  label: ClaimLabel;
  quote: string;
  slot?: TemplateSlot;
  reason: string;
  match_type: MatchType;
  span_start: number | null;
  span_end: number | null;
  downgraded_from?: ClaimLabel;
}

export interface VerificationLogEntry {
  point: string;
  originalLabel: ClaimLabel;
  finalLabel: ClaimLabel | 'Dropped';
  action: 'kept' | 'downgraded' | 'dropped';
  reason: string;
  quote: string;
  match_type: MatchType;
}

export interface VerifyResult {
  claims: VerifiedClaim[];
  log: VerificationLogEntry[];
}

export interface VerifyOptions {
  language?: SupportedLanguage;
  fuzzyThreshold?: number; // Default 95 per BP §9.1
}

interface NormalizedTextMap {
  normalized: string;
  origStarts: number[];
  origEnds: number[];
}

interface MatchLocation {
  matchType: 'exact' | 'fuzzy';
  spanStart: number;
  spanEnd: number;
  matchedSlice: string;
  similarity: number;
}

function isWhitespaceChar(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\v' || ch === '\f';
}

/**
 * Normalise whitespace (collapse runs to single space, trim ends) and case ONLY.
 * Punctuation inside the text is NEVER modified or stripped (BP §9.1).
 */
export function normalizeWhitespaceAndCase(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

function buildNormalizedMap(originalText: string): NormalizedTextMap {
  const chars: string[] = [];
  const origStarts: number[] = [];
  const origEnds: number[] = [];

  let i = 0;
  const len = originalText.length;
  while (i < len && isWhitespaceChar(originalText[i] ?? '')) {
    i += 1;
  }

  let endLimit = len;
  while (endLimit > i && isWhitespaceChar(originalText[endLimit - 1] ?? '')) {
    endLimit -= 1;
  }

  let inWhitespace = false;
  while (i < endLimit) {
    const ch = originalText[i] ?? '';
    if (isWhitespaceChar(ch)) {
      if (!inWhitespace) {
        chars.push(' ');
        origStarts.push(i);
        origEnds.push(i + 1);
        inWhitespace = true;
      } else {
        const lastIdx = origEnds.length - 1;
        if (lastIdx >= 0) {
          origEnds[lastIdx] = i + 1;
        }
      }
      i += 1;
      continue;
    }

    inWhitespace = false;
    const lower = ch.toLowerCase();
    for (let k = 0; k < lower.length; k += 1) {
      chars.push(lower[k] ?? '');
      origStarts.push(i);
      origEnds.push(i + 1);
    }
    i += 1;
  }

  return {
    normalized: chars.join(''),
    origStarts,
    origEnds,
  };
}

/**
 * Compute Levenshtein edit distance with early abort when distance exceeds `maxDistance`.
 */
function boundedLevenshtein(a: string, b: string, maxDistance: number): number {
  const n = a.length;
  const m = b.length;
  if (Math.abs(n - m) > maxDistance) {
    return maxDistance + 1;
  }
  if (n === 0) return m;
  if (m === 0) return n;

  let prev = new Array<number>(m + 1);
  let curr = new Array<number>(m + 1);
  for (let j = 0; j <= m; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= n; i += 1) {
    curr[0] = i;
    let rowMin = i;
    const ai = a.charCodeAt(i - 1);

    for (let j = 1; j <= m; j += 1) {
      const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
      const del = (prev[j] ?? maxDistance + 1) + 1;
      const ins = (curr[j - 1] ?? maxDistance + 1) + 1;
      const sub = (prev[j - 1] ?? maxDistance + 1) + cost;
      const best = Math.min(del, ins, sub);
      curr[j] = best;
      if (best < rowMin) {
        rowMin = best;
      }
    }

    if (rowMin > maxDistance) {
      return maxDistance + 1;
    }

    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[m] ?? maxDistance + 1;
}

function findBestFuzzyMatch(
  normOrig: NormalizedTextMap,
  normQuote: string,
  originalText: string,
  threshold: number,
): MatchLocation | null {
  const hay = normOrig.normalized;
  const qLen = normQuote.length;
  const hLen = hay.length;

  if (qLen === 0 || hLen === 0) {
    return null;
  }

  const maxAllowedRatio = (100 - threshold) / 100;
  // Minimum length needed for >= 95% with 1 edit is 20 chars; shorter quotes cannot pass fuzzy unless exact
  const maxEditsForQuote = Math.floor((qLen * maxAllowedRatio) / (1 - maxAllowedRatio));
  if (maxEditsForQuote < 1) {
    return null;
  }

  const candidateStarts = new Set<number>();
  candidateStarts.add(0);
  for (let i = 1; i < hLen; i += 1) {
    const prev = hay[i - 1];
    if (prev === ' ' || prev === '\n') {
      candidateStarts.add(i);
    }
  }

  let bestLocation: MatchLocation | null = null;

  for (const startIdx of candidateStarts) {
    const minLen = Math.max(1, qLen - maxEditsForQuote);
    const maxLen = Math.min(hLen - startIdx, qLen + maxEditsForQuote);

    for (let winLen = minLen; winLen <= maxLen; winLen += 1) {
      const endIdx = startIdx + winLen;
      // Prefer real boundaries (word/punctuation end)
      const endChar = hay[endIdx];
      if (endIdx < hLen && endChar !== undefined && /[a-z0-9]/i.test(endChar)) {
        continue;
      }

      const sliceNorm = hay.slice(startIdx, endIdx);
      // Punctuation changes must never sneak past fuzzy matching (BP §9.1).
      if (
        normQuote !== sliceNorm &&
        normQuote
          .replace(/[^\p{L}\p{N}\s]/gu, '')
          .replace(/\s+/g, ' ')
          .trim() ===
          sliceNorm
            .replace(/[^\p{L}\p{N}\s]/gu, '')
            .replace(/\s+/g, ' ')
            .trim()
      ) {
        continue;
      }
      const maxLenForPair = Math.max(qLen, sliceNorm.length);
      const maxDist = Math.floor(maxAllowedRatio * maxLenForPair);
      if (maxDist < 1) continue;

      const dist = boundedLevenshtein(normQuote, sliceNorm, maxDist);
      if (dist <= maxDist) {
        const similarity = (1 - dist / maxLenForPair) * 100;
        if (similarity >= threshold) {
          const spanStart = normOrig.origStarts[startIdx];
          const spanEnd = normOrig.origEnds[endIdx - 1];
          if (spanStart !== undefined && spanEnd !== undefined) {
            if (bestLocation === null || similarity > bestLocation.similarity) {
              bestLocation = {
                matchType: 'fuzzy',
                spanStart,
                spanEnd,
                matchedSlice: originalText.slice(spanStart, spanEnd),
                similarity,
              };
            }
          }
        }
      }
    }
  }

  return bestLocation;
}

function locateQuoteInOriginal(
  normOrig: NormalizedTextMap,
  quote: string,
  originalText: string,
  threshold: number,
): MatchLocation | null {
  const normQuote = normalizeWhitespaceAndCase(quote);
  if (normQuote.length === 0 || normOrig.normalized.length === 0) {
    return null;
  }

  const exactIdx = normOrig.normalized.indexOf(normQuote);
  if (exactIdx !== -1) {
    const endNormIdx = exactIdx + normQuote.length - 1;
    const spanStart = normOrig.origStarts[exactIdx];
    const spanEnd = normOrig.origEnds[endNormIdx];
    if (spanStart !== undefined && spanEnd !== undefined) {
      return {
        matchType: 'exact',
        spanStart,
        spanEnd,
        matchedSlice: originalText.slice(spanStart, spanEnd),
        similarity: 100,
      };
    }
  }

  return findBestFuzzyMatch(normOrig, normQuote, originalText, threshold);
}

function isUsefulPointWording(point: string): boolean {
  const trimmed = point.trim();
  if (trimmed.length < 3) return false;
  return /[\p{L}\p{N}]{2,}/u.test(trimmed);
}

/**
 * F08: Verify every claim against `originalText` following BP §9.1 & Fig 5 (Quote-or-Drop).
 */
export function verifyQuotes(
  claims: readonly CandidatePoint[],
  originalText: string,
  options: VerifyOptions = {},
): VerifyResult {
  const threshold = options.fuzzyThreshold ?? 95;
  const normOrig = buildNormalizedMap(originalText);
  const verified: VerifiedClaim[] = [];
  const log: VerificationLogEntry[] = [];

  for (const claim of claims) {
    const trimmedQuote = claim.quote.trim();

    // Missing slot placeholder (no quote expected, never upgraded)
    if (claim.label === 'Missing' && trimmedQuote.length === 0) {
      verified.push({
        point: claim.point,
        label: 'Missing',
        quote: '',
        ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
        reason: claim.reason,
        match_type: 'none',
        span_start: null,
        span_end: null,
      });
      log.push({
        point: claim.point,
        originalLabel: 'Missing',
        finalLabel: 'Missing',
        action: 'kept',
        reason: 'Missing template slot preserved',
        quote: '',
        match_type: 'none',
      });
      continue;
    }

    // Fig 5 step 1: Quote present?
    if (trimmedQuote.length === 0) {
      if (isUsefulPointWording(claim.point)) {
        const wasConfirmed = claim.label === 'Confirmed';
        verified.push({
          point: claim.point,
          label: 'Unclear',
          quote: '',
          ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
          reason: 'no quote',
          match_type: 'none',
          span_start: null,
          span_end: null,
          ...(wasConfirmed ? { downgraded_from: 'Confirmed' } : {}),
        });
        log.push({
          point: claim.point,
          originalLabel: claim.label,
          finalLabel: 'Unclear',
          action: wasConfirmed ? 'downgraded' : 'kept',
          reason: 'no quote',
          quote: '',
          match_type: 'none',
        });
      } else {
        log.push({
          point: claim.point,
          originalLabel: claim.label,
          finalLabel: 'Dropped',
          action: 'dropped',
          reason: 'Empty quote and non-useful point wording',
          quote: '',
          match_type: 'none',
        });
      }
      continue;
    }

    // Fig 5 step 2: Exact or fuzzy (>= 95%) match in originalText?
    const location = locateQuoteInOriginal(normOrig, trimmedQuote, originalText, threshold);
    if (location === null) {
      log.push({
        point: claim.point,
        originalLabel: claim.label,
        finalLabel: 'Dropped',
        action: 'dropped',
        reason: 'Quote not found in original text (exact or >=95% fuzzy match failed)',
        quote: claim.quote,
        match_type: 'none',
      });
      continue;
    }

    // Fig 5 step 3: Vague word or relative date in the quote?
    const vagueFlags = flagVagueTerms(location.matchedSlice, options.language);
    if (claim.label === 'Confirmed' && vagueFlags.length > 0) {
      const vagueTerms = Array.from(new Set(vagueFlags.map((f) => f.matchedText))).join(', ');
      const downgradeReason = `Downgraded to Unclear: quote contains vague or relative wording (${vagueTerms})`;
      verified.push({
        point: claim.point,
        label: 'Unclear',
        quote: location.matchedSlice,
        ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
        reason: `${claim.reason}; ${downgradeReason}`,
        match_type: location.matchType,
        span_start: location.spanStart,
        span_end: location.spanEnd,
        downgraded_from: 'Confirmed',
      });
      log.push({
        point: claim.point,
        originalLabel: 'Confirmed',
        finalLabel: 'Unclear',
        action: 'downgraded',
        reason: downgradeReason,
        quote: location.matchedSlice,
        match_type: location.matchType,
      });
      continue;
    }

    // Verifier never upgrades: Unclear/Missing stay as-is; Confirmed stays Confirmed with verified span
    verified.push({
      point: claim.point,
      label: claim.label,
      quote: location.matchedSlice,
      ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
      reason: claim.reason,
      match_type: location.matchType,
      span_start: location.spanStart,
      span_end: location.spanEnd,
    });
    log.push({
      point: claim.point,
      originalLabel: claim.label,
      finalLabel: claim.label,
      action: 'kept',
      reason:
        claim.label === 'Confirmed'
          ? `Verified ${location.matchType} quote (${String(Math.round(location.similarity))}%)`
          : `Verified ${location.matchType} quote; label preserved as ${claim.label}`,
      quote: location.matchedSlice,
      match_type: location.matchType,
    });
  }

  return { claims: verified, log };
}
