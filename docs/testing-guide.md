# Briefora Testing Guide

This guide covers running every automated test suite, adding a new language, adding gold-set samples, measuring dual-annotator agreement, and completing the manual and device checklists.

---

## 1. Automated Commands

Run from the repository root (`package.json` scripts):

| Check                          | Command                                                 | What it verifies                                                              |
| ------------------------------ | ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Type check                     | `npm run typecheck`                                     | Strict TypeScript (`tsc -b --noEmit`) across app, node configs, and `api/`    |
| Lint                           | `npm run lint`                                          | ESLint across repo, including Fig 10 `no-restricted-imports` layer boundaries |
| Format check                   | `npm run format:check`                                  | Prettier consistency across source, tests, and docs                           |
| Unit + property + gold         | `npm run test`                                          | All Vitest files (`tests/unit/`, `tests/property/`, `tests/gold/`)            |
| Watch mode                     | `npm run test:watch`                                    | Interactive Vitest runner                                                     |
| Targeted file                  | `npx vitest run tests/unit/i1-governed-changes.test.ts` | Single test file (fast feedback)                                              |
| Production build + secret scan | `npm run build`                                         | `tsc -b --noEmit`, `vite build`, and `node scripts/check-secrets.mjs`         |
| Secret scan only               | `npm run check:secrets`                                 | Verifies no API keys/tokens appear in source or `dist/`                       |
| Docs link check                | `node scripts/check-docs-links.mjs`                     | Checks relative markdown links and `ASK_USER.md` `Q-NNN` references           |
| Playwright E2E                 | `npm run test:e2e`                                      | Desktop & mobile end-to-end smoke flows (`tests/e2e/smoke.spec.ts`)           |
| Production env audit           | `node scripts/check-prod-env.mjs --strict`              | Validates production env vars (flags missing Redis/KV credentials)            |

### Round 3 Stage 2 Acceptance Suites

- **I-1 (`A1–A6`):** `npx vitest run tests/unit/i1-governed-changes.test.ts`
- **I-2 (`B1–B6`, 30/30 `tests/policy/cases.json`):** `npx vitest run tests/unit/i2-scope-agent.test.ts`
- **I-3 (`C1–C5`, `tests/fixtures/intake/` + `fast-check`):** `npx vitest run tests/unit/i3-intake-export.test.ts`

### Key Property Tests (`tests/property/`)

- `verifier.property.test.ts` — proves no `Confirmed` claim survives without a verified quote in the source text.
- `isolation.property.test.ts` — proves memory retrieval for project A never returns facts from project B.
- `no-body-logging.property.test.ts` — proves marker strings inside `/api/ai` and `/api/confidence` bodies never appear in logs.
- `schemas.property.test.ts` — validates schema boundaries against generated inputs.

---

## 2. Adding a Language

Briefora separates **input detection/labelling** (5 languages: `en`, `ta`, `tanglish`, `hi`, `hinglish`) from **UI interface languages** (`en`, `ta`, `hi`).

1. **Schemas first (`src/shared/schemas.ts`):** Add the language code to `SupportedLanguageSchema` (and `UiLanguageSchema` only if UI translations are requested).
2. **Script / function-word detection (`src/core/segment.ts`):** Add Unicode script range detection or high-precision grammar function-word markers (separate from vague-word labelling lexicons).
3. **Labelling lexicon (`src/core/lexicon/<code>.json`):** Create a lexicon file listing `word`, `language`, target label, and common spelling variants (especially for romanised languages). Do **not** invent unverified translations.
4. **UI strings (`src/i18n/<code>.json` & `src/i18n/review-status.json`):** Keep exact key and `{{placeholder}}` parity with `src/i18n/en.json`. Mark drafted strings `needs-native-review` until reviewed by a native speaker.
5. **PDF fonts (if non-Latin script):** Add a compact OFL-1.1 TTF loaded lazily via `?url` + `fontkit` (`subset: false`) so initial bundle size stays unaffected (see `docs/decisions.md` §5.3).
6. **Tests & gold set:** Add unit tests in `tests/unit/core-lexicon-label.test.ts` and `tests/unit/ui-client-share-i18n.test.ts`, plus at least 30 anonymised gold-set samples (see §3 below).

---

## 3. Adding a Gold-Set Sample

1. Read [`docs/data-consent.md`](./data-consent.md) and anonymise the message completely **before** saving anything (remove names, phones, emails, addresses, IDs, and business identifiers).
2. Read [`docs/labelling-guide.md`](./labelling-guide.md) for the exact `Confirmed`, `Unclear`, and `Missing` rules and required quote offsets.
3. Append the sample to `tests/gold/gold-set.json` keeping the existing JSON structure and preserving the deterministic split rule (`0..14` tuning, `15..29` held-out per language; never tune lexicons on held-out samples).
4. Re-run the benchmark:
   ```bash
   npx vitest run tests/gold/multilingual-benchmark.test.ts
   ```
5. Report **measured** counts only; never invent precision/recall figures.

---

## 4. Running Dual-Annotator Agreement (`scripts/gold-agreement.mjs`)

After **Annotator A** and **Annotator B** independently label the same sample IDs as JSON arrays:

```json
[{ "id": "en-01", "slot": "deadline", "label": "Unclear" }]
```

Run:

```bash
node scripts/gold-agreement.mjs <annotatorA.json> <annotatorB.json>
```

Output JSON includes:

- `total`, `agreed`
- `percentAgreement` (raw % match across shared `(id, slot)` keys)
- `cohensKappa` (unweighted chance-adjusted kappa across the 3 labels)
- `disagreements` (list of `{ key, annotatorA, annotatorB }` for Annotator C tie-break review)

---

## 5. Manual, Device, and Usability Checklists

Automated tests cannot replace real external viewers, microphones, or first-time humans. Leave statuses as `NOT VERIFIED` until a human completes them and records evidence:

- **Physical device dictation (`WP-3`):** [`tests/device/dictation-checklist.md`](../tests/device/dictation-checklist.md) — Android Chrome & iOS Safari (`en-IN`, `ta-IN`, `hi-IN`, permission denial, pause/dup handling).
- **Manual viewer & import checks (`WP-10` + `M-7`):** [`tests/manual/verification-checklist.md`](../tests/manual/verification-checklist.md) — `.docx` in Word/LibreOffice, `.pdf` in Acrobat/Chrome, signed-out GitHub repo, physical second-device `#share=` import, mid-range phone 500-word timing, and Jira CSV import (`M-7`).
- **First-time-user usability script (`Section 9A.4`):** [`tests/usability/usability-script.md`](../tests/usability/usability-script.md) — 5 unsteered tasks for 3–5 external participants.
