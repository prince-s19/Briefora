import {
  ConfidenceRequestSchema,
  ConfidenceResponseSchema,
  type ApiError,
  type ApiErrorCode,
  type ConfidenceRequest,
  type ConfidenceResponse,
} from '../src/shared/schemas.js';
import {
  createSharedIpRateLimiter,
  defaultProxyLogger,
  extractClientIp,
  jsonResponse,
  MAX_BODY_BYTES,
  parseRateLimit,
  readProcessEnv,
  readRawBodyWithLimit,
  type ProxyEnv,
  type ProxyLogEntry,
  type ProxyLogger,
  type RateLimiter,
} from './ai.js';

/**
 * Edge confidence adapter for POST /api/confidence (Laya Studio primary, TypeSafe Jev rollback).
 * Governing spec: BP §11, §11.1, §17, §17.1, §18; Fig 1, Fig 3; Round 3 WP-7.
 * Reference: https://laya.studio/docs/jev-migration
 *
 * NOTE: Confidence thresholds (0.80 / 0.50) remain uncalibrated defaults until WP-6 dual
 * human-labelled data completes. When upstream errors or the circuit breaker is open,
 * clients degrade safely to "Unscored" local verification.
 */

export const DEFAULT_LAYA_API_URL = 'https://api.laya.studio/v1/systemone';
export const DEFAULT_CONFIDENCE_TIMEOUT_MS = 4_500;
export const DEFAULT_MAX_ATTEMPTS = 2;
export const DEFAULT_RETRY_DELAY_MS = 200;
export const DEFAULT_CIRCUIT_FAILURE_THRESHOLD = 3;
export const DEFAULT_CIRCUIT_COOLDOWN_MS = 30_000;
const DEFAULT_SYSTEM_ONE_MODEL = 'jev-latest';
const SYSTEM_ONE_QUESTION_KEY = 'quote_backs_claim';
// Laya reads the first 512 (English) / 1,024 (multilingual) tokens per question;
// put decisive fields first and cap surrounding client context so quotes never truncate.
const MAX_SYSTEM_ONE_CONTEXT_CHARS = 1_600;

export interface CircuitBreaker {
  canAttempt(nowMs: number): boolean;
  recordSuccess(): void;
  recordFailure(nowMs: number): void;
  state(nowMs: number): 'closed' | 'open' | 'half-open';
}

export function createCircuitBreaker(
  failureThreshold: number = DEFAULT_CIRCUIT_FAILURE_THRESHOLD,
  cooldownMs: number = DEFAULT_CIRCUIT_COOLDOWN_MS,
): CircuitBreaker {
  let consecutiveFailures = 0;
  let openUntilMs = 0;

  return {
    state(nowMs: number): 'closed' | 'open' | 'half-open' {
      if (openUntilMs === 0) {
        return 'closed';
      }
      if (nowMs < openUntilMs) {
        return 'open';
      }
      return 'half-open';
    },
    canAttempt(nowMs: number): boolean {
      return this.state(nowMs) !== 'open';
    },
    recordSuccess(): void {
      consecutiveFailures = 0;
      openUntilMs = 0;
    },
    recordFailure(nowMs: number): void {
      consecutiveFailures += 1;
      if (consecutiveFailures >= failureThreshold) {
        openUntilMs = nowMs + cooldownMs;
      }
    },
  };
}

export interface JevTransportConfig {
  url: string;
  apiKey: string;
  timeoutMs: number;
  model?: string;
}

export interface JevTransport {
  score(request: ConfidenceRequest, config: JevTransportConfig): Promise<unknown>;
}

export interface ConfidenceHandlerDeps {
  fetch?: typeof globalThis.fetch;
  transport?: JevTransport;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  logger?: ProxyLogger;
  env?: ProxyEnv;
  rateLimiter?: RateLimiter;
  circuitBreaker?: CircuitBreaker;
  timeoutMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSystemOneEndpoint(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).pathname.includes('/v1/systemone');
  } catch {
    return false;
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 502 || status === 503 || status === 504;
}

function buildSystemOnePayload(request: ConfidenceRequest, model: string): Record<string, unknown> {
  const trimmedContext =
    request.text.length > MAX_SYSTEM_ONE_CONTEXT_CHARS
      ? request.text.slice(0, MAX_SYSTEM_ONE_CONTEXT_CHARS)
      : request.text;

  // Order decisive fields first per Laya Studio migration guide checklist #4.
  return {
    model,
    state: `Claim (${request.label}): ${request.point}\nQuote: "${request.quote}"\nClient text: ${trimmedContext}`,
    questions: {
      [SYSTEM_ONE_QUESTION_KEY]: {
        type: 'noul',
        instructions: 'Does the quote directly support and back up the claim stated above?',
      },
    },
  };
}

