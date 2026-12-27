import { z } from 'zod';
import {
  AiRequestSchema,
  ApiErrorSchema,
  ReplyTaskOutputSchema,
  ReviewTaskOutputSchema,
  ScopeTaskOutputSchema,
  type AiRequest,
  type ApiErrorCode,
  type ReplyTaskOutput,
  type ReviewTaskOutput,
  type ScopeTaskOutput,
  type StyleProfile,
  type SupportedLanguage,
} from '@/shared/schemas';

/**
 * Edge proxy client for POST /api/ai.
 * Governing spec: BP §11, §11.2, §14.1, §17; Fig 1, Fig 3, Fig 10.
 * Sends masked text only. Validates request & response with shared Zod schemas.
 * Never logs request or response bodies.
 */

export type AiFallbackStatus = 'offline' | 'unavailable' | 'rate_limited' | 'bad_request';

export type AiCallResult<T> =
  | { ok: true; output: T }
  | { ok: false; status: AiFallbackStatus; code?: ApiErrorCode; message: string };

export interface AiClientOptions {
  endpoint?: string;
  fetchFn?: typeof fetch;
  isOnline?: () => boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

const DEFAULT_AI_ENDPOINT = '/api/ai';
export const DEFAULT_AI_TIMEOUT_MS = 15_000;

function checkOnline(isOnline?: () => boolean): boolean {
  if (isOnline) {
    return isOnline();
  }
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

function isSignalAborted(signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted);
}

async function postAiTask<TOutput>(
  payload: AiRequest,
  outputSchema: z.ZodType<TOutput>,
  options?: AiClientOptions,
): Promise<AiCallResult<TOutput>> {
  if (!checkOnline(options?.isOnline)) {
    return {
      ok: false,
      status: 'offline',
      message: 'Device is offline; running in rule-only mode.',
    };
  }

  const parsedRequest = AiRequestSchema.safeParse(payload);
  if (!parsedRequest.success) {
    return {
      ok: false,
      status: 'bad_request',
      code: 'bad_request',
      message: parsedRequest.error.issues[0]?.message ?? 'Invalid AI request payload.',
    };
  }

  const fetchImpl = options?.fetchFn ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      status: 'unavailable',
      message: 'Fetch API unavailable; running in rule-only mode.',
    };
  }

  if (options?.signal?.aborted) {
    return {
      ok: false,
      status: 'unavailable',
      message: 'AI request cancelled; running in rule-only mode.',
    };
  }

  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS;
  let timedOut = false;
  const didTimeout = () => timedOut;

  const onExternalAbort = () => {
    controller.abort();
  };
  if (options?.signal) {
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(
    () => {
      timedOut = true;
      controller.abort();
    },
    Math.max(0, timeoutMs),
  );

  try {
    const response = await fetchImpl(options?.endpoint ?? DEFAULT_AI_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsedRequest.data),
      signal: controller.signal,
    });

    if (!response.ok) {
      let apiCode: ApiErrorCode | undefined;
      let errorMsg = `AI service returned HTTP ${String(response.status)}.`;
      try {
        const errJson: unknown = await response.json();
        const parsedErr = ApiErrorSchema.safeParse(errJson);
        if (parsedErr.success) {
          apiCode = parsedErr.data.code;
          errorMsg = parsedErr.data.error;
        }
      } catch {
        // Non-JSON error body; keep status message without throwing.
      }

      if (response.status === 429 || apiCode === 'rate_limited') {
        return {
          ok: false,
          status: 'rate_limited',
          code: 'rate_limited',
          message: errorMsg,
        };
      }
      if (response.status === 400 || response.status === 413 || apiCode === 'bad_request') {
        return {
          ok: false,
          status: 'bad_request',
          code: 'bad_request',
          message: errorMsg,
        };
      }
      return {
        ok: false,
        status: 'unavailable',
        ...(apiCode !== undefined ? { code: apiCode } : {}),
        message: errorMsg,
      };
    }

    const rawJson: unknown = await response.json();
    const envelopeSchema = z.object({
      task: z.literal(parsedRequest.data.task),
      output: z.unknown(),
    });
    const parsedEnvelope = envelopeSchema.safeParse(rawJson);
    if (!parsedEnvelope.success) {
      return {
        ok: false,
        status: 'unavailable',
        code: 'upstream_failed',
        message: 'AI response failed envelope validation; falling back to rule-only mode.',
      };
    }

    const parsedOutput = outputSchema.safeParse(parsedEnvelope.data.output);
    if (!parsedOutput.success) {
      return {
        ok: false,
        status: 'unavailable',
        code: 'upstream_failed',
        message: 'AI response failed schema validation; falling back to rule-only mode.',
      };
    }

    return { ok: true, output: parsedOutput.data };
  } catch {
    if (isSignalAborted(options?.signal)) {
      return {
        ok: false,
        status: 'unavailable',
        message: 'AI request cancelled; running in rule-only mode.',
      };
    }
    if (didTimeout()) {
      return {
        ok: false,
        status: 'unavailable',
        code: 'upstream_failed',
        message: 'AI request timed out; falling back to rule-only mode.',
      };
    }
    return {
      ok: false,
      status: 'unavailable',
      message: 'AI service unreachable; running in rule-only mode.',
    };
  } finally {
    clearTimeout(timer);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export interface ReviewAiParams {
  maskedText: string;
  language: SupportedLanguage;
  styleProfile?: StyleProfile;
  projectMemory?: string[];
}

export async function callReviewAi(
  params: ReviewAiParams,
  options?: AiClientOptions,
): Promise<AiCallResult<ReviewTaskOutput>> {
  return postAiTask(
    {
      task: 'review',
      text: params.maskedText,
      language: params.language,
      ...(params.styleProfile !== undefined ? { styleProfile: params.styleProfile } : {}),
      ...(params.projectMemory !== undefined ? { projectMemory: params.projectMemory } : {}),
    },
    ReviewTaskOutputSchema,
    options,
  );
}

export interface ScopeAiParams {
  maskedText: string;
  snapshot: string;
  language: SupportedLanguage;
  styleProfile?: StyleProfile;
  projectMemory?: string[];
}

export async function callScopeAi(
  params: ScopeAiParams,
  options?: AiClientOptions,
): Promise<AiCallResult<ScopeTaskOutput>> {
  return postAiTask(
    {
      task: 'scope',
      text: params.maskedText,
      snapshot: params.snapshot,
      language: params.language,
      ...(params.styleProfile !== undefined ? { styleProfile: params.styleProfile } : {}),
      ...(params.projectMemory !== undefined ? { projectMemory: params.projectMemory } : {}),
    },
    ScopeTaskOutputSchema,
    options,
  );
}

export interface ReplyAiParams {
  maskedText: string;
  language: SupportedLanguage;
  styleProfile?: StyleProfile;
  projectMemory?: string[];
}

export async function callReplyAi(
  params: ReplyAiParams,
  options?: AiClientOptions,
): Promise<AiCallResult<ReplyTaskOutput>> {
  return postAiTask(
    {
      task: 'reply',
      text: params.maskedText,
      language: params.language,
      ...(params.styleProfile !== undefined ? { styleProfile: params.styleProfile } : {}),
      ...(params.projectMemory !== undefined ? { projectMemory: params.projectMemory } : {}),
    },
    ReplyTaskOutputSchema,
    options,
  );
}
