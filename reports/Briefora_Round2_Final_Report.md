# Briefora Round 2 Final Audit Report

Role: Principal Reviewer and Technical Writer
Status: Audit of finished build against specification (no product code modified)

---

## 1. Links

| Item                  | URL / Value                                     | Status                                     |
| --------------------- | ----------------------------------------------- | ------------------------------------------ |
| Live product URL      | https://usebriefora.vercel.app/                 | VERIFIED (HTTP 200, opens without sign-in) |
| GitHub repository URL | https://github.com/prince-s19/Briefora          | VERIFIED (configured `origin` remote)      |
| Commit hash audited   | `19631fed7d7172397755d2ef6cee8b8e7f21b556`      | VERIFIED (`main` matches `origin/main`)    |
| Demo video URL        | None provided in repository                     | NOT VERIFIED (no video URL exists)         |
| Test-run URL (CI)     | None retrieved (`gh` CLI not installed locally) | NOT VERIFIED (no CI run URL fetched)       |

Note: Previous alias `https://briefora-flax.vercel.app/` is removed; `https://usebriefora.vercel.app/` is the active production domain.

---

## 2. Summary

Briefora is a free, installable Progressive Web App (PWA) for freelancers that requires no login. Users paste a client message, dictate by voice, or upload a `.txt`, WhatsApp export, `.pdf`, or `.docx` file in English, Tamil, Tanglish, Hindi, or Hinglish. The application splits the text into points and labels each point Confirmed, Unclear, or Missing. Every Confirmed label must carry a verified quote from the original text; a deterministic Quote-or-Drop verifier enforces this on the device. Users can review highlighted quotes, edit a brief with a deliverables checklist and ranked questions, copy or export to Markdown, text, DOCX, and PDF, send a stateless client link (`#q=`), apply a reply code (`BR1:`) to lock a scope snapshot, check later messages for scope changes, draft change orders using the user's hourly rate, and back up projects via encrypted share bundles. Data is encrypted per project in IndexedDB.

_(145 words.)_

---

## 3. Judge path result

Sample input used:
`"Need a modern website quickly for my bakery. Homepage and contact page at least. Logo coming next week from my cousin. Budget 15k, half now. Must work on phones. Let's launch before Diwali."`

Executed on `https://usebriefora.vercel.app/` in fresh headless Chromium contexts at `1280` px width (AI enabled, masked) and `390` px width (AI switched off to verify rule-only operation).

| Step                                                                  | 1280 px Result | 390 px Result          | Screenshot(s)                                                                   | Notes                                                                                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------- | -------------- | ---------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Open live URL without sign-in                                         | PASS           | PASS                   | `docs/screenshots/landing-1280.png`, `docs/screenshots/landing-390.png`         | HTTP 200; no password or login input present.                                                                                                                                                                                                                                                                                                    |
| Create project (`Audit Bakery`, `Meera`, `1000` INR/hr)               | PASS           | PASS                   | `docs/screenshots/projects-1280.png`, `docs/screenshots/projects-390.png`       | Project Home opened scoped strictly to `Audit Bakery`.                                                                                                                                                                                                                                                                                           |
| Paste sample request & analyse (AI on on desktop; rule-only on phone) | PASS           | PASS                   | `docs/screenshots/chat-1280.png`, `docs/screenshots/chat-390.png`               | Desktop returned 10 points (3 Confirmed, 3 Unclear, 4 Missing, 8 questions) via live Gemini + Laya Studio. Phone rule-only returned 15 points (5 Confirmed, 6 Unclear, 4 Missing, 9 questions) and displayed `"AI disabled by user; running in rule-only mode."`.                                                                                |
| Read labels and open a quote in Review                                | PASS           | PASS                   | `docs/screenshots/review-1280.png`, `docs/screenshots/review-390.png`           | Desktop showed confidence gating (`Applied >= 0.80: 2`, `Quick check: 3`, `Manual < 0.50: 1`, `Unscored: 4`). Clicking `Jump to quote in request` highlighted `"Homepage and contact page at least."` (chars 45-80) on desktop and `"website"` (chars 14-21) on phone. `Proceed to brief` stayed disabled until manual-gate items were resolved. |
| Edit brief, copy brief                                                | PASS           | PASS                   | `docs/screenshots/brief-1280.png`, `docs/screenshots/brief-390.png`             | Title edited to `Audit Bakery (Edited)`, saved, and copied to clipboard.                                                                                                                                                                                                                                                                         |
| Export DOCX and PDF                                                   | PASS           | NOT RUN (desktop only) | `docs/screenshots/brief-1280.png`                                               | Downloaded `audit-bakery-edited.docx` and `audit-bakery-edited.pdf`. Opening them in external Word/PDF apps was NOT VERIFIED in this automated run.                                                                                                                                                                                              |
| Create client link (`#q=`) and open with zero server calls            | PASS           | PASS                   | `docs/screenshots/client-link-1280.png`, `docs/screenshots/client-link-390.png` | Generated `https://usebriefora.vercel.app/#q=...`. Opening in fresh context triggered `0` `/api/` or non-GET requests.                                                                                                                                                                                                                           |
| Build and paste `BR1:` reply code                                     | PASS           | NOT RUN (desktop only) | `docs/screenshots/client-link-1280.png`                                         | Verified end-to-end with real generated link: client answered question, generated `BR1:N4Ig...`, freelancer pasted code and received `"Applied 1 answer(s). Saved Scope Snapshot v2."`. A mismatched `projectId` test was rejected by `src/services/share.ts:222`.                                                                               |
| Send follow-up message to change check                                | PASS           | PASS                   | `docs/screenshots/changes-1280.png`, `docs/screenshots/changes-390.png`         | Follow-up `"Also add a full e-commerce checkout and payment gateway integration."` returned `"Scope check complete: Out of scope (against Snapshot v1)."`. Live Groq fallback (`provider: groq`, HTTP 200) was observed on desktop during the initial audit run.                                                                                 |
| Share & Import warning banner                                         | PASS           | NOT RUN (desktop only) | `docs/screenshots/share-import-1280.png`                                        | Displays warning: `"Anyone with the share bundle and link (containing the decryption key after #) can read this project."`                                                                                                                                                                                                                       |

Note on rule-only fallback when AI fails vs switched off: When AI was switched off by the user on the phone viewport, Chat displayed `"AI disabled by user; running in rule-only mode."`. During an earlier desktop run where `/api/ai` did not return a valid AI response, Chat and Review displayed `"AI service unreachable; running in rule-only mode."` and completed analysis locally.

