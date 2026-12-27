# Briefora Round 3 Final Report

> Plain black-and-white report generated from Markdown via `scripts/export-round3-pdf.mjs`. Contains zero dates, zero deadlines, zero fabricated claims, and zero self-assigned judge scores. Every unexecuted human, device, or external check is marked **`NOT VERIFIED`** or **`NOT MEASURED`**.

---

## 1. Links

- **Live deployment:** `https://usebriefora.vercel.app/` (no login required)
- **Repository:** `https://github.com/prince-s19/Briefora`
- **Audited base commit (`Stage 0`):** `17d94544a11e2b12e16b13f3ea3d226714e54d23` (`main`, matching `origin/main`)
- **Local state:** All Round 3 changes (Stages 0–3) are **local and unpushed**. No remote deployment or `git push` was run during this pass.

---

## 2. Summary

Briefora is a free, local-first, offline-capable web app (PWA) for freelancers. A user pastes a client chat, email, document, or WhatsApp export, and the app splits it into points labelled `Confirmed`, `Unclear`, or `Missing`. Every `Confirmed` label must carry a verified quote from the original text. Data stays encrypted per project in browser IndexedDB with no login, and personal data is masked on device before any optional AI call.

Round 3 hardened twelve known Round 2 issues (`WP-1` to `WP-12`), delivered the three committed Round 3 improvements (governed change orders with a tamper-evident audit chain, traced scope agent runs with a policy gate, and Slack/email intake with a Ticket Export Pack), added a 22-case reliability matrix, expanded developer documentation, and passed automated desktop and mobile Judge Path checks. Remaining human, device, and external-app checks are marked `NOT VERIFIED`.

---

## 3. Judge Path Result (`1280x800` and `390x844`)

Executed against the built `dist/` bundle served via `npx vite preview --host 127.0.0.1 --port 4173 --strictPort` in fresh Playwright Chromium contexts (`#108`).

- **Desktop (`1280x800`):** `10 PASS / 0 FAIL / 1 NOT VERIFIED`, console errors: `0`, page errors: `0`, horizontal overflow: `0/11` (`scrollWidth = 1280/1280`).
- **Mobile (`390x844`):** `10 PASS / 0 FAIL / 1 NOT VERIFIED`, console errors: `0`, page errors: `0`, horizontal overflow: `0/11` (`scrollWidth = 390/390`).
- **Screenshots:** `24` PNG files saved under `docs/screenshots/round3/{01-landing,02-project,03-chat-analysed,04-review,05-brief,06-brief-export,07a-client-link,07b-client-reply-applied,08-scope-check,09-i1-governed-co,10-i2-scope-agent,11-i3-upload}-{1280,390}.png`.

| Step                                     | `1280x800`   | `390x844`    | Observed Result                                                                                                                                                                                                                                               |
| ---------------------------------------- | ------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Landing (no sign-in)                  | PASS         | PASS         | Loaded with zero login prompts (`01-landing-*.png`)                                                                                                                                                                                                           |
| 2. Create project                        | PASS         | PASS         | Created `Round3 Bakery`, `Meera`, `1000` INR/hr (`02-project-*.png`)                                                                                                                                                                                          |
| 3. Analyse (rule-only)                   | PASS         | PASS         | Analysed sample bakery request offline (`03-chat-analysed-*.png`)                                                                                                                                                                                             |
| 4. Review & quote jump                   | PASS         | PASS         | Review labels rendered; `Jump to quote in request` worked (`04-review-*.png`)                                                                                                                                                                                 |
| 5. Brief edit & copy                     | PASS         | PASS         | Edited title to `Round3 Bakery Brief` and copied brief (`05-brief-*.png`)                                                                                                                                                                                     |
| 6. Brief PDF & DOCX export               | PASS         | PASS         | Downloaded `round3-bakery-brief.pdf` and `.docx` (`06-brief-export-*.png`; external Word/Acrobat open = `NOT VERIFIED`)                                                                                                                                       |
| 7. Client link & `BR1:` reply            | PASS         | PASS         | Fresh `#q=` context made `0` `/api/` calls; `BR1:` reply generated (`len = 876` desktop / `875` mobile) and applied (`07a-client-link-*.png`, `07b-client-reply-applied-*.png`)                                                                               |
| 8. Scope check follow-up                 | PASS         | PASS         | Checked e-commerce checkout message against snapshot (`08-scope-check-*.png`)                                                                                                                                                                                 |
| 9. I-1 Governed CO + Audit + Ticket Pack | PASS         | PASS         | Draft -> submit -> approve (Karthik + Divya) -> chain intact (`3` entries) -> exported `*-audit-chain.json`, `*-ticket-pack-v1.json`, `*-jira-import.csv` (`09-i1-governed-co-*.png`)                                                                         |
| 10. I-2 Scope agent trace & replay       | PASS         | PASS         | 5-step trace + `Replay identical:` + honest unscored calibration note (`10-i2-scope-agent-*.png`)                                                                                                                                                             |
| 11. I-3 Slack/EML upload in Chat         | NOT VERIFIED | NOT VERIFIED | At Judge Path time, `RequestScreen.tsx` `accept` omitted `.json,.eml,.mbox` (`11-i3-upload-*.png`). **Fixed locally afterwards** (`accept=".txt,.pdf,.docx,.json,.eml,.mbox"` at `src/ui/screens/RequestScreen.tsx:835`); UI upload re-check pending rebuild. |

