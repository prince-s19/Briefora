# Briefora UI Brief (`docs/ui-brief.md`)

Resolved via `/grill-me` interview for `ASK_USER.md` `Q-001` (2026-12-20).
Governing blueprint sections: `BP §1`, `§5`, `§6`, `§8.2`, `§18.1`, `§19`, `§20`.

---

## 1. Design System & Theme Foundation

- **Component library:** `@astryxdesign/core` (`v0.7.30`) + `@stylexjs/stylex`.
- **Base theme:** `@astryxdesign/theme-neutral` imported once via generated `src/astryx-themes.ts` (`themes[defaultThemeSlug]`). Never run `theme eject` unless explicitly requested.
- **Colour mode:** Follow OS light/dark automatically via `@astryxdesign/core/reset.css` + `@astryxdesign/core/astryx.css` (both light and dark must meet WCAG 2.2 AA: 4.5:1 text, 3:1 icons/borders).
- **Theme extension:** Customize via `defineTheme({ extends: themes[defaultThemeSlug], ... })` ONLY for the semantic status tints (`Confirmed` green, `Unclear` amber, `Missing` red) while preserving Neutral everywhere else.

---

## 2. Entry Flow & Primary Action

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

---

## 5. Icons & Status Label Treatment (BP §20.1, §20.2)

Colour is **never** the only signal. Every status pairs an Astryx `Icon`, explicit text, and semantic tint:

- **Confirmed:** Green check icon + `"Confirmed"` + green tint.
- **Unclear:** Amber triangle icon + `"Unclear"` + amber tint.
- **Missing:** Red circle icon + `"Missing"` + red tint.
- **To be confirmed:** Dashed outline box containing `"To be confirmed"`.

---

## 6. Copy & Motion (BP §20.1, §20.2)

- **Copy:** Plain, direct, concise wording (`"Get Started"`, `"Analyse request"`, `"Copy brief"`, `"Create client link"`, `"Draft change order"`). English UI copy finalized; Tamil & Hindi UI strings retain `TODO(i18n)` English fallback until reviewed.
- **Motion:** Subtle `150–200 ms` fades, strictly respecting `prefers-reduced-motion: reduce`.
