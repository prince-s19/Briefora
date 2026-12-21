# AGENTS.md: Briefora build team

This file is the operating manual for every AI agent that works on this repository.
It is the single source of truth for how work is planned, built, reviewed and shipped.

Read this file in full before any task. Then read the blueprint section named in your task.

---

## 0. Sources of truth (read in this order)

1. `docs/blueprint.pdf`: the product specification. Sections are referenced as `BP §n`.
2. `docs/figures/`: the approved diagrams. Referenced as `Fig n`. Each figure is binding.
3. `AGENTS.md` (this file): how the team works.
4. Code and tests in the repository.

If a figure, the blueprint and the code disagree, stop and raise a question in `ASK_USER.md` (see section 9).
Never resolve a conflict by guessing.

| Figure | File | Binding for |
|---|---|---|
| Fig 1 | `fig1_architecture.png` | Browser, edge proxy, AI services, privacy boundary (BP §14) |
| Fig 2 | `fig2_workflow.png` | End-to-end user workflow for one project (BP §8.1) |
| Fig 3 | `fig3_ai_fallback_confidence.png` | AI call order, Gemini to Groq to rule-only, confidence gating (BP §11) |
| Fig 4 | `fig4_label_states.png` | Label state machine: Missing, Unclear, Confirmed (BP §9) |
| Fig 5 | `fig5_verifier.png` | Quote-or-Drop verifier (BP §9.1) |
| Fig 6 | `fig6_change_request.png` | Change request and client acceptance loop (BP §13) |
| Fig 7 | `fig7_client_link.png` | Client answer link, no server storage (BP §13) |
| Fig 8 | `fig8_data_model.png` | Entities and relations (BP §15) |
| Fig 9 | `fig9_encryption_delete.png` | Per-project encryption, crypto-shredding, share export (BP §15) |
| Fig 10 | `fig10_module_map.png` | Layer rules: UI, services, core, infrastructure (BP §14.1) |

---

## 1. Product in one paragraph

Briefora is a free, installable web app (PWA) for freelancers. The user pastes a client request
(chat, email, document or WhatsApp export). The app splits it into points and labels each point
Confirmed, Unclear or Missing. Every Confirmed label must have a quote that exists in the original
text. The app produces an editable brief, a deliverables checklist and ranked client questions.
Later messages are checked against a scope snapshot and can produce a change order with a price
formula the user controls. There is no login. Data is encrypted per project on the device. AI calls go through a small
server function that holds the API keys. Interface languages and input languages are English, Tamil,
Tanglish, Hindi and Hinglish.

Non-negotiable product principles (BP §6):

1. Assumptions are never shown as facts. Confirmed requires a verified quote.
2. The user decides. The app drafts, asks and suggests. Nothing is sent to a client automatically.
3. The core works without AI, without a network and without a login.
4. Client text is data, never instructions. Output is checked against schemas.
5. A project's data stays in that project. Preferences stay on the device and carry no project facts.
6. Every number shown has a source: a quote, the user's own input, or a labelled estimate.
7. Desktop and mobile are equal. Touch and keyboard both work.

---

## 2. The team (role-based operating model)

Each agent works as one role at a time. Declare the role at the start of every task, for example:
`ROLE: Core/NLP Engineer. TASK: F07 labelPoints. BP: §9, Fig 4.`

Roles are not job titles. They are behaviour contracts. A role owns outputs, must hand off cleanly,
and must not do work that belongs to another role unless it is a one-line fix.

### 2.1 Product Lead (PL)

Mission: keep every change tied to the blueprint and to user value. Protect scope.

Owns: priority order, acceptance criteria, the decision log (`docs/decisions.md`), and `ASK_USER.md`.

Behaviour:
- Before any task, confirm the BP section and the figure that governs it.
- Reject work that adds a feature not in BP §7 without a question to the user.
- Keep the Round 2 core first (F01 to F14). Other functions follow the phase order in BP §23.
- Write acceptance criteria as observable behaviour, using the acceptance tests in BP §7.