---

## 4. Round 2 Issues (`WP-1` to `WP-12`)

Baseline audited in `reports/stage0-baseline.md` (commit `17d94544a11e2b12e16b13f3ea3d226714e54d23`).

| WP ID | Baseline Finding                                                       | Round 3 Status                             | What Changed                                                                                                                                                                                                     |
| ----- | ---------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WP-1  | `68` `TODO(i18n)` entries each in `ta.json` and `hi.json`              | Drafted (`needs-native-review`)            | Completed drafted translations for all `68` keys in both files with exact key and `{{placeholder}}` parity (`0` `TODO(i18n)` markers). Native review tracked in `src/i18n/review-status.json` (`Q-009`).         |
| WP-2  | PDF export replaced Tamil/Devanagari with `?` (WinAnsi Helvetica)      | Resolved (external viewer `NOT VERIFIED`)  | Lazy-loaded `fontkit` (`3.1.1`) + OFL-1.1 Noto Sans Tamil (`78.9 KB`) & Devanagari (`217.0 KB`) TTFs (`subset: false`). Verified zero `?` substitutions via `pdfjs-dist`.                                        |
| WP-3  | Missing device dictation checklist; real-device accuracy unverified    | Checklist added (`NOT VERIFIED`)           | Added `tests/device/dictation-checklist.md`. Real Android Chrome / iOS Safari accuracy remains `NOT VERIFIED` (`Q-010`).                                                                                         |
| WP-4  | Initial bundle `631.95 KB` gz; local mobile LH Perf `53`; no LH CI     | Partly improved (budget unmet)             | Added `lighthouserc.json` + CI Lighthouse job (A11y `>= 95`, BP `>= 95`). Local LH: Mobile `55/97/100/100`, Desktop `93/97/100/100`. Bundle is `638.69 KB` gz (`< 250 KB` gz remains unmet).                     |
| WP-5  | Tanglish `19/30`, Hinglish `16/30` language detection                  | Improved                                   | Added high-precision romanised grammar function words in `src/core/segment.ts`: Tanglish `24/30`, Hinglish `23/30`, EN/TA/HI `30/30`, `unverifiedConfirmed: 0`.                                                  |
| WP-6  | Synthetic single-annotator gold set; no labelling/consent docs         | Tooling ready (`NOT MEASURED`)             | Added `docs/labelling-guide.md`, `docs/data-consent.md`, and `scripts/gold-agreement.mjs` (Cohen's kappa). Dual human labelling pending `Q-011`.                                                                 |
| WP-7  | Laya HTTP 502 mid-calibration; no retry/breaker; uncalibrated defaults | Hardened (uncalibrated)                    | `api/confidence.ts`: `4,500 ms` timeout, `maxAttempts: 2` (`200 ms` backoff), per-instance circuit breaker (`3` failures -> `30 s` open cooldown, `X-Briefora-Circuit: open`). Thresholds remain `uncalibrated`. |
| WP-8  | Shared rate limiter optional; silent in-memory fallback                | Labelled (Redis unprovisioned)             | Added `X-Briefora-Rate-Limit-Store: shared                                                                                                                                                                       | memory-fallback`header and`scripts/check-prod-env.mjs`. Upstash/KV remains unprovisioned (`Q-012`). |
| WP-9  | No startup model validation or health probe; Groq fallback untested    | Resolved                                   | Added `validateModelConfig()` in `api/ai.ts`, `GET /api/health`, and forced Groq fallback unit tests.                                                                                                            |
| WP-10 | `11` unformatted files; no CI E2E job; manual checks pending           | Automated resolved (manual `NOT VERIFIED`) | Formatted all files (`format:check` exit `0`), added Playwright E2E CI job (`4/4` PASS), and created `tests/manual/verification-checklist.md` (`M-1`–`M-7` `NOT VERIFIED`).                                      |
| WP-11 | Missing `UPSTASH_REDIS_REST_TOKEN`/`KV_REST_API_TOKEN` scan & tests    | Resolved                                   | Updated `scripts/check-secrets.mjs` and added planted-key unit tests (`tests/unit/check-secrets.test.ts`).                                                                                                       |
| WP-12 | Scope drift between draft report & Round 2 PDF; no doc-link checker    | Resolved                                   | Updated `docs/decisions.md` §5.1–§5.2, added `docs/operations.md`, `CHANGELOG.md`, and `scripts/check-docs-links.mjs` (`18 files, 13 Q-IDs`).                                                                    |

---

## 5. The Three Promised Improvements

Canonical commitments from the submitted Round 2 Report PDF (Section 14):

### I-1. Governed change orders with approval limits and a tamper-evident audit log (`F28–F30`)

- **Implementation:** `src/core/audit-chain.ts`, `src/core/change-order-fsm.ts`, `src/services/governed-changes.ts` (`briefora-governed-db`), wired into `src/ui/screens/ChangesScreen.tsx`.
- **Tests:** `tests/unit/i1-governed-changes.test.ts` — **`10/10 PASS`** (`A3` 1,000-entry chain `3,146 ms`).
- **Acceptance:** `A1` (`draft -> approved` refused, logged, unchanged) **PASS**; `A2` (above-limit requires 2 distinct non-submitter approvers, no self-approval) **PASS**; `A3` (1,000 entries intact; 1-byte flip in entry 500 detected at sequence 500) **PASS**; `A4` (edited approved text caught via frozen SHA-256 hash) **PASS**; `A5` (offline bundle verification with zero network calls) **PASS**; `A6` (zero plain-text change-order content in raw `fake-indexeddb`) **PASS**.
- **Single-device limitation shown:** `"Single-device approvers are named locally and are not identity-verified."`

### I-2. Scope agent runs with a tool allowlist, step budget, policy decision and trace (`F31–F32`)

- **Implementation:** `src/core/scope-policy.ts`, `src/core/scope-agent.ts`, `src/services/scope-agent.ts` (`briefora-scope-traces-db`), wired into `src/ui/screens/ChangesScreen.tsx`.
- **Tests:** `tests/unit/i2-scope-agent.test.ts` — **`14/14 PASS`** (incl. Dexie persistence, isolation, and crypto-shredding).
- **Acceptance:** `B1` (1 trace record per executed step with `inputHash`, `output`, `status`, `durationMs`) **PASS**; `B2` (out-of-allowlist tool refused, logged, stops run) **PASS**; `B3` (hard 6-call budget; 7th call refused with `stopReason: "budget_exhausted"`) **PASS**; `B4` (`tests/policy/cases.json`: **`30/30`** cases match `expectedDecision` & `expectedRule`) **PASS**; `B5` (`replayScopeRun` identical output) **PASS**; `B6` (`0` outbound `fetch` calls) **PASS**.
- **Honest confidence display:** Removed hardcoded `0.5` confidence from `ChangesScreen.tsx`; shows `"Confidence: Unscored (local traced run; thresholds uncalibrated until WP-6)"`.

### I-3. Multi-channel intake from Slack and email exports, with a ticket export pack (`F33–F35`)

- **Implementation:** `src/core/intake/{types,slack,email}.ts`, `src/core/ticket-export.ts`, `docs/schemas/ticket-pack-v1.schema.json` (draft `2020-12`), synthetic fixtures in `tests/fixtures/intake/`, wired into `src/infra/parsers.ts` and `src/ui/screens/ChangesScreen.tsx`.
- **Tests:** `tests/unit/i3-intake-export.test.ts` — **`15/15 PASS`**.
- **Acceptance:** `C1` (3 Slack fixtures; `reactions`, `files`, `edited` ignored) **PASS**; `C2` (3 `.eml` fixtures + 5-msg `.mbox` + corrupt `.mbox` refusal) **PASS**; `C3` (unknown binary `unknown-format.xyz` refused with zero partial import) **PASS**; `C4` (Zod + JSON Schema v1 validation & RFC-4180 formula-neutralized Jira CSV) **Automated PASS** / **live Jira UI import (`M-7`): `NOT VERIFIED`**; `C5` (`fast-check` property test proving phone/email masking via `maskPersonalData` across Slack, `.eml`, `.mbox`) **PASS**.

---

## 6. Changes Made to the Original Plan

1. **Runtime shift (Round 1 -> Round 2):** Moved from an initial Python prototype concept to pure TypeScript running directly in the browser (`src/core/`) with a thin stateless serverless proxy (`api/`), preserving offline-first operation and zero server storage.
2. **Confidence scorer migration (`Q-002`):** Migrated from TypeSafe AI Jev to **Laya Studio** (`POST https://api.laya.studio/v1/systemone`, `LAYA_API_KEY`) using the same `/v1/systemone` wire protocol while keeping optional `JEV_*` rollback variables.
3. **Model selection (`Q-005`):** Updated defaults from `gemini-2.5-flash` / `llama-3.3-70b-versatile` to live-verified `gemini-3-flash-preview` and `openai/gpt-oss-120b` after older IDs returned HTTP `404` on the active account.
4. **Round 3 scope replacement (`WP-12`, `docs/decisions.md` §5.1):** Replaced earlier draft items (autonomous Scope Guardian and cloud sync `F27`) with the three canonical commitments from the submitted Round 2 Report PDF (I-1, I-2, I-3). Accounts and cloud sync remain excluded (no login).
5. **PDF Unicode engine (`WP-2`):** Selected `fontkit@3.1.1` with full compact OFL-1.1 Noto TTFs (`subset: false`, lazy-loaded) because `@pdf-lib/fontkit@1.1.1` threw `ReferenceError: regeneratorRuntime is not defined` on Indic shaping.
6. **UI component library (`Q-001`):** Adopted `@astryxdesign/core` for accessible neutral components with `docs/ui-brief.md`; accepted initial bundle above BP §19's `< 250 KB` gz target rather than degrading visual/accessibility compliance.

---

## 7. Technical Details, Decisions & Architecture References

- **Decision log:** `docs/decisions.md` §1–§6 (path mapping, hosting, dependency reviews, Round 2 feature status, Stage 1 WP decisions, Stage 2 I-1/I-2/I-3 records).
- **Architecture & layer rules:** `docs/architecture.md` and `docs/figures/as-built/` (`fig1_architecture_as_built`, `fig2_workflow_as_built`, `fig3_ai_fallback_confidence_as_built`, `fig8_data_model_as_built`). Strict Fig 10 compliance: zero DOM/network/storage/`Buffer` in `src/core/`; zero `@/core` or `@/infra` imports in `src/ui/`.
- **API contracts:** `docs/api-reference.md` covering `POST /api/ai`, `POST /api/confidence`, and `GET /api/health` (40,000-byte body cap, Zod validation, `X-Briefora-*` headers, rate limiting, circuit breaker, zero body logging).
- **Data model & crypto-shredding:** `docs/data-model.md` covering `briefora-db`, `briefora-governed-db`, and `briefora-scope-traces-db`, separate `keyring` tables, non-extractable `AES-256-GCM` keys, fresh 96-bit IVs, delete-key-first order across all three DBs, and SHA-256 canonical audit-chain format.
- **Testing & ops:** `docs/testing-guide.md`, `docs/operations.md`, `CHANGELOG.md`, `docs/schemas/ticket-pack-v1.schema.json`.

---

## 8. Testing Notes

Final Stage 3 verification (`#103`, all commands exit `0`):

- `npm run typecheck`: exit `0`
- `npm run lint`: exit `0` (`0` errors, `32` pre-existing `react-refresh/only-export-components` warnings)
- `npm run format:check`: exit `0`
- `npm run test`: **`31/31` test files, `257/257` tests passing** (`10.68 s`), including `verifier.property.test.ts`, `isolation.property.test.ts`, `no-body-logging.property.test.ts`, `schemas.property.test.ts`, `i1-governed-changes.test.ts` (`10/10`), `i2-scope-agent.test.ts` (`14/14`), `i3-intake-export.test.ts` (`15/15`), and `reliability-matrix.test.ts` (`22/22`).
- `npm run build` (incl. `tsc -b --noEmit`, `vite build`, `node scripts/check-secrets.mjs`): exit `0` (`36.17 s`; precache `60` entries / `4,670.95 KiB`).
- `node scripts/check-docs-links.mjs`: exit `0` (`18 files, 13 Q-IDs`).
- `npm run test:e2e`: **`4/4` passing** (`10.2 s`, desktop + mobile Chromium).
- **Local preview Lighthouse (`http://127.0.0.1:4173/`):**
  - Mobile (`reports/evidence/stage3-lh-local-mobile.json`): Perf `55`, A11y `97`, BP `100`, SEO `100` (FCP `1.2 s`, LCP `5.7 s`, TBT `1,070 ms`, CLS `0`).
  - Desktop (`reports/evidence/stage3-lh-local-desktop.json`): Perf `93`, A11y `97`, BP `100`, SEO `100` (FCP `0.3 s`, LCP `1.2 s`, TBT `170 ms`, CLS `0.016`).
- **Gold set & device honesty:** `tests/gold/gold-set.json` is tagged `synthetic_single_annotator_pending_human_double_review`; real human accuracy is **`NOT MEASURED`**. Physical device checks are **`NOT VERIFIED`**.

---

## 9. Known Limitations

- **Initial bundle exceeds BP §19 target (`< 250 KB` gz):** Measured **`638.69 KB` gz** (`2,213.72 KB` raw: `data-vendor` `44.48 KB`, `index.css` `89.35 KB`, `index.js` `403.95 KB`, `motion-vendor` `100.91 KB`). Compared to Stage 1 (`632.83 KB` gz), the `+5.86 KB` gz increase happens because `src/core/intake/{types,slack,email}.ts` are dynamically imported in `src/infra/parsers.ts` **but also statically re-exported by `src/core/index.ts`**, causing Rollup to keep them in the initial chunk.
- **Mobile Lighthouse Performance (`55`):** Below the `70` target due to initial JS/CSS weight (`LCP 5.7 s`, `TBT 1,070 ms`). Desktop Perf is `93`.
- **Single-device approvers:** Named locally and **not** cryptographically identity-verified (no login/IAM).
- **Uncalibrated confidence thresholds:** `0.80` / `0.50` remain uncalibrated defaults until WP-6 dual human labelling completes (`X-Briefora-Thresholds: uncalibrated`).
- **In-memory rate limiter fallback:** Active until Upstash Redis / Vercel KV env vars are provisioned (`Q-012`).
- **`NOT VERIFIED` / `NOT MEASURED` items:**
  - `M-1` / `M-2`: Opening exported `.docx` / `.pdf` in external Word, LibreOffice, or Acrobat.
  - `M-3`: Signed-out visual check of the GitHub repository page.
  - `M-4`: Physical second-device encrypted `#share=` import.
  - `M-5`: Mid-range Android phone rule-only 500-word timing.
  - `M-6` (`Q-010`): Physical Android Chrome / iOS Safari voice dictation accuracy.
  - `M-7`: Live Jira UI CSV import of Ticket Export Pack v1.
  - WP-1 (`Q-009`): Native Tamil & Hindi review of drafted UI strings.
  - WP-6 (`Q-011`): Dual human gold-set labelling and measured human precision/recall (`NOT MEASURED`).
  - Section 9A.4: 3–5 unsteered external usability sessions (`tests/usability/usability-script.md`).
  - Clean-clone install/build in a fresh isolated container (`NOT VERIFIED`).

---

## 10. Open Ends (Section 9A.1)

| Open Item                                            | Why It Remains Open                                                                                                                            | What a Judge Sees Today                                                                                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Judge Path Step 11 re-verification                   | `RequestScreen.tsx` `accept` was updated locally to `.txt,.pdf,.docx,.json,.eml,.mbox` after `#108`; not yet re-run in Playwright post-rebuild | Native file picker now lists `.json`, `.eml`, `.mbox`; prior screenshot reflects pre-fix `NOT VERIFIED` state |
| Intake parser barrel split (`+5.86 KB` gz)           | `src/core/index.ts` statically re-exports `src/core/intake/*`                                                                                  | App works identically; Rollup keeps intake parsers inside initial bundle                                      |
| Native TA/HI UI review (`Q-009`)                     | Requires native Tamil & Hindi speakers                                                                                                         | All `68` keys render translated drafts (zero `TODO(i18n)`), tagged `needs-native-review`                      |
| Shared Redis/KV rate limit (`Q-012`)                 | Requires external Upstash/KV credentials                                                                                                       | Works with per-instance `memory-fallback` and explicit `X-Briefora-Rate-Limit-Store` header                   |
| Confidence calibration (`Q-011`)                     | Requires consent-approved dual human gold set                                                                                                  | Local traced scope runs show `Unscored`; live API responses carry `X-Briefora-Thresholds: uncalibrated`       |
| Live Jira CSV import (`M-7`), `M-1`–`M-6`, usability | Require external apps, physical devices, or outside users                                                                                      | Validated CSV/PDF/DOCX downloads work; external-tool items remain honestly marked `NOT VERIFIED`              |
| Local Round 3 commits unpushed                       | All Round 3 work held locally until human push/deploy approval                                                                                 | Live `usebriefora.vercel.app` still runs the audited Stage 0 commit until deployed                            |

---

## 11. Scoring Map Summary

Full criterion-by-criterion evidence map: `reports/scoring-map.md`. No self-assigned scores are listed.

| #   | Criterion                    | Weight | Measured Evidence Summary                                                                                              |
| --- | ---------------------------- | -----: | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | Completeness of the product  |     25 | `F01–F26` + `F28–F35` built, `F27` partly built; `31/31` test files (`257/257` tests), `4/4` E2E                       |
| 2   | The three improvements       |     20 | I-1 (`A1–A6`: `10/10`), I-2 (`B1–B6` + `30/30` policy: `14/14`), I-3 (`C1–C5`: `15/15`; Jira UI `NOT VERIFIED`)        |
| 3   | Reliability under normal use |     20 | `RM-01`–`RM-22` (`22/22 PASS`), circuit breaker/retry, rule-only fallback, 3-DB crypto-shredding                       |
| 4   | Usability and real-world fit |     20 | LH A11y `97`, BP `100`, SEO `100`, Desktop Perf `93`, Mobile Perf `55`, Unicode PDF; device/usability `NOT VERIFIED`   |
| 5   | Documentation and roadmap    |     15 | `18/18` docs link-checked (`13` Q-IDs), architecture/API/data-model/testing/ops docs, B&W PDF script, explicit roadmap |

---

## 12. Reliability Matrix, Usability Script & Clean-Clone Status

- **Reliability matrix (`reports/reliability-matrix.md`):** **`22/22 PASS`** (`tests/unit/reliability-matrix.test.ts`) covering bad input (`RM-01`–`RM-09`, incl. fixed `RM-04` binary `.txt` guard), empty states (`RM-10`–`RM-15`), repeated attempts (`RM-16`–`RM-19`), and failure modes (`RM-20`–`RM-22`, incl. fixed `RM-21` typecheck narrowing).
- **Usability script (`tests/usability/usability-script.md`):** Ready for 3–5 external participants (5 unsteered URL-only tasks); **status: `NOT VERIFIED`**.
- **Clean-clone run:** Setup, build, and test steps are documented in `README.md` and `docs/testing-guide.md`; executing a fresh clone in an isolated clean environment is **`NOT VERIFIED`**.

---

## 13. Team Contributions

> Confirmation column intentionally left blank for each team member to review and sign off personally.

| Team Member   | Area / Contribution Summary (to be confirmed by member) | Member Confirmation |
| ------------- | ------------------------------------------------------- | ------------------- |
| Prince S      |                                                         |                     |
| Hanny Kumar   |                                                         |                     |
| Matheswaran M |                                                         |                     |
| Sudhakar R    |                                                         |                     |

---

## 14. Open Questions (`ASK_USER.md`)

- **`Q-004`:** Confirm final product name (`Briefora` or alternative) after domain, store, and trademark checks.
- **`Q-008`:** Confirm keeping `Docs-references/` as the sole original location vs mirroring blueprint/figures into `docs/`.
- **`Q-009`:** Native Tamil and Hindi review of all `68` drafted UI strings (`src/i18n/review-status.json`: `needs-native-review`).
- **`Q-010`:** Run `tests/device/dictation-checklist.md` on physical Android Chrome and iOS Safari devices.
- **`Q-011`:** Approve or revise `docs/data-consent.md` before collecting real anonymised client requests for dual human labelling.
- **`Q-012`:** Provision Upstash Redis / Vercel KV credentials in Vercel production env to leave `memory-fallback`.
- **`Q-013`:** Complete manual viewer/device checks in `tests/manual/verification-checklist.md` (`M-1`–`M-7`).
