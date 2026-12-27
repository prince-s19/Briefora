import { describe, expect, it } from 'vitest';
import { composeBrief, TO_BE_CONFIRMED } from '@/core/brief';
import { runRuleAnalysis } from '@/core/index';
import { buildChecklist, quoteReadiness, rankQuestions } from '@/core/questions';
import {
  checkScopeChange,
  computeChangeOrderAmount,
  draftChangeOrder,
  revisionPolicy,
} from '@/core/scope';
import type { VerifiedClaim } from '@/core/verify';

describe('F11 composeBrief, F12/F24 questions & readiness, F17/F18/F25 scope & change orders', () => {
  const sampleClaims: VerifiedClaim[] = [
    {
      point: 'Website for bakery',
      label: 'Confirmed',
      quote: 'for my bakery',
      reason: 'Deliverable stated',
      match_type: 'exact',
      span_start: 30,
      span_end: 43,
    },
    {
      point: 'Homepage and contact page at least',
      label: 'Confirmed',
      quote: 'Homepage and contact page at least.',
      slot: 'pages',
      reason: 'Pages stated',
      match_type: 'exact',
      span_start: 45,
      span_end: 80,
    },
    {
      point: 'Launch before Diwali',
      label: 'Unclear',
      quote: "Let's launch before Diwali.",
      slot: 'deadline',
      reason: 'Festival date',
      match_type: 'exact',
      span_start: 150,
      span_end: 177,
    },
    {
      point: 'No hosting stated',
      label: 'Missing',
      quote: '',
      slot: 'hosting',
      reason: 'Missing',
      match_type: 'none',
      span_start: null,
      span_end: null,
    },
  ];

  it('composeBrief uses Confirmed claims only and fills unconfirmed slots with "To be confirmed" (F11)', () => {
    const brief = composeBrief({ claims: sampleClaims });

    expect(brief.project).toBe('Website for bakery');
    expect(brief.slots.pages.status).toBe('Confirmed');
    expect(brief.slots.pages.sources[0]?.quote).toBe('Homepage and contact page at least.');
    expect(brief.slots.deadline.status).toBe('Unclear');
    expect(brief.slots.deadline.content).toBe(TO_BE_CONFIRMED);
    expect(brief.slots.hosting.status).toBe('Missing');
    expect(brief.slots.hosting.content).toBe(TO_BE_CONFIRMED);
    expect(brief.markdown).not.toContain('Launch before Diwali');
    expect(brief.markdown).toContain(TO_BE_CONFIRMED);
  });

  it('composeBrief deduplicates duplicate scope lines across pages and features slots (F11)', () => {
    const duplicateScopeClaims: VerifiedClaim[] = [
      {
        point: '5 responsive pages (Home, Menu, Custom Cake Gallery, About, Contact)',
        label: 'Confirmed',
        quote: '5 responsive pages (Home, Menu, Custom Cake Gallery, About, Contact).',
        slot: 'pages',
        reason: 'Explicit pages',
        match_type: 'exact',
        span_start: 0,
        span_end: 69,
      },
      {
        point: '5 responsive pages (Home, Menu, Custom Cake Gallery, About, Contact)',
        label: 'Confirmed',
        quote: '5 responsive pages (Home, Menu, Custom Cake Gallery, About, Contact).',
        slot: 'features',
        reason: 'Explicit feature',
        match_type: 'exact',
        span_start: 0,
        span_end: 69,
      },
    ];
    const brief = composeBrief({ claims: duplicateScopeClaims });
    const scopeSection = brief.sections.find((s) => s.field === 'Scope (confirmed)');
    expect(scopeSection?.content).toBe(
      '5 responsive pages (Home, Menu, Custom Cake Gallery, About, Contact)',
    );
    expect(scopeSection?.sources).toHaveLength(1);
  });

  it('rankQuestions puts price/date questions before non-price/date questions and caps at 20 (F12)', () => {
    const questions = rankQuestions(sampleClaims, 'en');
    expect(questions.length).toBeGreaterThan(0);
    expect(questions.length).toBeLessThanOrEqual(20);

    // Every price/date question must precede every non-price/date question
    let seenNonPriceDate = false;
    for (const q of questions) {
      if (!q.affectsPriceOrDate) {
        seenNonPriceDate = true;
      } else {
        expect(seenNonPriceDate).toBe(false);
      }
    }
  });

  it('computes rule-based quoteReadiness across not_ready, partly_ready, and ready_to_quote (F24)', () => {
    const emptyReadiness = quoteReadiness(buildChecklist([]));
    expect(emptyReadiness.status).toBe('not_ready');
    expect(emptyReadiness.missingCriticalSlots.length).toBe(6);

    const partialReadiness = quoteReadiness(
      buildChecklist([
        ...sampleClaims,
        {
          point: 'Works on phones',
          label: 'Confirmed',
          quote: 'Must work on phones.',
          slot: 'features',
          reason: 'Confirmed',
          match_type: 'exact',
          span_start: 0,
          span_end: 20,
        },
      ]),
    );
    expect(partialReadiness.status).toBe('partly_ready');

    const fullClaims: VerifiedClaim[] = (
      ['pages', 'features', 'deadline', 'currency', 'payment_trigger', 'revisions'] as const
    ).map((slot, idx) => ({
      point: `${slot} confirmed`,
      label: 'Confirmed' as const,
      quote: `${slot} explicit`,
      slot,
      reason: 'Confirmed',
      match_type: 'exact' as const,
      span_start: idx,
      span_end: idx + 5,
    }));
    const ready = quoteReadiness(buildChecklist(fullClaims));
    expect(ready.status).toBe('ready_to_quote');
    expect(ready.missingCriticalSlots).toHaveLength(0);
    expect(ready.unclearCriticalSlots).toHaveLength(0);
  });

  it('computes change order amount strictly by hours * hourlyRate + optional extraRoundFee (F18, F25)', () => {
    const base = computeChangeOrderAmount({ hours: 4, hourlyRate: 1500 });
    expect(base.totalAmount).toBe(6000);
    expect(base.extraRoundFee).toBe(0);
    expect(base.formula).toContain('6000');

    const withExtra = computeChangeOrderAmount({
      hours: 3.5,
      hourlyRate: 2000,
      includeExtraRound: true,
      extraRoundFee: 1000,
    });
    expect(withExtra.baseAmount).toBe(7000);
    expect(withExtra.extraRoundFee).toBe(1000);
    expect(withExtra.totalAmount).toBe(8000);

    const withoutExtraFlag = computeChangeOrderAmount({
      hours: 3.5,
      hourlyRate: 2000,
      includeExtraRound: false,
      extraRoundFee: 1000,
    });
    expect(withoutExtraFlag.totalAmount).toBe(7000);

    expect(() => computeChangeOrderAmount({ hours: -1, hourlyRate: 500 })).toThrow(RangeError);
    expect(() => computeChangeOrderAmount({ hours: Number.NaN, hourlyRate: 500 })).toThrow(
      RangeError,
    );

    const policy = revisionPolicy({ revisionRounds: 2, extraRoundFee: 1000, currency: 'INR' });
    expect(policy).toContain('2 rounds');
    expect(policy).toContain('INR 1000');

    const draft = draftChangeOrder({
      item: 'Add online payment gateway',
      quote: 'Also add Razorpay payment gateway.',
      hours: 6,
      hourlyRate: 1000,
      currency: 'INR',
      includeExtraRound: true,
      extraRoundFee: 500,
      revisionRounds: 2,
      language: 'en',
    });
    expect(draft.amount.totalAmount).toBe(6500);
    expect(draft.text).toContain('6500');
    expect(draft.text).toContain('2 rounds');
  });

  it('checkScopeChange classifies in_scope, out_of_scope, and ambiguous with exact quote (F17)', () => {
    const snapshot: VerifiedClaim[] = [
      {
        point: 'Homepage and contact page',
        label: 'Confirmed',
        quote: 'Homepage and contact page',
        slot: 'pages',
        reason: 'Confirmed',
        match_type: 'exact',
        span_start: 0,
        span_end: 25,
      },
    ];

    const outOfScope = checkScopeChange('Also add a blog and Razorpay payment gateway.', snapshot);
    expect(outOfScope.verdict).toBe('out_of_scope');
    expect('Also add a blog and Razorpay payment gateway.').toContain(outOfScope.quote);

    const inScope = checkScopeChange(
      'For the contact page, keep a simple address block.',
      snapshot,
    );
    expect(inScope.verdict).toBe('in_scope');

    const ambiguous = checkScopeChange('Make the whole thing pop nicely asap.', snapshot);
    expect(ambiguous.verdict).toBe('ambiguous');
  });

  it('detects all numbered out-of-scope additions and never quotes bare greetings (F17)', () => {
    const snapshot: VerifiedClaim[] = [
      {
        point: '5 responsive pages (Home, Menu, Gallery, About, Contact)',
        label: 'Confirmed',
        quote: '5 responsive pages (Home, Menu, Gallery, About, Contact)',
        slot: 'pages',
        reason: 'Confirmed',
        match_type: 'exact',
        span_start: 0,
        span_end: 56,
      },
    ];

    const followUp = [
      'Hey! After chatting with my co-founder, we actually want a few extra features added into this same INR 45,000 budget before festival launch:',
      '1. Razorpay payment gateway',
      '2. WhatsApp cart',
      '3. Multi-language menu',
      '4. Pincode delivery checker',
      'Also share mockups by Friday.',
    ].join('\n');

    const result = checkScopeChange(followUp, snapshot);
    expect(result.verdict).toBe('out_of_scope');
    expect(result.quote.trim().toLowerCase()).not.toBe('hey!');
    expect(result.quote.trim().toLowerCase()).not.toBe('hi');
    expect(followUp).toContain(result.quote);
    expect(result.reason).toContain('Razorpay payment gateway');
    expect(result.reason).toContain('WhatsApp cart');
    expect(result.reason).toContain('Multi-language menu');
    expect(result.reason).toContain('Pincode delivery checker');

    // Bare greeting skipped for in_scope messages too
    const greetingInScope = checkScopeChange('Hi! Please update the Menu page wording.', snapshot);
    expect(greetingInScope.verdict).toBe('in_scope');
    expect(greetingInScope.quote).toBe('Please update the Menu page wording.');

    // Inline numbered additions without explicit "extra" keyword
    const inlineList =
      'Hello! 1. Razorpay payment gateway 2. WhatsApp cart 3. Multi-language menu 4. Pincode delivery checker';
    const inlineResult = checkScopeChange(inlineList, snapshot);
    expect(inlineResult.verdict).toBe('out_of_scope');
    expect(inlineResult.quote).not.toBe('Hello!');
    expect(inlineResult.reason).toContain('Razorpay payment gateway');
    expect(inlineResult.reason).toContain('WhatsApp cart');
    expect(inlineResult.reason).toContain('Multi-language menu');
    expect(inlineResult.reason).toContain('Pincode delivery checker');
  });

  it('runs end-to-end rule pipeline on Appendix A bakery sample', () => {
    const bakery =
      "Need a modern website quickly for my bakery. Homepage and contact page at least. Logo coming next week from my cousin. Budget 15k, half now. Must work on phones. Let's launch before Diwali.";
    const res = runRuleAnalysis(bakery, { language: 'en' });

    expect(res.mask.hasPii).toBe(false);
    expect(res.segments).toHaveLength(6);
    expect(res.brief.slots.pages.status).toBe('Confirmed');
    expect(res.brief.slots.features.status).toBe('Confirmed');
    expect(res.brief.slots.payment_trigger.status).toBe('Confirmed');
    expect(res.brief.slots.currency.status).toBe('Unclear');
    expect(res.brief.slots.deadline.status).toBe('Unclear');
    expect(res.readiness.status).toBe('partly_ready');
    expect(res.questions[0]?.affectsPriceOrDate).toBe(true);
  });
});