function extractSystemOneConfidence(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null) {
    return raw;
  }
  const answers = (raw as { answers?: Record<string, { noul?: unknown; confidence?: unknown }> })
    .answers;
  const noulProb = answers?.[SYSTEM_ONE_QUESTION_KEY]?.noul;
  if (typeof noulProb === 'number') {
    return { score: noulProb };
  }
  const fallbackChoiceScore = answers?.['quote_supports_claim']?.confidence;
  if (typeof fallbackChoiceScore === 'number') {
    return { score: fallbackChoiceScore };
  }
  return raw;
}

class NonRetryableUpstreamError extends Error {
  constructor(status: number) {
    super(`Non-retryable upstream HTTP ${String(status)}`);
  }
}

/**
 * Default HTTP transport adapter for Laya Studio (`https://api.laya.studio/v1/systemone`)
 * and TypeSafe Jev rollback (`https://api.typesafe.ai/v1/systemone`).
 * Implements bounded retry with exponential backoff on transient failures (502/503/504/network).
 */
export function createHttpJevTransport(
  fetchFn: typeof globalThis.fetch = globalThis.fetch,
  options?: {
    maxAttempts?: number;
    retryDelayMs?: number;
    sleep?: (ms: number) => Promise<void>;
  },
): JevTransport {
  const maxAttempts = Math.max(1, options?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const retryDelayMs = Math.max(0, options?.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS);
  const sleepFn = options?.sleep ?? defaultSleep;

  return {
    async score(request: ConfidenceRequest, config: JevTransportConfig): Promise<unknown> {
      const useSystemOne = isSystemOneEndpoint(config.url);
      const bodyPayload = useSystemOne
        ? buildSystemOnePayload(request, config.model ?? DEFAULT_SYSTEM_ONE_MODEL)
        : request;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => {
          controller.abort();
        }, config.timeoutMs);

        try {
          const response = await fetchFn(config.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify(bodyPayload),
            signal: controller.signal,
          });

          if (!response.ok) {
            if (!isRetryableStatus(response.status)) {
              throw new NonRetryableUpstreamError(response.status);
            }
            if (attempt < maxAttempts) {
              await sleepFn(retryDelayMs * 2 ** (attempt - 1));
              continue;
            }
            return null;
          }

          const data: unknown = await response.json();
          return useSystemOne ? extractSystemOneConfidence(data) : data;
        } catch (err) {
          if (err instanceof NonRetryableUpstreamError) {
            return null;
          }
          if (attempt < maxAttempts) {
            await sleepFn(retryDelayMs * 2 ** (attempt - 1));
            continue;
          }
          return null;
        } finally {
          clearTimeout(timer);
        }
      }

      return null;
    },
  };
}

/**
 * Creates a testable POST /api/confidence handler with retry/backoff, circuit breaker,
 * injectable transport, fetch, clock, logger, env, and rate limiter.
 */
