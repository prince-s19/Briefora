import { defineTheme } from '@astryxdesign/core/theme';
import { defaultThemeSlug, themes } from '@/astryx-themes';

/**
 * Briefora theme extending Astryx Neutral (`@astryxdesign/theme-neutral`).
 * Governing spec: docs/ui-brief.md §1, §3, §5, §6; BP §18.1, §19, §20.1, §20.2.
 *
 * Extends the generated Neutral theme without calling `theme eject`.
 * Overrides only:
 * - Semantic light/dark status tokens for Confirmed (green), Unclear (amber), and Missing (red)
 *   verified for WCAG 2.2 AA contrast (4.5:1 text, 3:1 icons/borders).
 * - Multilingual font fallback stack (Figtree primary + Noto Sans Tamil & Noto Sans Devanagari).
 * - Card container radius token (`8px`) and pill radius (`9999px`).
 * - Subtle 150–200ms fade motion tokens with explicit `prefers-reduced-motion: reduce` adaptation.
 */
const MULTILINGUAL_FALLBACKS =
  '"Noto Sans Tamil", "Noto Sans Devanagari", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, system-ui, sans-serif';

export const brieforaTheme = defineTheme({
  name: 'briefora',
  extends: themes[defaultThemeSlug],

  typography: {
    scale: { base: 14, ratio: 1.2 },
    body: {
      family: 'Figtree',
      fallbacks: MULTILINGUAL_FALLBACKS,
    },
    heading: {
      family: 'Figtree',
      fallbacks: MULTILINGUAL_FALLBACKS,
      weights: { 3: 'bold', 4: 'bold' },
    },
    code: {
      family: 'ui-monospace',
      fallbacks: '"SF Mono", Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    },
  },

  motion: {
    fast: 175,
    medium: 200,
    slow: 350,
    ratio: 0.85,
  },

  adaptations: {
    rules: [
      {
        // BP §20.2: keep body copy at 16px floor on touch/narrow viewports.
        when: { pointer: 'coarse', width: { below: 'lg' } },
        value: { typography: { scale: { base: 16, ratio: 1.1736 } } },
      },
      {
        // docs/ui-brief.md §6: strictly respect prefers-reduced-motion: reduce.
        when: { motion: 'reduce' },
        value: {
          tokens: {
            '--duration-fast-min': '0ms',
            '--duration-fast': '0ms',
            '--duration-fast-max': '0ms',
            '--duration-medium-min': '0ms',
            '--duration-medium': '0ms',
            '--duration-medium-max': '0ms',
            '--duration-slow-min': '0ms',
            '--duration-slow': '0ms',
            '--duration-slow-max': '0ms',
          },
        },
      },
    ],
  },

  tokens: {
    // BP §20.2 radii: 8px cards, 9999px pills.
    '--radius-container': '0.5rem',
    '--radius-full': '9999px',

    // Confirmed (green) — semantic light/dark status tokens (WCAG 2.2 AA).
    '--color-success': ['#15803D', '#22C55E'],
    '--color-success-muted': ['#EAF6EE', '#132A1C'],
    '--color-on-success': ['#FFFFFF', '#052E16'],
    '--color-on-success-muted': ['#14532D', '#86EFAC'],
    '--color-text-success': ['#14532D', '#86EFAC'],
    '--color-icon-success': ['#15803D', '#4ADE80'],
    '--color-border-success': ['#16A34A', '#22C55E'],
    '--color-background-green': ['#EAF6EE', '#132A1C'],
    '--color-border-green': ['#16A34A', '#22C55E'],
    '--color-icon-green': ['#15803D', '#4ADE80'],
    '--color-text-green': ['#14532D', '#86EFAC'],

    // Unclear (amber) — semantic light/dark status tokens (WCAG 2.2 AA).
    '--color-warning': ['#B45309', '#FBBF24'],
    '--color-warning-muted': ['#FEF3C7', '#2D2008'],
    '--color-on-warning': ['#FFFFFF', '#1C1302'],
    '--color-on-warning-muted': ['#78350F', '#FCD34D'],
    '--color-text-warning': ['#78350F', '#FCD34D'],
    '--color-icon-warning': ['#92400E', '#FBBF24'],
    '--color-border-warning': ['#D97706', '#F59E0B'],
    '--color-background-yellow': ['#FEF3C7', '#2D2008'],
    '--color-border-yellow': ['#D97706', '#F59E0B'],
    '--color-icon-yellow': ['#92400E', '#FBBF24'],
    '--color-text-yellow': ['#78350F', '#FCD34D'],

    // Missing (red) — semantic light/dark status tokens (WCAG 2.2 AA).
    '--color-error': ['#B91C1C', '#F87171'],
    '--color-error-muted': ['#FEE2E2', '#311214'],
    '--color-on-error': ['#FFFFFF', '#450A0A'],
    '--color-on-error-muted': ['#7F1D1D', '#FCA5A5'],
    '--color-text-error': ['#7F1D1D', '#FCA5A5'],
    '--color-icon-error': ['#B91C1C', '#F87171'],
    '--color-border-error': ['#DC2626', '#EF4444'],
    '--color-background-red': ['#FEE2E2', '#311214'],
    '--color-border-red': ['#DC2626', '#EF4444'],
    '--color-icon-red': ['#B91C1C', '#F87171'],
    '--color-text-red': ['#7F1D1D', '#FCA5A5'],
  },
});
