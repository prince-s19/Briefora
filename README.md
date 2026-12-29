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

All screenshots below are captured at **2× Retina resolution** from [usebriefora.vercel.app](https://usebriefora.vercel.app/) using a real sample client request (_Arun Bakery Website_).

### Landing Page (Desktop)

![Briefora Landing Desktop](./docs/screenshots/landing-desktop.png)

### Independent Chat Workspace

Start analyzing immediately with **no project required and no login**. Personal details are masked on device before any optional AI call, and any chat can be copied into an encrypted project anytime.

![Independent Chat Desktop](./docs/screenshots/chat-desktop.png)

### Working Example — Analyzed Request (Quote-or-Drop)

![Analyzed Chat Desktop](./docs/screenshots/chat-analyzed-desktop.png)

### Project Home Dashboard (Encrypted Local Workspace)

Every project uses its own non-extractable `AES-256-GCM` encryption key with a **TabList + StatusDot** workflow bar.

![Project Home Desktop](./docs/screenshots/project-home-desktop.png)

### Quote-or-Drop Review & Editable Brief

|                   Quote-or-Drop Review                   |                Editable Brief & Exports                |
| :------------------------------------------------------: | :----------------------------------------------------: |
| ![Review Desktop](./docs/screenshots/review-desktop.png) | ![Brief Desktop](./docs/screenshots/brief-desktop.png) |

### Scope Changes, Change Orders & Zero-Server Client Link (`#q=`)

Client Link lives strictly inside each project menu. Questions are compressed into the URL `#q=` fragment — zero server storage.

|               Scope Changes & Change Orders                |                      Client Link & QR Poster                       |
| :--------------------------------------------------------: | :----------------------------------------------------------------: |
| ![Changes Desktop](./docs/screenshots/changes-desktop.png) | ![Client Link Desktop](./docs/screenshots/client-link-desktop.png) |

### Chat History, All Projects, Share/Import & Settings

|                         Chat History                         |                       All Projects                       |
| :----------------------------------------------------------: | :------------------------------------------------------: |
| ![Chat History](./docs/screenshots/chat-history-desktop.png) | ![All Projects](./docs/screenshots/projects-desktop.png) |

|                   Share & Import (`#share=`)                   |                  Settings & Themes                   |
| :------------------------------------------------------------: | :--------------------------------------------------: |
| ![Share & Import](./docs/screenshots/share-import-desktop.png) | ![Settings](./docs/screenshots/settings-desktop.png) |

### Responsive Layouts — Phone & Tablet

Floating pill navigation is **phone-only** (`< 640px`, `≥ 44×44px` hit targets with visible labels). Tablet (`640–1024px`) uses the clean collapsible sidebar with zero bottom pill clutter.

|                Phone Landing (`390×844`)                 |               Phone Chat (`390×844`)               |              Tablet Chat (`820×1180`)              |
| :------------------------------------------------------: | :------------------------------------------------: | :------------------------------------------------: |
| ![Landing Mobile](./docs/screenshots/landing-mobile.png) | ![Chat Mobile](./docs/screenshots/chat-mobile.png) | ![Chat Tablet](./docs/screenshots/chat-tablet.png) |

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

## Key Capabilities

- **Governed Change Orders:** 7-state finite state machine (`draft`, `pending_approval`, `approved`, `sent_to_client`, `accepted`, `rejected`, `withdrawn`), optional two-person approval above limit, SHA-256 approved-text hash, append-only hash-chained audit trail, and Evidence Pack PDF/DOCX exports.
- **Bounded 5-Step Scope Agent:** Deterministic `intake → extraction → verifier → risk → pricing` pipeline with explicit per-step tool allowlists, hard 6-call budget, zero outbound client-send tools, SHA-256 input hashes, and deterministic `replayScopeRun()`.
- **Multi-Channel Intake & Ticket Exports:** Supports Paste, Voice dictation, WhatsApp `.txt`, `.txt`, PDF (`pdfjs-dist`), DOCX (`mammoth`), Slack JSON, and Email `.eml`/`.mbox`. Exports Project Brief PDF/DOCX, Evidence Pack PDF/DOCX, Change Order PDF, Markdown, WhatsApp text, and Ticket Pack (JSON Schema v1 + Jira CSV).
- **Holographic Verification Seals & QR Strips:** Generated PDFs and QR posters embed Briefora's holographic verification seal (with native vector `StampSeal` fallback), embedded `NotoSansTamil` / `NotoSansDevanagari` fonts, and framed zero-PII QR verification strips linking printed documents to the SHA-256 `chainHead`.
- **Zero-Server Client Clarification Links (`#q=`):** Compresses up to 20 ranked questions into a compact v2 `#q=` URL fragment via `lz-string`. Clients answer in a standalone white wizard with zero server calls and copy back a Reply Code that the freelancer applies manually.

---

## As-Built Diagrams

Generated directly from the codebase into [`docs/figures/`](./docs/figures/) (SVG + 2× PNG pairs).

### Fig. A1 — System Architecture & Privacy Boundary

![As-Built Architecture](./docs/figures/fig1-architecture.png)

### Fig. A2 — End-to-End User Workflow

![As-Built Workflow](./docs/figures/fig2-workflow.png)

### Fig. A3 — AI Call Order & Confidence Scoring Fallback

![As-Built AI Fallback](./docs/figures/fig3-ai-fallback.png)

### Fig. A4 — Encrypted Local Data Model

![As-Built Data Model](./docs/figures/fig4-data-model.png)

### Fig. A5 — Governed Change-Order Lifecycle (7-State FSM)

![As-Built Change-Order FSM](./docs/figures/fig5-change-order-fsm.png)

### Fig. A6 — 5-Step Scope Agent Run & Deterministic Replay

![As-Built Scope Agent](./docs/figures/fig6-scope-agent.png)

### Fig. A7 — Zero-Server Client Clarification Link (`#q=`) & Reply Flow

![As-Built Client Link Flow](./docs/figures/fig7-client-link-flow.png)

### Fig. A8 — Report Generation, Holographic Verification Seal & QR Strip

![As-Built Report & Seal Flow](./docs/figures/fig8-report-hologram-flow.png)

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

## Local Setup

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

## Documentation

- Operating manual: [`AGENTS.md`](./AGENTS.md)
- Decisions & dependencies: [`docs/decisions.md`](./docs/decisions.md)
- Open / resolved questions: [`ASK_USER.md`](./ASK_USER.md)
- As-built diagrams: [`docs/figures/`](./docs/figures/)
- Screenshots: [`docs/screenshots/`](./docs/screenshots/)
- Environment template: [`.env.example`](./.env.example)

---

<div align="center">

Crafted with ♥ by [**Prince & Team**](https://buildbyprince.framer.website/)

</div>