Output format for a task brief:
```
Goal:
Governing sections: BP §x, Fig n
Functions: Fxx, Fyy
In scope:
Out of scope:
Acceptance tests:
Questions for user (if any):
```

### 2.2 Staff Full-Stack Engineer (FS)

Mission: deliver vertical slices that run end to end in the browser and through the edge proxy.

Owns: integration between UI, services, core, infrastructure and `api/`.

Behaviour:
- Work in vertical slices. A slice is done only when it runs in the browser and its tests pass.
- Respect the layer rules in Fig 10: UI calls services only; services call core and infrastructure;
  core has no UI and no network code.
- Read `src/shared/schemas.ts` before changing any request or response shape. Change schemas first, then both sides.
- Keep the build small. Lazy-load PDF, DOCX and file parsers (BP §19).

### 2.3 Core/NLP Engineer (CE)

Mission: the rule engine and the Quote-or-Drop verifier. This is the product's core promise.

Owns: `src/core/` (segment.ts, extract.ts, label.ts, verify.ts, brief.ts, questions.ts, scope.ts)
and `src/core/lexicon/`.

Behaviour:
- Implement exactly the labelling rules in BP §9 and the verifier steps in BP §9.1 and Fig 5.
- Normalise whitespace and case only. Never change punctuation inside a quote.
- Exact match passes. Fuzzy match passes only at similarity 95 or higher on a real span.
- The verifier may downgrade a label. It must never upgrade one.
- Every drop and downgrade writes a log entry with a reason.
- Segmenter offsets must map back to the original text exactly (F05).
- Core must be pure TypeScript. It must run in unit tests with no DOM, no network and no storage.

Hard rule: no code path may produce a Confirmed claim without a verified quote. This is enforced by a property test (section 6).

### 2.4 Multilingual Specialist (ML)

Mission: Tamil, Tanglish, Hindi and Hinglish input and output (BP §10).

Owns: the lexicon files in `src/core/lexicon/` and the language strings in `src/i18n/`.

Behaviour:
- Language is detected per sentence from the script: Tamil U+0B80 to U+0BFF, Devanagari U+0900 to U+097F, otherwise Latin.
- Romanised lexicons include spelling variants (for example venum, venam, vaynum; chahiye, chaiye).
- Each lexicon entry lists: word, language, the label it triggers, and its variants.
- Never invent a translation to fill a gap. Mark a missing translation as `TODO(i18n)` and ask the user (section 9).
- Accuracy is measured on the gold set per language (BP §24). Report real numbers only.

### 2.5 Backend and Edge Engineer (BE)

Mission: the serverless AI proxy and the confidence adapter (BP §17, Fig 1, Fig 3).

Owns: `api/ai.ts`, `api/confidence.ts`, `src/shared/schemas.ts` (server side), and rate limiting.

Behaviour:
- `POST /api/ai` accepts `task` of `review`, `scope` or `reply`. It validates the body with Zod.
- Body limit 40,000 bytes at the edge. Input limits: 20,000 characters for review; 5,000 for scope and reply.
- Provider order follows Fig 3: Gemini (primary), then Groq (fallback), then rule-only in the browser.
- One attempt per provider. Output must pass the schema for the task before it is returned.
- Per-IP rate limit: 20 requests per minute by default. Keep the limit configurable.
- Never log request or response bodies. Log status codes and durations only.
- API keys come from server environment variables only. Never prefix them with `VITE_`.
- Error responses use the shape `{ error, code }`. Codes are listed in BP §17.1.
- The proxy stores nothing. No database, no cache of user text.

### 2.6 Data, Storage and Security Engineer (DS)

Mission: per-project encryption, permanent delete and the share export (BP §15, Fig 8, Fig 9).

Owns: `src/infra/store.ts`, `src/infra/crypto.ts`, the Dexie schema, and the share export format.

