# Architecture & Dependency Decisions (`docs/decisions.md`)

Maintained by Product Lead (PL) and Security & Privacy Engineer (SP) per `AGENTS.md` §2.1, §2.8, §4.2.

---

## 1. Blueprint & Figures Path Mapping (P0)

- `AGENTS.md` §0 and BP §22 reference `docs/blueprint.pdf` and `docs/figures/`.
- In this repository, the authoritative files are located at:
  - `Docs-references/Briefora_Project_Blueprint.pdf`
  - `Docs-references/blueprint-figures/fig1_architecture.png` … `fig10_module_map.png`
- Decision: Keep `Docs-references/` untouched. Raised `Q-008` in `ASK_USER.md` to confirm whether to mirror into `docs/`.

---

## 2. Hosting & Edge Proxy Baseline (P0)

- BP §21 and §25.2 allow Vercel (Edge/Serverless Functions) or Cloudflare Pages/Workers.
- Initial P0 configuration includes `vercel.json` with BP §18.1 Content Security Policy headers and `api/` structure matching BP §22. Raised `Q-007` in `ASK_USER.md` to confirm Vercel vs Cloudflare.

---

## 3. Dependency Review (P0 Setup)

Per `AGENTS.md` §2.8 (SP), every dependency is reviewed for licence, maintenance status, privacy (no telemetry/third-party data exfiltration), and bundle size impact (BP §19 budget: <250 KB gzipped initial bundle).

### Runtime Dependencies (P0)

| Package           | Purpose                                 | Licence | Notes / Size                                                      |
| ----------------- | --------------------------------------- | ------- | ----------------------------------------------------------------- |
| `react` (v19)     | UI rendering                            | MIT     | Standard React 19 runtime per BP §21                              |
| `react-dom` (v19) | Browser DOM renderer                    | MIT     | Standard React 19 DOM renderer per BP §21                         |
| `zod`             | Schema validation (client & edge proxy) | MIT     | Single source of truth in `src/shared/schemas.ts`; tree-shakeable |

### Build & Quality DevDependencies (P0)

| Package                                                                                                 | Purpose                                                  | Licence    | Notes                                                                 |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ---------- | --------------------------------------------------------------------- |
| `typescript`                                                                                            | Strict type checking                                     | Apache-2.0 | `strict: true` per BP §21, AGENTS.md §4.3                             |
| `@types/node`                                                                                           | Node types for Vite/Vitest/Playwright configs and `api/` | MIT        | Dev-only; isolated via `tsconfig.node.json`                           |
| `vite`                                                                                                  | Bundler & dev server                                     | MIT        | Fast static PWA build per BP §21                                      |
| `@vitejs/plugin-react`                                                                                  | React Fast Refresh & JSX transform                       | MIT        | Official Vite plugin                                                  |
| `vite-plugin-pwa`                                                                                       | Service worker & PWA manifest generation                 | MIT        | Offline support per BP §19, §21                                       |
| `tailwindcss` (v4) & `@tailwindcss/vite`                                                                | CSS utility framework                                    | MIT        | Zero unapproved visual tokens added before `docs/ui-brief.md`         |
| `vitest` & `@vitest/coverage-v8`                                                                        | Unit & property test runner                              | MIT        | BP §21, §24                                                           |
| `fast-check`                                                                                            | Property-based testing                                   | MIT        | Enforces Quote-or-Drop, project isolation, no-body-logging invariants |
| `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh` | Linting                                                  | MIT / BSD  | Enforces code quality & hook rules in CI                              |
| `prettier`                                                                                              | Formatting                                               | MIT        | Enforces consistent formatting in CI                                  |
| `@playwright/test`                                                                                      | End-to-end testing                                       | Apache-2.0 | Configured for desktop & mobile flows (BP §24)                        |

Note: Heavy parsers and exporters (`pdfjs-dist`, `mammoth`, `docx`, `jspdf`/`pdf-lib`, `@tiptap/react`, `i18next`, `react-router`, `zustand`) will be added and reviewed here as their respective phases (P1–P12) begin, and file parsers/exporters will be lazy-loaded per BP §19.

### Runtime & Test Dependencies Added (P4 / P7 / P9)

