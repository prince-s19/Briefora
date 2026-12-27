# Briefora Architecture

This document describes Briefora **as built** through Round 3 Stage 2. Authoritative visual references live in [`docs/figures/as-built/`](./figures/as-built/):

- [`fig1_architecture_as_built.png`](./figures/as-built/fig1_architecture_as_built.png) — browser, edge proxy, AI providers, and privacy boundary
- [`fig2_workflow_as_built.png`](./figures/as-built/fig2_workflow_as_built.png) — end-to-end single-project workflow
- [`fig3_ai_fallback_confidence_as_built.png`](./figures/as-built/fig3_ai_fallback_confidence_as_built.png) — Gemini → Groq → rule-only fallback and confidence gating
- [`fig8_data_model_as_built.png`](./figures/as-built/fig8_data_model_as_built.png) — encrypted entities and relations

See also [`docs/data-model.md`](./data-model.md), [`docs/api-reference.md`](./api-reference.md), and [`docs/decisions.md`](./decisions.md).

---

## 1. System Context

Briefora is a free, installable Progressive Web App (PWA) for freelancers with **no login and no server database**. Client text is analysed on-device first, encrypted per project in browser IndexedDB, and masked locally (`F04`) before any optional call leaves the browser.

```mermaid
flowchart LR
  User["Freelancer (Browser / PWA)"]
  Client["Client (Browser only, no login)"]
  Proxy["Vercel Edge/Serverless Proxy\n/api/ai, /api/confidence, /api/health"]
  Gemini["Google Gemini API\n(primary AI)"]
  Groq["Groq API\n(fallback AI)"]
  Laya["Laya Studio / Jev API\n(optional confidence)"]
  Redis["Upstash Redis / Vercel KV\n(optional shared rate limit)"]

  User -- "Masked text only (HTTPS)" --> Proxy
  Proxy -- "1 attempt" --> Gemini
  Proxy -- "1 attempt on fallback" --> Groq
  Proxy -- "retry + circuit breaker" --> Laya
  Proxy -. "hashed IP counter" .-> Redis
  User -- "Offline #q= link or #share= bundle\n(never hits server)" --> Client
```

### Non-negotiable trust boundaries

1. **Zero user text stored on servers:** `/api/ai`, `/api/confidence`, and `/api/health` are stateless; they log status, method, provider, error code, and duration only.
2. **Keys stay server-side:** API keys exist only in server environment variables (never `VITE_*`). Verified by `scripts/check-secrets.mjs`.
3. **On-device PII masking before egress:** `maskPersonalData` (`src/core/mask.ts`) masks emails, phone numbers, bank/UPI/card numbers, and IDs before calling `/api/ai` or `/api/confidence`.
4. **Quote-or-Drop enforcement:** Every AI output is validated against Zod schemas (`src/shared/schemas.ts`) and re-verified on-device against original text (`src/core/verify.ts`). No `Confirmed` claim survives without a verified quote.
5. **Client text is untrusted data:** Prompts wrap client text in `<client_message>` / `<agreed_snapshot>` tags and never place user text in system instructions.

---

## 2. Containers

| Container                       | Runtime                                                                            | Responsibility                                                                                                                                                                                                              |
| ------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Static PWA Client**           | React 19 + Vite 6 + `vite-plugin-pwa` + `@astryxdesign/core`                       | All UI screens, rule-only analysis, PII masking, Quote-or-Drop verification, encryption/decryption, governed change-order FSM, SHA-256 audit chain, scope agent runner, intake parsers, and brief/ticket exports            |
| **IndexedDB Encrypted Storage** | Dexie 4 + Web Crypto (`AES-256-GCM`)                                               | Three separate client-side DBs (`briefora-db`, `briefora-governed-db`, `briefora-scope-traces-db`), each isolating non-extractable project keys in a separate `keyring` table (see [`docs/data-model.md`](./data-model.md)) |
| **Edge Proxy (`/api/*`)**       | Serverless/Edge Fetch handlers (`api/ai.ts`, `api/confidence.ts`, `api/health.ts`) | Body limit (40,000 bytes), Zod validation, per-IP rate limiting, model allowlist check, single-attempt Gemini → Groq fallback, Laya/Jev confidence adapter with circuit breaker                                             |
| **Static Asset Hosting + CSP**  | Vercel (`vercel.json`)                                                             | Serves compiled PWA bundle with BP §18.1 Content Security Policy (no inline scripts, restricted `connect-src`, local `worker-src 'self'` for `pdfjs-dist`)                                                                  |

---

## 3. Component Layers (Fig 10 Compliance)

Briefora enforces strict one-way dependencies across four layers:

```mermaid
flowchart TD
  UI["src/ui/\nScreens, components, hooks, state"]
  SVC["src/services/\nUse-case orchestration & ports"]
  CORE["src/core/\nPure TS NLP, verifier, FSM, audit chain, agent, intake, export"]
  INFRA["src/infra/\nCrypto, Dexie store, API clients, file parsers/exporters"]
  SHARED["src/shared/schemas.ts\nSingle Zod contract source"]
  API["api/\nai.ts, confidence.ts, health.ts"]

  UI --> SVC
  UI --> SHARED
  SVC --> CORE
  SVC --> INFRA
  SVC --> SHARED
  INFRA --> CORE
  INFRA --> SHARED
  API --> SHARED
```

