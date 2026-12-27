# Briefora Round 3 — Scoring Map (Section 9A.6)

This document maps **every verified Round 3 measurement** to the five judging criteria totaling **100 points**. All numbers come directly from automated runs recorded in [`reports/stage0-baseline.md`](./stage0-baseline.md), [`reports/reliability-matrix.md`](./reliability-matrix.md), and the final Stage 3 verifier pass (board `#103`). No unmeasured claim is reported as complete; every human/device check not yet executed is marked **`NOT VERIFIED`**.

> **Note:** This map provides evidence readiness per criterion. It does **not** self-assign judge scores.

---

## Summary Table (100 Points)

| #   | Criterion                    | Weight | Key Measured Evidence                                                                                                        | Open / Unverified Gaps                                                                                                                           |
| --- | ---------------------------- | -----: | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Completeness of the product  |     25 | F01–F26 built + F27 partly built; F28–F35 built; `31/31` test files (`257/257` tests), `4/4` E2E                             | `src/i18n/{ta,hi}.json` drafted (`needs-native-review`); `src/core/intake/*` statically re-exported by `src/core/index.ts` (+5.86 KB gz)         |
| 2   | The three improvements       |     20 | I-1 (`A1–A6`: `10/10`), I-2 (`B1–B6` + `30/30` policy cases: `14/14`), I-3 (`C1–C5` + `fast-check`: `15/15`)                 | Live Jira UI CSV import (`M-7`) is **`NOT VERIFIED`**                                                                                            |
| 3   | Reliability under normal use |     20 | `RM-01`–`RM-22` (`22/22 PASS` incl. RM-04 binary `.txt` guard), circuit breaker/retry, rule-only fallback, 3-DB crypto-shred | Shared Redis/KV rate limiter optional until provisioned (`Q-012`); confidence thresholds uncalibrated until WP-6 dual human labelling            |
| 4   | Usability and real-world fit |     20 | LH A11y **`97`**, BP **`100`**, SEO **`100`** (mobile & desktop); desktop Perf **`93`**; Unicode Noto TTF PDF export         | Local mobile Perf **`55`** (`LCP 5.7 s`); `< 250 KB` gz budget unmet (`638.69 KB` gz); physical dictation & 3–5 user sessions **`NOT VERIFIED`** |
| 5   | Documentation and roadmap    |     15 | `18/18` docs link-checked (`13` Q-IDs), architecture/API/data-model/testing/operations docs, Stage 2 plan, PDF exporter      | Clean-clone manual check pending (`M-3`); final Round 3 report PDF generated after Judge Path screenshots                                        |

---

## 1. Completeness of the Product (25 pts)

- **Core Round 2 functions (`F01–F27`):**
  - `F01–F26` implemented and wired in `src/ui/App.tsx` (status tracked honestly in [`docs/decisions.md`](../docs/decisions.md) §4): project lifecycle & crypto-shredding delete (`F01–F02`), multi-format input parsing (`F03`), PII masking (`F04`), segmentation & language detection (`F05`), extraction/labelling/Quote-or-Drop (`F06–F09`), confidence gating (`F10`), brief/checklist/ranked questions/exports (`F11–F14`), audit log/scope check/change orders (`F15–F18`), offline `#q=` client link & reply code (`F19–F20`), evidence pack (`F21`), device-wide `StyleProfile` (`F22`), isolated project memory (`F23`), readiness/policy (`F24–F25`), and `#share=` encrypted bundle export/import (`F26`).
  - `F27` (multilingual UI & PWA polish): partly built — NLP/lexicons cover all 5 languages (`en`, `ta`, `tanglish`, `hi`, `hinglish`); `ta`/`hi` UI strings (`68` keys each, zero `TODO(i18n)` markers) are tagged `needs-native-review`.
- **Stage 2 functions (`F28–F35`):** All 8 implemented in pure TS core modules, encrypted service ports, lazy `src/infra/parsers.ts` wiring, and `ChangesScreen.tsx` UI (re-exported via `src/core/index.ts`, Fig 10 compliant).
- **Automated suite (`#103`):**
  - `npm run typecheck`: exit `0`
  - `npm run lint`: exit `0` (`0` errors, `32` pre-existing `react-refresh/only-export-components` warnings)
  - `npm run format:check`: exit `0`
  - `npm run test`: **`31/31` files, `257/257` tests passing** (`10.68 s`)
  - `npm run build` (incl. `check-secrets.mjs`): exit `0` (precache `60` entries / `4,670.95 KiB`)
  - `npm run test:e2e`: **`4/4` passing** (`10.2 s`, desktop + mobile Chromium)
