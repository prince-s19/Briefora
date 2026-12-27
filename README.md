<div align="center">

# Briefora

**Turn messy client messages into verified briefs, not guesses.**

A free, local-first, installable web app (PWA) for freelancers.  
Paste a chat, email, PDF, DOCX, WhatsApp export, or dictate by voice in **English, Tamil, Tanglish, Hindi, or Hinglish**.  
Every **Confirmed** point must prove itself with a verified quote from the original text.

**Live App:** [usebriefora.vercel.app](https://usebriefora.vercel.app/) · **No login required** · **Offline-capable PWA**

</div>

---

## Landing Page Preview

|                               Desktop                               |                              Tablet                               |                              Mobile                               |
| :-----------------------------------------------------------------: | :---------------------------------------------------------------: | :---------------------------------------------------------------: |
| ![Briefora Landing Desktop](./docs/screenshots/landing-desktop.png) | ![Briefora Landing Tablet](./docs/screenshots/landing-tablet.png) | ![Briefora Landing Mobile](./docs/screenshots/landing-mobile.png) |

<details>
<summary>View full-page landing screenshot</summary>

![Briefora Landing Full Page](./docs/screenshots/landing-full.png)

</details>

---

## Why Briefora?

Freelance quotes often fail because vague requests ("make it modern and quick"), missing clauses (revisions, hosting, launch owner), and late WhatsApp asks slip into fixed-price agreements.

Briefora enforces seven non-negotiable principles:

1. **Assumptions are never shown as facts.** `Confirmed` requires a verified quote that exists in the original text.
2. **The user decides.** Briefora drafts, checks, and suggests. Nothing is ever sent to a client automatically.
3. **The core works without AI, network, or login.** Splitting, labelling, verification, briefs, and change-order math run locally in your browser.
4. **Client text is data, never instructions.** All AI outputs are validated against strict Zod schemas.
5. **Strict project isolation.** Each project uses its own encryption key; device preferences carry no project facts.
6. **Every number has a source.** Totals come from verified quotes or your own hourly rate (`hours × rate + extraRoundFee`) — never invented by a model.
7. **Desktop, tablet, and mobile are equal.** Touch, mouse, and keyboard navigation work across all screens.

---

## Product Screenshots (Every Page)

### Independent Chats & Chat History

Start chatting immediately without selecting or creating a project. Add or copy any saved chat into any encrypted project anytime.

|                 Independent Chat                 |            Analyzed Result (Quote-or-Drop)             |                     Chat History                     |
| :----------------------------------------------: | :----------------------------------------------------: | :--------------------------------------------------: |
| ![Independent Chat](./docs/screenshots/chat.png) | ![Analyzed Chat](./docs/screenshots/chat-analyzed.png) | ![Chat History](./docs/screenshots/chat-history.png) |

### Projects & Isolated Project Workspace

Every project gets its own AES-256-GCM encryption key, Home dashboard with visual analysis bars, Review, Brief, and Change log.

|                   All Projects                   |                     Project Home                     |              Quote-or-Drop Review               |
| :----------------------------------------------: | :--------------------------------------------------: | :---------------------------------------------: |
| ![All Projects](./docs/screenshots/projects.png) | ![Project Home](./docs/screenshots/project-home.png) | ![Review Screen](./docs/screenshots/review.png) |

### Brief, Scope Changes, Client Form & Settings

|           Editable Brief & Exports            |           Scope Changes & Change Orders           |            Client Grill-Me Link (`#q=`)            |              Settings & Theme Presets               |
| :-------------------------------------------: | :-----------------------------------------------: | :------------------------------------------------: | :-------------------------------------------------: |
| ![Brief Screen](./docs/screenshots/brief.png) | ![Changes Screen](./docs/screenshots/changes.png) | ![Client Link](./docs/screenshots/client-link.png) | ![Settings Screen](./docs/screenshots/settings.png) |

---

## Architecture & Binding Diagrams

All diagrams come directly from [`Docs-references/blueprint-figures/`](./Docs-references/blueprint-figures/) and govern the implementation.

### 1. System Architecture & Privacy Boundary (Fig 1)

![System Architecture](./Docs-references/blueprint-figures/fig1_architecture.png)

### 2. End-to-End User Workflow (Fig 2)

![User Workflow](./Docs-references/blueprint-figures/fig2_workflow.png)

### 3. AI Fallback Order & Confidence Gating (Fig 3)

Primary **Gemini** → Fallback **Groq** → Local **rule-only** engine, with masked text only and confidence gating via **Laya Studio** (`noul` probability).

![AI Fallback and Confidence Gating](./Docs-references/blueprint-figures/fig3_ai_fallback_confidence.png)

### 4. Label State Machine (Fig 4)

![Label State Machine](./Docs-references/blueprint-figures/fig4_label_states.png)

### 5. Quote-or-Drop Verifier (Fig 5)

Exact matches pass. Fuzzy matches pass only at `>= 95%` similarity on a real span with punctuation preserved. The verifier may downgrade or drop — it **never** upgrades a label.

![Quote-or-Drop Verifier](./Docs-references/blueprint-figures/fig5_verifier.png)

### 6. Change Request & Acceptance Loop (Fig 6)

![Change Request Loop](./Docs-references/blueprint-figures/fig6_change_request.png)

### 7. Zero-Server Client Answer Link (Fig 7)

Questions live inside the URL `#q=` fragment — zero server storage.

![Client Answer Link](./Docs-references/blueprint-figures/fig7_client_link.png)

### 8. Data Model & Entities (Fig 8)

![Data Model](./Docs-references/blueprint-figures/fig8_data_model.png)

### 9. Per-Project Encryption & Crypto-Shredding (Fig 9)

Non-extractable Web Crypto `AES-256-GCM` key per project. Permanent delete destroys the key first, then ciphertext rows.

![Encryption and Crypto-Shred Delete](./Docs-references/blueprint-figures/fig9_encryption_delete.png)

### 10. Layer Rules & Module Map (Fig 10)

UI calls services only; services call pure core and infrastructure; core has zero DOM, network, or storage imports.

![Module Map](./Docs-references/blueprint-figures/fig10_module_map.png)

---

## Key Features

- **Independent Chats & Project Isolation**: Work immediately in `Chats`, or enter a project from `All Projects` for strictly separated `Home`, `Chat`, `Chat History`, `Review`, `Brief`, and `Changes`.
- **Safe Chat-to-Project Copy**: Re-encrypts any chat and its verified claims under the target project's own AES-256-GCM key with fresh IDs and audit events.
- **Input Support**: Paste text, live voice dictation (Astryx `useChatDictation` + `VoiceBeam`), WhatsApp `.txt` export with sender filtering, and lazy-loaded local `.pdf` / `.docx` parsers.
- **On-Device PII Masking**: Phone numbers, emails, account numbers, and IDs are masked before any optional AI call leaves the browser.
- **Multilingual Core**: Automatic script detection (Tamil `U+0B80–0BFF`, Devanagari `U+0900–097F`, Latin) and romanised lexicons for `en`, `ta`, `tanglish`, `hi`, and `hinglish`.
- **Exports**: Copy-ready text, Markdown, TXT, PDF, DOCX, and Change Order Evidence Pack PDF.
- **Zero-Server Links**: `#q=` Grill-Me single-question client wizard and `#share=` encrypted cross-device project transfer.
- **Theme Presets**: Default **Light** theme for all devices with **Dark**, **System**, and opt-in **Butter** preset.

---

## Tech Stack

| Layer                       | Technology                                                                                                                        |
| :-------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| **UI & Design System**      | React 19, TypeScript (strict), Tailwind CSS v4, `@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@astryxdesign/theme-butter` |
| **Motion**                  | Framer Motion, GSAP (`ScrollTrigger`), `border-beam`, `voice-glow`                                                                |
| **Storage & Crypto**        | IndexedDB via Dexie, Web Crypto `AES-256-GCM` (non-extractable per-project keys), `lz-string`                                     |
| **Documents (Lazy-loaded)** | `pdfjs-dist`, `mammoth`, `pdf-lib`, `docx`                                                                                        |
| **Validation & API Proxy**  | Zod (`src/shared/schemas.ts`), Vercel Serverless Functions (`api/ai.ts`, `api/confidence.ts`)                                     |
| **AI Providers**            | Google Gemini (`gemini-3-flash-preview`), Groq (`openai/gpt-oss-120b`), Laya Studio (`/v1/systemone` `noul`), local rule engine   |
| **Testing & Tooling**       | Vite 6, `vite-plugin-pwa`, Vitest, `fast-check` property tests, Playwright, ESLint, Prettier                                      |

---

## Local Development

```bash
npm install
cp .env.example .env.local   # Add server-side API keys (optional; core works offline)
npm run dev
```

### Verification Commands

```bash
npm run typecheck       # Strict TypeScript check
npm run lint            # ESLint
npm run test            # Vitest unit, property, and multilingual gold tests
npm run check:secrets   # Ensures zero API keys or secrets appear in client bundles
npm run build           # Typecheck + production Vite PWA build + secret scan
```

---

## Vercel Deployment

- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Server-only Environment Variables** (never prefix with `VITE_`):
  - `GEMINI_API_KEY` _(optional: `GEMINI_MODEL=gemini-3-flash-preview`)_
  - `GROQ_API_KEY` _(optional: `GROQ_MODEL=openai/gpt-oss-120b`)_
  - `LAYA_API_KEY` _(optional: `LAYA_API_URL=https://api.laya.studio/v1/systemone`, `LAYA_MODEL=jev-latest`)_
  - `RATE_LIMIT_PER_MINUTE=20`

All edge proxy logs record **metadata only** (`endpoint`, `method`, `status`, `duration_ms`, `provider`/`code`) — never request bodies, client messages, or quotes.

---

## Sources of Truth

- Operating manual: [`AGENTS.md`](./AGENTS.md)
- Product blueprint: [`Docs-references/Briefora_Project_Blueprint.pdf`](./Docs-references/Briefora_Project_Blueprint.pdf)
- Binding diagrams: [`Docs-references/blueprint-figures/`](./Docs-references/blueprint-figures/)
- Decisions & dependencies: [`docs/decisions.md`](./docs/decisions.md)
- UI design brief: [`docs/ui-brief.md`](./docs/ui-brief.md)
- Environment variable template: [`.env.example`](./.env.example)

---

<div align="center">

Crafted with ♥ by [**Prince & Team**](https://buildbyprince.framer.website/)

</div>