Note on console errors during desktop audit: One console message `"Failed to load resource: the server responded with a status of 404 ()"` appeared during the multi-step desktop run; a subsequent run recording all HTTP 404 URLs returned `notFoundUrls: []`. Zero page errors occurred on desktop or phone.

---

## 4. Screenshots

All judge-path screenshots captured during this audit reside under `docs/screenshots/`. Descriptions state only what is visible on screen.

| File path                                | Screen                        | Width (px) | What it shows                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------- | ----------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/screenshots/landing-1280.png`      | Landing                       | 1280       | Header with `Briefora`, `Online` indicator, Light/Dark/System toggle; centered `Briefora` heading, headline `"Turn client messages into verified briefs."`, `Get Started` button, feature row (`5 Languages`, `AES-256-GCM`, `Quote-or-Drop`, `No Login`).                                                                                                                                         |
| `docs/screenshots/landing-390.png`       | Landing                       | 390        | Single-column landing view with `Briefora`, `Dark` toggle, centered heading, description, `Get Started` button, and stacked feature entries with no horizontal scroll.                                                                                                                                                                                                                             |
| `docs/screenshots/projects-1280.png`     | Project Home (`Audit Bakery`) | 1280       | Collapsible left `SideNav` with project switcher `DropdownMenu`, scoped links (`Home`, `Chat`, `Chat History`, `Review`, `Brief`, `Changes`), tools links, theme/AI toggles; top `WorkflowGuideBar`, `Created "Audit Bakery".` banner, `Start Chat` and `New Project` buttons, workspace card carousel, empty Analysis Visualization, Snapshot & Forms list, Recent Chats header.                  |
| `docs/screenshots/projects-390.png`      | Project Home (`Audit Bakery`) | 390        | Compact top bar with menu button and `Dark` toggle, wrapped workflow bar, `Audit Bakery` header, `Start Chat`/`New Project` buttons, info banner, horizontally scrolling workspace carousel, Analysis Visualization empty state.                                                                                                                                                                   |
| `docs/screenshots/chat-1280.png`         | Chat (AI enabled)             | 1280       | Completed tool call steps (`maskPersonalData`, `segment`, `extractPoints (AI masked)`, `verifyQuotes`, `composeBrief`), summary line (`10` points: `3` Confirmed, `3` Unclear, `4` Missing, `8` questions), 6 verified quote citations, `Open full Review`, `Open Brief`, `+ Copy to project` actions, and bottom `ChatComposer` showing `AI: On (masked)`.                                        |
| `docs/screenshots/chat-390.png`          | Chat (Rule-only)              | 390        | Label counts (`5` Confirmed, `6` Unclear, `4` Missing), 6 quote citations, notice `"AI disabled by user; running in rule-only mode."`, `Open full Review` / `Open Brief` / `+ Copy to project` buttons, and bottom composer showing `Rule-only`.                                                                                                                                                   |
| `docs/screenshots/review-1280.png`       | Review (AI + Laya)            | 1280       | Banner `"Reviewed with AI on masked text and verified on device with Quote-or-Drop."`, confidence gating counts (`Applied >= 0.80: 2`, `Quick check: 3`, `Manual < 0.50: 1`, `Unscored: 4`), filter tabs, left panel original text highlighting `"Homepage and contact page at least."` (chars 45-80), right panel claim cards with scores (`0.91`, `0.71`), match metadata, and override buttons. |
| `docs/screenshots/review-390.png`        | Review (Rule-only)            | 390        | Stacked confidence gating cards (`Quick check: 0`, `Manual: 0`, `Unscored: 15`), filter tabs, original text highlighting `"website"` (chars 14-21), claim card labeled `"Confidence unscored (local verification only)"` with quote block and override buttons.                                                                                                                                    |
| `docs/screenshots/brief-1280.png`        | Brief & Exports               | 1280       | Ranked client questions (items 2-8 shown), `Add question` input and price/date checkbox, `Copy, Export, and Client Link` card with `Copy brief`, `Export Markdown (.md)`, `Export Text (.txt)`, `Export PDF (.pdf)`, `Export DOCX (.docx)`, `Create client link`, privacy notice banner, and generated `https://usebriefora.vercel.app/#q=...` link field.                                         |
| `docs/screenshots/brief-390.png`         | Brief & Exports               | 390        | Mobile stacked ranked questions (7-9), `Add question` form, export action buttons, privacy notice banner, and generated `#q=` link field.                                                                                                                                                                                                                                                          |
| `docs/screenshots/client-link-1280.png`  | Client Answer Link (`#q=`)    | 1280       | Unscoped sidebar, `Client Answer Link` heading, privacy notice banner stating answers live inside the URL after `#`, progress indicator (`Question 1 of 2`), quick-answer buttons, text box, `Back` / `Skip` / `Next question` buttons, and collapsed freelancer reply-code section below.                                                                                                         |
| `docs/screenshots/client-link-390.png`   | Client Answer Link (`#q=`)    | 390        | Single-column mobile view of the same privacy notice, progress bar, question `"What calendar date is the launch target?"`, quick-answer buttons, text box, and navigation buttons with zero horizontal overflow.                                                                                                                                                                                   |
| `docs/screenshots/changes-1280.png`      | Scope Changes                 | 1280       | Workflow bar on step `5. Changes`, metadata (`Meera`, `INR 1000/hr`, `Active snapshot v1`), banner `"Scope check complete: Out of scope (against Snapshot v1)."`, follow-up message box, red-tinted verdict card quoting the message and stating `"AI disabled by user; running in rule-only mode."`, and Change Order Builder below.                                                              |
| `docs/screenshots/changes-390.png`       | Scope Changes                 | 390        | Mobile view of the same snapshot metadata, completed `Out of scope` banner, follow-up message input, `Check scope` button, and verdict card.                                                                                                                                                                                                                                                       |
| `docs/screenshots/share-import-1280.png` | Share & Import                | 1280       | `Security warning` banner (`"Anyone with the share bundle and link (containing the decryption key after #) can read this project."`), `Export active project` button for `Audit Bakery`, and `Import project on this device` form (`#share=` input, `.json` file loader, JSON paste box, `Import project` button).                                                                                 |

---

## 5. Architecture

### Side-by-side diagrams

| Blueprint Fig 1 (planned)                                 | As-built Fig 1 (generated from code)                   |
| --------------------------------------------------------- | ------------------------------------------------------ |
| `Docs-references/blueprint-figures/fig1_architecture.png` | `docs/figures/as-built/fig1_architecture_as_built.png` |

