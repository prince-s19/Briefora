import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { AiRequestSchema, ConfidenceResponseSchema } from '@/shared/schemas';

describe('shared schemas properties (BP §11.3, §17)', () => {
  it('never accepts scope or reply payloads longer than 5,000 characters', () => {
    fc.assert(
      fc.property(
        fc.constantFrom<'scope' | 'reply'>('scope', 'reply'),
        fc.string({ minLength: 5_001, maxLength: 6_000 }),
        (task, text) => {
          const payload =
            task === 'scope'
              ? { task, text, language: 'en' as const, snapshot: 'ok' }
              : { task, text, language: 'en' as const };
          expect(AiRequestSchema.safeParse(payload).success).toBe(false);
        },
      ),
    );
  });

  it('only accepts confidence scores in [0, 1]', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true }), (score) => {
        const parsed = ConfidenceResponseSchema.safeParse({ score });
        expect(parsed.success).toBe(score >= 0 && score <= 1);
      }),
    );
  });
});