export function createConfidenceHandler(
  deps: ConfidenceHandlerDeps = {},
): (request: Request) => Promise<Response> {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const transport =
    deps.transport ??
    createHttpJevTransport(fetchFn, {
      ...(deps.maxAttempts !== undefined ? { maxAttempts: deps.maxAttempts } : {}),
      ...(deps.retryDelayMs !== undefined ? { retryDelayMs: deps.retryDelayMs } : {}),
      ...(deps.sleep !== undefined ? { sleep: deps.sleep } : {}),
    });
  const now = deps.now ?? (() => Date.now());
  const logger = deps.logger ?? defaultProxyLogger;
  const circuitBreaker = deps.circuitBreaker ?? createCircuitBreaker();
  const rateLimiter =
    deps.rateLimiter ??
    createSharedIpRateLimiter({
      fetchFn,
      keyPrefix: 'confidence',
      getEnv: () => deps.env ?? readProcessEnv(),
    });
  const timeoutMs = deps.timeoutMs ?? DEFAULT_CONFIDENCE_TIMEOUT_MS;

  return async (request: Request): Promise<Response> => {
    const startMs = now();
    const env: ProxyEnv = deps.env ?? readProcessEnv();

    const finish = (
      status: number,
      body: unknown,
      options?: { code?: ApiErrorCode; headers?: Record<string, string> },
    ): Response => {
      const entry: ProxyLogEntry = {
        endpoint: '/api/confidence',
        method: request.method,
        status,
        duration_ms: Math.max(0, now() - startMs),
        ...(options?.code !== undefined ? { code: options.code } : {}),
      };
      logger(entry);
      return jsonResponse(status, body, options?.headers);
    };

    if (request.method !== 'POST') {
      return finish(405, { error: 'Method not allowed', code: 'bad_request' } satisfies ApiError, {
        code: 'bad_request',
        headers: { Allow: 'POST' },
      });
    }

    const rateLimit = parseRateLimit(env.RATE_LIMIT_PER_MINUTE);
    const clientIp = extractClientIp(request);
    if (!(await rateLimiter.consume(clientIp, now(), rateLimit))) {
      return finish(
        429,
        { error: 'Rate limit exceeded', code: 'rate_limited' } satisfies ApiError,
        { code: 'rate_limited' },
      );
    }

    const bodyResult = await readRawBodyWithLimit(request, MAX_BODY_BYTES);
    if (!bodyResult.ok) {
      if (bodyResult.reason === 'too_large') {
        return finish(
          413,
          { error: 'Request body exceeds 40,000 bytes', code: 'bad_request' } satisfies ApiError,
          { code: 'bad_request' },
        );
      }
      return finish(
        400,
        { error: 'Unable to read request body', code: 'bad_request' } satisfies ApiError,
        { code: 'bad_request' },
      );
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(bodyResult.text);
    } catch {
      return finish(400, { error: 'Invalid JSON body', code: 'bad_request' } satisfies ApiError, {
        code: 'bad_request',
      });
    }

    const parsedRequest = ConfidenceRequestSchema.safeParse(rawJson);
    if (!parsedRequest.success) {
      return finish(
        400,
        { error: 'Invalid request payload', code: 'bad_request' } satisfies ApiError,
        { code: 'bad_request' },
      );
    }

    // Prefer Laya Studio (LAYA_API_KEY), keeping optional TypeSafe Jev rollback (JEV_API_KEY).
    const layaKey = env.LAYA_API_KEY?.trim() ?? '';
    const jevKey = env.JEV_API_KEY?.trim() ?? '';

    const activeUrl = layaKey
      ? env.LAYA_API_URL?.trim() || DEFAULT_LAYA_API_URL
      : (env.JEV_API_URL?.trim() ?? '');
    const activeKey = layaKey || jevKey;
    const activeModel = layaKey
      ? env.LAYA_MODEL?.trim() || DEFAULT_SYSTEM_ONE_MODEL
      : env.JEV_MODEL?.trim() || DEFAULT_SYSTEM_ONE_MODEL;

    if (!activeUrl || !activeKey || !isValidHttpUrl(activeUrl)) {
      return finish(
        503,
        { error: 'Confidence scorer is not configured', code: 'not_configured' } satisfies ApiError,
        { code: 'not_configured' },
      );
    }

    const callNowMs = now();
    if (!circuitBreaker.canAttempt(callNowMs)) {
      return finish(
        503,
        {
          error: 'Confidence scorer temporarily paused after repeated failures',
          code: 'upstream_failed',
        } satisfies ApiError,
        { code: 'upstream_failed', headers: { 'X-Briefora-Circuit': 'open' } },
      );
    }

    let rawResponse: unknown;
    try {
      rawResponse = await transport.score(parsedRequest.data, {
        url: activeUrl,
        apiKey: activeKey,
        timeoutMs,
        ...(isSystemOneEndpoint(activeUrl) ? { model: activeModel } : {}),
      });
    } catch {
      circuitBreaker.recordFailure(now());
      return finish(
        502,
        { error: 'Confidence provider failed', code: 'upstream_failed' } satisfies ApiError,
        { code: 'upstream_failed' },
      );
    }

    const parsedResponse = ConfidenceResponseSchema.safeParse(rawResponse);
    if (!parsedResponse.success) {
      circuitBreaker.recordFailure(now());
      return finish(
        502,
        {
          error: 'Confidence provider failed or returned invalid output',
          code: 'upstream_failed',
        } satisfies ApiError,
        { code: 'upstream_failed' },
      );
    }

    circuitBreaker.recordSuccess();
    const result: ConfidenceResponse = { score: parsedResponse.data.score };
    return finish(200, result, {
      headers: {
        'X-Briefora-Circuit': 'closed',
        'X-Briefora-Thresholds': 'uncalibrated',
      },
    });
  };
}

const defaultConfidenceHandler = createConfidenceHandler();

export async function POST(request: Request): Promise<Response> {
  return defaultConfidenceHandler(request);
}

export default {
  fetch: defaultConfidenceHandler,
};
