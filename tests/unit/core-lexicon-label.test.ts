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

  it('deduplicates repeated PDF lines, ignores header/contact metadata, skips generic single-word deliverables, and prevents menu counts from matching payment/currency', () => {
    const pdfText = [
      'CLIENT PROJECT BRIEF — CARDAMOM & CRUMB BAKERY',
      'CLIENT PROJECT BRIEF — CARDAMOM & CRUMB BAKERY',
      'Prepared by: Kavya Krishnan (Owner) | Indiranagar, Bengaluru',
      'Phone: +91 98765 01042 | Email: kavya.owner@example.com | WhatsApp: +91 98765 01043',
      'GST Reference (placeholder): 29ABCDE1234F1Z5 | Bank Ref: XXXX-XXXX-9012',
      '1. What we need (Initial Request)',
      'Hi! We run a neighborhood artisan bakery and want a simple website so customers can browse our cakes and place pickup requests.',
      'Please build exactly 5 pages: Home, Menu & Prices, Custom Cake Gallery, About Our Bakery, and Contact & Store Hours.',
      'Please build exactly 5 pages: Home, Menu & Prices, Custom Cake Gallery, About Our Bakery, and Contact & Store Hours.',
      '- Confirmed deliverables: 5 responsive pages (Home, Menu, Custom Cake Gallery, About, Contact).',
      '- Confirmed deliverables: 5 responsive pages (Home, Menu, Custom Cake Gallery, About, Contact).',
      '- Menu catalog must list up to 25 bakery items with prices in INR and egg/eggless tags.',
      '- Confirmed budget: INR 45,000 total project fee.',
      '- Payment terms: 50% advance (INR 22,500) at kickoff, remaining 50% on final handover.',
      '- We need an online store and a mobile app for delivery tracking.',
      '4. Contact & Escalation',
      'Primary Contact: Kavya Krishnan (+91 98765 01042, kavya.owner@example.com).',
      'Secondary Store Manager:',
      'Rohan Verma (+91 98450 01988, rohan.mgr@example.org).',
      'Date: 2026-12-27',
    ].join('\n');

    const segs = segment(pdfText, 'en');
    const candidates = extractPoints(segs, 'en');
    const labeled = labelPoints(candidates, pdfText, {
      language: 'en',
      includeMissingSlots: false,
    });

    // No pure header or contact-metadata line becomes a claim
    expect(labeled.some((p) => p.quote.includes('CLIENT PROJECT BRIEF'))).toBe(false);
    expect(labeled.some((p) => p.quote.includes('Prepared by:'))).toBe(false);
    expect(labeled.some((p) => p.quote.includes('Phone:'))).toBe(false);
    expect(labeled.some((p) => p.quote.includes('GST Reference'))).toBe(false);
    expect(labeled.some((p) => p.quote.includes('Primary Contact:'))).toBe(false);
    expect(labeled.some((p) => p.quote.includes('Secondary Store Manager'))).toBe(false);
    expect(labeled.some((p) => p.quote.includes('Rohan Verma'))).toBe(false);
    expect(labeled.some((p) => p.quote.startsWith('Date:'))).toBe(false);
    expect(labeled.some((p) => p.quote === 'Hi!')).toBe(false);

    // No generic single-word deliverables ("website", "Store") extracted from titles/headings
    expect(labeled.some((p) => p.point === 'Deliverable: website')).toBe(false);
    expect(labeled.some((p) => p.point.toLowerCase() === 'deliverable: store')).toBe(false);
    // Specific multi-word deliverables ARE still extracted
    expect(labeled.some((p) => p.point.toLowerCase() === 'deliverable: online store')).toBe(true);

    // Repeated sentences are deduplicated
    const fivePagesClaims = labeled.filter(
      (p) => p.slot === 'pages' && p.quote.includes('Please build exactly 5 pages'),
    );
    expect(fivePagesClaims).toHaveLength(1);
    const confirmedDelivClaims = labeled.filter(
      (p) => p.slot === 'pages' && p.quote.includes('Confirmed deliverables: 5 responsive pages'),
    );
    expect(confirmedDelivClaims).toHaveLength(1);

    // Menu quantity line with "INR" must NOT be misclassified into currency or payment_trigger
    expect(
      labeled.some(
        (p) =>
          (p.slot === 'currency' || p.slot === 'payment_trigger') &&
          p.quote.includes('25 bakery items'),
      ),
    ).toBe(false);

    // Actual budget and payment terms ARE classified properly
    expect(
      labeled.some(
        (p) => p.slot === 'currency' && p.label === 'Confirmed' && p.quote.includes('45,000'),
      ),
    ).toBe(true);
    expect(
      labeled.some(
        (p) =>
          p.slot === 'payment_trigger' &&
          p.label === 'Confirmed' &&
          p.quote.includes('50% advance'),
      ),
    ).toBe(true);
  });

  it('deduplicates sentences matching both pages and features and downgrades hedged wording to Unclear', () => {
    const text = [
      'Please build exactly 5 pages: Home, Menu & Prices, Custom Cake Gallery, About Our Bakery, and Contact & Store Hours.',
      '- Confirmed deliverables: 5 responsive pages (Home, Menu, Custom Cake Gallery, About, Contact).',
      '- We might want a couple of Instagram reels embedded on the homepage, let us see how it looks.',
      '- Maybe add a dark mode toggle.',
      '- We are thinking of adding a referral program possibly next month.',
      '- Could also include a newsletter popup if possible.',
    ].join('\n');

    const segs = segment(text, 'en');
    const candidates = extractPoints(segs, 'en');
    const labeled = labelPoints(candidates, text, { language: 'en', includeMissingSlots: false });

    // Cross-slot dedup: each multi-slot sentence appears only ONCE across pages + features
    const galleryMatches = labeled.filter(
      (p) =>
        (p.slot === 'pages' || p.slot === 'features') &&
        p.quote.includes('Please build exactly 5 pages'),
    );
    expect(galleryMatches).toHaveLength(1);

    const responsiveMatches = labeled.filter(
      (p) =>
        (p.slot === 'pages' || p.slot === 'features') &&
        p.quote.includes('Confirmed deliverables: 5 responsive pages'),
    );
    expect(responsiveMatches).toHaveLength(1);

    // Hedged cues must NEVER produce a Confirmed claim
    const hedgedSnippets = [
      'Instagram reels',
      'dark mode toggle',
      'referral program',
      'newsletter popup',
    ];
    for (const snippet of hedgedSnippets) {
      const confirmedMatch = labeled.find(
        (p) => p.label === 'Confirmed' && p.quote.includes(snippet),
      );
      expect(confirmedMatch, `${snippet} must not be Confirmed`).toBeUndefined();
    }
    expect(labeled.find((p) => p.quote.includes('Instagram reels'))?.label).toBe('Unclear');
    expect(labeled.find((p) => p.quote.toLowerCase().includes('maybe'))?.label).toBe('Unclear');
    expect(labeled.find((p) => p.quote.includes('if possible'))?.label).toBe('Unclear');

    // labelPoints itself also downgrades a pre-labelled Confirmed candidate with hedged wording
    const downgraded = labelPoints(
      [
        {
          point: 'Instagram reels on homepage',
          label: 'Confirmed',
          quote: 'We might want a couple of Instagram reels embedded on the homepage.',
          slot: 'pages',
          reason: 'Tentative',
        },
      ],
      text,
      { language: 'en', includeMissingSlots: false },
    );
    expect(downgraded[0]?.label).toBe('Unclear');
  });
});
