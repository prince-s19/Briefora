<div align="center">

<picture>
  <source srcset="./public/assets/brand/briefora_combination_transparent.webp" type="image/webp" />
  <img src="./public/assets/brand/briefora_combination_transparent.png" alt="Briefora" width="360" />
</picture>

<p><strong>Turn messy client messages into verified briefs, not guesses.</strong></p>

<p>
  A free, local-first, zero-login Progressive Web App (PWA) for freelancers and small delivery teams.<br />
  Paste a chat, email, PDF, DOCX, WhatsApp export, Slack JSON, or dictate by voice in
  <strong>English, Tamil, Tanglish, Hindi, or Hinglish</strong>.<br />
  Every <strong>Confirmed</strong> requirement must prove itself with a verified quote from the original text.
</p>

<p>
  <a href="https://usebriefora.vercel.app/"><img src="https://img.shields.io/badge/Live_App-usebriefora.vercel.app-000000?style=flat-square" alt="Live App" /></a>
  <a href="https://usebriefora.vercel.app/api/health"><img src="https://img.shields.io/badge/API_Health-ok_%C2%B7_shared_limiter-16a34a?style=flat-square" alt="API Health" /></a>
  <img src="https://img.shields.io/badge/TypeScript-strict-111111?style=flat-square" alt="TypeScript Strict" />
  <img src="https://img.shields.io/badge/React-19-111111?style=flat-square" alt="React 19" />
  <img src="https://img.shields.io/badge/Encryption-AES--256--GCM-111111?style=flat-square" alt="AES-256-GCM" />
  <img src="https://img.shields.io/badge/Vitest-331%2F331_passing-16a34a?style=flat-square" alt="Vitest 331/331" />
  <img src="https://img.shields.io/badge/Playwright_E2E-24%2F24_passing-16a34a?style=flat-square" alt="Playwright 24/24" />
</p>

<p>
  <a href="https://usebriefora.vercel.app/"><strong>Launch App</strong></a> ·
  <a href="https://usebriefora.vercel.app/assets/video/briefora_launch_60s_final_1080p.mp4"><strong>Watch 60s Video</strong></a> ·
  <a href="#system-architecture--as-built-diagrams"><strong>Architecture</strong></a> ·
  <a href="#quick-start"><strong>Quick Start</strong></a> ·
  <a href="#security--privacy-model"><strong>Security</strong></a>
</p>

</div>

---

## 60-Second Launch Walkthrough

Watch Briefora turn a messy client message into a verified, quote-backed brief, client clarification form, and governed change order. The original **1080p HD** video is bundled directly in this repository and streams natively on the landing page with zero third-party iframe chrome.

<div align="center">

<a href="https://usebriefora.vercel.app/assets/video/briefora_launch_60s_final_1080p.mp4">
  <img src="./docs/screenshots/landing-video-desktop.png" alt="Play Briefora 60-second launch walkthrough (1080p HD)" width="100%" />
</a>

<br />

<sub>
  Click the preview to stream the original <strong>1080p HD</strong> walkthrough directly from <a href="https://usebriefora.vercel.app/assets/video/briefora_launch_60s_final_1080p.mp4">usebriefora.vercel.app</a> (instant playback, zero download wait).
</sub>

</div>

---

## Why Briefora?

Freelance and agency quotes fail when vague asks (_"make it modern and premium"_), missing clauses (hosting, revisions, content owner, launch sign-off), and late WhatsApp messages slip into fixed-price agreements. Briefora enforces seven non-negotiable engineering guarantees:

1. **Assumptions are never shown as facts.** `Confirmed` requires a verified quote matching the original text (exact match or `≥ 95%` span similarity).
2. **The user decides.** Briefora drafts, verifies, and flags risks. Nothing is ever sent to a client automatically.
3. **Core works without AI, network, or login.** Parsing, segmentation, labelling, verification, briefs, PDF exports, and change-order math run locally in the browser.
4. **Client text is data, never instructions.** Every AI output is validated against strict Zod schemas and re-verified on device.
5. **Strict project isolation.** Each project owns a separate non-extractable `AES-256-GCM` key; device preferences carry zero project facts.
6. **Code-only pricing.** Change-order totals are always `hours × hourlyRate + extraRoundFee` — never invented by a model.
7. **Desktop, tablet, and phone parity.** Keyboard, mouse, and touch (`≥ 44×44 px` hit targets) work consistently across `360 px` to `1440 px`.