- **Open ends noted honestly:**
  - `src/core/intake/{types,slack,email}.ts` are dynamically imported in `src/infra/parsers.ts` **but also statically re-exported by `src/core/index.ts`**, causing Vite to keep them in the initial chunk (`638.69 KB` gz vs Stage 1 `632.83 KB` gz, **`+5.86 KB` gz**).
  - External Word/Acrobat opens (`M-1`, `M-2`), signed-out GitHub visual check (`M-3`), physical second-device `#share=` (`M-4`), mid-range phone timing (`M-5`), and live Judge Path screenshot capture are tracked explicitly rather than claimed complete.

---

## 2. The Three Improvements Delivered (20 pts)

Canonical commitments from the submitted Round 2 Report PDF (Section 14), recorded in [`docs/decisions.md`](../docs/decisions.md) §5.1:

### I-1 — Governed change orders with approval limits and a tamper-evident audit log (`F28–F30`)

- Modules: `src/core/audit-chain.ts`, `src/core/change-order-fsm.ts`, `src/services/governed-changes.ts`, wired into `src/ui/screens/ChangesScreen.tsx`.
- Suite: `tests/unit/i1-governed-changes.test.ts` — **`10/10` PASS** (`A3` 1,000-entry chain `3,146 ms` within `15 s` timeout).
- Acceptance status:
  - **A1** (`draft -> approved` refused, logged, state unchanged): **PASS**
  - **A2** (above-limit requires 2 distinct non-submitter approvers; no self-approval): **PASS**
  - **A3** (1,000-entry SHA-256 chain; 1-byte flip in entry 500 detected at sequence 500): **PASS**
  - **A4** (edited approved text detected via frozen SHA-256 hash): **PASS**
  - **A5** (exported audit bundle verifies offline with zero network calls): **PASS**
  - **A6** (zero plain-text change-order content in raw `fake-indexeddb` dump): **PASS**
- Limitation displayed prominently: `"Single-device approvers are named locally and are not identity-verified."` (no login added).

### I-2 — Scope agent runs with a tool allowlist, step budget, policy decision and trace (`F31–F32`)

- Modules: `src/core/scope-policy.ts`, `src/core/scope-agent.ts`, `src/services/scope-agent.ts` (`briefora-scope-traces-db`), wired into `src/ui/screens/ChangesScreen.tsx`.
- Suite: `tests/unit/i2-scope-agent.test.ts` — **`14/14` PASS** (includes Dexie persistence, isolation, and crypto-shred test added in `#86`).
- Acceptance status:
  - **B1** (1 trace record per executed step with `inputHash`, `output`, `status`, `durationMs`): **PASS**
  - **B2** (out-of-allowlist tool refused, logged, stops run immediately): **PASS**
  - **B3** (hard 6-call tool budget; 7th call refused with `stopReason: "budget_exhausted"`): **PASS**
  - **B4** (`tests/policy/cases.json` — **`30/30`** deterministic cases match `expectedDecision` & `expectedRule`): **PASS**
  - **B5** (`replayScopeRun` reproduces `verdict`, `amount`, `policyDecision` identically): **PASS**
  - **B6** (`globalThis.fetch` spy confirms `0` outbound calls): **PASS**
- `ChangesScreen.tsx` no longer passes hardcoded `0.5` confidence; displays `"Confidence: Unscored (local traced run; thresholds uncalibrated until WP-6)"`.

### I-3 — Multi-channel intake from Slack and email exports, with a ticket export pack (`F33–F35`)

