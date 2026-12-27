# Briefora API Reference

All serverless endpoints live in `api/` and share request/response Zod schemas from [`src/shared/schemas.ts`](../src/shared/schemas.ts).

**Privacy & security invariants (all endpoints):**

- Stateless: no database, no caching of user text.
- Logging: emits JSON entries `{ endpoint, method, status, duration_ms, task?, provider?, code? }` only — **never** request bodies, response bodies, quotes, or client text.
- Response headers include `Cache-Control: no-store` and `Content-Type: application/json; charset=utf-8`.
- Raw body size limit: **`40,000` bytes** (`MAX_BODY_BYTES`).
- Error envelope shape:
  ```json
  {
    "error": "Human-readable message",
    "code": "bad_request | rate_limited | upstream_failed | not_configured"
  }
  ```

---

## Rate Limiting (shared by `/api/ai` and `/api/confidence`)

- Default limit: **`20` requests per IP per `60,000 ms` window** (override via `RATE_LIMIT_PER_MINUTE`).
- Client IP extraction order: first entry of `x-forwarded-for` → `x-real-ip` → `cf-connecting-ip` → `"unknown"`.
- When `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` + `KV_REST_API_TOKEN`) are configured, uses atomic `INCR` + `EXPIRE` via `/pipeline` with a non-reversible hashed key (`briefora:rl:<window>:<hash>` — raw IPs are never stored).
- If Redis/KV env vars are missing or unreachable, falls back automatically to an in-memory sliding-window limiter (`X-Briefora-Rate-Limit-Store: memory-fallback`). Production strict validation (`scripts/check-prod-env.mjs --strict`) flags missing Redis/KV credentials.

---

## 1. `POST /api/ai` (`api/ai.ts`)

Executes one structured AI task with **single-attempt provider order**: **Gemini (primary) → Groq (fallback) → rule-only in browser**. Per-provider timeout: **`20,000 ms`** (`DEFAULT_UPSTREAM_TIMEOUT_MS`).

### Request Schema (`AiRequestSchema` — discriminated union on `task`)

Common fields:

- `language`: `"en" | "ta" | "tanglish" | "hi" | "hinglish"`
- `styleProfile?`: `{ tone: "formal"|"friendly"|"short", reply_length: "short"|"medium"|"detailed", rounding: "100"|"500"|"none", language: "en"|"ta"|"hi", revision_text: string (<=500), updated_at: non-negative int }`
- `projectMemory?`: `string[]` (max `10` items, each max `500` chars)

Task variants:

| `task`     | Additional required fields     | `text` limit      | Temperature |
| ---------- | ------------------------------ | ----------------- | ----------- |
| `"review"` | —                              | `1..20,000` chars | `0.1`       |
| `"scope"`  | `snapshot` (`1..20,000` chars) | `1..5,000` chars  | `0.1`       |
| `"reply"`  | —                              | `1..5,000` chars  | `0.5`       |

### Response Schema (`200 OK`)

```json
{ "task": "review | scope | reply", "output": { ... } }
```

- `task: "review"` → `{ "points": [{ "point": string, "label": "Confirmed"|"Unclear"|"Missing", "quote": string, "slot"?: TemplateSlot, "reason": string }] }`
- `task: "scope"` → `{ "verdict": "in_scope"|"ambiguous"|"out_of_scope", "quote": string, "reason": string }`
- `task: "reply"` → `{ "reply": string }`

### Response Headers (`200 OK`)

| Header                        | Values                        | Meaning                                                    |
| ----------------------------- | ----------------------------- | ---------------------------------------------------------- |
| `X-Briefora-Provider`         | `gemini` \| `groq`            | Provider that returned schema-valid JSON                   |
| `X-Briefora-Rate-Limit-Store` | `shared` \| `memory-fallback` | Whether Redis/KV or in-memory limiting served this request |

### Model Validation (`validateModelConfig`)

Default models:

- Gemini: `gemini-3-flash-preview` (allowlist: `gemini-3-flash-preview`, `gemini-2.5-flash`, `gemini-2.5-pro`, `gemini-2.0-flash`)
- Groq: `openai/gpt-oss-120b` (allowlist: `openai/gpt-oss-120b`, `llama-3.3-70b-versatile`, `llama-3.1-8b-instant`)

If a configured API key uses an unlisted model ID (and `ALLOW_CUSTOM_MODEL_IDS` is not `"1"`), the endpoint fails fast with `500` (`code: "not_configured"`).

### Error Codes