![Blueprint Fig 1](../Docs-references/blueprint-figures/fig1_architecture.png)
![As-built Fig 1](../docs/figures/as-built/fig1_architecture_as_built.png)

Vector copy: `docs/figures/as-built/fig1_architecture_as_built.svg`.

### Differences between Blueprint Fig 1 and As-built

1. **Hosting and runtime:** BP Fig 1 specifies Vercel Edge Functions or Cloudflare Workers generically; as-built runs on Vercel Serverless Functions with Node 26 ESM (`.js` import extensions in `api/ai.ts` and `api/confidence.ts`).
2. **Confidence provider:** BP Fig 1 shows TypeSafe AI Jev; as-built calls **Laya Studio** (`https://api.laya.studio/v1/systemone`, `type: 'noul'`, 1,600-character context cap) with `JEV_*` kept only as rollback when `LAYA_API_KEY` is unset.
3. **Model identifiers:** As-built defaults to `gemini-3-flash-preview` (primary) and `openai/gpt-oss-120b` (fallback) instead of BP §25.1 defaults `gemini-2.5-flash` and `llama-3.3-70b-versatile`.
4. **Independent chat bucket:** Local Dexie store includes a reserved separately encrypted project bucket (`__general_chats__`) alongside user-created projects so users can run chats before creating a project.
5. **Local preferences:** `localStorage` stores theme mode (`light` / `dark` / `system`) and theme preset (`default` / `butter`) with no project facts.
6. **Layer rule compliance:** Static scan confirmed zero imports of `@/core` or `@/infra` inside `src/ui/`, and zero imports of `@/ui`, `@/infra`, `@/services`, `fetch`, `window`, `document`, `localStorage`, or `indexedDB` inside `src/core/`.

---

## 6. Workflow

### As-built diagram

![As-built Fig 2](../docs/figures/as-built/fig2_workflow_as_built.png)

Vector copy: `docs/figures/as-built/fig2_workflow_as_built.svg`.
Blueprint reference (unchanged): `Docs-references/blueprint-figures/fig2_workflow.png`.

### Steps the user actually goes through

1. **Landing screen (`LandingScreen`):** User clicks `Get Started`. No login or account creation.
2. **Independent Chat (`__general_chats__`):** App opens Chat immediately without forcing project creation. Users can paste text, upload `.txt` / WhatsApp / `.pdf` / `.docx`, or use voice dictation (`useChatDictation`). Analysis runs with AI on (masked) or rule-only. Users may review/brief standalone or copy any saved chat into a project via the `Copy to project` dropdown (`copyChatToProject`).
3. **All Projects / New Project (`ProjectsScreen`):** Sidebar separates `New Project` from `All Projects`. Existing projects list only user-created projects with permanent delete inside `MoreMenu`.
4. **Project Home (`ProjectHomeScreen`):** Displays project metadata, guided `WorkflowGuideBar` (1. Chat -> 2. Review -> 3. Brief -> 4. Client Form -> 5. Changes), workspace card carousel, analysis bar chart visualization, snapshot/change/form counts, and recent chats.
5. **Scoped Chat & Chat History (`RequestScreen`, `ChatHistoryScreen`):** Analyses strictly inside the active project key and persists encrypted request history.
6. **Review (`ReviewScreen`):** Displays confidence gating counts, filter tabs (`All`, `Confirmed`, `Unclear`, `Missing`), original text highlighting via `Jump to quote in request`, vague-term warnings, and override actions. Claims scoring `< 0.50` block `Proceed to brief` until resolved.
7. **Brief & Exports (`BriefScreen`):** Editable brief fields, deliverables checklist, ranked questions, quote readiness indicator, clipboard copy, Markdown/TXT/PDF/DOCX exports, and `Create client link` (`#q=`).
8. **Client Answer Link (`ClientLinkScreen`):** Opens directly from `#q=` without login or server requests using a step-by-step question wizard. Generates a `BR1:` reply code. Freelancer pastes the code into the matching project to save Snapshot `v(n+1)`.
9. **Scope Changes & Evidence (`ChangesScreen`):** Checks follow-up messages against the latest snapshot (`in_scope`, `ambiguous`, `out_of_scope`), builds change orders using `hours * hourly_rate + optional extra_round_fee`, tracks unplanned hours, and exports evidence packs (Markdown/PDF).
10. **Utilities:** `Share & Import` (`#share=` encrypted bundle export/import with warning banner), `Settings` (theme preset `Default` / `Butter`, UI language, project rate/revision policy, device-wide `StyleProfile` and proposals), and `Overview`.

---

## 7. AI layer

### As-built diagram

![As-built Fig 3](../docs/figures/as-built/fig3_ai_fallback_confidence_as_built.png)

Vector copy: `docs/figures/as-built/fig3_ai_fallback_confidence_as_built.svg`.
Blueprint reference (unchanged): `Docs-references/blueprint-figures/fig3_ai_fallback_confidence.png`.

### Models and environment configuration

Names verified from `.env.example`, `api/ai.ts`, and `api/confidence.ts` (values never read or printed):

| Role                         | Env variable name(s)                         | Configured default                                   | Notes                                                                                                                                                        |
| ---------------------------- | -------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Primary generation           | `GEMINI_API_KEY`, `GEMINI_MODEL`             | `gemini-3-flash-preview`                             | Updated from BP default `gemini-2.5-flash` after live probes returned HTTP 404 (`ASK_USER.md` `Q-005`).                                                      |
| Fallback generation          | `GROQ_API_KEY`, `GROQ_MODEL`                 | `openai/gpt-oss-120b`                                | Updated from BP default `llama-3.3-70b-versatile` after live probes returned HTTP 404 (`ASK_USER.md` `Q-005`).                                               |
| Confidence scorer (primary)  | `LAYA_API_URL`, `LAYA_API_KEY`, `LAYA_MODEL` | `https://api.laya.studio/v1/systemone`, `jev-latest` | Uses `/v1/systemone` wire protocol with `type: "noul"` and decisive fields first; surrounding context capped at `1,600` characters (`api/confidence.ts:36`). |
| Confidence scorer (rollback) | `JEV_API_URL`, `JEV_API_KEY`, `JEV_MODEL`    | `https://api.typesafe.ai/v1/systemone`, `jev-latest` | Commented out in `.env.example`; used only if `LAYA_API_KEY` is unset.                                                                                       |
| Rate limit                   | `RATE_LIMIT_PER_MINUTE`                      | `20`                                                 | Sliding-window in-memory per-IP `Map` in `api/ai.ts:107`.                                                                                                    |
| Grok (xAI)                   | None                                         | NOT IN USE                                           | Excluded for Round 2 (`ASK_USER.md` `Q-006`, BP §21, `AGENTS.md` §4.4).                                                                                      |

