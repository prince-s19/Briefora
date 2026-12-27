import { describe, expect, it } from 'vitest';
import { detectLanguage, flagVagueTerms, runRuleAnalysis } from '@/core';
import type { ClaimLabel, SupportedLanguage } from '@/shared/schemas';
import goldSetData from './gold-set.json';

/**
 * Multilingual gold-set benchmark harness (BP §10, §24; AGENTS.md §2.4, §2.7).
 *
 * NOTE: `tests/gold/gold-set.json` contains 30 anonymised synthetic development requests per
 * language (150 total), single-annotator labelled (`synthetic_single_annotator_pending_human_double_review`).
 * Independent dual human annotation with third-annotator tie-break is still required before
 * claiming human double-labelled gold-set accuracy per BP §24.
 */

interface GoldSample {
  id: string;
  language: SupportedLanguage;
  text: string;
  expectedConfirmedSlots: string[];
  expectedHasVagueFlag: boolean;
}

const GOLD_SAMPLES = goldSetData.samples as readonly GoldSample[];

describe('Multilingual gold set (30 requests/language, 150 total)', () => {
  it('enforces exact offsets, Quote-or-Drop invariant, and reports per-language metrics', () => {
    const languages: SupportedLanguage[] = ['en', 'ta', 'tanglish', 'hi', 'hinglish'];
    const summary = Object.fromEntries(
      languages.map((lang) => [
        lang,
        {
          samples: 0,
          langMatches: 0,
          confirmed: 0,
          unclear: 0,
          missing: 0,
          unverifiedConfirmed: 0,
          vagueTp: 0,
          vagueFp: 0,
          vagueTn: 0,
          vagueFn: 0,
          vaguePrecision: 0,
          vagueRecall: 0,
          vagueF1: 0,
        },
      ]),
    ) as Record<
      SupportedLanguage,
      {
        samples: number;
        langMatches: number;
        confirmed: number;
        unclear: number;
        missing: number;
        unverifiedConfirmed: number;
        vagueTp: number;
        vagueFp: number;
        vagueTn: number;
        vagueFn: number;
        vaguePrecision: number;
        vagueRecall: number;
        vagueF1: number;
      }
    >;

    for (const sample of GOLD_SAMPLES) {
      const stats = summary[sample.language];
      stats.samples += 1;

      const detected = detectLanguage(sample.text, sample.language);
      if (detected === sample.language) {
        stats.langMatches += 1;
      }

      const vagueFlags = flagVagueTerms(sample.text, sample.language);
      const predictedHasVague = vagueFlags.length > 0;
      if (predictedHasVague && sample.expectedHasVagueFlag) stats.vagueTp += 1;
      else if (predictedHasVague && !sample.expectedHasVagueFlag) stats.vagueFp += 1;
      else if (!predictedHasVague && !sample.expectedHasVagueFlag) stats.vagueTn += 1;
      else stats.vagueFn += 1;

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
          expect(isVerified, `${sample.id}: unverified Confirmed claim "${claim.point}"`).toBe(
            true,
          );
        } else if (label === 'Unclear') {
          stats.unclear += 1;
        } else {
          stats.missing += 1;
        }
      }

      for (const slot of sample.expectedConfirmedSlots) {
        const entry = res.brief.slots[slot as keyof typeof res.brief.slots];
        expect(entry.status, `${sample.id} slot ${slot}`).toBe('Confirmed');
      }
    }

    for (const lang of languages) {
      const s = summary[lang];
      expect(s.samples).toBe(30);
      expect(s.unverifiedConfirmed).toBe(0);
      s.vaguePrecision = Number(
        (s.vagueTp + s.vagueFp > 0 ? s.vagueTp / (s.vagueTp + s.vagueFp) : 0).toFixed(3),
      );
      s.vagueRecall = Number(
        (s.vagueTp + s.vagueFn > 0 ? s.vagueTp / (s.vagueTp + s.vagueFn) : 0).toFixed(3),
      );
      s.vagueF1 = Number(
        (s.vaguePrecision + s.vagueRecall > 0
          ? (2 * s.vaguePrecision * s.vagueRecall) / (s.vaguePrecision + s.vagueRecall)
          : 0
        ).toFixed(3),
      );
    }

    expect(GOLD_SAMPLES.length).toBe(150);
    console.info('MULTILINGUAL_GOLD_BENCHMARK', JSON.stringify(summary));
  }, 15_000);
});
