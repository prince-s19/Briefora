import { describe, expect, it, vi } from 'vitest';
import { createAiHandler, validateModelConfig } from '../../api/ai';
import {
  createCircuitBreaker,
  createConfidenceHandler,
  createHttpJevTransport,
} from '../../api/confidence';
import { createHealthHandler } from '../../api/health';
import { validateProdEnv } from '../../scripts/check-prod-env.mjs';
import type { ConfidenceRequest } from '../../src/shared/schemas';

const validReviewBody = JSON.stringify({
  task: 'review',
  text: 'Need homepage and contact page. Budget INR 15000.',
  language: 'en',
});

const validConfidenceRequest: ConfidenceRequest = {
  point: 'Homepage required',
  label: 'Confirmed',
  quote: 'Need homepage',
  text: 'Need homepage and contact page.',
};
const validConfidenceBody = JSON.stringify(validConfidenceRequest);

function toUrlString(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

describe('WP-7: confidence retry, backoff, and circuit breaker', () => {
  it('retries once on transient 502 and recovers cleanly', async () => {
    const sleepCalls: number[] = [];
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ answers: { quote_backs_claim: { noul: 0.88 } } }), {
          status: 200,
        }),
      );

    const transport = createHttpJevTransport(fetchMock, {
      maxAttempts: 2,
      retryDelayMs: 50,
      sleep: (ms) => {
        sleepCalls.push(ms);
        return Promise.resolve();
      },
    });

    const result = await transport.score(validConfidenceRequest, {
      url: 'https://api.laya.studio/v1/systemone',
      apiKey: 'lsk_test_dummy',
      timeoutMs: 2_000,
      model: 'jev-latest',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleepCalls).toEqual([50]);
    expect(result).toEqual({ score: 0.88 });
  });

  it('does not retry non-retryable 400 errors', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('bad request', { status: 400 }));
    const transport = createHttpJevTransport(fetchMock, {
      maxAttempts: 3,
      retryDelayMs: 10,
      sleep: () => Promise.resolve(),
    });

    const result = await transport.score(validConfidenceRequest, {
      url: 'https://api.laya.studio/v1/systemone',
      apiKey: 'lsk_test_dummy',
      timeoutMs: 2_000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toBeNull();
  });

  it('opens circuit breaker after threshold consecutive failures and recovers after cooldown', async () => {
    let clock = 1_000;
    const breaker = createCircuitBreaker(3, 30_000);
    const transport = {
      score: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ invalid: true })
        .mockRejectedValueOnce(new Error('timeout'))
        .mockResolvedValueOnce({ score: 0.82 }),
    };

    const handler = createConfidenceHandler({
      transport,
      circuitBreaker: breaker,
      now: () => clock,
      logger: () => undefined,
      env: { LAYA_API_KEY: 'lsk_test_dummy' },
    });

    const post = () =>
      handler(
        new Request('https://briefora.test/api/confidence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: validConfidenceBody,
        }),
      );

    expect((await post()).status).toBe(502);
    expect((await post()).status).toBe(502);
    expect((await post()).status).toBe(502);
    expect(breaker.state(clock)).toBe('open');

    const fastFail = await post();
    expect(fastFail.status).toBe(503);
    expect(fastFail.headers.get('X-Briefora-Circuit')).toBe('open');
    expect(transport.score).toHaveBeenCalledTimes(3);

    clock += 30_001;
    expect(breaker.state(clock)).toBe('half-open');
    const recovered = await post();
    expect(recovered.status).toBe(200);
    expect(recovered.headers.get('X-Briefora-Circuit')).toBe('closed');
    expect(recovered.headers.get('X-Briefora-Thresholds')).toBe('uncalibrated');
    expect(breaker.state(clock)).toBe('closed');
  });

  it('returns 503 when scorer is unset', async () => {
    const handler = createConfidenceHandler({
      logger: () => undefined,
      env: {},
    });
    const res = await handler(
      new Request('https://briefora.test/api/confidence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: validConfidenceBody,
      }),
    );
    expect(res.status).toBe(503);
  });
});