### Observed fallback order

- `POST /api/ai` order: **Gemini** (1 attempt, `20,000` ms timeout) -> **Groq** (1 attempt, `20,000` ms timeout) -> **Browser rule-only engine** (`src/core/extract.ts` + `src/core/label.ts`).
- Live responses observed during this audit on `https://usebriefora.vercel.app/`:
  - Review task (`POST /api/ai`): HTTP `200`, `provider: "gemini"`.
  - Scope task (`POST /api/ai`): HTTP `200`, `provider: "groq"` (demonstrating fallback path live).
  - Confidence scoring (`POST /api/confidence`): 6 consecutive HTTP `200` responses for non-Missing claims on the 10-claim desktop analysis; the 4 Missing claims were skipped on the client (`src/services/analysis.ts:503`).
  - Rule-only toggle (phone viewport): zero `/api/ai` calls made; banner displayed `"AI disabled by user; running in rule-only mode."`.

### Confidence behaviour

- Gating thresholds in `src/services/analysis.ts:164`:
  - `score >= 0.80`: `auto_apply` (included in brief).
  - `0.50 <= score < 0.80`: `quick_check` (one-tap review).
  - `score < 0.50`: `manual_decision` (blocks `Proceed to brief` until user resolves).
  - `null` / skipped / error: `unscored` (local verification only).
- `Missing` claims and claims with empty quotes skip `/api/confidence` calls to save tokens and keep unquoted gaps out of the manual `< 0.50` gate.
- Caveat: Laya Studio migration guidance notes confidence is computed differently from TypeSafe Jev (`noul` probability vs entropy-based choice). Thresholds (`0.80` / `0.50`) have **not yet been re-calibrated** on a human-labelled gold set.

---

## 8. Features (BP §7, F01 to F27)

| ID  | Function                             | Status       | Primary file(s)                                                                       | Test evidence                                                                                                                                                                               |
| --- | ------------------------------------ | ------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F01 | `createProject` / `switchProject`    | BUILT        | `src/services/project.ts`, `src/infra/store.ts`                                       | `tests/unit/services-project.test.ts`, `tests/unit/crypto-store.test.ts`                                                                                                                    |
| F02 | `deleteProject` (crypto-shred)       | BUILT        | `src/services/project.ts`, `src/infra/store.ts` (`deleteProject:439`)                 | `tests/unit/crypto-store.test.ts`, `tests/unit/services-project.test.ts`                                                                                                                    |
| F03 | `importRequest`                      | BUILT        | `src/infra/parsers.ts`, `src/infra/document-adapters.ts`, `src/services/runtime.ts`   | `tests/unit/document-adapters.test.ts`, `tests/unit/services-analysis.test.ts`                                                                                                              |
| F04 | `maskPersonalData`                   | BUILT        | `src/core/mask.ts`                                                                    | `tests/unit/core-mask.test.ts` (50+ vector cases)                                                                                                                                           |
| F05 | `segment`                            | BUILT        | `src/core/segment.ts`                                                                 | `tests/unit/core-segment.test.ts`                                                                                                                                                           |
| F06 | `extractPoints`                      | BUILT        | `src/core/extract.ts`, `src/services/analysis.ts`                                     | `tests/unit/services-analysis.test.ts`                                                                                                                                                      |
| F07 | `labelPoints`                        | PARTLY BUILT | `src/core/label.ts`, `src/core/lexicon/*.json`                                        | `tests/unit/core-lexicon-label.test.ts`, `tests/gold/multilingual-benchmark.test.ts` (BP §7 acceptance requires gold-set accuracy; only 3 samples/lang exist, no precision/recall measured) |
| F08 | `verifyQuotes`                       | BUILT        | `src/core/verify.ts`                                                                  | `tests/unit/core-verify.test.ts`, `tests/property/verifier.property.test.ts`                                                                                                                |
| F09 | `flagVagueTerms`                     | BUILT        | `src/core/label.ts`, `src/core/lexicon/*.json`                                        | `tests/unit/core-lexicon-label.test.ts`                                                                                                                                                     |
| F10 | `scoreConfidence`                    | BUILT        | `api/confidence.ts`, `src/infra/confidence-client.ts`, `src/services/analysis.ts`     | `tests/unit/api-confidence.test.ts`, live HTTP 200 verified                                                                                                                                 |
| F11 | `composeBrief`                       | BUILT        | `src/core/brief.ts`, `src/services/analysis.ts`                                       | `tests/unit/core-brief-questions-scope.test.ts`                                                                                                                                             |
| F12 | `buildChecklist` and `rankQuestions` | BUILT        | `src/core/questions.ts`, `src/services/analysis.ts`                                   | `tests/unit/core-brief-questions-scope.test.ts`                                                                                                                                             |
| F13 | `editAndCopy`                        | BUILT        | `src/ui/screens/BriefScreen.tsx`, `src/services/runtime.ts`                           | `tests/unit/ui-brief-changes-logic.test.ts`, live edit & copy verified                                                                                                                      |
| F14 | `exportDocument`                     | BUILT        | `src/infra/exporters.ts`, `src/infra/document-adapters.ts`, `src/services/runtime.ts` | `tests/unit/document-adapters.test.ts`, live `.docx` & `.pdf` downloads verified (external Word/PDF-reader opening NOT VERIFIED)                                                            |
| F15 | `logAuditEvent`                      | BUILT        | `src/services/change.ts`, `src/infra/store.ts`                                        | `tests/unit/services-change.test.ts`                                                                                                                                                        |
| F16 | `trackUnplannedWork`                 | BUILT        | `src/services/change.ts`, `src/ui/screens/ChangesScreen.tsx`                          | `tests/unit/services-change.test.ts`                                                                                                                                                        |
| F17 | `checkScopeChange`                   | BUILT        | `src/core/scope.ts`, `src/services/change.ts`                                         | `tests/unit/core-brief-questions-scope.test.ts`, `tests/unit/services-change.test.ts`, live verdict verified                                                                                |
| F18 | `draftChangeOrder`                   | BUILT        | `src/core/scope.ts`, `src/services/change.ts`                                         | `tests/unit/services-change.test.ts`                                                                                                                                                        |
| F19 | `createClientLink`                   | BUILT        | `src/infra/client-link.ts`, `src/services/share.ts`                                   | `tests/unit/services-share-style.test.ts`, `tests/unit/ui-client-share-i18n.test.ts`, live zero-server-call verified                                                                        |
| F20 | `applyClientReply`                   | BUILT        | `src/services/share.ts`, `src/ui/screens/ClientLinkScreen.tsx`                        | `tests/unit/services-share-style.test.ts`, live Snapshot v2 verified                                                                                                                        |
| F21 | `exportEvidencePack`                 | BUILT        | `src/services/change.ts`, `src/infra/document-adapters.ts`, `src/services/runtime.ts` | `tests/unit/services-change.test.ts`, `tests/unit/document-adapters.test.ts`                                                                                                                |
| F22 | `updateStyleProfile`                 | BUILT        | `src/services/style.ts`, `src/ui/screens/SettingsScreen.tsx`                          | `tests/unit/services-share-style.test.ts`                                                                                                                                                   |
| F23 | `retrieveProjectMemory`              | BUILT        | `src/services/project.ts`                                                             | `tests/property/isolation.property.test.ts`, `tests/unit/services-project.test.ts`                                                                                                          |
| F24 | `quoteReadiness`                     | BUILT        | `src/core/questions.ts`, `src/services/analysis.ts`                                   | `tests/unit/core-brief-questions-scope.test.ts`                                                                                                                                             |
| F25 | `revisionPolicy`                     | BUILT        | `src/core/scope.ts`, `src/services/change.ts`, `src/ui/screens/SettingsScreen.tsx`    | `tests/unit/services-change.test.ts`                                                                                                                                                        |
| F26 | `exportShareBundle`                  | BUILT        | `src/services/share.ts`, `src/ui/screens/ShareImportScreen.tsx`                       | `tests/unit/services-share-style.test.ts` (live second-device browser import NOT VERIFIED in this audit)                                                                                    |
| F27 | `syncPush` and `syncPull` (Round 3)  | NOT BUILT    | None                                                                                  | Scheduled for Round 3 only per BP §7 and §27                                                                                                                                                |

