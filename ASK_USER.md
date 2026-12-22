# ASK_USER.md — Open Questions for User Decision

Maintained per `AGENTS.md` §9. Agents must not guess answers to blocked items.

---

## UI / Visual Design (Required before building any styled screen)

```
Q-001  [Raised by: UI/UX Designer]  [BP §8.2, §19, §20; AGENTS.md §2.9]
Question: Please confirm or specify the UI brief (`docs/ui-brief.md`) covering:
1. Which screen comes first, and what is the one primary action the user must take on it?
2. Theme preference (light, dark, or both) and brand colours, if any.
3. Typeface preferences, including Tamil and Devanagari font choices (BP §20.2 lists Inter, Noto Sans Tamil, Noto Sans Devanagari — confirm or replace).
4. Desktop (>=1024px), tablet (640-1024px), and phone (<640px) layout preferences for each screen (confirm BP §19.1 or specify changes).
5. Icon style and how the three labels (Confirmed, Unclear, Missing) should look (confirm BP §20.2 or specify changes).
6. Copy: exact wording for buttons, empty states, and notices in English, Tamil, and Hindi.
7. Motion: whether any animation/transitions are wanted (confirm BP §20.2 150-200ms fades with reduced-motion support, or disable).
Blocked: Styled UI screens in P2+ (neutral `TODO(ui-brief)` placeholders are used until answered).
Default if unanswered: none, blocked
Answer: RESOLVED (2026-12-22): Verified TypeSafe AI System One API contract (`POST https://api.typesafe.ai/v1/systemone`, `Authorization: Bearer <token>`, `model: "jev-latest"`, `state` + `questions` -> `answers.<key>.confidence` in `0..1`). `api/confidence.ts` adapts natively to `/v1/systemone` while returning `503 not_configured` (graceful `unscored` fallback per BP §28) when `JEV_API_KEY` is unset. RESOLVED in `docs/ui-brief.md` (2026-12-20 via `/grill-me`):
1. Landing Page with product details + "Get Started" CTA -> Request & Analysis workspace (auto-selecting/creating default project if none).
2. Astryx `@astryxdesign/theme-neutral` following OS light/dark (`reset.css`) + `defineTheme({ extends: neutralTheme, ... })` for Confirmed/Unclear/Missing semantic tints only.
3. Bundled Figtree (Latin) + Noto Sans Tamil + Noto Sans Devanagari + `system-ui` fallback.
4. BP §19.1 responsive layout (Phone <640px 1-col + bottom tabs + sticky action bar; Tablet 640-1024px 2-col; Desktop >1024px 3-col with keyboard shortcuts).
5. BP §20.2 icons & labels: Confirmed (green check + tint), Unclear (amber triangle + tint), Missing (red circle + tint), "To be confirmed" dashed box.
6. Plain direct copy (English finalized, TA/HI `TODO(i18n)` fallback) + 150-200ms fades respecting `prefers-reduced-motion`.
```

---

## AI & Confidence Provider Configuration

```
Q-002  [Raised by: Backend & Edge Engineer]  [BP §11, §17, §29 item 1; Fig 3]
Question: What are the Jev (TypeSafe AI) endpoint URL (`JEV_API_URL`), request JSON shape, response JSON shape, authentication header format, and access terms?
Blocked: P6 `/api/confidence` live integration (risk fallback in BP §28 keeps confidence off until resolved).
Default if unanswered: none, blocked
Answer: RESOLVED (2026-12-22): Verified TypeSafe AI System One API contract (`POST https://api.typesafe.ai/v1/systemone`, `Authorization: Bearer <token>`, `model: "jev-latest"`, `state` + `questions` -> `answers.<key>.confidence` in `0..1`). `api/confidence.ts` adapts natively to `/v1/systemone` while returning `503 not_configured` (graceful `unscored` fallback per BP §28) when `JEV_API_KEY` is unset.
```

```
Q-003  [Raised by: Backend & Edge Engineer]  [BP §11.2, §29 item 2; Fig 3]
Question: Please provide the MeetingMind fallback reference code or confirm exact provider timeout (ms) and retry values against BP §11.2 ("Provider order is Gemini, then Groq, then rule-only. Each provider gets one attempt.").
Blocked: Finalizing P5 `/api/ai` provider timeout and retry constants.
Default if unanswered: One attempt per provider (Gemini -> Groq -> rule-only), configurable timeout.
Answer: RESOLVED (2026-12-22 via `/grill-me`): One attempt per provider (Gemini -> Groq -> rule-only), 20,000 ms timeout.
```

```
Q-005  [Raised by: Backend & Edge Engineer]  [BP §11, §25.1, §29 item 5]
Question: Confirm the exact `GEMINI_MODEL` (BP §25.1 default: `gemini-2.5-flash`) and `GROQ_MODEL` (BP §25.1 default: `llama-3.3-70b-versatile`) to use in production.
Blocked: P5 `/api/ai` deployment configuration.
Default if unanswered: `gemini-2.5-flash` and `llama-3.3-70b-versatile`
Answer: RESOLVED (2026-12-22 via `/grill-me`): Confirmed `gemini-2.5-flash` (primary) -> `llama-3.3-70b-versatile` (Groq fallback) -> rule-only, local Vite `/api/*` dev middleware reading `.env.local`.
```

```
Q-006  [Raised by: Product Lead]  [BP §21, §29 item 4; AGENTS.md §4.4]
Question: Should Grok (xAI) be added as a third provider after checking its API access terms, or keep Gemini + Groq + rule-only for Round 2?
Blocked: Adding Grok provider code (strictly excluded unless approved).
Default if unanswered: Not in stack for Round 2.
Answer: RESOLVED (2026-12-22): Excluded for Round 2; keeping Gemini -> Groq -> rule-only.
```

---

## Product, Hosting & Repository Structure

```
Q-004  [Raised by: Product Lead]  [BP §1.2, §29 item 3, Appendix C]
Question: Confirm the final product name ("Briefora" or another name) after domain, Play Store, App Store, and trademark checks.
Blocked: Final branding, PWA manifest app name, and P14 Round 2 submission title.
Default if unanswered: Briefora (proposed in BP §1.2)
Answer:
```

```
Q-007  [Raised by: DevOps & Release Engineer]  [BP §21, §25.2; AGENTS.md §3.3 P0]
Question: Which hosting target should be configured for P0 deployment and serverless `/api/*` functions: Vercel (Edge/Serverless Functions) or Cloudflare Pages/Workers?
Blocked: P0 live deployment verification ("Deployed URL opens in a private window") and final proxy adapter format.
Default if unanswered: Vercel (configured with `vercel.json` CSP headers and `api/` serverless functions; can adapt to Cloudflare Workers if preferred).
Answer: RESOLVED (2026-12-22 via `/grill-me`): Vercel (`api/` serverless functions + `vercel.json` CSP headers), paired with Vite dev middleware locally for `/api/ai` and `/api/confidence`.
```

```
Q-008  [Raised by: Product Lead]  [AGENTS.md §0; BP §22]
Question: `AGENTS.md` §0 and BP §22 refer to `docs/blueprint.pdf` and `docs/figures/`, while the files are currently at `Docs-references/Briefora_Project_Blueprint.pdf` and `Docs-references/blueprint-figures/`. Should we keep `Docs-references/` as the sole location or also copy them to `docs/`?
Blocked: Nothing blocked (keeping `Docs-references/` untouched and recording path mapping in `docs/decisions.md`).
Default if unanswered: Keep `Docs-references/` untouched and document mapping in `docs/decisions.md`.
Answer:
```
