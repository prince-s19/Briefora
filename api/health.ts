import { readProcessEnv, validateModelConfig, type ProxyEnv } from './ai.js';

/**
 * Lightweight, privacy-safe health & configuration probe endpoint (Round 3 WP-9).
 * Returns provider configuration status, model identifiers, and rate-limiter backing
 * without exposing API key values or storing any user text.
 */
export function createHealthHandler(getEnv: () => ProxyEnv = readProcessEnv) {
  return (request: Request): Response => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(JSON.stringify({ error: 'Method not allowed', code: 'bad_request' }), {
        status: 405,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Allow: 'GET, HEAD',
        },
      });
    }

    const env = getEnv();
    const modelCheck = validateModelConfig(env);
    const hasSharedLimiter = Boolean(
      (env.UPSTASH_REDIS_REST_URL?.trim() || env.KV_REST_API_URL?.trim()) &&
      (env.UPSTASH_REDIS_REST_TOKEN?.trim() || env.KV_REST_API_TOKEN?.trim()),
    );

    const payload = {
      status: modelCheck.ok ? 'ok' : 'misconfigured',
      models: {
        gemini: {
          configured: Boolean(env.GEMINI_API_KEY?.trim()),
          model: modelCheck.geminiModel,
        },
        groq: {
          configured: Boolean(env.GROQ_API_KEY?.trim()),
          model: modelCheck.groqModel,
        },
        confidence: {
          configured: Boolean(
            env.LAYA_API_KEY?.trim() || env.OPENROUTER_API_KEY?.trim() || env.JEV_API_KEY?.trim(),
          ),
          provider: env.LAYA_API_KEY?.trim()
            ? 'laya'
            : env.OPENROUTER_API_KEY?.trim()
              ? 'openrouter'
              : env.JEV_API_KEY?.trim()
                ? 'jev'
                : 'none',
          fallbackConfigured: Boolean(env.LAYA_API_KEY?.trim() && env.OPENROUTER_API_KEY?.trim()),
          thresholdsCalibrated: false,
        },
      },
      rateLimiter: hasSharedLimiter ? 'shared' : 'memory-fallback',
      ...(modelCheck.ok ? {} : { configError: modelCheck.error }),
    };

    return new Response(request.method === 'HEAD' ? null : JSON.stringify(payload), {
      status: modelCheck.ok ? 200 : 500,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  };
}

const defaultHealthHandler = createHealthHandler();

export function GET(request: Request): Response {
  return defaultHealthHandler(request);
}

export default {
  fetch: defaultHealthHandler,
};
