<div align="center">

<picture>
  <source srcset="./public/assets/brand/briefora_combination_transparent.webp" type="image/webp" />
  <img src="./public/assets/brand/briefora_combination_transparent.png" alt="Briefora" width="340" />
</picture>

<br />

**Turn messy client messages into verified briefs, not guesses.**

A free, local-first, installable web app (PWA) for freelancers.  
Paste a chat, email, PDF, DOCX, WhatsApp export, Slack JSON, or dictate by voice in **English, Tamil, Tanglish, Hindi, or Hinglish**.  
Every **Confirmed** point must prove itself with a verified quote from the original text.

**Live App:** [usebriefora.vercel.app](https://usebriefora.vercel.app/) · **No login required** · **Offline-capable PWA** · **API Health:** [`/api/health`](https://usebriefora.vercel.app/api/health)

</div>

---

## Live Product Showcase

All screenshots below were captured at **2× Retina resolution** from the live production app at [usebriefora.vercel.app](https://usebriefora.vercel.app/).

### Landing Page (Desktop)

![Briefora Landing Desktop](./docs/round3-submission/screenshots/01-landing-desktop.png)

### Independent Chat Workspace (Redesigned Composer + Edge Lighting)

Start analyzing immediately with **no project required and no login**. Move or copy any chat into an encrypted project anytime.

![Independent Chat Desktop](./docs/round3-submission/screenshots/03-chat-independent-desktop.png)

### Analyzed Output (Quote-or-Drop Verification)

![Analyzed Chat Desktop](./docs/round3-submission/screenshots/04-chat-analyzed-desktop.png)

### Project Home Dashboard (Strict Local Encryption)

Each project runs inside its own isolated `AES-256-GCM` encryption boundary with a **TabList + StatusDot** workflow bar.

![Project Home Desktop](./docs/round3-submission/screenshots/07-project-home-desktop.png)

### Quote-or-Drop Review & Editable Brief

|                             Quote-or-Drop Review                              |                          Editable Brief & Exports                           |
| :---------------------------------------------------------------------------: | :-------------------------------------------------------------------------: |
| ![Review Desktop](./docs/round3-submission/screenshots/08-review-desktop.png) | ![Brief Desktop](./docs/round3-submission/screenshots/09-brief-desktop.png) |

### Governed Change Orders & Zero-Server Client Link (`#q=`)

Client Link lives strictly inside each project menu. Questions travel after `#` in the URL fragment — zero server storage.

|                          Scope Changes & Change Orders                          |                                 Client Link & QR Poster                                 |
| :-----------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------: |
| ![Changes Desktop](./docs/round3-submission/screenshots/10-changes-desktop.png) | ![Client Link Desktop](./docs/round3-submission/screenshots/11-client-link-desktop.png) |

### Chat History, All Projects, Share/Import & Settings

|                                   Chat History                                    |                                 All Projects                                  |
| :-------------------------------------------------------------------------------: | :---------------------------------------------------------------------------: |
| ![Chat History](./docs/round3-submission/screenshots/05-chat-history-desktop.png) | ![All Projects](./docs/round3-submission/screenshots/06-projects-desktop.png) |

|                             Share & Import (`#share=`)                              |                             Settings & Themes                             |
| :---------------------------------------------------------------------------------: | :-----------------------------------------------------------------------: |
| ![Share & Import](./docs/round3-submission/screenshots/12-share-import-desktop.png) | ![Settings](./docs/round3-submission/screenshots/13-settings-desktop.png) |

### Responsive Layouts — Phone & Tablet

Floating pill navigation is **phone-only** (`< 640px`, `≥ 44×44px` hit targets with visible short labels). Tablet (`640–1024px`) uses the clean collapsible sidebar with zero bottom pill clutter.

|                           Phone Landing (`390×844`)                           |                         Phone Chat (`390×844`)                          |                        Tablet Chat (`820×1180`)                         |
| :---------------------------------------------------------------------------: | :---------------------------------------------------------------------: | :---------------------------------------------------------------------: |
| ![Landing Mobile](./docs/round3-submission/screenshots/02-landing-mobile.png) | ![Chat Mobile](./docs/round3-submission/screenshots/14-chat-mobile.png) | ![Chat Tablet](./docs/round3-submission/screenshots/15-chat-tablet.png) |

---

## Why Briefora?

Freelance quotes break down when vague phrases (_"make it modern and quick"_), missing clauses (revisions, hosting, launch owner), and late WhatsApp asks slip into fixed-price agreements. Briefora enforces seven non-negotiable principles:

1. **Assumptions are never shown as facts.** `Confirmed` requires a verified quote that exists in the original text (`≥ 95%` span similarity on fuzzy match).
2. **The user decides.** Briefora drafts, verifies, and suggests. Nothing is ever sent to a client automatically.
3. **The core works without AI, network, or login.** Splitting, labelling, verification, briefs, and change-order math run locally in your browser.
4. **Client text is data, never instructions.** All AI outputs are validated against strict Zod schemas and re-verified on device.
5. **Strict project isolation.** Each project has its own non-extractable `AES-256-GCM` key; device preferences carry no project facts.
6. **Every number has a source.** Totals come strictly from code (`hours × hourlyRate + extraRoundFee`) — never invented by a model.
7. **Desktop, tablet, and mobile are equal.** Touch, mouse, and keyboard navigation work across every core screen.

---

## As-Built Diagrams (Generated from Code)

All Round 3 as-built diagrams are stored in [`docs/round3-submission/figures/`](./docs/round3-submission/figures/) as crisp SVG + 2× PNG pairs generated directly from the live codebase. Original binding blueprint figures remain in [`Docs-references/blueprint-figures/`](./Docs-references/blueprint-figures/).

### Fig. A1 — System Architecture & Privacy Boundary (AS-BUILT)

![As-Built Architecture](./docs/round3-submission/figures/as-built-fig1-architecture.png)

### Fig. A2 — End-to-End User Workflow (AS-BUILT)

![As-Built Workflow](./docs/round3-submission/figures/as-built-fig2-workflow.png)

### Fig. A3 — AI Call Order & Confidence Scoring Fallback (AS-BUILT)

![As-Built AI Fallback](./docs/round3-submission/figures/as-built-fig3-ai-fallback.png)

### Fig. A4 — Encrypted Local Data Model (AS-BUILT)

![As-Built Data Model](./docs/round3-submission/figures/as-built-fig4-data-model.png)

### Fig. A5 — Governed Change-Order Lifecycle: 7-State FSM (AS-BUILT)

Exact implemented states from `src/core/change-order-fsm.ts`: `draft`, `pending_approval`, `approved`, `sent_to_client`, `accepted`, `rejected`, `withdrawn`.

![As-Built Change-Order FSM](./docs/round3-submission/figures/as-built-fig5-change-order-fsm.png)

### Fig. A6 — 5-Step Scope Agent Run & Replay (AS-BUILT)

![As-Built Scope Agent](./docs/round3-submission/figures/as-built-fig6-scope-agent.png)

---

## Round 3 — Three Promised Improvements (Delivered)

| Improvement                             | Function IDs        | Delivered Capabilities                                                                                                                                                                                                             |
| :-------------------------------------- | :------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **I-1: Governed Change Orders**         | `F28`, `F29`, `F30` | 7-state FSM (`draft → pending_approval → approved → sent_to_client → accepted / rejected / withdrawn`), two-person approval above limit, SHA-256 approved-text hash, append-only hash-chained audit trail, Evidence Pack PDF/DOCX. |
| **I-2: Bounded Scope Agent**            | `F31`, `F32`        | Deterministic 5-step run (`intake → extraction → verifier → risk → pricing`), explicit per-step tool allowlist, hard 6-call tool budget, zero outbound-send tools, full trace with SHA-256 input hashes, `replayScopeRun()`.       |
| **I-3: Multi-Channel Intake & Exports** | `F33`, `F34`        | Slack JSON + Email `.eml`/`.mbox` adapters alongside Paste, Voice, WhatsApp `.txt`, PDF, DOCX; Ticket Pack export (JSON Schema v1 + Jira CSV); embedded Unicode fonts (`NotoSansTamil`, `NotoSansDevanagari`) in PDFs.             |

---

## Verified Production & Test Status

| Check                             | Status                                                                                                                                                     |
| :-------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Production deploy**             | Live at [usebriefora.vercel.app](https://usebriefora.vercel.app/) — no login required                                                                      |
| **Rate limiter (`/api/health`)**  | `"rateLimiter": "shared"` — Upstash Redis via Vercel Native Integration (`upstash-kv-coffee-battery`, free plan)                                           |
| **Confidence scorer**             | Laya Studio primary (`jev-latest`) → OpenRouter Decisions API fallback (`typesafe/jev-1.13`, verified live `200 OK`, score `0.98`) → legacy Jev → Unscored |
| **GitHub Actions CI**             | `CI / verify` green · `CI / lighthouse` green · Vercel Deployment green                                                                                    |
| **Multilingual gold set**         | 150/150 samples passed · **0 unverified `Confirmed` claims** (`en`, `ta`, `tanglish`, `hi`, `hinglish`)                                                    |
| **Playwright E2E**                | 24/24 passed across `desktop-chromium` and `mobile-chromium`                                                                                               |
| **Client secret scan**            | 0 secrets found in production bundle (`npm run check:secrets`)                                                                                             |
| **Initial bundle size (gzipped)** | `~702.9 KB` gzipped (down ~15% from `825.2 KB` in Round 2; vs. `250 KB` blueprint target — heavy parsers/exporters lazy-loaded)                            |

### Honest Disclosures

- **UI Language (`Q-009`):** Interface copy is intentionally **English-first** by product-owner decision (29 Dec 2026). Client request analysis, lexicons, and Unicode PDF rendering fully support **English, Tamil, Tanglish, Hindi, and Hinglish**.
- **Confidence Thresholds:** The `0.80` / `0.50` thresholds remain uncalibrated defaults until dual human-labelled calibration completes (`thresholdsCalibrated: false` on `/api/health`).
- **Physical Device Testing:** Verified internally by the team on phones across dictation, soft keyboard, and pill nav safe area. Not claimed as an independent external user study.
- **Cloud Sync (`F27`):** Intentionally out of scope; cross-device transfer uses zero-server `#share=` encrypted bundles.

---

## Tech Stack

| Layer                       | Technology                                                                                                                                              |
| :-------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **UI & Design System**      | React 19, TypeScript (strict), Tailwind CSS v4, `@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@astryxdesign/theme-butter`                       |
| **Motion**                  | Framer Motion, GSAP (`ScrollTrigger`), `border-beam`, `voice-glow`                                                                                      |
| **Storage & Crypto**        | IndexedDB via Dexie (8 tables), Web Crypto `AES-256-GCM` (non-extractable per-project keys), `lz-string`                                                |
| **Documents (Lazy-loaded)** | `pdfjs-dist`, `mammoth`, `pdf-lib` (with Noto Tamil/Devanagari), `docx`                                                                                 |
| **API & Edge Proxy**        | Zod (`src/shared/schemas.ts`), Vercel Serverless Functions (`api/ai.ts`, `api/confidence.ts`, `api/health.ts`), Upstash Redis                           |
| **AI Providers**            | Google Gemini (`gemini-3-flash-preview`), Groq (`openai/gpt-oss-120b`), Laya Studio (`jev-latest`), OpenRouter (`typesafe/jev-1.13`), local rule engine |
| **Testing & Tooling**       | Vite 6, `vite-plugin-pwa`, Vitest, `fast-check` property tests, Playwright, ESLint, Prettier                                                            |

---

## Local Setup (Clone & Run)

```bash
git clone https://github.com/prince-s19/Briefora.git
cd Briefora
npm install
cp .env.example .env.local   # Optional: core works offline without API keys
npm run dev
```

### Verification Commands

```bash
npm run typecheck       # Strict TypeScript check
npm run lint            # ESLint
npm run format:check    # Prettier formatting check
npm run test            # Vitest unit, property, and 150-sample gold benchmark
npm run check:secrets   # Ensures zero API keys appear in client bundles
npm run build           # Typecheck + production Vite PWA build + secret scan
npx playwright test     # Desktop + mobile end-to-end tests
```

---

## Environment Variables (Server-Only)

Never prefix server secrets with `VITE_`. See [`.env.example`](./.env.example).

| Variable                                | Purpose                                                    | Required                             |
| :-------------------------------------- | :--------------------------------------------------------- | :----------------------------------- |
| `GEMINI_API_KEY`                        | Primary AI provider (`gemini-3-flash-preview`)             | Optional (rule-only works offline)   |
| `GROQ_API_KEY`                          | Fallback AI provider (`openai/gpt-oss-120b`)               | Optional                             |
| `LAYA_API_KEY`                          | Primary confidence scorer (`api.laya.studio/v1/systemone`) | Optional                             |
| `OPENROUTER_API_KEY`                    | Fallback confidence scorer (`typesafe/jev-1.13`)           | Optional                             |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Upstash Redis shared rate limiter (20 req/min/IP)          | Optional (auto-falls back to memory) |

All edge proxy logs record **metadata only** (`endpoint`, `method`, `status`, `duration_ms`, `provider`/`code`) — never request bodies, client messages, or quotes.

---

## Submission Package & Documentation

- **Round 3 Submission Report (PDF):** [`reports/Briefora_Round3_Submission_Report.pdf`](./reports/Briefora_Round3_Submission_Report.pdf)
- **Round 3 Screenshots Folder:** [`docs/round3-submission/screenshots/`](./docs/round3-submission/screenshots/)
- **Round 3 As-Built Diagrams Folder:** [`docs/round3-submission/figures/`](./docs/round3-submission/figures/)
- **Operating Manual:** [`AGENTS.md`](./AGENTS.md)
- **Decisions & Dependency Log:** [`docs/decisions.md`](./docs/decisions.md)
- **Open / Resolved Questions:** [`ASK_USER.md`](./ASK_USER.md)
- **Stage 2 Governed Plan:** [`docs/plans/stage2-plan.md`](./docs/plans/stage2-plan.md)

---

<div align="center">

Built by **Team ZeroBug** — Prince S · Hanny Kumar · Matheswaran M · Sudhakar R  
CodeWarriors India 2026 · Round 3 Submission

</div>