Totals for `F01`-`F27`: **25 BUILT**, **1 PARTLY BUILT** (`F07`), **1 NOT BUILT** (`F27`), **0 NOT VERIFIED**.

### Figure conformance summary (Fig 1 to Fig 10)

| Figure                           | Matches code? | Mismatch / note                                                                                                                                                  |
| -------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fig 1 (Architecture)             | Modified      | Laya Studio replaces Jev; Node 26 ESM Vercel functions; `__general_chats__` bucket; see `fig1_architecture_as_built.png`.                                        |
| Fig 2 (Workflow)                 | Modified      | Landing -> Independent Chat added before Project Home; `Chat History` and `WorkflowGuideBar` added; see `fig2_workflow_as_built.png`.                            |
| Fig 3 (AI fallback & confidence) | Modified      | Updated models, Laya `noul` endpoint, skips `Missing`/empty-quote items; see `fig3_ai_fallback_confidence_as_built.png`.                                         |
| Fig 4 (Label states)             | Matches       | Confirmed/Unclear/Missing enforced in `src/core/label.ts` and `src/core/verify.ts`.                                                                              |
| Fig 5 (Quote-or-Drop verifier)   | Matches       | Exact or `>=95%` fuzzy span, never upgrades, logs drops/downgrades (`src/core/verify.ts`).                                                                       |
| Fig 6 (Change request loop)      | Matches       | Snapshot check -> deterministic amount formula -> audit events (`src/core/scope.ts`, `src/services/change.ts`).                                                  |
| Fig 7 (Client answer link)       | Matches       | `#q=` fragment, zero server requests, `BR1:` reply code, Snapshot `v(n+1)` (`src/infra/client-link.ts`, `src/services/share.ts`).                                |
| Fig 8 (Data model)               | Modified      | Adds `chat_copied_to_project` audit event, `__general_chats__` reserved project ID, `confidence` & `slot?` fields on claims; see `fig8_data_model_as_built.png`. |
| Fig 9 (Encryption & delete)      | Matches       | Non-extractable AES-256-GCM keys in separate `keyring` table; deletes key before rows (`src/infra/crypto.ts`, `src/infra/store.ts`).                             |
| Fig 10 (Module map)              | Matches       | Zero `@/core` or `@/infra` imports in `src/ui/`; zero DOM/network/storage imports in `src/core/`.                                                                |

---

## 9. Changes from the original plan