| Package                  | Version  | Purpose                                                                                         | Licence    | Security / Privacy / Size Review                                                                                                           |
| ------------------------ | -------- | ----------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `dexie`                  | `^4.4.7` | IndexedDB wrapper for per-project encrypted tables & separate `keyring` store (BP §15.1, Fig 8) | Apache-2.0 | Actively maintained; zero network telemetry; stores Web Crypto `CryptoKey` objects and `{ iv, ciphertext }` rows locally (~25 KB gzipped). |
| `lz-string`              | `^1.5.0` | Client answer link `#` fragment & WhatsApp-safe reply code compression (BP §13.2, Fig 7)        | MIT        | Zero dependencies, zero network calls, pure string compression (~1.5 KB gzipped).                                                          |
| `fake-indexeddb` _(dev)_ | `^6.2.9` | Pure JS in-memory IndexedDB shim for Vitest unit & property tests                               | Apache-2.0 | Dev-only test dependency; never bundled in `dist/`.                                                                                        |

### Design System Dependencies Added (`Q-001` Step 1 — Astryx Design)

| Package                       | Purpose                                                     | Licence | Notes                                                          |
| ----------------------------- | ----------------------------------------------------------- | ------- | -------------------------------------------------------------- |
| `@astryxdesign/core`          | Accessible React UI component library & `<Theme>` provider  | MIT     | Zero network telemetry; paired with `reset.css` & `astryx.css` |
| `@stylexjs/stylex`            | StyleX styling runtime peer dependency                      | MIT     | Required peer dependency for `@astryxdesign/core`              |
| `@astryxdesign/theme-neutral` | Neutral theme chosen in `Q-001` Step 1 (default)            | MIT     | Restrained base extended with soft calm tints                  |
| `@astryxdesign/theme-butter`  | Optional Butter warm theme (`0.7.30`, manual user toggle)   | MIT     | Added via `astryx theme add butter`; default remains `neutral` |
| `@astryxdesign/cli` _(dev)_   | CLI for `astryx init`, `theme add`, `doctor`, and templates | MIT     | Dev-only CLI tool                                              |

### Animation & Motion Dependencies Added (B&W Landing Page & UI Motion)

| Package         | Version   | Purpose                                                                                       | Licence                                                            | Security / Privacy / Size Review                                                                                                                                              |
| --------------- | --------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gsap`          | `^3.15.1` | Scroll choreography & timeline animations (guarded by `gsap.matchMedia()` for reduced motion) | Standard 'no charge' license (`https://gsap.com/standard-license`) | Zero network calls (`fetch`/`XMLHttpRequest`/`sendBeacon` absent in `dist/gsap.min.js`), zero telemetry, actively maintained; `gsap.min.js` is 73.4 KB raw / 28.6 KB gzipped. |
| `framer-motion` | `^15.0.3` | React mount/exit/layout motion (wrapped in `<MotionConfig reducedMotion="user">`)             | MIT                                                                | Zero telemetry, zero third-party data exfiltration, actively maintained, tree-shakeable ESM (`dist/es/index.mjs`). Verify combined initial route budget (<250 KB gz) via CI.  |
| `border-beam`   | `^1.4.1`  | Animated border glow around the Chat composer (`BorderBeam`)                                  | MIT                                                                | Zero runtime dependencies, zero network calls; React 18+ peer only.                                                                                                           |
| `voice-glow`    | `^0.5.0`  | Sound-reactive glow (`VoiceBeam`) driven by Astryx `useChatDictation().volume`                | MIT                                                                | Zero runtime dependencies, zero network calls; React 18+ peer only.                                                                                                           |

### Lazy-Loaded Document Parser & Exporter Dependencies (P3 / P7 / P8)