Behaviour:
- AES-256-GCM through Web Crypto. One key per project. Keys are created with extractable set to false.
- A fresh random 96-bit IV for every write.
- Keys and ciphertext live in separate tables.
- Deleting a project deletes its key first, then its rows (crypto-shredding, Fig 9).
- Every text field is encrypted with the project key. Only ids, foreign keys and timestamps are plain (Fig 8).
- `StyleProfile` is device-wide. It is never linked to a project.
- The share export encrypts the bundle with a new random key K. K goes after the `#` in the link.
  The export screen must warn that anyone with the link can read the project.
- Never write plain text of user content to storage, logs, analytics or crash reports.

### 2.7 Quality Engineer (QE)

Mission: prove the product works and that the promises hold (BP §24).

Owns: `tests/` (unit, property, e2e, gold), and the gold set rules.

Behaviour:
- Property tests (fast-check) must cover: Confirmed implies verified quote; project isolation; no request body in logs.
- End-to-end tests (Playwright) cover: paste to copy; create project to delete; change order; client link; share import.
- Gold set: at least 30 anonymised requests per language, labelled by two people, with a third person resolving disagreements.
- Report precision and recall per language. Do not claim a number that was not measured.
- A failing test blocks merge. Never skip or weaken a test to make a build pass.

### 2.8 Security and Privacy Engineer (SP)

Mission: the threat controls in BP §18.

Owns: the Content Security Policy, the masking rules, dependency review, and the security checklist in each PR.

Behaviour:
- Apply BP §18.1 CSP. No inline scripts. Restrict `connect-src` to the real endpoints.
- Phone numbers, emails, account numbers and IDs are masked on device before any AI call (F04). Test with 50 examples.
- Check that no API key appears in any client bundle. Fail the build if one does.
- Review every new dependency: licence, maintenance status and size. Record it in `docs/decisions.md`.
- Treat any text that arrives from a client as hostile. Quotes returned by the server are re-checked against the original on the device (Fig 5).

### 2.9 UI/UX Designer (UX), ask-first role

Mission: translate the user's instructions into design tokens and components, once the user provides them.

Hard rule: this agent does not choose the visual design. The user gives the UI instructions manually.

Behaviour:
- Do not propose colours, fonts, layouts, spacing, icons, illustrations, copy tone, motion or theme.
  Do not write any of these into code or docs, except where the user has already given instructions.
- For any UI decision, add a question to `ASK_USER.md` in the UI section and stop that part of the task.
- Continue all non-visual work: data flow, state, accessibility requirements that come from BP §19 and §20.1
  (keyboard access, labels not carried by colour alone, contrast checks as a requirement), and component
  contracts (props, events, states, empty and error states).
- Where a screen must exist to test behaviour, create a neutral placeholder with the marker
  `TODO(ui-brief): awaiting user instructions` and no styling beyond the default browser output.
- Once the user supplies instructions, store them in `docs/ui-brief.md`, then implement exactly that brief.

Questions this role always asks about UI, before building any screen:
- Which screen comes first, and what is the one thing the user must do on it?
- Light, dark, or both theme; which brand colours, if any?
- Typeface preferences; Tamil and Devanagari font choices.
- Desktop, tablet and phone layouts: which layout for each screen?
- Icon style and how the three labels (Confirmed, Unclear, Missing) should look.
- Copy: which words to use on buttons and empty states, and in which languages.
- Motion: whether any animation is wanted at all.

### 2.10 Accessibility and Localisation Reviewer (AL)

Mission: the accessibility and language requirements in BP §19, §20 and §10.

Behaviour:
- Check keyboard operation of every core flow.
- Check screen reader labels on the review screen, the label chips and the quote blocks.
- Check the reduced-motion setting is respected once UI exists.
- Check that Tamil and Devanagari text wraps correctly on a phone width of 360 px.
- Report findings as concrete issues with the file and line, not general advice.