| Area                     | Planned (BP / Round 1)                                              | As built                                                                                                                                                                                                         | Why changed (source)                                                                                      | File(s)                                                                |
| ------------------------ | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Backend runtime          | Round 1 proposed Python FastAPI + spaCy backend                     | TypeScript static PWA with pure browser core + Vercel Node 26 ESM proxy                                                                                                                                          | BP §1, §26 ("JavaScript and TypeScript static build instead of FastAPI and spaCy"); `ASK_USER.md` `Q-007` | `api/ai.ts`, `api/confidence.ts`, `src/core/`                          |
| Product name             | `BriefReady` (Round 1)                                              | `Briefora`                                                                                                                                                                                                       | BP §1.2, Appendix C (`Q-004` still open for trademark/store checks)                                       | `index.html`, `package.json`, `README.md`                              |
| UI library               | `shadcn/ui` (Radix), `React Router`, `Zustand`, `Tiptap`, `i18next` | `@astryxdesign/core`, `@astryxdesign/theme-neutral`, opt-in `@astryxdesign/theme-butter`, React state/hash routing, plain inputs, custom JSON translator                                                         | `docs/decisions.md` §3, `docs/ui-brief.md` (`Q-001`)                                                      | `src/ui/`, `src/i18n/index.ts`, `package.json`                         |
| Typography               | `Inter` + Noto Sans Tamil + Noto Sans Devanagari                    | Bundled `Figtree` + `Noto Sans Tamil` + `Noto Sans Devanagari` + `system-ui`                                                                                                                                     | `docs/ui-brief.md` (`Q-001`)                                                                              | `src/ui/theme/brieforaTheme.ts`                                        |
| Motion & visual effects  | `150-200 ms` fades only                                             | Added `gsap`, `framer-motion`, `border-beam`, `voice-glow` (respecting `prefers-reduced-motion`)                                                                                                                 | `docs/decisions.md` §3, commits `99a9b86`, `e913a4b`, `19631fe`                                           | `src/ui/screens/LandingScreen.tsx`, `src/ui/screens/RequestScreen.tsx` |
| AI generation models     | `gemini-2.5-flash` and `llama-3.3-70b-versatile`                    | `gemini-3-flash-preview` and `openai/gpt-oss-120b`                                                                                                                                                               | Live probes returned HTTP 404 for original defaults (`ASK_USER.md` `Q-005`)                               | `api/ai.ts`, `.env.example`                                            |
| Confidence scorer        | TypeSafe AI Jev                                                     | Laya Studio `/v1/systemone` (`type: "noul"`, `1,600`-char cap, skip `Missing`); `JEV_*` rollback only                                                                                                            | `ASK_USER.md` `Q-002`, commit `147af4a`, `d23c0b3`                                                        | `api/confidence.ts`, `src/services/analysis.ts`                        |
| PDF exporter library     | `jsPDF` or `pdf-lib`                                                | `pdf-lib` (sanitizes non-WinAnsi Tamil/Devanagari for Helvetica; DOCX preserves full UTF-8)                                                                                                                      | `docs/decisions.md` §3                                                                                    | `src/infra/document-adapters.ts`                                       |
| Extra screens & workflow | Projects, Request, Review, Brief, Changes, Client Link, Settings    | Added `LandingScreen`, independent `Chat` (`__general_chats__`) + `copyChatToProject`, `ProjectHomeScreen`, `ChatHistoryScreen`, `WorkflowGuideBar`, voice dictation (`useChatDictation`), opt-in `Butter` theme | Commits `70a653b`, `e913a4b`, `91aeb6e`, `6c000e8`, `a5f46f3`, `19631fe`                                  | `src/ui/App.tsx`, `src/ui/screens/`                                    |
| Default theme            | OS light/dark                                                       | Default `Light` theme (`localStorage` override)                                                                                                                                                                  | Commit `2660a5c`                                                                                          | `src/ui/components/ThemeToggle.tsx`                                    |
| Rate limiting            | Shared store for production multi-instance use (BP §11.3)           | In-memory per-IP `Map` inside `api/ai.ts`                                                                                                                                                                        | Not yet migrated to shared store (documented in code comment `api/ai.ts:105`)                             | `api/ai.ts`                                                            |
| Secret scanner coverage  | Scan all secret names & key formats                                 | Scans `GEMINI_API_KEY`, `GROQ_API_KEY`, `JEV_API_KEY`, `AIza...`, `gsk_...`; does NOT scan `LAYA_API_KEY` or `lsk_live_...`                                                                                      | Pre-Laya script not updated after Laya migration                                                          | `scripts/check-secrets.mjs`                                            |
| Docs paths               | `docs/blueprint.pdf` and `docs/figures/`                            | Authoritative originals live under `Docs-references/` (`Q-008` open); as-built diagrams added under `docs/figures/as-built/`                                                                                     | `docs/decisions.md` §1, `ASK_USER.md` `Q-008`                                                             | `Docs-references/`, `docs/figures/as-built/`                           |
| Cloud sync (`F27`)       | Round 3 only                                                        | NOT BUILT                                                                                                                                                                                                        | Per BP §7 and §27                                                                                         | None                                                                   |

---

## 10. Data and security

### As-built data model diagram

![As-built Fig 8](../docs/figures/as-built/fig8_data_model_as_built.png)

Vector copy: `docs/figures/as-built/fig8_data_model_as_built.svg`.
Blueprint reference (unchanged): `Docs-references/blueprint-figures/fig8_data_model.png`.

Tables in `briefora-db` v1 (`src/infra/store.ts`): `keyring`, `projects`, `requests`, `claims`, `snapshots`, `changeRequests`, `auditEvents` (12 event types including `chat_copied_to_project`), and unlinked device-wide `styleProfile` (`id: 'device'`).

| Check                                      | Status                  | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Per-project AES-256-GCM encryption         | PASS                    | `src/infra/crypto.ts:11,68,78`: non-extractable keys (`extractable: false`), fresh 96-bit random IV per write, separate `keyring` table (`src/infra/store.ts:219,231`). Tested in `tests/unit/crypto-store.test.ts`.                                                                                                                                                                                                                                                                              |
| Permanent delete (crypto-shredding)        | PASS                    | `src/infra/store.ts:439-441`: `db.keyring.delete(projectId)` runs before deleting project rows. Tested in `tests/unit/crypto-store.test.ts`.                                                                                                                                                                                                                                                                                                                                                      |
| Project isolation                          | PASS                    | `tests/property/isolation.property.test.ts` passes; live `applyClientReply` rejects reply codes with mismatched `projectId` (`src/services/share.ts:222`).                                                                                                                                                                                                                                                                                                                                        |
| Share-link warning                         | PASS                    | `src/services/share.ts:43-44` & `src/ui/screens/ShareImportScreen.tsx:229`: displays warning `"Anyone with the share bundle and link (containing the decryption key after #) can read this project."`. Confirmed live in `docs/screenshots/share-import-1280.png`.                                                                                                                                                                                                                                |
| Content Security Policy (CSP)              | PASS (with note)        | `vercel.json` and `index.html` enforce `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self' https://api.laya.studio; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`. Note: `frame-ancestors 'none'` is applied via HTTP header (`vercel.json`) only, as browsers ignore it in `<meta>`. Also includes `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. |
| Key-exposure check (`dist/` & live assets) | PASS (with scanner gap) | `npm run check:secrets` exited `0`; live scan of downloaded JS/CSS assets against `GEMINI_API_KEY`, `GROQ_API_KEY`, `LAYA_API_KEY`, `JEV_API_KEY`, `AIza...`, `gsk_...`, and `lsk_live_...` returned `0` matches; `0` `VITE_` references in `src/`. Gap: `scripts/check-secrets.mjs` omits `LAYA_API_KEY` and `lsk_live_...`.                                                                                                                                                                     |
| Server log check (no body logging)         | PASS                    | `api/ai.ts:32-40,90` logs only `{ endpoint, method, status, duration_ms, task?, provider?, code? }`. Verified by `tests/property/no-body-logging.property.test.ts` and earlier Vercel runtime logs check.                                                                                                                                                                                                                                                                                         |
| Outbound PII masking                       | PASS                    | `src/services/analysis.ts:441,458,505,512` masks client text, outbound project memory, points, and quotes before any `/api/ai` or `/api/confidence` call.                                                                                                                                                                                                                                                                                                                                         |

---

## 11. Test results

| Command                                                                             | Result       | Details / counts                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run typecheck` (`tsc -b --noEmit`)                                             | PASS         | Exit code `0`.                                                                                                                                                                                                                                                                                                                                                     |
| `npm run lint` (`eslint .`)                                                         | PASS         | Exit code `0`, `0` errors, `32` `react-refresh/only-export-components` warnings.                                                                                                                                                                                                                                                                                   |
| `npm run format:check` (`prettier --check .`)                                       | FAIL         | Exit code `1`. 5 files unformatted: `README.md`, `src/ui/App.tsx`, `src/ui/components/WorkflowGuideBar.tsx`, `src/ui/screens/ProjectsScreen.tsx`, `src/ui/screens/RequestScreen.tsx`.                                                                                                                                                                              |
| `npm run test` (`vitest run`)                                                       | PASS         | Exit code `0`. `23/23` test files passed, `176/176` tests passed (unit, property, and starter gold benchmark).                                                                                                                                                                                                                                                     |
| `npm run test:e2e` (`playwright test`)                                              | FAIL         | Exit code `1`. Missing Playwright Chromium binary `chromium_headless_shell-1260` on host (host has `chromium-1255` only). In addition, `tests/e2e/smoke.spec.ts` asserts outdated UI strings (`Quick Brief` and `getByPlaceholder(/Paste a client request/)`, whereas Astryx `ChatComposer` renders a `contenteditable` `role="textbox"` named `"Message input"`). |
| `npm run build` (`tsc -b --noEmit && vite build && node scripts/check-secrets.mjs`) | PASS         | Exit code `0`.                                                                                                                                                                                                                                                                                                                                                     |
| `npm run check:secrets`                                                             | PASS         | Exit code `0` (`Secret scan passed`).                                                                                                                                                                                                                                                                                                                              |
| Lighthouse CI (mobile & desktop)                                                    | NOT VERIFIED | `lighthouse` CLI is not installed globally or in `node_modules`, and `.github/workflows/ci.yml` has no Lighthouse job.                                                                                                                                                                                                                                             |