| Package                 | Version    | Purpose                                                                                     | Licence      | Security / Privacy / Size Review                                                                                |
| ----------------------- | ---------- | ------------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------- |
| `pdfjs-dist`            | `^6.5.438` | On-device PDF text extraction (`src/infra/document-adapters.ts`, bundled self worker)       | Apache-2.0   | Lazy-loaded only on `.pdf` upload; worker bundled locally (`worker-src 'self'`), zero CDN/network calls.        |
| `mammoth`               | `^1.13.1`  | On-device `.docx` raw text extraction (`src/infra/document-adapters.ts`)                    | BSD-2-Clause | Lazy-loaded only on `.docx` upload; runs locally in browser with zero telemetry.                                |
| `pdf-lib`               | `^1.17.1`  | On-device Brief, Evidence Pack & Change Order PDF export (`src/infra/document-adapters.ts`) | MIT          | Lazy-loaded only on PDF export; pure JS, zero DOM/network dependency (WinAnsi-safe sanitization for Helvetica). |
| `docx`                  | `^9.19.0`  | On-device Brief `.docx` export with full UTF-8 Unicode (EN/TA/HI/Tanglish/Hinglish)         | MIT          | Lazy-loaded only on DOCX export; runs locally in browser with zero telemetry.                                   |
| `qrcode`                | `^1.5.4`   | On-device offline audit-chain & `#q=` client-link QR code PNGs (`document-adapters.ts`)     | MIT          | Lazy-loaded only on PDF/DOCX export with QR enabled; pure JS (`toDataURL`), zero network calls/telemetry.       |
| `@types/qrcode` _(dev)_ | `^1.5.6`   | TypeScript declarations for `qrcode`                                                        | MIT          | Dev-only types; never bundled in `dist/`.                                                                       |

### Astryx CSS Cascade Layer Fix & Black & White Theme (2026-12-21)

- **Root cause of transparent primary buttons & blue/invisible checkboxes:** `src/ui/main.tsx` imported `@astryxdesign/core/reset.css` and `@astryxdesign/core/astryx.css` before `./index.css`. Because CSS Cascade Layer ordering locks on first declaration, `reset.css`'s `@layer reset, astryx-base, astryx-theme;` pushed `index.css`'s Tailwind `theme` and `base` (`tailwindcss/preflight.css`) layers _above_ `@layer astryx-base` and `@layer astryx-theme`. Preflight's `button { background-color: transparent; border-radius: 0; color: inherit; }` wiped `<Button variant="primary">`, and `input { opacity: 1; }` forced the browser's native blue checkbox over Astryx's hidden `<input>` (`opacity: 0`) inside `<CheckboxInput>`/`<Switch>`.
- **Fix:** `src/ui/index.css` loads `tailwindcss/theme.css` and `tailwindcss/preflight.css` inside `@layer reset` so Tailwind base/theme rules can never outrank Astryx components regardless of import order, and maps `html[data-theme]` and `html[data-color-scheme]` cleanly to `color-scheme`. Follow-up recommendation for `src/ui/main.tsx`: move `import './index.css';` to line 1 to match Astryx's official Tailwind setup recipe.
- **Theme & toggle:** `src/ui/theme/brieforaTheme.ts` extends `themes[defaultThemeSlug]` into a high-contrast pure Black & White theme (Light: `#FFFFFF` bg / `#0A0A0A` ink / solid `#0A0A0A` primary CTA; Dark: `#0A0A0A` bg / `#FAFAFA` ink / solid `#FAFAFA` primary CTA; monochrome info & focus tokens; restrained WCAG 2.2 AA/AAA status tints). `src/ui/components/ThemeToggle.tsx` persists only `'light' | 'dark' | 'system'` in `localStorage` (no project facts per BP §6 principle 5).

### Build Compatibility Override (Windows Application Control)

| Override                            | Version  | Purpose                                                                                                                 | Licence | Notes                                                                        |
| ----------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------- |
| `rollup` -> `npm:@rollup/wasm-node` | `4.71.1` | Official Rollup WebAssembly build used in place of unsigned native `.node` addon blocked by Windows Application Control | MIT     | Dev/build-only dependency; matches transitive `rollup@4.71.1` (Vite/Vitest). |

### Core-to-Services & UI Shell Integration (Integrated)

