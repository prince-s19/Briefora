import { fileURLToPath } from 'node:url';

/**
 * Production environment validation check (Round 3 WP-8, Section 8).
 * Prints ONLY variable names — never secret values.
 *
 * Usage:
 *   node scripts/check-prod-env.mjs            (warns if shared Redis/KV unset)
 *   node scripts/check-prod-env.mjs --strict   (fails with exit 1 if required prod vars missing)
 */
export function validateProdEnv(env = process.env, { strict = false } = {}) {
  const missing = [];
  const warnings = [];

  const hasGemini = Boolean(env.GEMINI_API_KEY?.trim());
  const hasGroq = Boolean(env.GROQ_API_KEY?.trim());
  if (!hasGemini && !hasGroq) {
    missing.push('GEMINI_API_KEY or GROQ_API_KEY');
  }

  const hasSharedRedis = Boolean(
    (env.UPSTASH_REDIS_REST_URL?.trim() && env.UPSTASH_REDIS_REST_TOKEN?.trim()) ||
    (env.KV_REST_API_URL?.trim() && env.KV_REST_API_TOKEN?.trim()),
  );
  if (!hasSharedRedis) {
    const msg =
      'UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL + KV_REST_API_TOKEN)';
    if (strict || env.VERCEL_ENV === 'production') {
      missing.push(msg);
    } else {
      warnings.push(`${msg} (falling back to non-production in-memory rate limiter)`);
    }
  }

  return { ok: missing.length === 0, missing, warnings };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const strict = process.argv.includes('--strict');
  const result = validateProdEnv(process.env, { strict });
  for (const w of result.warnings) {
    console.warn(`WARN: unset ${w}`);
  }
  if (!result.ok) {
    console.error('Production env check failed. Missing required variables:');
    for (const m of result.missing) {
      console.error(` - ${m}`);
    }
    process.exit(1);
  }
  console.log('Production env check passed.');
}
