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

| Package      | Version    | Purpose                                                                               | Licence      | Security / Privacy / Size Review                                                                                |
| ------------ | ---------- | ------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------- |
| `pdfjs-dist` | `^6.5.438` | On-device PDF text extraction (`src/infra/document-adapters.ts`, bundled self worker) | Apache-2.0   | Lazy-loaded only on `.pdf` upload; worker bundled locally (`worker-src 'self'`), zero CDN/network calls.        |
| `mammoth`    | `^1.13.1`  | On-device `.docx` raw text extraction (`src/infra/document-adapters.ts`)              | BSD-2-Clause | Lazy-loaded only on `.docx` upload; runs locally in browser with zero telemetry.                                |
| `pdf-lib`    | `^1.17.1`  | On-device Brief & Evidence Pack PDF export (`src/infra/document-adapters.ts`)         | MIT          | Lazy-loaded only on PDF export; pure JS, zero DOM/network dependency (WinAnsi-safe sanitization for Helvetica). |
| `docx`       | `^9.19.0`  | On-device Brief `.docx` export with full UTF-8 Unicode (EN/TA/HI/Tanglish/Hinglish)   | MIT          | Lazy-loaded only on DOCX export; runs locally in browser with zero telemetry.                                   |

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