- `src/services/analysis.ts` (`createDefaultAnalysisCorePort`) and `src/services/change.ts` (`createDefaultScopeCorePort`, `computeChangeOrderAmount`, `revisionPolicy`) wire `src/core/` exports directly (`maskPersonalData`, `segment`, `extractPoints`, `labelPoints`, `verifyQuotes`, `composeBrief`, `buildChecklist`, `rankQuestions`, `quoteReadiness`, `checkScopeChange`, `computeChangeOrderAmount`, `revisionPolicy`) while retaining `AnalysisCorePort` and `ScopeCorePort` overrides for isolated unit tests.
- All outbound text sent to `/api/ai` and `/api/confidence` (`maskedText`, `point`, `maskedQuote`, `snapshot`, and `projectMemory` items) is masked on-device via `maskPersonalData` before leaving the browser (BP §18, Fig 1).
- `src/ui/App.tsx` wires all 8 neutral semantic HTML screens (`ProjectsScreen`, `RequestScreen`, `ReviewScreen`, `BriefScreen`, `ChangesScreen`, `ClientLinkScreen`, `ShareImportScreen`, `SettingsScreen`) via `useBrieforaAppState` (`src/ui/state/app-state.tsx`) and `src/services/runtime.ts`, supporting `#q=` and `#share=` hash routing without importing `@/infra/*` or `@/core/*` (Fig 10). Styled UI tokens, typography, colours, layout, icons, copy, and motion remain deferred under `TODO(ui-brief)` pending `Q-001` (`docs/ui-brief.md`).

---

## 4. Feature Implementation Status (BP §7)

| ID      | Area / Function                                           | Status       | Notes                                                                                                                                                                                                                                                                           |
| ------- | --------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F01–F02 | Project lifecycle & crypto-shredding delete               | Built        | `src/infra/crypto.ts`, `src/infra/store.ts`, `src/services/project.ts`, and `ProjectsScreen.tsx` wired in `src/ui/App.tsx` (neutral HTML pending `Q-001`).                                                                                                                      |
| F03     | Input parsing (paste, WhatsApp `.txt`, PDF, DOCX)         | Built        | Pasted text, WhatsApp `.txt`, and lazy-loaded PDF (`pdfjs-dist`) + DOCX (`mammoth`) extractors registered via `registerDefaultDocumentAdapters()`.                                                                                                                              |
| F04–F09 | PII mask, segment, extract, label, Quote-or-Drop verify   | Built        | `src/core/*`, `src/services/analysis.ts`, `RequestScreen.tsx`, and `ReviewScreen.tsx` wired in `src/ui/App.tsx`.                                                                                                                                                                |
| F10     | Confidence scoring & gating                               | Built        | Threshold gating (`>=0.80`, `0.50–0.79`, `<0.50`), graceful `unscored` fallback, and **Laya Studio** (`POST https://api.laya.studio/v1/systemone`, `LAYA_API_KEY`, decisive fields first + 1,600-char context cap) with optional `JEV_*` rollback wired in `api/confidence.ts`. |
| F11–F12 | Brief composer, deliverables checklist & ranked questions | Built        | `src/core/brief.ts`, `src/core/questions.ts`, `src/services/analysis.ts`, and `BriefScreen.tsx` wired in `src/ui/App.tsx`.                                                                                                                                                      |
| F13–F14 | Brief copy & export (plain text, Markdown, DOCX, PDF)     | Built        | Clipboard copy, Markdown/plain-text, and lazy-loaded DOCX (`docx`) + PDF (`pdf-lib`) exporters registered via `registerDefaultDocumentAdapters()`.                                                                                                                              |
| F15–F18 | Audit log, unplanned work, scope check, change orders     | Built        | `src/core/scope.ts`, `src/services/change.ts`, `api/ai.ts` (`gemini-3-flash-preview` -> `openai/gpt-oss-120b` -> rule-only, Vite dev proxy wired), and `ChangesScreen.tsx`.                                                                                                     |
| F19–F20 | Client answer link & reply code (`#q=` fragment)          | Built        | `src/infra/client-link.ts`, `src/services/share.ts`, `BriefScreen.tsx`, and Grill-Me wizard `ClientLinkScreen.tsx` wired with zero server calls and no login required.                                                                                                          |
| F21     | Evidence pack export                                      | Built        | Audit/totals pack, Markdown export, and lazy-loaded PDF (`pdf-lib`) adapter registered via `registerDefaultDocumentAdapters()`.                                                                                                                                                 |
| F22–F26 | Style profile, project memory, readiness, policy, share   | Built        | `src/services/style.ts`, `src/services/project.ts`, `src/core/questions.ts`, `src/core/scope.ts`, `src/services/share.ts`, `SettingsScreen.tsx`, and `ShareImportScreen.tsx` wired in `src/ui/App.tsx`.                                                                         |
| F27     | Multilingual UI & PWA polish (EN/TA/HI/Tanglish/Hinglish) | Partly built | Core NLP & lexicons (`src/core/lexicon/*`) support all 5 languages; `src/i18n/{en,ta,hi}.json` retain `TODO(i18n)` fallbacks for unverified Tamil/Hindi strings, and styled UI awaits `Q-001` (`docs/ui-brief.md`).                                                             |