| HTTP Status | `code`            | Cause                                                                     |
| ----------- | ----------------- | ------------------------------------------------------------------------- |
| `405`       | `bad_request`     | Method other than `POST` (`Allow: POST` header set)                       |
| `429`       | `rate_limited`    | Per-IP rate limit exceeded                                                |
| `413`       | `bad_request`     | Body exceeds `40,000` bytes                                               |
| `400`       | `bad_request`     | Unreadable body, invalid JSON, or Zod validation failure                  |
| `503`       | `not_configured`  | Neither `GEMINI_API_KEY` nor `GROQ_API_KEY` is set                        |
| `500`       | `not_configured`  | Unknown `GEMINI_MODEL` or `GROQ_MODEL` without `ALLOW_CUSTOM_MODEL_IDS=1` |
| `502`       | `upstream_failed` | All configured providers failed, timed out, or failed schema validation   |

---

## 2. `POST /api/confidence` (`api/confidence.ts`)

Scores whether a verified quote backs a claim. Uses **Laya Studio** (`https://api.laya.studio/v1/systemone`) when `LAYA_API_KEY` is set, with optional **TypeSafe Jev** rollback (`JEV_API_URL` + `JEV_API_KEY`). Decisive fields (`label`, `point`, `quote`) are placed first and surrounding `text` context is capped at `1,600` chars.

### Resilience Defaults

- Per-attempt timeout: **`4,500 ms`** (`DEFAULT_CONFIDENCE_TIMEOUT_MS`)
- Retries: **`maxAttempts = 2`** with exponential backoff (`200 ms` base) on transient HTTP `429`, `502`, `503`, `504` or network errors; non-retryable statuses abort immediately.
- Per-instance circuit breaker: **`3` consecutive failures** opens the breaker for **`30,000 ms`**, failing fast with `503` and `X-Briefora-Circuit: open`. After cooldown it enters half-open state for a probe request.
- Thresholds (`0.80` / `0.50`) remain **uncalibrated defaults** until WP-6 dual human-labelled data completes.

### Request Schema (`ConfidenceRequestSchema`)

```json
{
  "point": "string (1..1000 chars)",
  "label": "Confirmed | Unclear | Missing",
  "quote": "string (0..2000 chars)",
  "text": "string (1..20000 chars)"
}
```

### Response Schema (`200 OK`, `ConfidenceResponseSchema`)

```json
{ "score": 0.0 }
```

(`score` is a number in `[0, 1]`.)

### Response Headers

| Header                  | Values             | When Sent                                                 |
| ----------------------- | ------------------ | --------------------------------------------------------- |
| `X-Briefora-Circuit`    | `closed` \| `open` | `closed` on `200`; `open` on `503` circuit-open fast-fail |
| `X-Briefora-Thresholds` | `uncalibrated`     | On `200` responses until WP-6 calibration completes       |

### Error Codes

| HTTP Status | `code`            | Cause                                                           |
| ----------- | ----------------- | --------------------------------------------------------------- |
| `405`       | `bad_request`     | Method other than `POST` (`Allow: POST` header set)             |
| `429`       | `rate_limited`    | Per-IP rate limit exceeded                                      |
| `413`       | `bad_request`     | Body exceeds `40,000` bytes                                     |
| `400`       | `bad_request`     | Unreadable body, invalid JSON, or Zod validation failure        |
| `503`       | `not_configured`  | Missing/invalid `LAYA_*` / `JEV_*` URL or API key               |
| `503`       | `upstream_failed` | Circuit breaker is open (`X-Briefora-Circuit: open`)            |
| `502`       | `upstream_failed` | Upstream failed after retries or returned schema-invalid output |

---

## 3. `GET /api/health` (`api/health.ts`)

Lightweight configuration probe accepting `GET` and `HEAD`. Never returns secret values and stores zero user text.

### Response Schema (`200 OK`, or `500` if `models` check fails)

```json
{
  "status": "ok",
  "models": {
    "gemini": { "configured": true, "model": "gemini-3-flash-preview" },
    "groq": { "configured": true, "model": "openai/gpt-oss-120b" },
    "confidence": {
      "configured": false,
      "provider": "none",
      "thresholdsCalibrated": false
    }
  },
  "rateLimiter": "memory-fallback"
}
```

When `status` is `"misconfigured"` (HTTP `500`), the response includes `"configError": string`.

### Error Codes

| HTTP Status | `code`                             | Cause                                                  |
| ----------- | ---------------------------------- | ------------------------------------------------------ |
| `405`       | `bad_request`                      | Method other than `GET` or `HEAD` (`Allow: GET, HEAD`) |
| `500`       | _(uses `status: "misconfigured"`)_ | Invalid `GEMINI_MODEL` or `GROQ_MODEL` config          |
