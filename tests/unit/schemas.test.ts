import { describe, expect, it } from 'vitest';
import {
  AiRequestSchema,
  ApiErrorSchema,
  ConfidenceResponseSchema,
  ReviewTaskOutputSchema,
} from '@/shared/schemas';

describe('shared schemas (BP §17)', () => {
  it('accepts valid review AI request within 20,000 chars', () => {
    const res = AiRequestSchema.safeParse({
      task: 'review',
      text: 'Need a modern website quickly for my bakery.',
      language: 'en',
    });
    expect(res.success).toBe(true);
  });

  it('rejects scope AI request exceeding 5,000 chars', () => {
    const res = AiRequestSchema.safeParse({
      task: 'scope',
      text: 'a'.repeat(5_001),
      language: 'en',
      snapshot: 'Homepage and contact page.',
    });
    expect(res.success).toBe(false);
  });

  it('validates error shape { error, code } per BP §17.1', () => {
    expect(
      ApiErrorSchema.safeParse({ error: 'Too many requests', code: 'rate_limited' }).success,
    ).toBe(true);
    expect(ApiErrorSchema.safeParse({ error: 'Unknown', code: 'invalid_code' }).success).toBe(
      false,
    );
  });

  it('validates review output and confidence score bounds', () => {
    expect(
      ReviewTaskOutputSchema.safeParse({
        points: [
          {
            point: 'Website for a bakery',
            label: 'Confirmed',
            quote: 'Need a modern website quickly for my bakery.',
            reason: 'Deliverable stated',
          },
        ],
      }).success,
    ).toBe(true);

    expect(ConfidenceResponseSchema.safeParse({ score: 0.85 }).success).toBe(true);
    expect(ConfidenceResponseSchema.safeParse({ score: 1.2 }).success).toBe(false);
  });
});