---

## 5. Round 3 Decisions (Stage 1)

### 5.1 Round 3 Scope Replacement (WP-12)

- Earlier internal report drafts (`reports/Briefora_Round2_Final_Report.md`, `19631fe`) listed Scope Guardian autonomous agent and cloud sync (`F27`) as Round 3 work.
- The **submitted Round 2 Report PDF (23 December 2026, Section 14)** officially replaced those with three canonical, testable commitments for Round 3:
  1. **Governed change orders with approval limits and a tamper-evident audit log.**
  2. **Scope agent runs with a tool allowlist, step budget, policy decision and trace.**
  3. **Multi-channel intake from Slack and email exports, with a ticket export pack.**
- Decision: Round 3 follows the submitted Round 2 Report PDF commitments exactly. Cloud sync (`F27`) and accounts remain excluded (not started, no login).

### 5.2 Canonical Documentation Paths (WP-12)

- `Docs-references/` holds immutable Round 1/2 source originals (`Briefora_Project_Blueprint.pdf` and `blueprint-figures/`).
- `docs/` holds active Round 3 specifications, decisions, operations, labelling/consent guides, and as-built diagrams (`docs/figures/as-built/`).
- `scripts/check-docs-links.mjs` verifies relative links and `ASK_USER.md` `Q-NNN` references across active docs.

### 5.3 Unicode PDF Export Fonts (WP-2)

- Added `fontkit` (`3.1.1`, MIT), `@expo-google-fonts/noto-sans-tamil` (`0.4.3`, MIT + OFL-1.1, `78.9 KB` TTF), and `@expo-google-fonts/noto-sans-devanagari` (`0.4.2`, MIT + OFL-1.1, `217.0 KB` TTF).
- Why `fontkit` instead of `@pdf-lib/fontkit`: `@pdf-lib/fontkit@1.1.1` threw `ReferenceError: regeneratorRuntime is not defined` inside Indic syllable shaping. `fontkit@3.1.1` runs natively in modern JS with zero runtime shims.
- Why `subset: false`: `fontkit@3.x` removed `subset.encodeStream()` required by `pdf-lib`'s subset embedder. Embedding the compact full Regular TTF (`78.9 KB` / `217.0 KB`) avoids missing-glyph corruption while remaining **100% lazy-loaded** (0 bytes added to initial bundle; fetched via same-origin `?url` only when exporting Tamil/Devanagari PDFs).

### 5.4 Test Updates (Round 3 Rule 7)

- `tests/unit/ui-client-share-i18n.test.ts`: Updated assertions from expecting `TODO(i18n):` prefixes to asserting zero `TODO(i18n)` markers, exact key and `{{placeholder}}` parity across EN/TA/HI, and `needs-native-review` status in `src/i18n/review-status.json` (WP-1).
- `tests/unit/document-adapters.test.ts`: Upgraded non-Latin PDF test to embed real OFL-1.1 Noto TTFs and assert zero `?` substitutions via `pdfjs-dist` text extraction (WP-2).
- `tests/unit/api-confidence.test.ts`: Updated expected `timeoutMs` from `20_000` to `4_500` to match the WP-7 bounded confidence timeout, and updated mock-clock `duration_ms` from `24` to `36` due to the circuit-breaker timestamp read.

### 5.5 AI Timeout, Confidence Resilience, and Model Validation (WP-7, WP-8, WP-9)

