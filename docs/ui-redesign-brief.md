# Briefora UI/UX Redesign Brief (Non-Chat Pages)

Approved via `/grill-me` before Wave 1 implementation. `RequestScreen.tsx` (AI Chat) and `LandingScreen.tsx` are **explicitly untouched**.

## 1. Rollout Waves

- **Wave 1:** `ProjectHomeScreen.tsx`, `ReviewScreen.tsx`, `BriefScreen.tsx`, `ChangesScreen.tsx`
- **Wave 2:** `ProjectsScreen.tsx`, `ChatHistoryScreen.tsx`, `ClientLinkScreen.tsx` (freelancer mode only — standalone `#q=` white form preserved!), `ShareImportScreen.tsx`, `SettingsScreen.tsx`

## 2. Visual System (Light & Dark Modes)

- **Crisp monochrome shell** (`background`, `surface`, `border`, `Figtree` + Indic fallbacks)
- **Semantic color-coded cards & badges** (accessible high-contrast in BOTH Light & Dark modes):
  - **Green (`emerald`):** Confirmed / Ready / Verified / Approved
  - **Amber (`amber`):** Unclear / Needs Clarification / Pending
  - **Red (`red`):** Missing / Out of Scope / Danger / Reject
  - **Blue (`blue`):** Client Links / Share / AI Actions
  - **Violet (`violet`):** Change Orders / Governance / Audit History
  - **Neutral (`slate`/`zinc`):** Metadata, secondary summaries, settings
- **Typography & scale:** oversized tabular KPI numerals (`28–36px`, `font-bold`, `tabular-nums`), clear `15–18px` card titles, generous padding (`18–24px`), rounded `14–16px` cards, thick semantic top or left accent bar (`3–4px`) so status is never carried by color alone (BP §20.1).

## 3. Interaction & Layout Rules

- **Tabbed Workspaces** on dense pages (`Brief`, `Changes`, `Settings`) so users see one clear job per tab instead of a 2,000-line scroll:
  - **Brief:** `Overview` | `Edit Brief` | `Questions` | `Downloads & Share`
  - **Changes:** `Check Message` | `Change Orders` | `Unplanned Work` | `Reports & Exports`
  - **Settings** (Wave 2): `Appearance` | `Project Rates` | `AI Style` | `Co-Branding` | `Delete Data`
- **Persistent Prominent Downloads:** Big, obvious, icon-topped **1-click Export / Download tiles** (`PDF Brief`, `Proposal PDF`, `DOCX`, `WhatsApp Copy`, `QR Poster PNG`, `Evidence Pack PDF`, `Change Order PDF`, `Markdown`) — never hidden inside tiny dropdowns or scrolled below 12 inputs!
- **Inputs tucked cleanly:** Multi-field editing lives inside dedicated `Edit` tabs or slide-over forms; primary views stay airy, scannable, and calm.
- **Engaging Components:** Big KPI Bento Tiles, Visual Scope-Health Bar (proportional Confirmed/Unclear/Missing bar), clickable Quick Action Tiles, friendly Empty States with 1 primary CTA, subtle Framer Motion card hover/tab transitions respecting `prefers-reduced-motion`.

## 4. Packages & Layer Rules

- Uses **both** installed `@astryxdesign/core` components (`Card`, `ClickableCard`, `SelectableCard`, `TabList`, `SegmentedControl`, `Drawer`, `ProgressBar`, `StatusDot`, `EmptyState`, `Badge`, `Button`, `HStack`, `VStack`, `Grid`) **and** `lucide-react` (MIT, tree-shakeable) + `framer-motion`.
- Respects Fig 10: zero `@/core` or `@/infra` imports in `src/ui/**`.
- Zero functionality removed — every existing callback, state mutation, encryption guarantee, Quote-or-Drop rule, and test contract stays 100% intact.