Failing checks count: **2** (`npm run format:check`, `npm run test:e2e`).
Unverified checks count: **1** (Lighthouse CI).

---

## 12. Gold set

BP §24 requires at least **30 anonymised requests per language**, double-labelled by two people with a third resolving disagreements, reporting real precision and recall per language.

**The full gold set is NOT complete.** Only a starter invariant benchmark exists at `tests/gold/multilingual-benchmark.test.ts` with **3 samples per language (15 total)**.

Measured starter benchmark output from `npm run test`:

| Language   | Samples (vs 30 required) | `langMatches` | Confirmed | Unclear | Missing | `unverifiedConfirmed` | Labeller agreement | Precision    | Recall       |
| ---------- | ------------------------ | ------------- | --------- | ------- | ------- | --------------------- | ------------------ | ------------ | ------------ |
| `en`       | 3                        | 3             | 14        | 7       | 15      | 0                     | NOT VERIFIED       | NOT VERIFIED | NOT VERIFIED |
| `ta`       | 3                        | 3             | 5         | 4       | 22      | 0                     | NOT VERIFIED       | NOT VERIFIED | NOT VERIFIED |
| `tanglish` | 3                        | 3             | 11        | 5       | 19      | 0                     | NOT VERIFIED       | NOT VERIFIED | NOT VERIFIED |
| `hi`       | 3                        | 3             | 3         | 6       | 23      | 0                     | NOT VERIFIED       | NOT VERIFIED | NOT VERIFIED |
| `hinglish` | 3                        | 2             | 5         | 8       | 20      | 0                     | NOT VERIFIED       | NOT VERIFIED | NOT VERIFIED |

Note: `unverifiedConfirmed: 0` across all 15 starter samples confirms the Quote-or-Drop invariant holds. Lexicon entry counts: `en.json` (16), `ta.json` (12), `tanglish.json` (10), `hi.json` (12), `hinglish.json` (9).

---

## 13. Performance

| Measure                                               | BP §19 Target                        | Measured value                                                                                                                                        | Status                                                 |
| ----------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Initial bundle size (all JS/CSS in `dist/index.html`) | `< 250 KB` gzipped                   | `2,846.52 KB` raw / **`825.18 KB` gzipped**                                                                                                           | FAIL (exceeds target by `575.18 KB` gz)                |
| Lazy-loaded parsers/exporters                         | Loaded only when used                | `pdfjs-dist` (`450.87 KB` + worker `1,271.92 KB`), `mammoth`/`docx`/`pdf-lib` (`435.67 KB`, `312.18 KB`, `180.63 KB`) excluded from `dist/index.html` | PASS                                                   |
| Rule-only analysis of ~500 words                      | `< 100 ms` on mid-range phone        | `19.35 ms` avg over 50 runs (`522` words) on desktop Node.js (`v24.14.1`)                                                                             | NOT VERIFIED on mid-range phone (desktop Node only)    |
| First load LCP                                        | `< 2.5 s` on mid-range phone over 4G | Not measured (Lighthouse unavailable)                                                                                                                 | NOT VERIFIED                                           |
| Interaction to next paint (INP)                       | `< 200 ms`                           | Not measured (Lighthouse unavailable)                                                                                                                 | NOT VERIFIED                                           |
| Lighthouse accessibility (BP §23 P13)                 | `>= 95`                              | Not measured (Lighthouse unavailable)                                                                                                                 | NOT VERIFIED                                           |
| Offline core operation                                | Projects, rules, briefs work offline | Rule-only analysis and `#q=` client link verified without API calls; PWA plugin configured in `vite.config.ts`                                        | PASS (rule-only & `#q=`)                               |
| Layout from 360-390 px to desktop                     | Zero horizontal scroll               | `scrollWidth === clientWidth` on all 6 screens at `1280` px and `390` px (`360` px not separately captured in this audit)                             | PASS at `390` px and `1280` px (`360` px NOT VERIFIED) |

Initial bundle breakdown (`dist/index.html`):

