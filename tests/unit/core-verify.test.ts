import { describe, expect, it } from 'vitest';
import { normalizeWhitespaceAndCase, verifyQuotes } from '@/core/verify';

describe('F08 verifyQuotes — Quote-or-Drop verifier (BP §9.1, Fig 5)', () => {
  it('normalises whitespace and case only, preserving punctuation inside quotes', () => {
    expect(normalizeWhitespaceAndCase('  Budget   15k,  HALF now!  ')).toBe(
      'budget 15k, half now!',
    );

    const original = 'Homepage  and\n  contact page, at least!';
    const result = verifyQuotes(
      [
        {
          point: 'Homepage and contact page',
          label: 'Confirmed',
          quote: 'homepage and contact page, at least!',
          slot: 'pages',
          reason: 'Pages listed',
        },
      ],
      original,
    );

    expect(result.claims).toHaveLength(1);
    expect(result.claims[0]?.label).toBe('Confirmed');
    expect(result.claims[0]?.match_type).toBe('exact');
    expect(result.claims[0]?.quote).toBe('Homepage  and\n  contact page, at least!');
    expect(original.slice(result.claims[0]?.span_start ?? 0, result.claims[0]?.span_end ?? 0)).toBe(
      result.claims[0]?.quote,
    );

    // Stripping punctuation must NOT falsely exact-match short quotes
    const punctMismatch = verifyQuotes(
      [
        {
          point: 'Pages',
          label: 'Confirmed',
          quote: 'contact page at least', // missing comma in original
          reason: 'Pages',
        },
      ],
      original,
    );
    expect(punctMismatch.claims[0]?.label).not.toBe('Confirmed');
  });

  it('allows fuzzy match only at >= 95% similarity on a real span of original text', () => {
    // 41 chars; 1 character typo -> similarity = (41 - 1)/41 = 97.56% >= 95%
    const original = 'Deliver homepage and contact page by 15 Nov 2026.';
    const nearQuote = 'Deliver homepage and contakt page by 15 Nov 2026.';
    const res = verifyQuotes(
      [
        {
          point: 'Pages and deadline',
          label: 'Confirmed',
          quote: nearQuote,
          reason: 'Stated',
        },
      ],
      original,
    );

    expect(res.claims).toHaveLength(1);
    expect(res.claims[0]?.label).toBe('Confirmed');
    expect(res.claims[0]?.match_type).toBe('fuzzy');
    expect(res.claims[0]?.quote).toBe(original);

    // Below 95% similarity -> dropped and logged
    const lowSimQuote = 'Deliver hompage and cntact pge by 15 Nov 2026.';
    const dropped = verifyQuotes(
      [
        {
          point: 'Low similarity claim',
          label: 'Confirmed',
          quote: lowSimQuote,
          reason: 'Stated',
        },
      ],
      original,
    );
    expect(dropped.claims).toHaveLength(0);
    expect(dropped.log[0]?.action).toBe('dropped');
    expect(dropped.log[0]?.finalLabel).toBe('Dropped');
  });

  it('turns empty quote into Unclear with reason "no quote" if useful, else drops', () => {
    const original = 'Must work on phones.';
    const res = verifyQuotes(
      [
        {
          point: 'Client wants 2 revision rounds',
          label: 'Confirmed',
          quote: '   ',
          slot: 'revisions',
          reason: 'Claimed',
        },
        {
          point: '..',
          label: 'Confirmed',
          quote: '',
          reason: 'Noise',
        },
      ],
      original,
    );

    expect(res.claims).toHaveLength(1);
    expect(res.claims[0]?.label).toBe('Unclear');
    expect(res.claims[0]?.reason).toBe('no quote');
    expect(res.claims[0]?.downgraded_from).toBe('Confirmed');
    expect(res.log.some((l) => l.action === 'downgraded')).toBe(true);
    expect(res.log.some((l) => l.action === 'dropped')).toBe(true);
  });

  it('drops claims with fabricated quotes not in original text and logs them', () => {
    const original = 'Homepage and contact page at least.';
    const res = verifyQuotes(
      [
        {
          point: 'Free hosting for 5 years',
          label: 'Confirmed',
          quote: 'Free hosting for 5 years included',
          slot: 'hosting',
          reason: 'Hallucinated',
        },
      ],
      original,
    );

    expect(res.claims).toHaveLength(0);
    expect(res.log).toHaveLength(1);
    expect(res.log[0]?.action).toBe('dropped');
    expect(res.log[0]?.finalLabel).toBe('Dropped');
  });

  it('downgrades Confirmed claims containing vague words or relative dates and logs reason', () => {
    const original = 'Need a modern website quickly. Logo coming next week. Launch before Diwali.';
    const res = verifyQuotes(
      [
        {
          point: 'Modern website',
          label: 'Confirmed',
          quote: 'Need a modern website quickly.',
          reason: 'AI said confirmed',
        },
        {
          point: 'Logo timing',
          label: 'Confirmed',
          quote: 'Logo coming next week.',
          slot: 'content_owner',
          reason: 'AI said confirmed',
        },
        {
          point: 'Diwali launch',
          label: 'Confirmed',
          quote: 'Launch before Diwali.',
          slot: 'deadline',
          reason: 'AI said confirmed',
        },
      ],
      original,
    );

    expect(res.claims).toHaveLength(3);
    for (const claim of res.claims) {
      expect(claim.label).toBe('Unclear');
      expect(claim.downgraded_from).toBe('Confirmed');
    }
    expect(res.log.every((l) => l.action === 'downgraded')).toBe(true);
  });

  it('never upgrades an Unclear or Missing label even when quote is exact and clean', () => {
    const original = 'Homepage and contact page at least.';
    const res = verifyQuotes(
      [
        {
          point: 'Pages unclear',
          label: 'Unclear',
          quote: 'Homepage and contact page at least.',
          slot: 'pages',
          reason: 'Marked unclear by user',
        },
        {
          point: 'Hosting missing',
          label: 'Missing',
          quote: '',
          slot: 'hosting',
          reason: 'Not mentioned',
        },
      ],
      original,
    );

    expect(res.claims[0]?.label).toBe('Unclear');
    expect(res.claims[1]?.label).toBe('Missing');
  });
});