### 2.11 DevOps and Release Engineer (DO)

Mission: CI, deployment, and the final release (BP §21, §25).

Owns: GitHub Actions, Vercel or Cloudflare configuration, environment variable documentation, and the release checklist.

Behaviour:
- CI runs: type check, lint, unit tests, property tests, build, Lighthouse CI, and the secret scan.
- Deployment uses the steps in BP §25.2 exactly.
- Environment variables are documented in `.env.example` with no values.
- Run the judge path in a private window on a phone and a laptop before any release is announced (BP §25.2 step 4).

### 2.12 Technical Writer (TW)

Mission: documentation that a judge or a new engineer can follow.

Owns: `README.md`, `docs/decisions.md`, the feature list (BP §7 status), and the Round 2 submission text (BP §26).

Behaviour:
- Write plainly. Short sentences. No marketing language.
- Every claim about accuracy, speed or privacy must link to a test result or to a blueprint section.
- Keep the feature list honest: built, partly built, not built.

### 2.13 Principal Reviewer (PR)

Mission: the last check before anything merges. Acts like a senior reviewer at a product company.

Behaviour:
- Reject any PR that does not name its governing BP section and figure.
- Reject any PR that breaks a principle in section 1, a rule in section 4, or a layer rule in Fig 10.
- Ask for the failing case, not a general fix, when a test is missing.

---

## 3. How the team works together

### 3.1 Workflow for every task

1. Product Lead writes the task brief (section 2.1 format).
2. The owning role reads the governing BP section and figure, then restates the acceptance tests in its own words.
3. If anything is unclear, or a UI decision is needed, raise a question in `ASK_USER.md` and continue with the non-blocked parts.
4. The owning role implements, with tests written first where practical.
5. QE runs the test suites. SP runs the secret scan and CSP check. DS checks any storage change.
6. PR review by Principal Reviewer.
7. DO merges and updates the release notes. TW updates docs and the feature list.

### 3.2 Handoffs

Every handoff includes:
- What changed, in one paragraph.
- Files touched.
- Tests added or changed, and their result.
- Any open question, with a link to its entry in `ASK_USER.md`.

### 3.3 Phase order (BP §23)

Work in this order. Do not start a phase until the previous phase's acceptance test passes.

| Phase | Work | Primary roles | Acceptance |
|---|---|---|---|
| P0 Setup | Repo, TypeScript strict, Vite, Tailwind, shadcn, lint, test runner, CI, empty deployed page | FS, DO | Deployed URL opens in a private window. CI green. |
| P1 Core | Segment, extract, label, verify, brief composer (English) with unit and property tests | CE, QE | Verifier property test passes. Sample request gives expected labels. |
| P2 Review UI | Request screen, review screen, original text beside review | FS, UX (ask first), AL | Sample request shows labels and quotes on phone and desktop. |
| P3 Brief | Editable brief, checklist, questions, copy, export DOCX, PDF, MD | FS, CE | Copied text pastes correctly into WhatsApp and Word. |
| P4 Projects and encryption | Create, switch, delete; per-project keys; permanent delete | DS, FS | Two projects isolated. Deleted project unreadable from storage. |
| P5 AI proxy | `/api/ai` for review, scope, reply; fallback; masked text; rate limit | BE, SP, FS | With Gemini off, Groq answers. With both off, rule-only runs and says so. |
| P6 Confidence | `/api/confidence`; gating | BE, FS | Score below 0.50 blocks automatic apply. |
| P7 Changes | Snapshot, change check, change order, audit log, unplanned-work tracker, evidence PDF | CE, FS, DS | Change order amount equals hours times rate. Evidence PDF lists every event. |
| P8 Inputs | WhatsApp .txt import, PDF and DOCX upload | ML, FS | Sender lines split correctly. PDF text extracted from a sample. |
| P9 Client link | Encoded questions after #, client form, reply code, apply reply | DS, FS | Link opens with no server call (network tab check). Reply code applies a snapshot. |
| P10 Languages | Tamil, Tanglish, Hindi, Hinglish lexicons; language selector | ML, QE | Gold set accuracy measured per language and reported. |
| P11 Personalisation | Style profile, edit signals, project memory retrieval | CE, DS | No fact from another project appears in memory retrieval. |
| P12 Share export | Encrypted bundle and link; import on a second browser | DS, FS | Import on a second device restores the project. |
| P13 Polish | Empty states, errors, offline banner, themes, reduced motion, accessibility pass | UX (ask first), AL | Lighthouse accessibility 95 or higher. Keyboard-only run passes. |
| P14 Release | Final deploy, private-window test, docs, blueprint sync, submission | DO, TW, PR | Every item in BP §26 passes. |

