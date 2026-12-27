# Changelog

## Unreleased (Round 3 Stage 2 — Local, Not Yet Pushed)

### Added

- **Stage 2 Planning & Fixtures (`#62`):** `docs/plans/stage2-plan.md`, `docs/schemas/ticket-pack-v1.schema.json` (JSON Schema draft `2020-12`), `tests/policy/cases.json` (30 deterministic decision-table cases), and 100% synthetic intake fixtures under `tests/fixtures/intake/`.
- **I-1 Governed Change Orders & Tamper-Evident Audit Chain (`#64`, F28–F30):** `src/core/audit-chain.ts`, `src/core/change-order-fsm.ts`, `src/services/governed-changes.ts`, and `tests/unit/i1-governed-changes.test.ts` (A1–A6: 10/10 passing).
- **I-2 Scope Agent Runs & Policy Gate (`#63`, F31–F32):** `src/core/scope-policy.ts`, `src/core/scope-agent.ts`, `src/services/scope-agent.ts`, and `tests/unit/i2-scope-agent.test.ts` (B1–B6 incl. 30/30 policy cases: 13/13 passing).
- **I-3 Multi-Channel Intake & Ticket Export Pack (`#65`, F33–F35):** `src/core/intake/types.ts`, `src/core/intake/slack.ts`, `src/core/intake/email.ts`, `src/core/ticket-export.ts`, and `tests/unit/i3-intake-export.test.ts` (C1–C5 incl. `fast-check`: 13/13 passing). Live Jira UI CSV import remains `NOT VERIFIED` (`tests/manual/verification-checklist.md` M-7).
- **Core barrel re-exports:** Re-exported F28–F35 pure modules via explicit named exports in `src/core/index.ts`.

## Unreleased (Round 3 Stage 1 — Local, Not Yet Pushed)

### Added

- **WP-1:** Complete drafted Tamil (`src/i18n/ta.json`) and Hindi (`src/i18n/hi.json`) translations for all 68 UI keys (`TODO(i18n)` removed), tracked as `needs-native-review` in `src/i18n/review-status.json`.
- **WP-2:** Lazy-loaded Unicode PDF export fonts (`fontkit` + OFL-1.1 Noto Sans Tamil & Devanagari TTFs) eliminating `?` substitutions in Tamil/Hindi PDFs.
- **WP-3:** Physical-device dictation checklist (`tests/device/dictation-checklist.md`).
- **WP-4:** Lighthouse CI config (`lighthouserc.json`) and CI workflow job.
- **WP-6:** `docs/labelling-guide.md`, `docs/data-consent.md`, and dual-annotator agreement script (`scripts/gold-agreement.mjs` with Cohen's kappa).
- **WP-7:** Retry with exponential backoff and per-instance circuit breaker in `api/confidence.ts`.
- **WP-8:** Production env validator (`scripts/check-prod-env.mjs`) and `X-Briefora-Rate-Limit-Store` header.
- **WP-9:** Model allowlist validation in `api/ai.ts`, `GET /api/health` endpoint, and forced Groq fallback unit tests.
- **WP-10:** Manual verification checklist (`tests/manual/verification-checklist.md`) and Playwright E2E job in `.github/workflows/ci.yml`.
- **WP-11:** Added `UPSTASH_REDIS_REST_TOKEN` / `KV_REST_API_TOKEN` patterns to `scripts/check-secrets.mjs` and planted-key unit tests (`tests/unit/check-secrets.test.ts`).
- **WP-12:** Updated `docs/decisions.md`, created `docs/operations.md` and `scripts/check-docs-links.mjs`.

### Fixed

- **WP-5:** Added romanised Tanglish/Hinglish grammar markers in `src/core/segment.ts`, improving Tanglish detection from `19/30` to `24/30` and Hinglish from `16/30` to `23/30` with `unverifiedConfirmed: 0`.
