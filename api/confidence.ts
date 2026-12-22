import {
  ConfidenceRequestSchema,
  ConfidenceResponseSchema,
  type ApiError,
  type ApiErrorCode,
  type ConfidenceRequest,
  type ConfidenceResponse,
} from '../src/shared/schemas';
import {
  createIpRateLimiter,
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
} from './ai';

/**
 * Edge confidence adapter for POST /api/confidence.
 * Governing spec: BP §11, §11.1, §17, §17.1, §18, §29 item 1; ASK_USER.md Q-002; Fig 1, Fig 3.
 */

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

const DEFAULT_JEV_MODEL = 'jev-latest';
const SYSTEM_ONE_QUESTION_KEY = 'quote_supports_claim';

function isSystemOneEndpoint(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).pathname.includes('/v1/systemone');
  } catch {
    return false;
  }
}

function buildSystemOnePayload(request: ConfidenceRequest, model: string): Record<string, unknown> {
  return {
    model,
    state: {
      client_text: request.text,
      point: request.point,
      assigned_label: request.label,
      quote: request.quote,
    },
    questions: {
      [SYSTEM_ONE_QUESTION_KEY]: {
        type: 'choice',
        instructions:
          'Does the quote clearly and unambiguously support the assigned claim label in the client text?',
        criteria: {
          supported: 'The quote explicitly backs the claim with no vague or relative wording.',
          ambiguous: 'The quote is partial, vague, relative, or only loosely implies the claim.',
          unsupported:
            'The quote is missing, contradicts the claim, or does not appear in the text.',
        },
      },
    },
  };
}

function extractSystemOneConfidence(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null) {
    return raw;
  }
  const answers = (raw as { answers?: Record<string, { confidence?: unknown }> }).answers;
  const score = answers?.[SYSTEM_ONE_QUESTION_KEY]?.confidence;
  if (typeof score === 'number') {
    return { score };
  }
  return raw;
}

/**
 * Default Jev HTTP transport adapter.
 * Automatically formats requests for TypeSafe AI's System One endpoint (`POST /v1/systemone`)
 * and extracts `answers.quote_supports_claim.confidence` (0..1), while keeping direct `{ score }`
 * responses working for custom adapters and tests (BP §11.1, ASK_USER.md Q-002).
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
        ? buildSystemOnePayload(request, config.model ?? DEFAULT_JEV_MODEL)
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
  const rateLimiter = deps.rateLimiter ?? createIpRateLimiter();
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
    if (!rateLimiter.consume(clientIp, now(), rateLimit)) {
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

    const jevUrl = env.JEV_API_URL?.trim() ?? '';
    const jevKey = env.JEV_API_KEY?.trim() ?? '';

    if (!jevUrl || !jevKey || !isValidHttpUrl(jevUrl)) {
      return finish(
        503,
        { error: 'Confidence scorer is not configured', code: 'not_configured' } satisfies ApiError,
        { code: 'not_configured' },
      );
    }

    const jevModel = env.JEV_MODEL?.trim() || DEFAULT_JEV_MODEL;

    let rawResponse: unknown;
    try {
      rawResponse = await transport.score(parsedRequest.data, {
        url: jevUrl,
        apiKey: jevKey,
        timeoutMs,
        ...(isSystemOneEndpoint(jevUrl) ? { model: jevModel } : {}),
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
