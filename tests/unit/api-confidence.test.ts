import { describe, expect, it, vi } from 'vitest';
import { createConfidenceHandler, type JevTransport } from '../../api/confidence';
import { type ProxyEnv, type ProxyLogEntry } from '../../api/ai';
import { ApiErrorSchema, ConfidenceResponseSchema } from '@/shared/schemas';

function makeConfidenceRequest(body: unknown, headers: Record<string, string> = {}): Request {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  return new Request('https://briefora.test/api/confidence', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': '203.0.113.20',
      ...headers,
    },
    body: raw,
  });
}

const validPayload = {
  point: 'Website for a bakery',
  label: 'Confirmed' as const,
  quote: 'Need a modern website quickly for my bakery.',
  text: 'Need a modern website quickly for my bakery. Homepage and contact page at least.',
};

describe('POST /api/confidence (BP §11, §17, §18; ASK_USER Q-002)', () => {
  const baseEnv: ProxyEnv = {
    JEV_API_URL: 'https://api.typesafe.ai/v1/confidence',
    JEV_API_KEY: 'test-jev-key',
  };

  it('returns 503 not_configured when JEV_API_URL or JEV_API_KEY are unset', async () => {
    const scoreMock = vi.fn<JevTransport['score']>();
    const transport: JevTransport = { score: scoreMock };

    for (const env of [{}, { JEV_API_URL: 'https://api.typesafe.ai' }, { JEV_API_KEY: 'k' }]) {
      const handler = createConfidenceHandler({
        env,
        transport,
        logger: () => undefined,
      });

      const res = await handler(makeConfidenceRequest(validPayload));
      expect(res.status).toBe(503);
      expect(ApiErrorSchema.parse(await res.json()).code).toBe('not_configured');
    }

    expect(scoreMock).not.toHaveBeenCalled();
  });

  it('returns 200 with validated score when Jev transport succeeds', async () => {
    const logs: ProxyLogEntry[] = [];
    const scoreMock = vi.fn<JevTransport['score']>().mockResolvedValueOnce({ score: 0.87 });

    let tick = 500;
    const handler = createConfidenceHandler({
      env: baseEnv,
      transport: { score: scoreMock },
      logger: (entry) => logs.push(entry),
      now: () => (tick += 12),
    });

    const res = await handler(makeConfidenceRequest(validPayload));
    expect(res.status).toBe(200);
    const parsed = ConfidenceResponseSchema.parse(await res.json());
    expect(parsed.score).toBe(0.87);

    expect(scoreMock).toHaveBeenCalledTimes(1);
    expect(scoreMock).toHaveBeenCalledWith(validPayload, {
      url: baseEnv.JEV_API_URL,
      apiKey: baseEnv.JEV_API_KEY,
      timeoutMs: 4_500,
    });

    expect(logs).toEqual([
      {
        endpoint: '/api/confidence',
        method: 'POST',
        status: 200,
        duration_ms: 36,
        provider: 'jev',
      },
    ]);
  });

  it('works with default HTTP transport and sends Bearer key', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(
      new Response(JSON.stringify({ score: 0.64 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const handler = createConfidenceHandler({
      env: baseEnv,
      fetch: fetchMock,
      logger: () => undefined,
    });

    const res = await handler(makeConfidenceRequest(validPayload));
    expect(res.status).toBe(200);
    expect(ConfidenceResponseSchema.parse(await res.json())).toEqual({ score: 0.64 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(baseEnv.JEV_API_URL);
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer test-jev-key');
  });

  it('adapts natively to Laya Studio System One (/v1/systemone) noul probability with decisive fields first and trimmed context', async () => {
    const layaUrl = 'https://api.laya.studio/v1/systemone';
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          model: 'laya-1',
          answers: {
            quote_backs_claim: {
              type: 'noul',
              noul: 0.91,
              confidence: 0.91,
            },
          },
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    const handler = createConfidenceHandler({
      env: { LAYA_API_KEY: 'lsk_test_only' },
      fetch: fetchMock,
      logger: () => undefined,
    });

    const longPayload = {
      ...validPayload,
      text: `${validPayload.text} ${'x'.repeat(2_500)}`,
    };
    const res = await handler(makeConfidenceRequest(longPayload));
    expect(res.status).toBe(200);
    expect(ConfidenceResponseSchema.parse(await res.json())).toEqual({ score: 0.91 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(layaUrl);
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer lsk_test_only');
    const sentBody = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
      model: string;
      state: string;
      questions: { quote_backs_claim: { type: string } };
    };
    expect(sentBody.model).toBe('jev-latest');
    expect(sentBody.state.indexOf('Claim (')).toBe(0);
    expect(sentBody.state.indexOf('Quote:')).toBeGreaterThan(0);
    expect(sentBody.state.indexOf('Quote:')).toBeLessThan(sentBody.state.indexOf('Client text:'));
    expect(sentBody.state).toContain(validPayload.quote);
    expect(sentBody.state.length).toBeLessThan(1_900);
    expect(sentBody.questions.quote_backs_claim.type).toBe('noul');
  });

  it('uses noul probability directly so a confident NO gates as low score (not high entropy confidence)', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          answers: {
            quote_backs_claim: { type: 'noul', noul: 0.14, confidence: 0.86 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const handler = createConfidenceHandler({
      env: { LAYA_API_KEY: 'lsk_test_no' },
      fetch: fetchMock,
      logger: () => undefined,
    });

    const res = await handler(makeConfidenceRequest(validPayload));
    expect(res.status).toBe(200);
    expect(ConfidenceResponseSchema.parse(await res.json())).toEqual({ score: 0.14 });
  });

  it('prefers Laya Studio over Jev rollback when both keys are set', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          answers: {
            quote_backs_claim: { type: 'noul', noul: 0.88, confidence: 0.88 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const handler = createConfidenceHandler({
      env: {
        LAYA_API_KEY: 'lsk_primary_test',
        JEV_API_URL: 'https://api.typesafe.ai/v1/systemone',
        JEV_API_KEY: 'jev_rollback_test',
      },
      fetch: fetchMock,
      logger: () => undefined,
    });

    const res = await handler(makeConfidenceRequest(validPayload));
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.laya.studio/v1/systemone');
    expect((init?.headers as Record<string, string>)['Authorization']).toBe(
      'Bearer lsk_primary_test',
    );
  });

  it('returns 502 upstream_failed on invalid Jev output schema or transport error', async () => {
    const transport: JevTransport = {
      score: vi
        .fn<JevTransport['score']>()
        .mockResolvedValueOnce({ score: 1.4 })
        .mockResolvedValueOnce({ score: -0.2 })
        .mockRejectedValueOnce(new Error('network error')),
    };

    const handler = createConfidenceHandler({
      env: baseEnv,
      transport,
      logger: () => undefined,
    });

    for (let i = 0; i < 3; i++) {
      const res = await handler(makeConfidenceRequest(validPayload));
      expect(res.status).toBe(502);
      expect(ApiErrorSchema.parse(await res.json()).code).toBe('upstream_failed');
    }
  });

  it('enforces 40,000-byte body limit and schema checks', async () => {
    const transport: JevTransport = {
      score: vi.fn<JevTransport['score']>().mockResolvedValue({ score: 0.9 }),
    };

    const handler = createConfidenceHandler({
      env: baseEnv,
      transport,
      now: () => 20_000,
      logger: () => undefined,
    });

    const getRes = await handler(
      new Request('https://briefora.test/api/confidence', { method: 'GET' }),
    );
    expect(getRes.status).toBe(405);

    const badJsonRes = await handler(makeConfidenceRequest('{bad-json'));
    expect(badJsonRes.status).toBe(400);

    const badSchemaRes = await handler(makeConfidenceRequest({ point: '', label: 'Confirmed' }));
    expect(badSchemaRes.status).toBe(400);

    const oversizedRes = await handler(
      makeConfidenceRequest({
        ...validPayload,
        text: 'a'.repeat(40_100),
      }),
    );
    expect(oversizedRes.status).toBe(413);
    expect(ApiErrorSchema.parse(await oversizedRes.json()).code).toBe('bad_request');
  });

  it('enforces configurable per-IP rate limiting', async () => {
    const transport: JevTransport = {
      score: vi.fn<JevTransport['score']>().mockResolvedValue({ score: 0.9 }),
    };

    const handler = createConfidenceHandler({
      env: { ...baseEnv, RATE_LIMIT_PER_MINUTE: '3' },
      transport,
      now: () => 20_000,
      logger: () => undefined,
    });

    for (let i = 0; i < 3; i++) {
      const okRes = await handler(
        makeConfidenceRequest(validPayload, { 'x-forwarded-for': '198.51.100.99' }),
      );
      expect(okRes.status).toBe(200);
    }

    const limitedRes = await handler(
      makeConfidenceRequest(validPayload, { 'x-forwarded-for': '198.51.100.99' }),
    );
    expect(limitedRes.status).toBe(429);
    expect(ApiErrorSchema.parse(await limitedRes.json()).code).toBe('rate_limited');
  });

  it('falls back from Laya Studio to OpenRouter Decisions API (typesafe/jev-1.13) and logs upstream_status on failure', async () => {
    const logs: ProxyLogEntry[] = [];
    const calls: Array<{ url: string; model?: string }> = [];
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const body =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as { model?: string }) : {};
      calls.push({ url, model: body.model });

      if (url.includes('api.laya.studio')) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: { code: 'invalid_key' } }), { status: 401 }),
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            answers: {
              quote_backs_claim: { type: 'noul', noul: 0.91 },
            },
          }),
          { status: 200 },
        ),
      );
    }) as typeof globalThis.fetch;

    const handler = createConfidenceHandler({
      env: {
        LAYA_API_KEY: 'lsk_test_bad',
        OPENROUTER_API_KEY: 'sk-or-test-fallback',
      },
      fetch: fetchMock,
      logger: (entry) => logs.push(entry),
      now: () => 50_000,
    });

    const res = await handler(makeConfidenceRequest(validPayload));
    expect(res.status).toBe(200);
    expect(ConfidenceResponseSchema.parse(await res.json()).score).toBeCloseTo(0.91, 5);
    expect(res.headers.get('X-Briefora-Confidence-Provider')).toBe('openrouter');
    expect(calls).toEqual([
      { url: 'https://api.laya.studio/v1/systemone', model: 'jev-latest' },
      { url: 'https://openrouter.ai/api/v1/decisions', model: 'typesafe/jev-1.13' },
    ]);
    expect(logs[0]?.provider).toBe('openrouter');

    const failLogs: ProxyLogEntry[] = [];
    const failFetch = vi.fn(() =>
      Promise.resolve(new Response('unauthorized', { status: 401 })),
    ) as typeof globalThis.fetch;
    const failHandler = createConfidenceHandler({
      env: {
        LAYA_API_KEY: 'lsk_test_bad',
        OPENROUTER_API_KEY: 'sk-or-test-bad',
      },
      fetch: failFetch,
      logger: (entry) => failLogs.push(entry),
      now: () => 60_000,
    });

    const failRes = await failHandler(makeConfidenceRequest(validPayload));
    expect(failRes.status).toBe(502);
    expect(failLogs[0]?.upstream_status).toBe(401);
    expect(failLogs[0]?.provider).toBe('openrouter');
  });
});
