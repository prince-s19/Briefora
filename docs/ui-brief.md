# Briefora UI Brief (`docs/ui-brief.md`)

Resolved via `/grill-me` interview for `ASK_USER.md` `Q-001` (2026-12-20), updated with user visual direction (2026-12-21).
Governing blueprint sections: `BP §1`, `§5`, `§6`, `§8.2`, `§18.1`, `§19`, `§20`.

---

## 1. Design System & Theme Foundation

- **Component library:** `@astryxdesign/core` (`v0.7.30`) + `@stylexjs/stylex`.
- **Base theme:** `@astryxdesign/theme-neutral` imported once via generated `src/astryx-themes.ts` (`themes[defaultThemeSlug]`). Never run `theme eject` unless explicitly requested.
- **Visual direction (2026-12-21 user directive):** **Pure Black & White monochrome theme** with a crisp **Light / Dark / System toggler** (`ThemeToggle`, storing only `'light' | 'dark' | 'system'` in `localStorage` — no project facts per BP §6 principle 5).
  - **Light mode:** `#FFFFFF` page background, `#0A0A0A` primary ink, solid `#0A0A0A` primary button with `#FFFFFF` label (`19.8:1`), crisp neutral hairline borders (`#E5E5E5` / `#737373` controls / `#525252` emphasized).
  - **Dark mode:** `#0A0A0A` page background, `#FAFAFA` primary ink, solid `#FAFAFA` primary button with `#0A0A0A` label (`19.0:1`), crisp dark neutral borders (`#262626` / `#737373` controls / `#A3A3A3` emphasized).
  - **Info & focus chrome:** Pure monochrome (no inherited Neutral blue focus rings, insets, or info badges).
- **Theme extension:** Customize via `defineTheme({ extends: themes[defaultThemeSlug], ... })` in `src/ui/theme/brieforaTheme.ts` for the Black & White surface/ink/accent/border scale, restrained high-contrast semantic status tints (`Confirmed` green, `Unclear` amber, `Missing` red), multilingual font fallbacks, and reduced-motion adaptation.
- **CSS cascade order:** Tailwind `theme.css` and `preflight.css` stay layered strictly below `@layer astryx-base` and `@layer astryx-theme` (`src/ui/index.css`) so Tailwind preflight never overrides Astryx button fills, radii, or hidden checkbox inputs.

---

## 2. Rollout Order & Entry Flow

- **Redesign rollout (step-by-step):** Starting with the **Landing Page** redesign in pure Black & White with Light/Dark toggler and purposeful GSAP / Framer Motion choreography, then proceeding screen by screen once reviewed.

1. **Direct link hashes (`#q=...`, `#share=...`):** Route straight to `ClientLinkScreen` or `ShareImportScreen` without requiring a project or login.
2. **Initial Landing Page (default entry):**
   - Plain, calm product overview presenting Briefora's real capabilities grounded in `BP §1`, `§5`, `§6`, `§14`, `§15` (Quote-or-Drop verified quotes, Confirmed/Unclear/Missing breakdown, editable brief & ranked questions, scope-change detection & user-rate change orders, no login, per-project AES-GCM encryption, English/Tamil/Tanglish/Hindi/Hinglish). No invented stats.
   - Primary CTA button: **"Get Started"**.
   - Clicking **"Get Started"** navigates directly into the **Request & Analysis** workspace (auto-selecting the active project or creating a default quick-start project if none exists) so the user can immediately paste/upload a client request and click **"Analyse request"**.

---

## 3. Typography & Multilingual Fonts

- **Latin / English:** Astryx Neutral bundled **Figtree** (`@astryxdesign/theme-neutral/fonts.css`, self-hosted `.woff2`, CSP `'self'` & offline-safe).
- **Tamil & Hindi / Devanagari:** `Noto Sans Tamil` and `Noto Sans Devanagari` with `system-ui` fallback.
- **Type scale (BP §20.2):** `12, 14, 16, 20, 24, 32 px`; body `16 px` on mobile.
- **Spacing & Radii (BP §20.2):** `4 px` base (`8, 12, 16, 24, 32`); `8 px` cards, `999 px` pills (applied via Astryx tokens/theme).

---

## 4. Responsive Layouts (BP §19.1)

- **Phone (`< 640 px`):** One column. Bottom tab bar (`Projects`, `Request`, `Brief`, `Changes`, plus `Settings`). Review cards stack vertically. Sticky action bar for copy and export. Zero horizontal overflow at `360 px`.
- **Tablet (`640–1024 px`):** Two columns — project/item list on the left, active request/review/brief on the right.
- **Desktop (`> 1024 px`):** Three columns — projects sidebar, original text with highlighted quote spans, and review/brief/checklist panel, with keyboard shortcuts for copy, next item, and label filter.
- On coarse-pointer devices, interactive controls have hit areas at least `44 × 44` CSS pixels without changing the approved visual design.
- Request-composer validation errors have an accessible dismiss control; dismissing an error preserves the current draft.

---

## 5. Icons & Status Label Treatment (BP §20.1, §20.2)

Colour is **never** the only signal. Every status pairs an Astryx `Icon`, explicit text, and restrained high-contrast semantic tint:

- **Confirmed:** Green check icon + `"Confirmed"` + subtle green tint.
- **Unclear:** Amber triangle icon + `"Unclear"` + subtle amber tint.
- **Missing:** Red circle icon + `"Missing"` + subtle red tint.
- **To be confirmed:** Dashed outline box containing `"To be confirmed"`.

---

## 6. Copy & Motion (BP §20.1, §20.2)

- **Copy:** Plain, direct, concise wording (`"Get Started"`, `"Analyse request"`, `"Copy brief"`, `"Create client link"`, `"Draft change order"`). English UI copy finalized; Tamil & Hindi UI strings retain `TODO(i18n)` English fallback until reviewed.
- **Motion (2026-12-21 user directive):** **GSAP** (`gsap`) and **Framer Motion** (`framer-motion`) approved for tasteful, purposeful motion choreography (starting with the Landing Page hero entrance, scroll reveals, and interactive state transitions). All animations MUST strictly respect `prefers-reduced-motion: reduce` (both via CSS media query in `src/ui/index.css`, Astryx theme `motion: 'reduce'` adaptation, and library-level reduced-motion guards such as `<MotionConfig reducedMotion="user">` / `gsap.matchMedia()`).
