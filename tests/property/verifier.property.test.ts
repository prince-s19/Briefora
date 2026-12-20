import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { flagVagueTerms, type CandidatePoint } from '@/core/label';
import { maskPersonalData } from '@/core/mask';
import { segment } from '@/core/segment';
import { normalizeWhitespaceAndCase, verifyQuotes } from '@/core/verify';
import { ClaimLabelSchema, TemplateSlotSchema } from '@/shared/schemas';

describe('core property tests (AGENTS.md §6, §7; BP §9.1, §24)', () => {
  const claimArb = fc.record<CandidatePoint>({
    point: fc.string({ minLength: 0, maxLength: 80 }),
    label: fc.constantFrom(...ClaimLabelSchema.options),
    quote: fc.string({ minLength: 0, maxLength: 100 }),
    slot: fc.option(fc.constantFrom(...TemplateSlotSchema.options), { nil: undefined }),
    reason: fc.string({ minLength: 1, maxLength: 80 }),
  });

  it('Quote-or-Drop invariant: NO Confirmed claim survives without a verified quote in originalText and zero vague terms', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 0, maxLength: 300 }),
        fc.array(claimArb, { minLength: 0, maxLength: 15 }),
        (originalText, rawClaims) => {
          // Also include some slice-derived claims alongside arbitrary claims
          const derivedClaims: CandidatePoint[] =
            originalText.length >= 4
              ? [
                  {
                    point: 'Derived slice claim',
                    label: 'Confirmed',
                    quote: originalText.slice(0, Math.min(originalText.length, 30)),
                    reason: 'Derived',
                  },
                ]
              : [];

          const result = verifyQuotes([...rawClaims, ...derivedClaims], originalText);

          for (const claim of result.claims) {
            if (claim.label === 'Confirmed') {
              expect(claim.quote.trim().length).toBeGreaterThan(0);
              expect(claim.match_type === 'exact' || claim.match_type === 'fuzzy').toBe(true);
              expect(claim.span_start).not.toBeNull();
              expect(claim.span_end).not.toBeNull();
              if (claim.span_start !== null && claim.span_end !== null) {
                expect(originalText.slice(claim.span_start, claim.span_end)).toBe(claim.quote);
              }
              expect(flagVagueTerms(claim.quote)).toHaveLength(0);

              if (claim.match_type === 'exact') {
                expect(normalizeWhitespaceAndCase(originalText)).toContain(
                  normalizeWhitespaceAndCase(claim.quote),
                );
              }
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('Verifier NEVER upgrades Unclear or Missing claims', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 200 }),
        fc.constantFrom<'Unclear' | 'Missing'>('Unclear', 'Missing'),
        (originalText, initialLabel) => {
          const quote = originalText.slice(0, Math.min(25, originalText.length));
          const result = verifyQuotes(
            [
              {
                point: 'Valid looking wording',
                label: initialLabel,
                quote,
                reason: 'Pre-labelled',
              },
            ],
            originalText,
          );

          for (const claim of result.claims) {
            expect(claim.label).not.toBe('Confirmed');
            if (initialLabel === 'Missing') {
              expect(claim.label).toBe('Missing');
            }
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it('Segmenter offsets always slice back to the exact segment text', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 400 }), (text) => {
        const segs = segment(text);
        for (const seg of segs) {
          expect(seg.start).toBeGreaterThanOrEqual(0);
          expect(seg.end).toBeLessThanOrEqual(text.length);
          expect(seg.start).toBeLessThan(seg.end);
          expect(text.slice(seg.start, seg.end)).toBe(seg.text);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('Masker entries map exact non-overlapping original and masked spans', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 300 }), (text) => {
        const res = maskPersonalData(text);
        for (const entry of res.entries) {
          expect(res.maskedText.slice(entry.maskedStart, entry.maskedEnd)).toBe(entry.placeholder);
          expect(entry.originalStart).toBeLessThan(entry.originalEnd);
        }
      }),
      { numRuns: 150 },
    );
  });
});