---

## Product Walkthrough

Every screenshot below is captured at **2× Retina resolution** from [`usebriefora.vercel.app`](https://usebriefora.vercel.app/) using a live end-to-end sample request (_Arun Bakery Website_).

### Landing Page

![Briefora Landing Desktop](./docs/screenshots/landing-desktop.png)

### Independent Chat — Zero Login, Zero Setup

Start analyzing immediately with no project required. Personal identifiers are masked on device before any optional AI call, and any chat can be safely re-encrypted and copied into a project later.

![Independent Chat Desktop](./docs/screenshots/chat-desktop.png)

### Live Analysis — Quote-or-Drop Verification

Phone numbers and email addresses are masked before leaving the browser. Every `Confirmed` point carries an exact verified quote citation; ambiguous phrasing is flagged `Unclear`; missing clauses become ranked questions.

![Analyzed Chat Desktop](./docs/screenshots/chat-analyzed-desktop.png)

### Encrypted Project Workspace

Each project runs inside its own isolated `AES-256-GCM` encryption boundary with a **TabList + StatusDot** workflow bar and instant readiness counts.

![Project Home Desktop](./docs/screenshots/project-home-desktop.png)

### Quote-or-Drop Review & Editable Brief

|          Quote-or-Drop Review (Live Confidence)          |         Editable Brief & Multi-Format Exports          |
| :------------------------------------------------------: | :----------------------------------------------------: |
| ![Review Desktop](./docs/screenshots/review-desktop.png) | ![Brief Desktop](./docs/screenshots/brief-desktop.png) |

### Scope Governance & Zero-Server Client Link (`#q=`)

Client Link is scoped strictly inside each project menu. Questions compress into the URL `#q=` fragment — zero server storage.

|           Scope Changes & Governed Change Orders           |                      Client Link & QR Poster                       |
| :--------------------------------------------------------: | :----------------------------------------------------------------: |
| ![Changes Desktop](./docs/screenshots/changes-desktop.png) | ![Client Link Desktop](./docs/screenshots/client-link-desktop.png) |

### Standalone Client Clarification Wizard (`#q=`)

Clients open the `#q=` URL directly on any device — no login, no sidebar, zero network requests for their answers — complete one question at a time, and copy back a `BR1` reply code.

![Standalone Client Form](./docs/screenshots/client-form-standalone.png)

### Chat History, All Projects, Backups & Settings

|                         Chat History                         |                       All Projects                       |
| :----------------------------------------------------------: | :------------------------------------------------------: |
| ![Chat History](./docs/screenshots/chat-history-desktop.png) | ![All Projects](./docs/screenshots/projects-desktop.png) |

|                  Encrypted Backup (`#share=`)                  |               Settings & Theme Presets               |
| :------------------------------------------------------------: | :--------------------------------------------------: |
| ![Share & Import](./docs/screenshots/share-import-desktop.png) | ![Settings](./docs/screenshots/settings-desktop.png) |

### Phone & Tablet Responsive Layouts

Floating pill navigation is **phone-only** (`< 640 px`, `≥ 44×44 px` touch targets with visible short labels). Tablet (`640–1024 px`) uses the clean collapsible sidebar with zero bottom pill clutter.

|                Phone Landing (`390×844`)                |                   Phone Video (`390×844`)                   |              Phone Chat (`390×844`)               |              Tablet Chat (`820×1180`)              |
| :-----------------------------------------------------: | :---------------------------------------------------------: | :-----------------------------------------------: | :------------------------------------------------: |
| ![Phone Landing](./docs/screenshots/landing-mobile.png) | ![Phone Video](./docs/screenshots/landing-video-mobile.png) | ![Phone Chat](./docs/screenshots/chat-mobile.png) | ![Tablet Chat](./docs/screenshots/chat-tablet.png) |

---

## Core Capabilities

| Capability                             | Summary                                                                                                                                                                                                                                                                          |
| :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Multi-Channel Intake**               | Paste, live voice dictation, `.txt`, WhatsApp `.txt`, PDF (`pdfjs-dist`), DOCX (`mammoth`), Slack JSON exports, and email (`.eml`, `.mbox`). Unknown formats fail cleanly with zero partial import.                                                                              |
| **Noise Guard & PII Masking**          | Deterministic guard rejects small talk without creating fake briefs while preserving drafts. Phone numbers, emails, account numbers, and IDs are masked on device prior to optional AI calls.                                                                                    |
| **Quote-or-Drop Verifier**             | Pure TypeScript verifier checks every `Confirmed` claim against exact source spans (`≥ 95%` fuzzy match threshold). It can downgrade or drop — it **never** upgrades a label.                                                                                                    |
| **Multilingual Core**                  | Automatic script detection (Tamil `U+0B80–0BFF`, Devanagari `U+0900–097F`, Latin) and romanised lexicons across `en`, `ta`, `tanglish`, `hi`, and `hinglish`.                                                                                                                    |
| **Governed Change Orders**             | 7-state FSM (`draft`, `pending_approval`, `approved`, `sent_to_client`, `accepted`, `rejected`, `withdrawn`), dual distinct approvers above project limit, SHA-256 `approvedTextHash` lock, and append-only SHA-256 hash-chained audit trail.                                    |
| **Bounded 5-Step Scope Agent**         | Deterministic `intake → extraction → verifier → risk → pricing` pipeline with explicit per-step tool allowlists, hard 6-call budget, zero outbound-send tools, SHA-256 trace records, and `replayScopeRun()`.                                                                    |
| **Verified Document Exports**          | Client-side PDF/DOCX Brief, Evidence Pack, Change Order PDF, Markdown, WhatsApp text, and Ticket Pack (JSON Schema v1 + Jira CSV carrying `chainHead`). Embeds `NotoSansTamil` / `NotoSansDevanagari` TTFs, holographic verification seals, and zero-PII QR verification strips. |
| **Zero-Server Client Links & Backups** | `#q=` compressed clarification wizard (up to 20 questions, `BR1` reply codes) and `#share=` encrypted cross-device backup bundles with explicit security warnings.                                                                                                               |

---

## System Architecture & As-Built Diagrams

Every diagram below is generated directly from the live codebase into [`docs/figures/`](./docs/figures/) (vector SVG + 2× PNG pairs).

### 1. System Architecture & Privacy Boundary

![System Architecture](./docs/figures/fig1-architecture.png)

### 2. End-to-End User Workflow

![User Workflow](./docs/figures/fig2-workflow.png)

### 3. AI Call Order, Fallback & Confidence Gating

![AI Fallback and Confidence Gating](./docs/figures/fig3-ai-fallback.png)

### 4. Encrypted Local Data Model (`BrieforaDexieDB`)

![Data Model](./docs/figures/fig4-data-model.png)

### 5. Governed Change-Order Lifecycle (7-State FSM)

![Change-Order FSM](./docs/figures/fig5-change-order-fsm.png)

### 6. 5-Step Scope Agent & Deterministic Replay

![Scope Agent](./docs/figures/fig6-scope-agent.png)

### 7. Zero-Server Client Clarification Link (`#q=`) & Reply Flow

![Client Link Flow](./docs/figures/fig7-client-link-flow.png)

### 8. Report Generation, Holographic Seal & Offline QR Strip

![Report Generation and Seals](./docs/figures/fig8-report-hologram-flow.png)

### 9. Tamper-Evident SHA-256 Audit Chain

![Tamper-Evident Audit Chain](./docs/figures/fig9-audit-chain.png)

### 10. Multi-Channel Intake & Ticket Pack Export

![Multi-Channel Intake](./docs/figures/fig10-multichannel-intake.png)

---

## Verified Quality, Security & Performance

All numbers below are measured directly from the repository and live production deployment:

| Check                       | Result                                        | Notes                                                                                                                                                                                     |
| :-------------------------- | :-------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Vitest suite**            | **37/37 files · 331/331 passed**              | Unit, `fast-check` property tests, document adapters, FSM, scope agent, intake, and gold benchmark                                                                                        |
| **Multilingual gold set**   | **150/150 passed · 0 unverified `Confirmed`** | Vague F1: `en` `1.000` · `ta` `0.897` · `tanglish` `1.000` · `hi` `0.968` · `hinglish` `1.000`                                                                                            |
| **Playwright E2E**          | **24/24 passed**                              | Desktop (`1280×800`) and mobile (`390×844`) — core flows, accessibility, responsive layout, tour                                                                                          |
| **Formatting, types, lint** | **PASS**                                      | Prettier clean · `tsc -b --noEmit` exit 0 · ESLint 0 errors                                                                                                                               |
| **Secret scan**             | **PASS (0 secrets)**                          | Scans client bundle for `GEMINI`, `GROQ`, `LAYA_API_KEY`, `lsk_live_`, and forbidden patterns                                                                                             |
| **Production API health**   | **`"status": "ok"`**                          | [`/api/health`](https://usebriefora.vercel.app/api/health) — `"rateLimiter": "shared"` (Upstash Redis)                                                                                    |
| **Initial JS + CSS bundle** | **`703.19 KB` gzipped**                       | `2,439.78 KB` raw — heavy parsers/exporters lazy-loaded; native MP4 excluded from SW precache. _Above the `250 KB` blueprint target; component-level splitting is queued on the roadmap._ |
| **Confidence thresholds**   | **Uncalibrated defaults**                     | `0.80` / `0.50` remain uncalibrated (`thresholdsCalibrated: false` on `/api/health`) pending dual human-labelled calibration                                                              |

### Security & Privacy Model

- **Zero plaintext at rest:** Every text field in IndexedDB is encrypted with a per-project non-extractable `AES-256-GCM` key and a fresh 96-bit IV per write. Deleting a project deletes its key first (**crypto-shredding**).
- **Masked-only AI egress:** Phone numbers, emails, account numbers, and IDs are masked on device before calling `/api/ai` or `/api/confidence`.
- **Metadata-only proxy logs:** Serverless functions log `endpoint`, `method`, `status`, `duration_ms`, and `provider`/`code` — never request bodies, client messages, or quotes.
- **Strict CSP:** Enforced in both `vercel.json` and `index.html` (`media-src 'self'`, no inline scripts, no third-party iframes).
- **No automatic sends:** Briefora never emails, messages, or modifies external systems autonomously.

---

## Technology Stack

| Layer                | Technologies                                                                                                                                            |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Frontend**         | React 19, TypeScript (strict), Tailwind CSS v4, `@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@astryxdesign/theme-butter`                       |
| **Motion & Media**   | Framer Motion, GSAP (`ScrollTrigger`), `border-beam`, `voice-glow`, native 1080p MP4 streaming                                                          |
| **Storage & Crypto** | IndexedDB via Dexie (8 tables), Web Crypto `AES-256-GCM`, SHA-256 hash chaining, `lz-string`                                                            |
| **Documents (Lazy)** | `pdfjs-dist`, `mammoth`, `pdf-lib` (embedded Noto Tamil & Devanagari TTFs), `docx`                                                                      |
| **Edge Proxy & API** | Vercel Serverless Functions (`api/ai.ts`, `api/confidence.ts`, `api/health.ts`), Zod, Upstash Redis                                                     |
| **AI Providers**     | Google Gemini (`gemini-3-flash-preview`), Groq (`openai/gpt-oss-120b`), Laya Studio (`jev-latest`), OpenRouter (`typesafe/jev-1.13`), local rule engine |
| **Testing & CI**     | Vite 6, `vite-plugin-pwa`, Vitest, `fast-check`, Playwright, ESLint, Prettier, Lighthouse CI                                                            |

---

## Repository Structure

```text
Briefora/
├── api/                     # Stateless Vercel serverless proxy (ai.ts, confidence.ts, health.ts)
├── docs/
│   ├── figures/             # 10 monochrome as-built architecture & flow diagrams (SVG + 2× PNG)
│   └── screenshots/         # 2× Retina live screenshots across desktop, tablet, and phone
├── public/
│   └── assets/
│       ├── brand/           # Official wordmark, icon, and holographic verification seal
│       └── video/           # Native 1080p 60s launch walkthrough MP4 (excluded from SW precache)
├── scripts/                 # Build-time client secret scanner (check-secrets.mjs)
├── src/
│   ├── core/                # Pure TypeScript engine (zero DOM/network/storage imports)
│   │   ├── intake/          # Slack JSON, email (.eml/.mbox), and noise guard parsers
│   │   └── lexicon/         # EN, TA, Tanglish, HI, and Hinglish lexicons
│   ├── i18n/                # Interface localization resources
│   ├── infra/               # Dexie encrypted store, crypto, PDF/DOCX adapters, QR poster, #q= codec
│   ├── services/            # Orchestration layer connecting UI, pure core, and infra
│   ├── shared/              # Single-source Zod schemas for client and server
│   └── ui/                  # React 19 screens, Astryx components, and responsive navigation
└── tests/                   # Vitest unit, property, 150-sample gold set, and Playwright E2E
```

---

## Quick Start

```bash
git clone https://github.com/prince-s19/Briefora.git
cd Briefora
npm install
cp .env.example .env.local   # Optional — core works offline without API keys
npm run dev
```

### Verification Commands

```bash
npm run format:check    # Prettier formatting check
npm run typecheck       # Strict TypeScript check
npm run lint            # ESLint
npm run test            # Vitest unit, property, and multilingual gold suite
npm run check:secrets   # Ensures zero secrets appear in client bundles
npm run build           # Typecheck + production Vite PWA build + secret scan
npx playwright test     # Desktop + mobile end-to-end tests
```

### Server Environment Variables (Optional)

Never prefix server secrets with `VITE_`. See [`.env.example`](./.env.example).

| Variable                                | Purpose                                                    | Default / Fallback                    |
| :-------------------------------------- | :--------------------------------------------------------- | :------------------------------------ |
| `GEMINI_API_KEY`                        | Primary generation (`gemini-3-flash-preview`)              | Falls back to Groq → rule-only        |
| `GROQ_API_KEY`                          | Fallback generation (`openai/gpt-oss-120b`)                | Falls back to local rule-only         |
| `LAYA_API_KEY`                          | Primary confidence scorer (`api.laya.studio/v1/systemone`) | Falls back to OpenRouter Jev          |
| `OPENROUTER_API_KEY`                    | Fallback confidence scorer (`typesafe/jev-1.13`)           | Falls back to legacy Jev → Unscored   |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Upstash Redis shared rate limiter (`20 req/min/IP`)        | Graceful per-instance memory fallback |

---

## Roadmap

1. **Performance & SLOs:** Split `@astryxdesign/core` and motion chunks toward `≤ 250 KB` gzipped; add metadata-only OpenTelemetry tracing and pin GA model IDs.
2. **Confidence Calibration:** Expand the multilingual gold benchmark to 1,000+ dual-annotated requests and calibrate per-language confidence thresholds (`thresholdsCalibrated: true`).
3. **Enterprise Identity & Signatures:** Optional SSO (SAML/OIDC), RBAC, and WebAuthn/passkey-signed change-order approvals bound to `approvedTextHash`.
4. **Zero-Knowledge Cloud Sync & Expiring Portals:** Opt-in client-side-encrypted sync and server-managed expiry/revocation for client links, keeping local-first no-login mode as the permanent default.
5. **Ecosystem Integrations:** User-initiated OAuth read-only intake (Slack, Teams, Gmail/Outlook) and human-approved sync to Jira, Linear, and invoicing tools.

---

<div align="center">

<a href="https://usebriefora.vercel.app/">usebriefora.vercel.app</a>

Crafted with ♥ by [**Prince & Team**](https://buildbyprince.framer.website/)

</div>
