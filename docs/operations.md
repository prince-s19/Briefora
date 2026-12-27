# Briefora Operations & Reliability Guide (WP-8, WP-9, Section 8)

## Environment Variables (Names Only — Never Store Values Here)

| Variable                                              | Required in Prod                     | Purpose                                                                  |
| ----------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------ |
| `GEMINI_API_KEY`                                      | Yes (primary)                        | Google Gemini API key (`api/ai.ts`)                                      |
| `GEMINI_MODEL`                                        | Optional                             | Default `gemini-3-flash-preview` (checked against `KNOWN_GEMINI_MODELS`) |
| `GROQ_API_KEY`                                        | Yes (fallback)                       | Groq API key (`api/ai.ts`)                                               |
| `GROQ_MODEL`                                          | Optional                             | Default `openai/gpt-oss-120b` (checked against `KNOWN_GROQ_MODELS`)      |
| `ALLOW_CUSTOM_MODEL_IDS`                              | Optional                             | Set `1` to bypass startup model allowlist check                          |
| `LAYA_API_URL`                                        | Optional                             | Default `https://api.laya.studio/v1/systemone`                           |
| `LAYA_API_KEY`                                        | Optional                             | Laya Studio bearer key (`api/confidence.ts`)                             |
| `LAYA_MODEL`                                          | Optional                             | Default `jev-latest`                                                     |
| `JEV_API_URL` / `JEV_API_KEY` / `JEV_MODEL`           | Optional                             | Rollback confidence scorer when `LAYA_API_KEY` is unset                  |
| `RATE_LIMIT_PER_MINUTE`                               | Optional                             | Default `20` per IP per minute                                           |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Recommended (required by `--strict`) | Shared multi-instance rate limiter store                                 |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN`               | Alternative                          | Vercel KV REST alias for shared rate limiter                             |

## Health & Deployment Checks

- `GET /api/health` — returns `{ status, models, rateLimiter }` with zero user text and zero secret values.
- `node scripts/check-prod-env.mjs --strict` — fails with exit `1` naming missing required variables (never values).
- `npm run check:secrets` — scans `src/`, `dist/`, and `index.html` for forbidden env names and key formats.

## Key Rotation Log (Names & Dates Only — Never Values)

| Date       | Variables Rotated                                | Notes                                                                                                             |
| ---------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| 2026-12-23 | `GEMINI_API_KEY`, `GROQ_API_KEY`, `LAYA_API_KEY` | Updated in Vercel Production before Round 2 submission; minimal-token probe returned HTTP 200 on Gemini and Laya. |

## Rollback Procedure

1. Open Vercel Dashboard → `briefora` → **Deployments**.
2. Locate the previous `READY` production deployment (e.g. `dpl_6Mx3aPCR57t7tMxDA5Y2C88wqmki`).
3. Click **`⋯` → Instant Rollback** (no rebuild required).
4. Verify `GET /api/health` returns `200` and open `https://usebriefora.vercel.app/` in a private window.
