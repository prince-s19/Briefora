import { describe, expect, it, vi } from 'vitest';
import { createIpRateLimiter, createSharedIpRateLimiter, type ProxyEnv } from '../../api/ai';

describe('createSharedIpRateLimiter (multi-instance Upstash/KV REST)', () => {
  it('uses Upstash REST /pipeline with hashed IP key and enforces limit across calls', async () => {
    let counter = 0;
    const seenUrls: string[] = [];
    const seenBodies: string[] = [];
    const mockFetch = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      seenUrls.push(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url);
      seenBodies.push(typeof init?.body === 'string' ? init.body : '');
      counter += 1;
      return Promise.resolve(
        new Response(JSON.stringify([{ result: counter }, { result: 1 }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    }) as unknown as typeof globalThis.fetch;

    const env: ProxyEnv = {
      UPSTASH_REDIS_REST_URL: 'https://redis.example.com/',
      UPSTASH_REDIS_REST_TOKEN: 'secret-token-never-logged',
    };
    const limiter = createSharedIpRateLimiter({
      fetchFn: mockFetch,
      keyPrefix: 'ai',
      getEnv: () => env,
    });

    expect(await limiter.consume('203.0.113.42', 60_000, 2)).toBe(true);
    expect(await limiter.consume('203.0.113.42', 60_001, 2)).toBe(true);
    expect(await limiter.consume('203.0.113.42', 60_002, 2)).toBe(false);

    expect(seenUrls[0]).toBe('https://redis.example.com/pipeline');
    // Raw client IP must never appear in the Redis key name
    expect(seenBodies[0]).not.toContain('203.0.113.42');
    expect(seenBodies[0]).toContain('ai:briefora:rl:');
  });

  it('supports KV_REST_API_URL / KV_REST_API_TOKEN aliases', async () => {
    const mockFetch = vi.fn(() => {
      return Promise.resolve(
        new Response(JSON.stringify([{ result: 1 }, { result: 1 }]), { status: 200 }),
      );
    }) as unknown as typeof globalThis.fetch;

    const limiter = createSharedIpRateLimiter({
      fetchFn: mockFetch,
      getEnv: () => ({
        KV_REST_API_URL: 'https://kv.example.com',
        KV_REST_API_TOKEN: 'kv-token',
      }),
    });

    expect(await limiter.consume('198.51.100.1', 120_000, 5)).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('falls back cleanly to in-memory limiter when env vars are unset', async () => {
    const mockFetch = vi.fn() as unknown as typeof globalThis.fetch;
    const limiter = createSharedIpRateLimiter({
      fetchFn: mockFetch,
      fallback: createIpRateLimiter(60_000),
      getEnv: () => ({}),
    });

    expect(await limiter.consume('10.0.0.1', 1000, 1)).toBe(true);
    expect(await limiter.consume('10.0.0.1', 1001, 1)).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('falls back gracefully to in-memory limiter when Redis fails or returns 500', async () => {
    const failingFetch = vi.fn(() => {
      return Promise.resolve(new Response('boom', { status: 500 }));
    }) as unknown as typeof globalThis.fetch;

    const limiter = createSharedIpRateLimiter({
      fetchFn: failingFetch,
      fallback: createIpRateLimiter(60_000),
      getEnv: () => ({
        UPSTASH_REDIS_REST_URL: 'https://redis.example.com',
        UPSTASH_REDIS_REST_TOKEN: 'tok',
      }),
    });

    expect(await limiter.consume('10.0.0.2', 1000, 1)).toBe(true);
    expect(await limiter.consume('10.0.0.2', 1001, 1)).toBe(false);
  });
});