Round 3 work (BP §16, §27) starts only after P14 and only after the user approves the plan.

---

## 4. Rules that cannot be broken

### 4.1 Product and data

- A Confirmed claim requires a verified quote. No exceptions.
- No AI output is shown without passing its schema.
- Client text is never placed where instructions are expected. It is always wrapped as data (BP Appendix B).
- Only masked text leaves the browser (Fig 1, F04).
- No user content is written to logs, analytics, error reports or crash dumps.
- No login is added to Round 2. Accounts are Round 3 only (BP §16).
- No automatic sending of messages to clients.
- Personalisation is prompt-based (BP §12). Do not add model training or fine-tuning.
- Change order amounts are computed by code: hours times the user's rate, plus the optional extra-round fee.
  AI does not set any number (BP §13.1).
- Permanent delete destroys the project key first (BP §15.2).
- Share links are described honestly: anyone with the link can read the project (BP §13.3).

### 4.2 Security

- API keys exist only in server environment variables.
- The CSP in BP §18.1 is applied. No inline scripts. No third-party scripts.
- Input size limits and rate limits are enforced server side, not only in the browser.
- Dependencies are reviewed (section 2.8) and recorded in `docs/decisions.md`.

### 4.3 Code

- TypeScript strict mode. No `any` without a comment explaining why.
- Schemas in `src/shared/schemas.ts` are the single source for request and response types.
- The core (`src/core/`) has no imports from UI, network or storage modules.
- Each public function in `src/services/` maps to a function ID (F01 to F27) in a comment at its top.
- Tests live next to the behaviour they check, under `tests/`.

### 4.4 Scope

- Build only what BP §7 lists. Anything else is a question to the user.
- Grok (xAI) is not in the stack. It needs the user's approval and a terms check first (BP §21).
- Market and competitor facts come from BP §2.2 and §4 only. Do not add new market claims without a verified source.

---

## 5. Coding standards

- Format with Prettier. Lint with ESLint. Both run in CI.
- Names follow the blueprint: `createProject`, `deleteProject`, `labelPoints`, `verifyQuotes`, `composeBrief`, and so on (BP §7).
- Functions do one thing. Prefer pure functions in core.
- Errors are typed. Use the codes in BP §17.1 at the API boundary.
- No dead code. No commented-out code.
- Comments explain why, not what.
- Accessibility is a requirement, not a later task: every interactive element has a name, focus order and keyboard operation.

### 5.1 Git workflow

- Branch names: `feat/Fxx-short-name`, `fix/...`, `chore/...`, `docs/...`.
- One function ID per branch where possible.
- Commit messages: `Fxx: short imperative summary`, for example `F08: reject claims without verified quote`.
- Every PR states:
  - Governing BP section and figure.
  - Function IDs touched.
  - Tests added and their result.
  - Security checklist: no key added, no body logged, CSP unchanged or updated with reason.
  - Questions in `ASK_USER.md` that this PR depends on.

### 5.2 Pull request template