- `/api/ai`: Keeps `20,000 ms` single attempt per provider (Gemini → Groq → rule-only) to cover observed Gemini cold-start round-trips (`7.4 s` server / `18.4 s` client). Added explicit model allowlist validation (`validateModelConfig()`, override via `ALLOW_CUSTOM_MODEL_IDS=1`) and `GET /api/health` (no user text, no secret values).
- `/api/confidence`: Reduced per-attempt timeout to `4,500 ms` with `maxAttempts: 2` (`200 ms` exponential backoff on transient `429`/`502`/`503`/`504`/network errors) so worst-case latency stays under `~10 s`, plus a per-instance circuit breaker (`3` consecutive failures → `30 s` open cooldown, returning `503` + `X-Briefora-Circuit: open`). Thresholds (`0.80` / `0.50`) remain flagged `X-Briefora-Thresholds: uncalibrated` until WP-6 dual human-labelled data exists.
- Rate limiter: Kept graceful fallback to in-memory limiting while Upstash Redis / Vercel KV is unprovisioned (`Q-012`), visibly labelled via `X-Briefora-Rate-Limit-Store: shared | memory-fallback`. `scripts/check-prod-env.mjs --strict` fails deploy checks if production lacks Redis/KV credentials.

### 5.6 Tanglish & Hinglish Function-Word Detection (WP-5)

- Split `tests/gold/gold-set.json` deterministically (`0..14` tuning, `15..29` held-out per language).
- Tuned only on tuning-set misses by adding high-precision romanised Tamil/Hindi **grammar function words** (`TANGLISH_MARKERS`, `HINGLISH_MARKERS`) in `src/core/segment.ts` — separate from vague-word labelling lexicons so Quote-or-Drop and claim rules remain unaffected. Held-out samples were never added to lexicons.

### 5.7 Initial Bundle & Performance Target Decision (WP-4)