- Modules: `src/core/intake/{types,slack,email}.ts`, `src/core/ticket-export.ts`, wired into `src/infra/parsers.ts` and `src/ui/screens/ChangesScreen.tsx`.
- Suite: `tests/unit/i3-intake-export.test.ts` — **`15/15` PASS**.
- Schema & fixtures: [`docs/schemas/ticket-pack-v1.schema.json`](../docs/schemas/ticket-pack-v1.schema.json) (JSON Schema draft `2020-12`), 100% synthetic fixtures under `tests/fixtures/intake/`.
- Acceptance status:
  - **C1** (3 Slack JSON fixtures parsed; `reactions`, `files`, `edited` noise ignored): **PASS**
  - **C2** (3 `.eml` fixtures — 7bit, quoted-printable, multipart base64 + HTML ignore + filename-only attachment — plus 5-message `.mbox`; corrupt `.mbox` refused with 0 partial messages): **PASS**
  - **C3** (unknown binary `unknown-format.xyz` refused cleanly with 0 partial import): **PASS**
  - **C4** (Ticket Pack v1 validated against Zod & JSON Schema; Jira CSV RFC-4180 escaping & formula-injection neutralization): **Automated PASS**; **live Jira UI CSV import (`M-7`): `NOT VERIFIED`**
  - **C5** (`fast-check` property test proving phone numbers & emails masked via `maskPersonalData` across Slack, `.eml`, `.mbox`): **PASS**

---

## 3. Reliability Under Normal Use (20 pts)

- **Reliability Matrix (`tests/unit/reliability-matrix.test.ts`, [`reports/reliability-matrix.md`](./reliability-matrix.md)):** **`22/22 PASS`**:
  - Bad input (`RM-01`–`RM-09`): empty/whitespace paste, `> 20,000` chars schema rejection, binary bytes renamed `.txt` (`IntakeImportError('binary_input')`, fixed in `#96` and re-verified in `#98`), corrupted Slack JSON, truncated `.eml`, corrupt `.mbox`, emoji + mixed-script EN/TA/HI offsets, 10,000-char single line.
  - Empty states (`RM-10`–`RM-15`): zero projects, no requests, no snapshots, no change orders, empty trace list, empty audit chain / minimal Ticket Pack v1 CSV.
  - Repeated attempts (`RM-16`–`RM-19`): duplicate paste, duplicate `#share=` import, opening same `#q=` link twice, retry after AI `502`.
  - Failure modes (`RM-20`–`RM-22`): both AI providers `502` → rule-only fallback, confidence scorer `502` → `score: null`, orphaned DB row / invalid schema handled cleanly.
- **API & edge resilience:**
  - `/api/ai`: `20,000 ms` per-provider timeout, model allowlist check (`validateModelConfig`), `GET /api/health` probe, `40,000` byte limit, zero body logging (`no-body-logging.property.test.ts`).
  - `/api/confidence`: `4,500 ms` attempt timeout, `maxAttempts: 2` (`200 ms` exponential backoff), per-instance circuit breaker (`3` failures → `30 s` open cooldown, `X-Briefora-Circuit: open`), `X-Briefora-Thresholds: uncalibrated`.
  - Rate limiter: shared Upstash Redis / Vercel KV REST support with hashed IP keys and graceful `memory-fallback` header (`Q-012` unprovisioned; `scripts/check-prod-env.mjs --strict` checks production readiness).
- **Storage durability & crypto-shredding:**
  - `deleteProject()` in `src/services/project.ts` destroys the encryption key **first** and deletes rows across all **3** Dexie databases (`briefora-db`, `briefora-governed-db`, `briefora-scope-traces-db`).
- **Multilingual rule safety (Stage 1 WP-5 vs Stage 0):**
  - Language detection improved: Tanglish `19/30 → 24/30`, Hinglish `16/30 → 23/30`, EN/TA/HI `30/30`.
  - `unverifiedConfirmed`: **`0`** across all `150` gold-set samples (`verifier.property.test.ts`).

---

## 4. Usability and Real-World Fit (20 pts)

- **Local Preview Lighthouse (`#103`, `http://127.0.0.1:4173/`):**

| Profile     | Stage 0 Baseline (`stage0-baseline.md`)   | Stage 3 Final (`#103`)                                    | Metrics (`#103`)                                    |
| ----------- | ----------------------------------------- | --------------------------------------------------------- | --------------------------------------------------- |
| **Mobile**  | Perf `53`, A11y `97`, BP `100`, SEO `100` | Perf **`55`**, A11y **`97`**, BP **`100`**, SEO **`100`** | FCP `1.2 s`, LCP `5.7 s`, TBT `1,070 ms`, CLS `0`   |
| **Desktop** | Perf `92`, A11y `97`, BP `100`, SEO `100` | Perf **`93`**, A11y **`97`**, BP **`100`**, SEO **`100`** | FCP `0.3 s`, LCP `1.2 s`, TBT `170 ms`, CLS `0.016` |