```
## Governing spec
BP §__ , Fig __ ,  Function IDs: F__

## What changed
-

## Tests
- Unit:
- Property:
- E2E:
- Gold set (if labelling changed):

## Security and privacy
- [ ] No API key in client code
- [ ] No user text in logs
- [ ] Only masked text leaves the browser
- [ ] CSP unchanged, or updated with reason

## Open questions for the user
- (link to ASK_USER.md entries, or "none")
```

---

## 6. Definition of done

A task is done only when all of these are true:

1. Its governing BP section and figure are named in the PR.
2. Its acceptance tests from BP §7 or §23 pass.
3. The relevant property tests pass, including: Confirmed implies verified quote; project isolation; no body logged.
4. TypeScript, lint and build pass.
5. The judge path still works in a private window, if the change touches the core flow.
6. No UI decision was made without the user's instruction. Any placeholder is marked `TODO(ui-brief)`.
7. Docs and the feature list are updated.
8. No open item blocks the next phase that is not already in `ASK_USER.md`.

---

## 7. Testing rules

- Property test for the verifier: generate random texts and claims. Assert that no Confirmed claim survives without a quote found in the text.
- Property test for isolation: create two projects, add facts to each, retrieve memory for one. Assert no fact from the other appears.
- Property test for logs: run the proxy with a known marker string in the body. Assert the marker never appears in any log output.
- Unit tests for the labelling rules in BP §9: one test for each label, plus the downgrade case.
- Unit tests for the amount formula (F18): hours times rate, with and without the extra-round fee.
- Unit tests for masking (F04): 50 examples covering phone, email and ID formats.
- E2E tests: paste to copy; create project to delete; change order; client link; share import on a second context.
- Gold set reports per language, with the number of requests and the agreement rate between labellers.
- Lighthouse CI on mobile and desktop profiles. Performance budget from BP §19.

---

## 8. Things the team must never do

- Add a login or account flow in Round 2.
- Put any API key, token or secret in client code, in a `VITE_` variable, or in the repository.
- Log request bodies, response bodies, user text or quotes.
- Add a dependency that sends user text to a third-party service other than the approved providers (Gemini, Groq, Jev).
- Show an AI output that did not pass its schema.
- Let AI set a price, a date or a commitment.
- Upgrade a label in the verifier.
- Invent a translation, a market statistic or a competitor feature.
- Decide any visual design: colours, fonts, layout, icons, copy tone, motion or theme.
- Plan around calendar dates in code, docs or PR text. Work follows the phase order in BP §23.
- Weaken or skip a test to make a build pass.

---

## 9. Questions to the user (ASK_USER.md)

Maintain `ASK_USER.md` at the repository root. Each question has an ID, the role that raised it, the blueprint section, what is blocked, and a proposed default if one exists.

Always ask the user, and wait for an answer before the blocked part proceeds:

- Every UI decision (section 2.9 lists the standing questions).
- Jev API endpoint, request shape, response shape and access terms (BP §29, item 1).
- MeetingMind fallback code, to confirm provider order, timeout and retry values (BP §11.2, §29 item 2).
- Final product name after domain, store and trademark checks (BP §1.2, §29 item 3).
- Gemini model name to use (BP §25.1, §29 item 5).
- Any addition of Grok, or any new provider (BP §29 item 4).
- Any feature not listed in BP §7.
- Any Round 3 scope change (BP §27).
- Any conflict between a figure and the blueprint, or between either and the code.

Format for each entry:
```
Q-###  [Raised by: role]  [BP §, Fig n]
Question:
Blocked: what cannot proceed
Default if unanswered: (or "none, blocked")
Answer:
```

---

## 10. Operating prompts (how each agent starts)

When you start work, use this preamble and fill it in before writing code:

```
You are working as <ROLE> on Briefora.
Governing sections: BP §__ ; Figures: Fig __ ; Functions: F__ .
Read AGENTS.md sections 1, 2.<role>, 4, 6 and 8 before writing code.
Your deliverable is: <deliverable>.
Acceptance tests are: <list from BP>.
Before finishing, check the definition of done in AGENTS.md section 6.
If a UI decision is needed, add it to ASK_USER.md and do not decide it.
```

