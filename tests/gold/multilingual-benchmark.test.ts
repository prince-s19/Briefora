import { describe, expect, it } from 'vitest';
import { detectLanguage, runRuleAnalysis } from '@/core';
import type { ClaimLabel, SupportedLanguage } from '@/shared/schemas';

/**
 * Multilingual starter benchmark harness (BP §10, §24; AGENTS.md §2.4, §2.7).
 *
 * NOTE: This is a small developer starter benchmark (3 anonymised requests per language = 15 total).
 * Per AGENTS.md §2.7 and BP §24, the full Round 2 gold set requires >= 30 anonymised requests per
 * language labelled independently by two human annotators with a third resolving disagreements.
 * Report numbers honestly from this starter harness only — never claim them as the full gold set.
 */

interface StarterSample {
  id: string;
  language: SupportedLanguage;
  text: string;
  expectedConfirmedSlots: string[];
  expectedFlaggedSlots: string[];
}

const STARTER_SAMPLES: readonly StarterSample[] = [
  // English (3)
  {
    id: 'en-1',
    language: 'en',
    text: "Need a modern website quickly for my bakery. Homepage and contact page at least. Logo coming next week from my cousin. Budget 15k, half now. Must work on phones. Let's launch before Diwali.",
    expectedConfirmedSlots: ['pages', 'features', 'payment_trigger'],
    expectedFlaggedSlots: ['deadline', 'currency'],
  },
  {
    id: 'en-2',
    language: 'en',
    text: 'Build a clinic site with home, doctors, and booking page. 2 rounds of revisions included. Launch asap please.',
    expectedConfirmedSlots: ['pages', 'revisions'],
    expectedFlaggedSlots: ['deadline'],
  },
  {
    id: 'en-3',
    language: 'en',
    text: 'We need a portfolio website with gallery page and contact form. Budget INR 20000, 50% advance. We will provide all photos.',
    expectedConfirmedSlots: ['pages', 'content_owner'],
    expectedFlaggedSlots: [],
  },

  // Tamil (3)
  {
    id: 'ta-1',
    language: 'ta',
    text: 'எனக்கு பேக்கரிக்கு முகப்பு பக்கம் மற்றும் தொடர்பு பக்கம் வேண்டும். மொபைலில் வேலை செய்ய வேண்டும்.',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },
  {
    id: 'ta-2',
    language: 'ta',
    text: 'புதிய இணையதளம் சீக்கிரம் வேண்டும். பட்ஜெட் 15000 ரூபாய், பாதி முன்பணம்.',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },
  {
    id: 'ta-3',
    language: 'ta',
    text: 'வணிக தளத்திற்கு 3 பக்கங்கள் உறுதி. லோகோ அடுத்த வாரம் அனுப்புகிறேன்.',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },

  // Tanglish (3)
  {
    id: 'tanglish-1',
    language: 'tanglish',
    text: 'Enaku oru modern website venum quickly. Home page and contact page confirm. Logo next week anupren. Budget INR 20000, 50% advance.',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },
  {
    id: 'tanglish-2',
    language: 'tanglish',
    text: 'Bakery ku website venum. Phone-la work aaganum. Launch seekiram pannanum.',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },
  {
    id: 'tanglish-3',
    language: 'tanglish',
    text: 'Landing page confirm, WhatsApp button vaynum. Hosting vendam, domain iruku.',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },

  // Hindi (3)
  {
    id: 'hi-1',
    language: 'hi',
    text: 'मुझे अपनी बेकरी के लिए वेबसाइट चाहिए। होमपेज और संपर्क पेज जरूरी है।',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },
  {
    id: 'hi-2',
    language: 'hi',
    text: 'वेबसाइट जल्दी चाहिए। बजट 15000 रुपये, आधा एडवांस अभी दूंगा।',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },
  {
    id: 'hi-3',
    language: 'hi',
    text: 'हमारी दुकान के लिए मोबाइल पर चलने वाली साइट बनाइए। लोगो अगले हफ्ते मिलेगा।',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },

  // Hinglish (3)
  {
    id: 'hinglish-1',
    language: 'hinglish',
    text: 'Hume simple landing page aur WhatsApp button chahiye. Deadline ASAP hai. Budget 12000 INR total.',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },
  {
    id: 'hinglish-2',
    language: 'hinglish',
    text: 'Meri bakery ke liye website chaiye, phone par chalna chahiye. 2 revisions included.',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },
  {
    id: 'hinglish-3',
    language: 'hinglish',
    text: 'Homepage aur contact page confirm hai. Logo next week bhejenge, advance 50%.',
    expectedConfirmedSlots: [],
    expectedFlaggedSlots: [],
  },
];