- **Targets & honest gaps:**
  - `lighthouserc.json`: A11y `>= 95` (`97` PASS), BP `>= 95` (`100` PASS), Desktop Perf `>= 70` (`93` PASS); Mobile Perf (`55`) remains below `70`.
  - Initial bundle budget (BP §19 `< 250 KB` gz): **unmet** at **`638.69 KB` gz** (`+5.86 KB` gz vs Stage 1 `632.83 KB` gz; primary drivers are `@astryxdesign/core` + `motion-vendor` `100.91 KB` gz, plus static `src/core/index.ts` intake re-exports).
- **Multilingual UI & exports:**
  - WP-1: All `68` UI keys drafted in `ta.json` and `hi.json` (`0` `TODO(i18n)` markers); status `needs-native-review` in `src/i18n/review-status.json`.
  - WP-2: Lazy-loaded OFL-1.1 Noto Sans Tamil (`78.9 KB`) and Devanagari (`217.0 KB`) TTFs via `fontkit` (`subset: false`); zero `?` substitutions verified via `pdfjs-dist`.
- **Unverified real-world human/device items (kept honest):**
  - Physical Android Chrome / iOS Safari dictation (`tests/device/dictation-checklist.md`, `Q-010`): **`NOT VERIFIED`**.
  - First-time-user usability sessions (3–5 external participants, `tests/usability/usability-script.md`): **`NOT VERIFIED`**.
  - External Word/Acrobat opens (`M-1`, `M-2`), physical second-device `#share=` (`M-4`), mid-range phone timing (`M-5`), Jira CSV UI import (`M-7`): **`NOT VERIFIED`**.

---

## 5. Documentation and Roadmap (15 pts)

- **Clean-clone & contributor docs:**
  - `README.md`, `CHANGELOG.md`, `docs/decisions.md` (§1–§6), `docs/operations.md`, `docs/labelling-guide.md`, `docs/data-consent.md`, `docs/plans/stage2-plan.md`, `docs/architecture.md`, `docs/api-reference.md`, `docs/data-model.md`, `docs/testing-guide.md`, `docs/schemas/ticket-pack-v1.schema.json`.
  - Automated link & `ASK_USER.md` Q-ID checker: `node scripts/check-docs-links.mjs` — **PASS (`18 files, 13 Q-IDs`)**.
  - Plain black-and-white report exporter: `scripts/export-round3-pdf.mjs` (Prettier clean, smoke-tested on 2 markdown docs, zero dates/colors injected).
- **Explicit roadmap with dependencies:**
  1. **Remove static `src/core/intake/*` re-exports from `src/core/index.ts`** (or switch to direct subpath imports) to drop the `+5.86 KB` gz intake chunk back out of `dist/index.html`.
  2. **Provision Upstash Redis / Vercel KV (`Q-012`)** before multi-instance production scaling so `/api/ai` and `/api/confidence` leave `memory-fallback`.
  3. **Native speaker review (`WP-1`) & dual human gold labelling (`WP-6`, `docs/labelling-guide.md`, `scripts/gold-agreement.mjs`)** — prerequisite to calibrating confidence thresholds (`0.80` / `0.50`) and replacing synthetic single-annotator metrics.
  4. **Complete human/device verification items:** `M-1`–`M-7` (`tests/manual/verification-checklist.md`), physical dictation (`tests/device/dictation-checklist.md`, `Q-010`), and 3–5 unsteered usability sessions (`tests/usability/usability-script.md`).
  5. **Mobile performance & bundle reduction (`WP-4`):** defer motion/heavy UI dependencies only when compatible with `docs/ui-brief.md` to improve mobile Perf (`55`) and LCP (`5.7 s`).
  6. **Unified Dexie v2 migration (optional maintainability):** consolidate `briefora-governed-db` and `briefora-scope-traces-db` into `src/infra/store.ts` v2 if single-DB versioning is desired.