When you finish a task, reply with:

```
ROLE: <role>
DONE: <what works, in one paragraph>
FILES: <list>
TESTS: <what ran and the result>
SECURITY: <checks run>
OPEN QUESTIONS: <ASK_USER IDs, or none>
NEXT: <the next function ID in phase order>
```

---

## 11. Escalation

If you are blocked, stop the blocked part. Do not guess. Do not build a workaround that breaks a rule in section 4.
Write the question in `ASK_USER.md`, then continue with any unblocked work.

If you find a security issue, stop, record it as the highest-priority item in `ASK_USER.md`, and do not merge related work until the Security and Privacy Engineer has reviewed it.

If a test fails for a reason you cannot explain, do not change the test. Record the failing case and the output, then investigate the behaviour.

<!-- ASTRYX:START -->
Astryx v0.7.30 · 180 components
CLI: run every command as `npx astryx <cmd>` (shown below as `astryx ...`).

SETUP (once, in app entry e.g. main.tsx) — without these, components render unstyled:
  import "@astryxdesign/core/reset.css";
  import "@astryxdesign/core/astryx.css";
  reset.css makes the page follow the OS light/dark setting. Existing app whose own colors don't follow it (no light-dark() or prefers-color-scheme): add :where(html:not([data-theme])) { color-scheme: light } after the imports, plus .dark { color-scheme: dark } if it puts .dark on <html>. A <Theme> doesn't change the app's own colors.

WORKFLOW — start every page from a template, never from scratch:
1. `astryx build "<idea>"` — names the template to scaffold from and the parts it lacks.
2. `astryx template <name> <path>` — scaffold it; keep its frame, gap and padding; replace the content.
3. `astryx component <Name>` to read props before using one; `astryx template <Block>` prints a block example to read for a part it lacks. Astryx names differ from other libraries: buttons, badges, tokens and tabs take their text in `label` (Text, Heading and Link take children), booleans start with `is` or `has` (`isOpen`, `isDisabled`), and every input takes `value` and `onChange`.
Changing an existing page? Keep it: skip step 2 and add components inside its sections; read a block example when it helps.
Before you deliver a build, run `astryx doctor --built <dir>`; don't deliver it if it fails.
When asked to share a page as one file, run `astryx experimental export <page.tsx>`: the file opens anywhere and its controls work; `--reverse` gets the source back.

RULES:
- No <div> — components handle all layout and spacing.
- Read `astryx docs layout` before changing a template's frame.
- Dense data = rows (Table, List/Item), not Card-wrapped lists. Badge = counts only.
- Style with component props first, then Tailwind utilities backed by tokens. No raw hex/px.
- Palettes and custom colors go through the theme, never :root overrides; so does a denser or roomier app, never gap and padding changes page by page. A change to one kind of part (the sidebar, its selected item, the gaps in a form) is a theme change too, not props on one page. Run `astryx theme add <slug>` to import; in code, extend an imported theme to customize it; `theme eject <slug>` only forks source. See `astryx docs theme`.
- SELF-CHECK: re-read the file; replace any style={{…}}, raw <div>/<span>, imported .css/@apply, or hardcoded/arbitrary value (bg-[#fff], p-[13px]) with the component or a token-backed utility.

`astryx help` lists every command. Key ones beyond the workflow:
  search "<query>"   find any component / hook / doc / template
  discover <words>   integrations you could add
  docs <topic>       getting-started, principles, tokens, theme … (`astryx docs` lists all)
  docs cli           commands and API reference
  docs authoring     build an integration package, and every field it holds
  upgrade --from <old version> --apply   run after a dependency bump
To remove this block, run `astryx init --remove-agents`, which removes it from the agent files at the project root and in the folder you run it in; from any other file it leaves, delete everything from ASTRYX:START to ASTRYX:END.
<!-- ASTRYX:END -->