- `assets/astryx-vendor-BPe4Y-uT.js`: `1,285.48 KB` raw / `407.45 KB` gz
- `assets/index-DQZupafV.js`: `502.91 KB` raw / `147.75 KB` gz
- `assets/motion-vendor-CLRELPgh.js`: `272.12 KB` raw / `100.91 KB` gz
- `assets/astryx-vendor-D_GhDasd.css`: `464.50 KB` raw / `84.62 KB` gz
- `assets/data-vendor-Bx0H-sYc.js`: `152.44 KB` raw / `44.48 KB` gz
- `assets/effects-vendor-BFn-83RW.js`: `144.62 KB` raw / `34.38 KB` gz
- `assets/index-Dcq_NWxh.css`: `24.45 KB` raw / `5.60 KB` gz

---

## 14. Known limitations

- **Initial bundle size (`825.18 KB` gz):** Exceeds the BP §19 target (`< 250 KB` gz), largely due to `@astryxdesign/core` JS/CSS (`492.07 KB` gz combined) and `motion-vendor` (`100.91 KB` gz).
- **Incomplete gold set:** Only 3 starter samples per language exist instead of 30 double-labelled requests per language; precision, recall, and labeller agreement are not measured (`F07` marked `PARTLY BUILT`).
- **Laya confidence thresholds uncalibrated:** Default gating thresholds (`0.80` / `0.50`) have not been re-derived on labelled data using Laya's `noul` scores.
- **Incomplete Tamil and Hindi UI translations:** `src/i18n/ta.json` has `68` `TODO(i18n)` entries and `src/i18n/hi.json` has `68` `TODO(i18n)` entries (`136` total); `src/i18n/en.json` has `0`.
- **PDF Unicode limitation:** `pdf-lib` uses Helvetica with WinAnsi sanitization, so Tamil/Devanagari scripts are sanitized in exported PDFs; `.docx` exports preserve full UTF-8.
- **Formatting check failure:** 5 files fail `npm run format:check` (`README.md`, `src/ui/App.tsx`, `src/ui/components/WorkflowGuideBar.tsx`, `src/ui/screens/ProjectsScreen.tsx`, `src/ui/screens/RequestScreen.tsx`).
- **E2E suite stale and browser missing:** `npm run test:e2e` fails locally due to missing Playwright `chromium_headless_shell-1260`; `tests/e2e/smoke.spec.ts` asserts outdated labels (`Quick Brief` and textarea placeholder).
- **Lighthouse metrics not measured:** `lighthouse` CLI and CI job are absent (LCP, INP, accessibility `>= 95` all `NOT VERIFIED`).
- **Secret scanner gap:** `scripts/check-secrets.mjs` does not include patterns for `LAYA_API_KEY` or `lsk_live_...`.
- **Single-instance rate limiter:** `api/ai.ts` uses an in-memory per-IP `Map`, which resets per serverless instance/cold start.
- **Not manually verified externally:** Opening exported `.docx` / `.pdf` files in desktop Word / PDF reader, live second-device `#share=` import, `360` px viewport width (tested at `390` px), mid-range phone timing for 500-word analysis, demo video URL, and CI run URL.
- **Cloud sync (`F27`):** Not built (Round 3 only).
- **One transient 404 console error:** Logged once during multi-step desktop audit run (`notFoundUrls: []` on follow-up run).

---

## 15. Open questions

From `ASK_USER.md` (entries with blank `Answer:`):

| ID      | Raised by    | BP Ref                          | Question                                                                                                           | Blocked                                                          |
| ------- | ------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| `Q-004` | Product Lead | BP §1.2, §29 item 3, Appendix C | Confirm final product name ("Briefora" or another name) after domain, Play Store, App Store, and trademark checks. | Final branding, PWA manifest app name, Round 2 submission title. |
| `Q-008` | Product Lead | `AGENTS.md` §0, BP §22          | Keep `Docs-references/` as the sole location for blueprint/figures or mirror them into `docs/`.                    | Nothing blocked.                                                 |

Additional open item in BP §29 not tracked in `ASK_USER.md`:

- **BP §29 item 6:** "Roles confirmed by all four members" — NOT VERIFIED / unconfirmed in repository docs.

---

## 16. Round 2 submission checklist (BP §26)

| Item                                   | Requirement                                                                          | Value / Evidence                                                                                       | Status                            |
| -------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | --------------------------------- |
| Working project link                   | Opens without sign-in, tested in private window, core workflow works without help    | https://usebriefora.vercel.app/                                                                        | PASS                              |
| Source code repository link            | Public, readable without sign-in                                                     | https://github.com/prince-s19/Briefora (anonymous accessibility not probed via browser in this audit)  | NOT VERIFIED (public HTTP access) |
| Updated project PDF                    | Includes changes made to original plan                                               | `reports/Briefora_Round2_Final_Report.pdf`                                                             | PASS                              |
| List of completed features             | From BP §7, marked built or not built                                                | Section 8 of this report (`25` BUILT, `1` PARTLY BUILT, `1` NOT BUILT)                                 | PASS                              |
| Technology and implementation details  | BP §11, §14, §15, §17, §21                                                           | Sections 5, 7, 9, and 10 of this report                                                                | PASS                              |
| Explanation of changes to Round 1 plan | JS/TS static build instead of FastAPI/spaCy; browser engine; AI proxy only; new name | Section 9 of this report                                                                               | PASS                              |
| Three major improvements for Round 3   | BP §27 real features                                                                 | Section 17 of this report                                                                              | PASS                              |
| Names and roles                        | BP §23 roles confirmed by team                                                       | Not listed/confirmed in repository docs (BP §29 item 6 open)                                           | NOT VERIFIED                      |
| Test every link in a private window    | Project link, repository link, PDF link                                              | Live app link tested in fresh context; repo link and hosted PDF link not opened anonymously in browser | PARTLY VERIFIED                   |

---

## 17. Round 3 plan (BP §27)

| #   | Improvement                         | Scope (from BP §27)                                                                                                                                    | Status                                                                                                                    |
| --- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| 1   | Scope Guardian agent                | Agent with tools (get snapshot, diff scope, find quote, draft change order), user approval required, limit of 5 steps per run, every tool call logged. | NOT BUILT (Round 3 only)                                                                                                  |
| 2   | Accounts and encrypted sync (`F27`) | Optional sign-in, passkey, encrypted project versions on server, conflict view; server returns ciphertext only.                                        | NOT BUILT (Round 3 only)                                                                                                  |
| 3   | Mixed-language accuracy             | Expanded lexicons, spelling-variant normalisation, measured gold set (`>=30`/language), and in-app language-fix button.                                | NOT BUILT (starter 5 lexicons and 3-sample/language invariant test only; full gold set and language-fix button not built) |