- Measured initial bundle remains **`631.95 KB` gz** (down from `825.18 KB` gz in Round 2; `+381.95 KB` gz above BP §19's `< 250 KB` gz target). Main contributors are `@astryxdesign/core` JS/CSS (`~487 KB` gz combined) and `motion-vendor` (`100.91 KB` gz).
- Target `< 250 KB` gz is **not claimed as met** — replacing `@astryxdesign/core` would violate the approved UI brief (`docs/ui-brief.md`) and introduce major visual/accessibility regressions. Added `lighthouserc.json` + `.github/workflows/ci.yml` Lighthouse CI job enforcing Accessibility `>= 95` and Best Practices `>= 95`.

---

## 6. Round 3 Decisions (Stage 2)

Stage 2 implemented the three Round 3 commitments from §5.1 in isolated pure core and service modules with zero new runtime dependencies and no changes to existing login, network, or privacy boundaries. Board references: `#62` (plan/schema/fixtures), `#63` (`I-2`), `#64` (`I-1`), `#65` (`I-3`).

### 6.1 Planning, Schema & Synthetic Fixtures (`#62`)

- Authored [docs/plans/stage2-plan.md](plans/stage2-plan.md) covering architecture, Dexie v2 encrypted storage additions, F28–F35 contracts, Fig 10 layer compliance, sequencing, risks, and A1–A6 / B1–B6 / C1–C5 test mapping.
- Authored [docs/schemas/ticket-pack-v1.schema.json](schemas/ticket-pack-v1.schema.json) (JSON Schema draft `2020-12`, `additionalProperties: false`, `packVersion: "1"`).
- Authored `tests/policy/cases.json` (30 deterministic policy decision-table cases: Rule 1 = 8, Rule 2 = 8, Rule 3 = 8, Rule 4 = 6).
- Authored 100% synthetic intake fixtures under `tests/fixtures/intake/` (`slack-sample-1..3.json`, `email-sample-1..3.eml`, `email-archive-5.mbox`, `email-archive-corrupt.mbox`, `unknown-format.xyz`, and `README.md`) with zero real client data.

### 6.2 I-1: Governed Change Orders & Tamper-Evident Audit Chain (`#64`, F28–F30)

- `src/core/audit-chain.ts`: Pure TS + Web Crypto SHA-256 chain over canonical sorted-key JSON with genesis hash `"0".repeat(64)`. Includes `verifyAuditChain`, `verifyApprovedTextHash`, `exportAuditChainBundle`, and offline `verifyExportedAuditChainOffline` (zero network calls).
- `src/core/change-order-fsm.ts`: 7-state FSM (`draft`, `pending_approval`, `approved`, `sent_to_client`, `accepted`, `rejected`, `withdrawn`) enforcing exact allowed transitions, no submitter self-approval, 2 distinct non-submitter approvers when `amount > approvalLimit`, frozen `approvedTextHash` at approval, and non-mutating refusals appended to the audit chain. Exposes `SINGLE_DEVICE_LIMITATION_NOTE` (`"Single-device approvers are named locally and are not identity-verified."`) rather than adding login/IAM.
- `src/services/governed-changes.ts`: Separate `BrieforaGovernedDexieDB` keyring + ciphertext tables (non-extractable AES-256-GCM per-project keys, fresh 96-bit IVs via `src/infra/crypto.ts`, zero plain-text content stored in IndexedDB rows, crypto-shredding delete) plus an in-memory repository helper. Verified by `tests/unit/i1-governed-changes.test.ts` (A1–A6, 10/10 passing).

### 6.3 I-2: Scope Agent Runs & Policy Gate (`#63`, F31–F32)

- `src/core/scope-policy.ts`: Pure deterministic 4-rule priority table (`stop` -> `escalate_manager` -> `approval_queue` -> `auto_draft`) and `formatConfidenceWithThreshold` carrying the explicit note `"uncalibrated until WP-6 dual human labelling"`.
- `src/core/scope-agent.ts`: Fixed 5-step pipeline (`intake -> extraction -> verifier -> risk -> pricing`), explicit per-step tool allowlist with zero outbound/client-send tools, hard 6-call tool budget (7th call refused with `stopReason: "budget_exhausted"`), deterministic pricing via `computeChangeOrderAmount`, sync SHA-256 hex `inputHash` (or injectable hash), full trace records, and deterministic `replayScopeRun`.
- `src/services/scope-agent.ts`: Thin service wrapper invoking F31/F32 with injectable AES-256-GCM `EncryptedScopeTraceStorePort`. Verified by `tests/unit/i2-scope-agent.test.ts` (B1–B6 incl. 30/30 `tests/policy/cases.json`, 13/13 passing).

### 6.4 I-3: Multi-Channel Intake & Ticket Export Pack (`#65`, F33–F35)

- `src/core/intake/types.ts`: Shared `NormalizedIntakeMessage`, `IntakeParseResult` (`messages: []` on failure), `maskIntakeMessage`/`maskIntakeMessages` delegating to F04 `maskPersonalData`, and pure-TS UTF-8/binary detection (no DOM/network/storage/`Buffer` deps).
- `src/core/intake/slack.ts` (F33): Zod-validated Slack JSON export parser ignoring `reactions`, `files`, and `edited`, refusing malformed JSON/invalid shapes with zero partial messages.
- `src/core/intake/email.ts` (F34): `parseEml` (RFC 2047 headers, `quoted-printable`, `base64`, recursive multipart selecting `text/plain`, HTML layout ignored, attachment filenames only, `>` quote stripping), strict `parseMbox` (`From ` separator validation, zero partial messages on corruption), and `parseIntakeInput` (refuses unknown/binary formats cleanly).
- `src/core/ticket-export.ts` (F35): `TicketPackV1Schema` aligned with `docs/schemas/ticket-pack-v1.schema.json`, PII-masked `buildTicketExportPack`, and RFC-4180 `formatTicketPackJiraCsv` with formula-injection neutralization. Verified by `tests/unit/i3-intake-export.test.ts` (C1–C5 incl. `fast-check`, 13/13 passing). Live Jira UI CSV import remains **`NOT VERIFIED`** (`tests/manual/verification-checklist.md` M-7).

## 7. Non-Chat UI/UX Redesign Dependency

### `lucide-react`

- **Reason:** Consistent, crisp, tree-shakeable SVG icons across all 9 redesigned non-chat pages (`docs/ui-redesign-brief.md`) alongside `@astryxdesign/core` components.
- **License:** ISC (permissive, compatible).
- **Maintenance:** Widely maintained active release.
- **Privacy:** Pure static icon components; zero network calls, zero access to user text.