describe('Multilingual starter benchmark (EN, TA, Tanglish, HI, Hinglish)', () => {
  it('detects script/language and enforces Quote-or-Drop invariant across all 5 languages', () => {
    const languages: SupportedLanguage[] = ['en', 'ta', 'tanglish', 'hi', 'hinglish'];
    const summary: Record<
      SupportedLanguage,
      {
        samples: number;
        langMatches: number;
        confirmed: number;
        unclear: number;
        missing: number;
        unverifiedConfirmed: number;
      }
    > = {
      en: {
        samples: 0,
        langMatches: 0,
        confirmed: 0,
        unclear: 0,
        missing: 0,
        unverifiedConfirmed: 0,
      },
      ta: {
        samples: 0,
        langMatches: 0,
        confirmed: 0,
        unclear: 0,
        missing: 0,
        unverifiedConfirmed: 0,
      },
      tanglish: {
        samples: 0,
        langMatches: 0,
        confirmed: 0,
        unclear: 0,
        missing: 0,
        unverifiedConfirmed: 0,
      },
      hi: {
        samples: 0,
        langMatches: 0,
        confirmed: 0,
        unclear: 0,
        missing: 0,
        unverifiedConfirmed: 0,
      },
      hinglish: {
        samples: 0,
        langMatches: 0,
        confirmed: 0,
        unclear: 0,
        missing: 0,
        unverifiedConfirmed: 0,
      },
    };

    for (const sample of STARTER_SAMPLES) {
      const stats = summary[sample.language];
      stats.samples += 1;

      const detected = detectLanguage(sample.text, sample.language);
      if (detected === sample.language) {
        stats.langMatches += 1;
      }

      const res = runRuleAnalysis(sample.text, { language: sample.language });
      expect(res.segments.length).toBeGreaterThan(0);

      for (const seg of res.segments) {
        expect(sample.text.slice(seg.start, seg.end)).toBe(seg.text);
      }

      for (const claim of res.verification.claims) {
        const label: ClaimLabel = claim.label;
        if (label === 'Confirmed') {
          stats.confirmed += 1;
          const isVerified =
            claim.match_type !== 'none' &&
            claim.quote.trim().length > 0 &&
            claim.span_start !== null &&
            claim.span_end !== null &&
            claim.span_end > claim.span_start;
          if (!isVerified) {
            stats.unverifiedConfirmed += 1;
          }
          expect(isVerified).toBe(true);
        } else if (label === 'Unclear') {
          stats.unclear += 1;
        } else {
          stats.missing += 1;
        }
      }

      for (const slot of sample.expectedConfirmedSlots) {
        const entry = res.brief.slots[slot as keyof typeof res.brief.slots];
        expect(entry?.status, `${sample.id} slot ${slot}`).toBe('Confirmed');
      }
      for (const slot of sample.expectedFlaggedSlots) {
        const entry = res.brief.slots[slot as keyof typeof res.brief.slots];
        expect(entry?.status, `${sample.id} flagged slot ${slot}`).toBe('Unclear');
      }
    }

    for (const lang of languages) {
      expect(summary[lang].samples).toBe(3);
      expect(summary[lang].unverifiedConfirmed).toBe(0);
    }

    // Print measured starter benchmark summary for honest reporting
    console.info('MULTILINGUAL_STARTER_BENCHMARK', JSON.stringify(summary));
  });
});
