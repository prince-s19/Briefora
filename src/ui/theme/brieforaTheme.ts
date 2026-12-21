import { defineTheme } from '@astryxdesign/core/theme';
import { defaultThemeSlug, themes } from '@/astryx-themes';

/**
 * Briefora Black & White Light/Dark theme extending Astryx Neutral (`@astryxdesign/theme-neutral`).
 * Governing spec: docs/ui-brief.md §1, §3, §5, §6; BP §18.1, §19, §20.1, §20.2.
 *
 * Extends the generated Neutral theme without calling `theme eject`.
 * Design direction:
 * - Pure high-contrast Black & White monochrome chrome for BOTH modes:
 *   - Light: #FFFFFF background, #0A0A0A ink, solid #0A0A0A primary CTA with #FFFFFF label (19.8:1)
 *   - Dark:  #0A0A0A background, #FAFAFA ink, solid #FAFAFA primary CTA with #0A0A0A label (19.0:1)
 * - Monochrome info tokens & focus rings (removes inherited Neutral blue accents/insets).
 * - Restrained, high-contrast subtle-semantic status tints for Confirmed, Unclear, and Missing
 *   (all WCAG 2.2 AA/AAA verified; colour is never the only signal per BP §20.1).
 * - Multilingual font fallback stack (Figtree geometric sans primary + Noto Sans Tamil & Noto Sans Devanagari).
 * - Card container radius token (`8px`) and pill radius (`9999px`).
 * - Reduced-motion adaptation honoring `prefers-reduced-motion: reduce`.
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

    // Monochrome Black & White surfaces (Light: #FFFFFF / Dark: #0A0A0A).
    '--color-background-body': ['#FFFFFF', '#0A0A0A'],
    '--color-background-surface': ['#FFFFFF', '#121212'],
    '--color-background-card': ['#FFFFFF', '#111111'],
    '--color-background-popover': ['#FFFFFF', '#141414'],
    '--color-background-muted': ['#F4F4F5', '#171717'],
    '--color-background-inverted': ['#0A0A0A', '#FAFAFA'],

    // Monochrome Black & White ink & icons (WCAG 2.2 AAA contrast).
    '--color-text-primary': ['#0A0A0A', '#FAFAFA'],
    '--color-text-secondary': ['#525252', '#A3A3A3'],
    '--color-text-disabled': ['#737373', '#737373'],
    '--color-text-accent': ['#0A0A0A', '#FAFAFA'],
    '--color-icon-primary': ['#0A0A0A', '#FAFAFA'],
    '--color-icon-secondary': ['#525252', '#A3A3A3'],
    '--color-icon-disabled': ['#737373', '#737373'],
    '--color-icon-accent': ['#0A0A0A', '#FAFAFA'],
    '--color-on-dark': '#FAFAFA',
    '--color-on-light': '#0A0A0A',

    // Primary interactive fill: solid #0A0A0A (light) / solid #FAFAFA (dark).
    '--color-accent': ['#0A0A0A', '#FAFAFA'],
    '--color-on-accent': ['#FFFFFF', '#0A0A0A'],
    '--color-accent-muted': ['#0A0A0A12', '#FFFFFF14'],
    '--color-neutral': ['#0A0A0A0F', '#FFFFFF1A'],
    '--color-overlay': ['#0A0A0A80', '#000000CC'],
    '--color-overlay-hover': ['#0A0A0A0D', '#FFFFFF12'],
    '--color-overlay-pressed': ['#0A0A0A1A', '#FFFFFF1F'],
    '--color-tint-hover': ['#0A0A0A', '#FAFAFA'],

    // Crisp monochrome borders & neutral controls (no stray blue focus/insets).
    '--color-border': ['#E5E5E5', '#262626'],
    '--color-border-control': ['#737373', '#737373'],
    '--color-border-emphasized': ['#525252', '#A3A3A3'],
    '--color-skeleton': ['#E5E5E5', '#262626'],
    '--color-track': ['#D4D4D4', '#404040'],
    '--shadow-inset-hover': ['inset 0px 0px 0px 2px #0A0A0A33', 'inset 0px 0px 0px 2px #FAFAFA33'],
    '--shadow-inset-selected': [
      'inset 0px 0px 0px 2px #0A0A0A66',
      'inset 0px 0px 0px 2px #FAFAFA66',
    ],

    // Info mapped to crisp monochrome neutrals so info banners/badges stay B&W.
    '--color-info': ['#0A0A0A', '#FAFAFA'],
    '--color-info-muted': ['#F4F4F5', '#1C1C1E'],
    '--color-on-info': ['#FFFFFF', '#0A0A0A'],
    '--color-on-info-muted': ['#0A0A0A', '#FAFAFA'],
    '--color-text-info': ['#0A0A0A', '#FAFAFA'],
    '--color-icon-info': ['#0A0A0A', '#FAFAFA'],
    '--color-border-info': ['#525252', '#A3A3A3'],

    // Confirmed — restrained subtle-semantic green tint (WCAG 2.2 AA/AAA).
    '--color-success': ['#15803D', '#4ADE80'],
    '--color-success-muted': ['#ECF7F0', '#0F1F15'],
    '--color-on-success': ['#FFFFFF', '#052E16'],
    '--color-on-success-muted': ['#14532D', '#86EFAC'],
    '--color-text-success': ['#14532D', '#86EFAC'],
    '--color-icon-success': ['#15803D', '#4ADE80'],
    '--color-border-success': ['#16A34A', '#22C55E'],
    '--color-background-green': ['#ECF7F0', '#0F1F15'],
    '--color-border-green': ['#16A34A', '#22C55E'],
    '--color-icon-green': ['#15803D', '#4ADE80'],
    '--color-text-green': ['#14532D', '#86EFAC'],

    // Unclear — restrained subtle-semantic amber tint (WCAG 2.2 AA/AAA).
    '--color-warning': ['#B45309', '#FBBF24'],
    '--color-warning-muted': ['#FDF6E7', '#211A0B'],
    '--color-on-warning': ['#FFFFFF', '#1C1302'],
    '--color-on-warning-muted': ['#713F12', '#FDE68A'],
    '--color-text-warning': ['#713F12', '#FDE68A'],
    '--color-icon-warning': ['#92400E', '#FBBF24'],
    '--color-border-warning': ['#D97706', '#F59E0B'],
    '--color-background-yellow': ['#FDF6E7', '#211A0B'],
    '--color-border-yellow': ['#D97706', '#F59E0B'],
    '--color-icon-yellow': ['#92400E', '#FBBF24'],
    '--color-text-yellow': ['#713F12', '#FDE68A'],

    // Missing — restrained subtle-semantic red tint (WCAG 2.2 AA/AAA).
    '--color-error': ['#B91C1C', '#F87171'],
    '--color-error-muted': ['#FDF0F0', '#241112'],
    '--color-on-error': ['#FFFFFF', '#450A0A'],
    '--color-on-error-muted': ['#7F1D1D', '#FCA5A5'],
    '--color-text-error': ['#7F1D1D', '#FCA5A5'],
    '--color-icon-error': ['#B91C1C', '#F87171'],
    '--color-border-error': ['#DC2626', '#EF4444'],
    '--color-background-red': ['#FDF0F0', '#241112'],
    '--color-border-red': ['#DC2626', '#EF4444'],
    '--color-icon-red': ['#B91C1C', '#F87171'],
    '--color-text-red': ['#7F1D1D', '#FCA5A5'],
  },
});