### `src/core/` — Pure Domain Core

Zero DOM, zero network (`fetch`), zero storage (`Dexie`/IndexedDB/`localStorage`), zero `Buffer`.

| Module                                                  | Functions        | Responsibility                                                                                                                                  |
| ------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `mask.ts`                                               | F04              | On-device PII masker preserving exact character offsets                                                                                         |
| `segment.ts`                                            | F05              | Script & romanised marker language detection (`en`, `ta`, `tanglish`, `hi`, `hinglish`) and sentence segmentation                               |
| `extract.ts`, `label.ts`                                | F06–F07          | Point extraction and rule-based `Confirmed` / `Unclear` / `Missing` labelling using `src/core/lexicon/*.json`                                   |
| `verify.ts`                                             | F08–F09          | Quote-or-Drop verifier (exact match or fuzzy ≥95; downgrade-only with reason logs)                                                              |
| `brief.ts`, `questions.ts`, `scope.ts`                  | F11–F12, F16–F18 | Brief composition, checklist, ranked questions, quote readiness, scope comparison, and deterministic amount formula                             |
| `audit-chain.ts`                                        | F29–F30          | Canonical sorted-key JSON SHA-256 hash chain, text-integrity verification, offline bundle export/verify                                         |
| `change-order-fsm.ts`                                   | F28              | 7-state governed change-order FSM, approval-limit dual-approver rule, frozen text hash, non-mutating refusals                                   |
| `scope-policy.ts`                                       | F32              | Pure 4-rule priority policy gate (`stop` → `escalate_manager` → `approval_queue` → `auto_draft`) and confidence formatting note                 |
| `scope-agent.ts`                                        | F31              | 5-step pipeline (`intake → extraction → verifier → risk → pricing`), explicit allowlist, 6-tool budget, deterministic replay                    |
| `intake/types.ts`, `intake/slack.ts`, `intake/email.ts` | F33–F34          | Normalized intake schema, Slack JSON export parser (noise stripped), `.eml` (7bit/QP/base64/multipart) & strict `.mbox` parsers, binary refusal |
| `ticket-export.ts`                                      | F35              | Ticket Export Pack v1 Zod validator/builder and RFC-4180 formula-neutralized Jira CSV formatter                                                 |
| `index.ts`                                              | —                | Barrel export exposing all core functions and types cleanly                                                                                     |

### `src/services/` — Application Services

- `project.ts` (F01, F02, F23): project lifecycle, crypto-shredding delete (across main DB plus governed & scope-trace cleanup), isolated per-project memory retrieval.
- `analysis.ts` (F03–F12): wires core pipeline, optional `/api/ai` + `/api/confidence` ports, and Quote-or-Drop re-verification.
- `change.ts` (F15–F18, F21): scope checking, change orders, audit events, evidence pack generation.
- `governed-changes.ts` (F28–F30, F35 re-exports): Dexie-backed encrypted governed change-order & audit-chain repository plus thin UI re-exports.
- `scope-agent.ts` (F31–F32): executes & replays traced scope agent runs with encrypted trace storage port.
- `share.ts` (F19–F20, F26): client answer link (`#q=`) and encrypted share export bundle (`#share=`).
- `style.ts` (F22): device-wide non-project `StyleProfile` and edit signals.
- `runtime.ts`: runtime composition wiring services to browser store and lazy document adapters.

### `src/infra/` — Browser & Transport Infrastructure

- `crypto.ts`: Web Crypto `AES-256-GCM` helpers (non-extractable project keys, fresh random 96-bit IV per write, exportable share key `K` for `#share=` links).
- `store.ts`: `BrieforaDexieDB` (`briefora-db`) encrypted repository.
- `ai-client.ts`, `confidence-client.ts`: browser fetch clients for `/api/ai` and `/api/confidence` with graceful offline/rule-only fallback.
- `parsers.ts`: unified intake parser for pasted text, WhatsApp `.txt`, `.pdf`, `.docx`, Slack `.json`, `.eml`, and `.mbox` (lazy-loads heavy adapters and intake modules).
- `document-adapters.ts`, `exporters.ts`: lazy-loaded `pdfjs-dist`, `mammoth`, `pdf-lib` (+ `fontkit` + OFL-1.1 Noto Tamil/Devanagari TTFs), and `docx`.
- `client-link.ts`: `lz-string` fragment encoding/decoding for zero-server `#q=` client links and reply codes.

### `src/ui/` — Presentation Layer

React 19 screens using `@astryxdesign/core` tokens (`src/ui/theme/brieforaTheme.ts`) and strict `no-restricted-imports` preventing direct `@/core/*` or `@/infra/*` imports. Screens include `LandingScreen`, `ProjectsScreen`, `ProjectHomeScreen`, `RequestScreen`, `ChatHistoryScreen`, `ReviewScreen`, `BriefScreen`, `ChangesScreen` (including governed change orders, audit chain, ticket export pack, and traced scope agent), `ClientLinkScreen`, `ShareImportScreen`, and `SettingsScreen`.

### `api/` — Serverless Edge Functions

- `api/ai.ts`: `POST /api/ai` (review, scope, reply).
- `api/confidence.ts`: `POST /api/confidence` (Laya Studio primary, TypeSafe Jev rollback).
- `api/health.ts`: `GET /api/health` (provider configuration & rate-limiter probe; zero secret values).
