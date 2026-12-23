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
  DEFAULT_UPSTREAM_TIMEOUT_MS,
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
 * Governing spec: BP §11, §11.1, §17, §17.1, §18; Fig 1, Fig 3.
 * Reference: https://laya.studio/docs/jev-migration
 */

export const DEFAULT_LAYA_API_URL = 'https://api.laya.studio/v1/systemone';
const DEFAULT_SYSTEM_ONE_MODEL = 'jev-latest';
const SYSTEM_ONE_QUESTION_KEY = 'quote_backs_claim';
// Laya reads the first 512 (English) / 1,024 (multilingual) tokens per question;
// put decisive fields first and cap surrounding client context so quotes never truncate.
const MAX_SYSTEM_ONE_CONTEXT_CHARS = 1_600;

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
  logger?: ProxyLogger;
  env?: ProxyEnv;
  rateLimiter?: RateLimiter;
  timeoutMs?: number;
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

function buildSystemOnePayload(request: ConfidenceRequest, model: string): Record<string, unknown> {
  const trimmedContext =
    request.text.length > MAX_SYSTEM_ONE_CONTEXT_CHARS
      ? request.text.slice(0, MAX_SYSTEM_ONE_CONTEXT_CHARS)
      : request.text;

  // Order decisive fields first per Laya Studio migration guide checklist #4.
  // Use `noul` (yes/no probability 0..1) because Laya's 3-way `choice` entropy confidence
  // compresses strong supported quotes below 0.50; reading `noul` directly also guarantees
  // a confident "NO" (low noul) gates into manual review instead of auto-applying.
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

/**
 * Default HTTP transport adapter for Laya Studio (`https://api.laya.studio/v1/systemone`)
 * and TypeSafe Jev rollback (`https://api.typesafe.ai/v1/systemone`), sharing the exact
 * `/v1/systemone` wire protocol. Direct `{ score }` responses remain supported for tests.
 */
export function createHttpJevTransport(
  fetchFn: typeof globalThis.fetch = globalThis.fetch,
): JevTransport {
  return {
    async score(request: ConfidenceRequest, config: JevTransportConfig): Promise<unknown> {
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort();
      }, config.timeoutMs);

      const useSystemOne = isSystemOneEndpoint(config.url);
      const bodyPayload = useSystemOne
        ? buildSystemOnePayload(request, config.model ?? DEFAULT_SYSTEM_ONE_MODEL)
        : request;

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
          return null;
        }

        const data: unknown = await response.json();
        return useSystemOne ? extractSystemOneConfidence(data) : data;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Creates a testable POST /api/confidence handler with injectable transport, fetch, clock, logger, env, and rate limiter.
 */
export function createConfidenceHandler(
  deps: ConfidenceHandlerDeps = {},
): (request: Request) => Promise<Response> {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const transport = deps.transport ?? createHttpJevTransport(fetchFn);
  const now = deps.now ?? (() => Date.now());
  const logger = deps.logger ?? defaultProxyLogger;
  const rateLimiter =
    deps.rateLimiter ??
    createSharedIpRateLimiter({
      fetchFn,
      keyPrefix: 'confidence',
      getEnv: () => deps.env ?? readProcessEnv(),
    });
  const timeoutMs = deps.timeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;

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

    let rawResponse: unknown;
    try {
      rawResponse = await transport.score(parsedRequest.data, {
        url: activeUrl,
        apiKey: activeKey,
        timeoutMs,
        ...(isSystemOneEndpoint(activeUrl) ? { model: activeModel } : {}),
      });
    } catch {
      return finish(
        502,
        { error: 'Confidence provider failed', code: 'upstream_failed' } satisfies ApiError,
        { code: 'upstream_failed' },
      );
    }

    const parsedResponse = ConfidenceResponseSchema.safeParse(rawResponse);
    if (!parsedResponse.success) {
      return finish(
        502,
        {
          error: 'Confidence provider failed or returned invalid output',
          code: 'upstream_failed',
        } satisfies ApiError,
        { code: 'upstream_failed' },
      );
    }

    const result: ConfidenceResponse = { score: parsedResponse.data.score };
    return finish(200, result);
  };
}

const defaultConfidenceHandler = createConfidenceHandler();

export async function POST(request: Request): Promise<Response> {
  return defaultConfidenceHandler(request);
}

export default {
  fetch: defaultConfidenceHandler,
};