describe('WP-8: shared multi-instance rate limiting and prod env guard', () => {
  it('enforces shared limit across two separate handler instances', async () => {
    const counts = new Map<string, number>();
    const sharedFetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = toUrlString(input);
      if (url.includes('redis.example.test')) {
        const rawBody = typeof init?.body === 'string' ? init.body : '[["INCR","shared"]]';
        const pipeline = JSON.parse(rawBody) as Array<[string, string]>;
        const key = pipeline[0]?.[1] ?? 'k';
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        return Promise.resolve(
          new Response(JSON.stringify([{ result: next }, { result: 1 }]), { status: 200 }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        points: [
                          {
                            point: 'Homepage',
                            label: 'Confirmed',
                            quote: 'Need homepage',
                            slot: 'pages',
                            reason: 'Explicit',
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    };

    const sharedEnv = {
      GEMINI_API_KEY: 'gm_test',
      UPSTASH_REDIS_REST_URL: 'https://redis.example.test',
      UPSTASH_REDIS_REST_TOKEN: 'tok_test',
      RATE_LIMIT_PER_MINUTE: '2',
    };

    const instanceA = createAiHandler({
      fetch: sharedFetch,
      logger: () => undefined,
      now: () => 1_700_000_000_000,
      env: sharedEnv,
    });
    const instanceB = createAiHandler({
      fetch: sharedFetch,
      logger: () => undefined,
      now: () => 1_700_000_000_000,
      env: sharedEnv,
    });

    const req = () =>
      new Request('https://briefora.test/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '203.0.113.10',
        },
        body: validReviewBody,
      });

    const r1 = await instanceA(req());
    const r2 = await instanceB(req());
    const r3 = await instanceA(req());

    expect(r1.status).toBe(200);
    expect(r1.headers.get('X-Briefora-Rate-Limit-Store')).toBe('shared');
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
  });

  it('fails strict prod env check with variable names only (never values)', () => {
    const res = validateProdEnv(
      { VERCEL_ENV: 'production', GEMINI_API_KEY: 'super-secret-value' },
      { strict: true },
    );
    expect(res.ok).toBe(false);
    expect(res.missing.join(' ')).toContain('UPSTASH_REDIS_REST_URL');
    expect(res.missing.join(' ')).not.toContain('super-secret-value');
  });
});

describe('WP-9: model config validation, health probe, and forced Groq fallback', () => {
  it('rejects unknown model identifiers with a clear error unless overridden', () => {
    expect(validateModelConfig({ GEMINI_API_KEY: 'k', GEMINI_MODEL: 'not-a-real-model' }).ok).toBe(
      false,
    );
    expect(
      validateModelConfig({
        GEMINI_API_KEY: 'k',
        GEMINI_MODEL: 'custom-model-v9',
        ALLOW_CUSTOM_MODEL_IDS: '1',
      }).ok,
    ).toBe(true);
  });

  it('serves /api/health without leaking API key values', async () => {
    const health = createHealthHandler(() => ({
      GEMINI_API_KEY: 'AIzaSecretShouldNeverAppear',
      GROQ_API_KEY: 'gsk_SecretShouldNeverAppear',
      LAYA_API_KEY: 'lsk_live_SecretShouldNeverAppear',
    }));
    const res = health(new Request('https://briefora.test/api/health', { method: 'GET' }));
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(text).not.toContain('SecretShouldNeverAppear');
    const json = JSON.parse(text) as {
      status: string;
      models: { confidence: { thresholdsCalibrated: boolean } };
      rateLimiter: string;
    };
    expect(json.status).toBe('ok');
    expect(json.models.confidence.thresholdsCalibrated).toBe(false);
    expect(json.rateLimiter).toBe('memory-fallback');
  });

  it('falls back to Groq when Gemini fails and returns 502 when both fail', async () => {
    const geminiDownGroqOk = vi.fn<typeof fetch>((input) => {
      if (toUrlString(input).includes('generativelanguage.googleapis.com')) {
        return Promise.resolve(new Response('boom', { status: 503 }));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    points: [
                      {
                        point: 'Homepage',
                        label: 'Confirmed',
                        quote: 'Need homepage',
                        slot: 'pages',
                        reason: 'Explicit',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200 },
        ),
      );
    });

    const handlerGroq = createAiHandler({
      fetch: geminiDownGroqOk,
      logger: () => undefined,
      env: { GEMINI_API_KEY: 'gm', GROQ_API_KEY: 'gq' },
    });
    const resGroq = await handlerGroq(
      new Request('https://briefora.test/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: validReviewBody,
      }),
    );
    expect(resGroq.status).toBe(200);
    expect(resGroq.headers.get('X-Briefora-Provider')).toBe('groq');

    const bothDown = createAiHandler({
      fetch: vi.fn<typeof fetch>().mockResolvedValue(new Response('down', { status: 503 })),
      logger: () => undefined,
      env: { GEMINI_API_KEY: 'gm', GROQ_API_KEY: 'gq' },
    });
    const resDown = await bothDown(
      new Request('https://briefora.test/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: validReviewBody,
      }),
    );
    expect(resDown.status).toBe(502);
  });
});
