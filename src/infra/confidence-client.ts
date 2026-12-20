import {
  ApiErrorSchema,
  ConfidenceRequestSchema,
  ConfidenceResponseSchema,
  type ApiErrorCode,
  type ClaimLabel,
} from '@/shared/schemas';

/**
 * Edge proxy client for POST /api/confidence (Jev adapter).
 * Governing spec: BP §11, §11.1, §14.1, §17, §28; Fig 1, Fig 3, Fig 10.
 * Sends masked text only. Gracefully returns score: null when offline or unconfigured.
 */

export type ConfidenceFallbackStatus = 'offline' | 'unavailable' | 'rate_limited' | 'bad_request';

export type ConfidenceCallResult =
  | { ok: true; score: number }
  | {
      ok: false;
      status: ConfidenceFallbackStatus;
      code?: ApiErrorCode;
      score: null;
      message: string;
    };

export interface ConfidenceClientOptions {
  endpoint?: string;
  fetchFn?: typeof fetch;
  isOnline?: () => boolean;
  timeoutMs?: number;
}

export interface ScoreConfidenceParams {
  point: string;
  label: ClaimLabel;
  maskedQuote: string;
  maskedText: string;
}

const DEFAULT_CONFIDENCE_ENDPOINT = '/api/confidence';
const DEFAULT_TIMEOUT_MS = 10_000;

function checkOnline(isOnline?: () => boolean): boolean {
  if (isOnline) {
    return isOnline();
  }
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

export async function requestConfidenceScore(
  params: ScoreConfidenceParams,
  options?: ConfidenceClientOptions,
): Promise<ConfidenceCallResult> {
  if (!checkOnline(options?.isOnline)) {
    return {
      ok: false,
      status: 'offline',
      score: null,
      message: 'Device is offline; confidence scoring skipped.',
    };
  }

  const parsedRequest = ConfidenceRequestSchema.safeParse({
    point: params.point,
    label: params.label,
    quote: params.maskedQuote,
    text: params.maskedText,
  });

  if (!parsedRequest.success) {
    return {
      ok: false,
      status: 'bad_request',
      code: 'bad_request',
      score: null,
      message: parsedRequest.error.issues[0]?.message ?? 'Invalid confidence request payload.',
    };
  }

  const fetchImpl = options?.fetchFn ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      status: 'unavailable',
      score: null,
      message: 'Fetch API unavailable; confidence scoring skipped.',
    };
  }

  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchImpl(options?.endpoint ?? DEFAULT_CONFIDENCE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsedRequest.data),
      signal: controller.signal,
    });

    if (!response.ok) {
      let apiCode: ApiErrorCode | undefined;
      let errorMsg = `Confidence endpoint returned HTTP ${String(response.status)}.`;
      try {
        const errJson: unknown = await response.json();
        const parsedErr = ApiErrorSchema.safeParse(errJson);
        if (parsedErr.success) {
          apiCode = parsedErr.data.code;
          errorMsg = parsedErr.data.error;
        }
      } catch {
        // Ignore non-JSON error body.
      }

      if (response.status === 429 || apiCode === 'rate_limited') {
        return {
          ok: false,
          status: 'rate_limited',
          code: 'rate_limited',
          score: null,
          message: errorMsg,
        };
      }
      if (response.status === 400 || response.status === 413 || apiCode === 'bad_request') {
        return {
          ok: false,
          status: 'bad_request',
          code: 'bad_request',
          score: null,
          message: errorMsg,
        };
      }
      return {
        ok: false,
        status: 'unavailable',
        ...(apiCode !== undefined ? { code: apiCode } : {}),
        score: null,
        message: errorMsg,
      };
    }

    const rawJson: unknown = await response.json();
    const parsedResponse = ConfidenceResponseSchema.safeParse(rawJson);
    if (!parsedResponse.success) {
      return {
        ok: false,
        status: 'unavailable',
        code: 'upstream_failed',
        score: null,
        message: 'Confidence response failed schema validation.',
      };
    }

    return { ok: true, score: parsedResponse.data.score };
  } catch {
    return {
      ok: false,
      status: 'unavailable',
      score: null,
      message: 'Confidence service unreachable.',
    };
  } finally {
    clearTimeout(timer);
  }
}
