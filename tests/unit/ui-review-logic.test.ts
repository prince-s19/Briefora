import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { GatedClaim, VerifierDropLogEntry } from '@/services/analysis';
import { LabelBadge } from '@/ui/components/LabelBadge';
import { QuoteBlock } from '@/ui/components/QuoteBlock';
import {
  buildHighlightSegments,
  computeSentenceNumber,
  countClaimLabels,
  countUnresolvedManualDecisions,
  extractVagueTermFlags,
  filterClaimsByLabel,
  getConfidenceBucket,
  groupClaimsByConfidenceGate,
} from '@/ui/screens/ReviewScreen';

function makeClaim(overrides: Partial<GatedClaim> = {}): GatedClaim {
  return {
    id: 'c1',
    request_id: 'r1',
    project_id: 'p1',
    point: 'Homepage and contact page',
    label: 'Confirmed',
    reason: 'Explicitly stated',
    quote: 'Homepage and contact page',
    span_start: 0,
    span_end: 25,
    match_type: 'exact',
    confidence: 0.9,
    created_at: 1000,
    gate: 'auto_apply',
    ...overrides,
  };
}

describe('ReviewScreen pure view-model helpers (BP §8.2, §9, §11.1)', () => {
  describe('buildHighlightSegments', () => {
    it('returns empty array for empty text', () => {
      expect(buildHighlightSegments('', 0, 5)).toEqual([]);
    });

    it('returns a single unhighlighted segment for null or invalid spans', () => {
      const text = 'Need 5 pages by 10 May.';
      expect(buildHighlightSegments(text, null, null)).toEqual([{ text, highlighted: false }]);
      expect(buildHighlightSegments(text, -1, 5)).toEqual([{ text, highlighted: false }]);
      expect(buildHighlightSegments(text, 5, 5)).toEqual([{ text, highlighted: false }]);
      expect(buildHighlightSegments(text, 50, 55)).toEqual([{ text, highlighted: false }]);
    });

    it('splits middle span into before, highlighted, and after segments', () => {
      const text = 'Need 5 pages by 10 May.';
      const segments = buildHighlightSegments(text, 5, 12);
      expect(segments).toEqual([
        { text: 'Need ', highlighted: false },
        { text: '5 pages', highlighted: true },
        { text: ' by 10 May.', highlighted: false },
      ]);
      expect(segments.map((s) => s.text).join('')).toBe(text);
    });

    it('handles start-of-text, end-of-text, and clamped spans cleanly', () => {
      const text = 'Hello world';
      expect(buildHighlightSegments(text, 0, 5)).toEqual([
        { text: 'Hello', highlighted: true },
        { text: ' world', highlighted: false },
      ]);
      expect(buildHighlightSegments(text, 6, 99)).toEqual([
        { text: 'Hello ', highlighted: false },
        { text: 'world', highlighted: true },
      ]);
    });
  });

  describe('countClaimLabels & filterClaimsByLabel', () => {
    const claims: GatedClaim[] = [
      makeClaim({ id: '1', label: 'Confirmed' }),
      makeClaim({ id: '2', label: 'Confirmed' }),
      makeClaim({
        id: '3',
        label: 'Unclear',
        match_type: 'none',
        quote: '',
        span_start: -1,
        span_end: -1,
      }),
      makeClaim({
        id: '4',
        label: 'Missing',
        match_type: 'none',
        quote: '',
        span_start: -1,
        span_end: -1,
      }),
    ];

    it('counts all and per-label claims accurately', () => {
      expect(countClaimLabels(claims)).toEqual({
        all: 4,
        Confirmed: 2,
        Unclear: 1,
        Missing: 1,
      });
    });

    it('filters claims without mutating the source array', () => {
      expect(filterClaimsByLabel(claims, 'all')).toHaveLength(4);
      expect(filterClaimsByLabel(claims, 'Confirmed').map((c) => c.id)).toEqual(['1', '2']);
      expect(filterClaimsByLabel(claims, 'Unclear').map((c) => c.id)).toEqual(['3']);
      expect(filterClaimsByLabel(claims, 'Missing').map((c) => c.id)).toEqual(['4']);
    });
  });

  describe('confidence gating buckets & unresolved manual decisions', () => {
    it('classifies boundary confidence scores per BP §11.1', () => {
      expect(getConfidenceBucket({ confidence: 0.8, gate: 'auto_apply' })).toBe('auto_apply');
      expect(getConfidenceBucket({ confidence: 0.79, gate: 'quick_check' })).toBe('quick_check');
      expect(getConfidenceBucket({ confidence: 0.5, gate: 'quick_check' })).toBe('quick_check');
      expect(getConfidenceBucket({ confidence: 0.49, gate: 'manual_decision' })).toBe(
        'manual_decision',
      );
      expect(getConfidenceBucket({ confidence: null, gate: 'unscored' })).toBe('unscored');
    });

    it('groups claims into the 4 confidence buckets and tracks unresolved <0.50 decisions', () => {
      const claims: GatedClaim[] = [
        makeClaim({ id: 'a1', confidence: 0.95, gate: 'auto_apply' }),
        makeClaim({ id: 'q1', confidence: 0.62, gate: 'quick_check' }),
        makeClaim({ id: 'm1', confidence: 0.31, gate: 'manual_decision' }),
        makeClaim({ id: 'm2', confidence: 0.12, gate: 'manual_decision' }),
        makeClaim({ id: 'u1', confidence: null, gate: 'unscored' }),
      ];

      const groups = groupClaimsByConfidenceGate(claims);
      expect(groups.auto_apply.map((c) => c.id)).toEqual(['a1']);
      expect(groups.quick_check.map((c) => c.id)).toEqual(['q1']);
      expect(groups.manual_decision.map((c) => c.id)).toEqual(['m1', 'm2']);
      expect(groups.unscored.map((c) => c.id)).toEqual(['u1']);

      expect(countUnresolvedManualDecisions(claims, new Set())).toBe(2);
      expect(countUnresolvedManualDecisions(claims, new Set(['m1']))).toBe(1);
      expect(countUnresolvedManualDecisions(claims, new Set(['m1', 'm2']))).toBe(0);
    });
  });

  describe('extractVagueTermFlags & computeSentenceNumber', () => {
    it('extracts deduplicated vague/relative terms from claim reason and dropLog', () => {
      const claim = makeClaim({
        label: 'Unclear',
        quote: 'make it modern and finish next week',
        reason:
          'Design style noted; flagged vague/relative wording: modern, next week; Downgraded to Unclear: quote contains vague or relative wording (modern, next week, asap)',
      });
      const dropLog: VerifierDropLogEntry[] = [
        {
          point: 'Design style',
          originalLabel: 'Confirmed',
          resultingLabel: 'Unclear',
          reason: 'Downgraded to Unclear: quote contains vague or relative wording (modern, asap)',
          quote: 'make it modern and finish next week',
        },
      ];

      expect(extractVagueTermFlags(claim, dropLog)).toEqual(['modern', 'next week', 'asap']);
    });

    it('computes 1-based sentence numbers for English and Devanagari boundaries', () => {
      const text = 'First sentence. Second sentence!\nThird line। Fourth part';
      expect(computeSentenceNumber(text, 0)).toBe(1);
      expect(computeSentenceNumber(text, 16)).toBe(2);
      expect(computeSentenceNumber(text, 33)).toBe(3);
      expect(computeSentenceNumber(text, 45)).toBe(4);
      expect(computeSentenceNumber(text, -1)).toBeNull();
      expect(computeSentenceNumber(text, text.length)).toBeNull();
    });
  });

  describe('LabelBadge and QuoteBlock Astryx components (BP §20.1, §20.2)', () => {
    it('renders explicit text, icon, and ARIA metadata for each claim label', () => {
      const confirmed = renderToStaticMarkup(createElement(LabelBadge, { label: 'Confirmed' }));
      expect(confirmed).toContain('data-claim-label="Confirmed"');
      expect(confirmed).toContain('Confirmed with verified quote');
      expect(confirmed).toContain('>Confirmed<');
      expect(confirmed).toContain('<svg');

      const unclear = renderToStaticMarkup(createElement(LabelBadge, { label: 'Unclear' }));
      expect(unclear).toContain('data-claim-label="Unclear"');
      expect(unclear).toContain('Unclear — needs client clarification');
      expect(unclear).toContain('>Unclear<');
      expect(unclear).toContain('<svg');

      const missing = renderToStaticMarkup(createElement(LabelBadge, { label: 'Missing' }));
      expect(missing).toContain('data-claim-label="Missing"');
      expect(missing).toContain('Missing — not stated in request');
      expect(missing).toContain('>Missing<');
      expect(missing).toContain('<svg');
    });

    it('renders verified quote block with match type, span, and jump action', () => {
      const html = renderToStaticMarkup(
        createElement(QuoteBlock, {
          quote: 'Need 5 pages by 10 May.',
          matchType: 'exact',
          spanStart: 0,
          spanEnd: 23,
          sentenceNumber: 1,
          isActive: false,
          onJumpToSpan: () => undefined,
        }),
      );
      expect(html).toContain('data-quote-match="exact"');
      expect(html).toContain('<blockquote');
      expect(html).toContain('Need 5 pages by 10 May.');
      expect(html).toContain('Exact quote match');
      expect(html).toContain('Sentence 1');
      expect(html).toContain('Characters 0–23');
      expect(html).toContain('Jump to quote in request');
    });

    it('renders explicit fallback when no verified quote exists', () => {
      const html = renderToStaticMarkup(
        createElement(QuoteBlock, {
          quote: '',
          matchType: 'none',
          spanStart: -1,
          spanEnd: -1,
        }),
      );
      expect(html).toContain('data-quote-match="none"');
      expect(html).toContain('No verified quote in original text');
      expect(html).not.toContain('<blockquote');
    });
  });
});
