import { describe, expect, it } from 'vitest';
import { SupportedLanguageSchema } from '@/shared/schemas';
import { extractPoints } from '@/core/extract';
import { flagVagueTerms, getLexicon, labelPoints } from '@/core/label';
import { segment } from '@/core/segment';

describe('lexicons & F06/F07/F09 extraction and labelling (BP §9, §10, Appendix A)', () => {
  it('loads all 5 language lexicons with required fields and variants', () => {
    for (const lang of SupportedLanguageSchema.options) {
      const entries = getLexicon(lang);
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.word.length).toBeGreaterThan(0);
        expect(entry.language).toBe(lang);
        expect(['Confirmed', 'Unclear', 'Missing']).toContain(entry.label);
        expect(Array.isArray(entry.variants)).toBe(true);
      }
    }

    const tanglish = getLexicon('tanglish');
    const venumEntry = tanglish.find((e) => e.word === 'venum');
    expect(venumEntry?.variants).toContain('venam');
    expect(venumEntry?.variants).toContain('vaynum');

    const hinglish = getLexicon('hinglish');
    const chahiyeEntry = hinglish.find((e) => e.word === 'chahiye');
    expect(chahiyeEntry?.variants).toContain('chaiye');
  });

  it('flags vague words and relative dates across English, Tamil, Tanglish, Hindi, Hinglish (F09)', () => {
    const enFlags = flagVagueTerms(
      'Need a modern simple website quickly and nice ASAP next week before Diwali.',
      'en',
    );
    const enMatched = enFlags.map((f) => f.matchedText.toLowerCase());
    expect(enMatched).toContain('modern');
    expect(enMatched).toContain('simple');
    expect(enMatched).toContain('quickly');
    expect(enMatched).toContain('nice');
    expect(enMatched).toContain('asap');
    expect(enMatched).toContain('next week');
    expect(enMatched).toContain('before diwali');

    const tanglishFlags = flagVagueTerms(
      'Modern-a website seekiram venum adutha varam.',
      'tanglish',
    );
    expect(tanglishFlags.length).toBeGreaterThanOrEqual(3);

    const hinglishFlags = flagVagueTerms('Accha website jaldi chahiye agle hafte.', 'hinglish');
    expect(hinglishFlags.length).toBeGreaterThanOrEqual(3);

    const taFlags = flagVagueTerms('நவீன இணையதளம் சீக்கிரம் வேண்டும் அடுத்த வாரம்.', 'ta');
    expect(taFlags.length).toBeGreaterThanOrEqual(3);

    const hiFlags = flagVagueTerms('आधुनिक वेबसाइट जल्दी चाहिए अगले हफ्ते।', 'hi');
    expect(hiFlags.length).toBeGreaterThanOrEqual(3);
  });

  it('enforces BP §9 labelling rules: Confirmed, Unclear, Missing, and never upgrades', () => {
    const text =
      'Homepage and contact page at least. Logo coming next week. Budget 15k. Need a modern website.';
    const labeled = labelPoints(
      [
        {
          point: 'Homepage and contact page at least',
          label: 'Confirmed',
          quote: 'Homepage and contact page at least.',
          slot: 'pages',
          reason: 'Explicit pages',
        },
        {
          point: 'Logo coming next week',
          label: 'Confirmed', // Should downgrade to Unclear due to "next week"
          quote: 'Logo coming next week.',
          slot: 'content_owner',
          reason: 'Logo stated',
        },
        {
          point: 'Budget 15k',
          label: 'Confirmed', // Should downgrade to Unclear due to missing currency
          quote: 'Budget 15k.',
          slot: 'currency',
          reason: 'Budget stated',
        },
        {
          point: 'Style already unclear',
          label: 'Unclear', // Must NEVER be upgraded to Confirmed
          quote: 'Homepage and contact page at least.',
          reason: 'Marked unclear',
        },
      ],
      text,
      { language: 'en', includeMissingSlots: true },
    );

    const pages = labeled.find((p) => p.slot === 'pages');
    expect(pages?.label).toBe('Confirmed');

    const content = labeled.find((p) => p.slot === 'content_owner');
    expect(content?.label).toBe('Unclear');

    const currency = labeled.find((p) => p.slot === 'currency');
    expect(currency?.label).toBe('Unclear');

    const neverUpgraded = labeled.find((p) => p.point === 'Style already unclear');
    expect(neverUpgraded?.label).toBe('Unclear');

    // Uncovered slots should appear as Missing
    const missingSlots = labeled.filter((p) => p.label === 'Missing').map((p) => p.slot);
    expect(missingSlots).toContain('revisions');
    expect(missingSlots).toContain('sign_off');
    expect(missingSlots).toContain('hosting');
    expect(missingSlots).toContain('domain');
    expect(missingSlots).toContain('deadline');
    expect(missingSlots).toContain('payment_trigger');
  });

  it('extracts and labels the BP Appendix A bakery sample accurately', () => {
    const bakery =
      "Need a modern website quickly for my bakery. Homepage and contact page at least. Logo coming next week from my cousin. Budget 15k, half now. Must work on phones. Let's launch before Diwali.";
    const segs = segment(bakery, 'en');
    const candidates = extractPoints(segs, 'en');
    const labeled = labelPoints(candidates, bakery, { language: 'en', includeMissingSlots: true });

    const pages = labeled.find((p) => p.slot === 'pages');
    expect(pages?.label).toBe('Confirmed');
    expect(pages?.quote).toBe('Homepage and contact page at least.');

    const phones = labeled.find((p) => p.slot === 'features' && p.quote === 'Must work on phones.');
    expect(phones?.label).toBe('Confirmed');

    const payment = labeled.find((p) => p.slot === 'payment_trigger');
    expect(payment?.label).toBe('Confirmed');
    expect(payment?.quote).toBe('Budget 15k, half now.');

    const currency = labeled.find((p) => p.slot === 'currency');
    expect(currency?.label).toBe('Unclear');
    expect(currency?.quote).toBe('Budget 15k');

    const logo = labeled.find((p) => p.slot === 'content_owner');
    expect(logo?.label).toBe('Unclear');
    expect(logo?.quote).toBe('Logo coming next week from my cousin.');

    const deadlineUnclear = labeled.filter((p) => p.slot === 'deadline');
    expect(deadlineUnclear.length).toBeGreaterThanOrEqual(1);
    expect(deadlineUnclear.every((d) => d.label === 'Unclear')).toBe(true);

    const styleUnclear = labeled.find(
      (p) => p.label === 'Unclear' && p.quote.toLowerCase().includes('modern'),
    );
    expect(styleUnclear).toBeDefined();

    const missingSlots = labeled.filter((p) => p.label === 'Missing').map((p) => p.slot);
    expect(missingSlots).toEqual(
      expect.arrayContaining(['revisions', 'sign_off', 'hosting', 'domain']),
    );
  });

  it('handles explicit calendar dates and explicit currencies as Confirmed', () => {
    const text = 'Launch on 15 Nov 2026. Budget INR 25000, 50% advance. 2 rounds of revisions.';
    const segs = segment(text, 'en');
    const candidates = extractPoints(segs, 'en');
    const labeled = labelPoints(candidates, text, { language: 'en', includeMissingSlots: false });

    expect(labeled.find((p) => p.slot === 'deadline')?.label).toBe('Confirmed');
    expect(labeled.find((p) => p.slot === 'currency')?.label).toBe('Confirmed');
    expect(labeled.find((p) => p.slot === 'payment_trigger')?.label).toBe('Confirmed');
    expect(labeled.find((p) => p.slot === 'revisions')?.label).toBe('Confirmed');
  });
});
