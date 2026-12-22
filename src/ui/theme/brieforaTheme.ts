import { defineTheme } from '@astryxdesign/core/theme';
import { defaultThemeSlug, themes } from '@/astryx-themes';

/**
 * Briefora themes:
 * 1. `brieforaTheme` (default) — extends Astryx Neutral with soft, calm tints
 *    (whisper-soft slate/ivory surfaces, soft indigo info accent, refined sage/honey/rose
 *    status hues) while preserving crisp Light & Dark readability.
 * 2. `brieforaButterTheme` (optional manual preset) — extends Astryx Butter
 *    (`@astryxdesign/theme-butter`) with Briefora's multilingual fallbacks & reduced-motion rules.
 *
 * Governing spec: docs/ui-brief.md; BP §10, §18.1, §19, §20.1, §20.2.
 */
const MULTILINGUAL_FALLBACKS =
  '"Noto Sans Tamil", "Noto Sans Devanagari", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, system-ui, sans-serif';

const SHARED_ADAPTATIONS = {
  rules: [
    {
      when: { pointer: 'coarse' as const, width: { below: 'lg' as const } },
      value: { typography: { scale: { base: 16, ratio: 1.1736 } } },
    },
    {
      when: { motion: 'reduce' as const },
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
};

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

  adaptations: SHARED_ADAPTATIONS,

  tokens: {
    '--radius-container': '0.625rem',
    '--radius-full': '9999px',

    // Soft, calm surfaces (whisper-cool porcelain light / soft charcoal-slate dark).
    '--color-background-body': ['#FAFBFD', '#0C0E12'],
    '--color-background-surface': ['#FFFFFF', '#13161C'],
    '--color-background-card': ['#FFFFFF', '#14171E'],
    '--color-background-popover': ['#FFFFFF', '#181C24'],
    '--color-background-muted': ['#F1F4F9', '#1B2029'],
    '--color-background-inverted': ['#111827', '#F8FAFC'],

    // Ink & icons — crisp, friendly high contrast.
    '--color-text-primary': ['#111827', '#F8FAFC'],
    '--color-text-secondary': ['#4B5563', '#A8B3C5'],
    '--color-text-disabled': ['#7B8794', '#6E7A8A'],
    '--color-text-accent': ['#111827', '#F8FAFC'],
    '--color-icon-primary': ['#111827', '#F8FAFC'],
    '--color-icon-secondary': ['#4B5563', '#A8B3C5'],
    '--color-icon-disabled': ['#7B8794', '#6E7A8A'],
    '--color-icon-accent': ['#111827', '#F8FAFC'],
    '--color-on-dark': '#F8FAFC',
    '--color-on-light': '#111827',

    // Primary interactive fill — refined slate-obsidian / pearl-white.
    '--color-accent': ['#111827', '#F8FAFC'],
    '--color-on-accent': ['#FFFFFF', '#0C0E12'],
    '--color-accent-muted': ['#4F46E514', '#818CF822'],
    '--color-neutral': ['#1E293B0F', '#E2E8F01A'],
    '--color-overlay': ['#0F172A7A', '#020617CC'],
    '--color-overlay-hover': ['#1E293B0D', '#F8FAFC12'],
    '--color-overlay-pressed': ['#1E293B1A', '#F8FAFC1F'],
    '--color-tint-hover': ['#111827', '#F8FAFC'],

    // Soft borders & control states.
    '--color-border': ['#E2E8F0', '#262C38'],
    '--color-border-control': ['#64748B', '#64748B'],
    '--color-border-emphasized': ['#475569', '#94A3B8'],
    '--color-skeleton': ['#E6ECF4', '#222834'],
    '--color-track': ['#CBD5E1', '#384152'],
    '--shadow-inset-hover': ['inset 0px 0px 0px 2px #4F46E533', 'inset 0px 0px 0px 2px #818CF840'],
    '--shadow-inset-selected': [
      'inset 0px 0px 0px 2px #4F46E566',
      'inset 0px 0px 0px 2px #818CF870',
    ],

    // Soft periwinkle-indigo info accent for helpful notices & subtle polish.
    '--color-info': ['#4338CA', '#A5B4FC'],
    '--color-info-muted': ['#EEF2FF', '#191E36'],
    '--color-on-info': ['#FFFFFF', '#1E1B4B'],
    '--color-on-info-muted': ['#312E81', '#C7D2FE'],
    '--color-text-info': ['#312E81', '#C7D2FE'],
    '--color-icon-info': ['#4F46E5', '#A5B4FC'],
    '--color-border-info': ['#818CF8', '#6366F1'],

    // Confirmed — soft sage-emerald (WCAG 2.2 AA/AAA).
    '--color-success': ['#15803D', '#4ADE80'],
    '--color-success-muted': ['#ECF8F1', '#102218'],
    '--color-on-success': ['#FFFFFF', '#052E16'],
    '--color-on-success-muted': ['#14532D', '#86EFAC'],
    '--color-text-success': ['#14532D', '#86EFAC'],
    '--color-icon-success': ['#16A34A', '#4ADE80'],
    '--color-border-success': ['#86EFAC', '#22C55E'],
    '--color-background-green': ['#ECF8F1', '#102218'],
    '--color-border-green': ['#4ADE80', '#22C55E'],
    '--color-icon-green': ['#16A34A', '#4ADE80'],
    '--color-text-green': ['#14532D', '#86EFAC'],

    // Unclear — soft honey-amber (WCAG 2.2 AA/AAA).
    '--color-warning': ['#B45309', '#FBBF24'],
    '--color-warning-muted': ['#FEF7E8', '#251C0C'],
    '--color-on-warning': ['#FFFFFF', '#1C1302'],
    '--color-on-warning-muted': ['#78350F', '#FDE68A'],
    '--color-text-warning': ['#78350F', '#FDE68A'],
    '--color-icon-warning': ['#D97706', '#FBBF24'],
    '--color-border-warning': ['#FCD34D', '#F59E0B'],
    '--color-background-yellow': ['#FEF7E8', '#251C0C'],
    '--color-border-yellow': ['#FBBF24', '#F59E0B'],
    '--color-icon-yellow': ['#D97706', '#FBBF24'],
    '--color-text-yellow': ['#78350F', '#FDE68A'],

    // Missing — soft rose-red (WCAG 2.2 AA/AAA).
    '--color-error': ['#BE123C', '#FB7185'],
    '--color-error-muted': ['#FEF1F3', '#271317'],
    '--color-on-error': ['#FFFFFF', '#4C0519'],
    '--color-on-error-muted': ['#881337', '#FECDD3'],
    '--color-text-error': ['#881337', '#FECDD3'],
    '--color-icon-error': ['#E11D48', '#FB7185'],
    '--color-border-error': ['#FDA4AF', '#F43F5E'],
    '--color-background-red': ['#FEF1F3', '#271317'],
    '--color-border-red': ['#FB7185', '#F43F5E'],
    '--color-icon-red': ['#E11D48', '#FB7185'],
    '--color-text-red': ['#881337', '#FECDD3'],
  },
});

export const brieforaButterTheme = defineTheme({
  name: 'briefora-butter',
  extends: themes.butter,
  typography: {
    body: {
      family: 'Figtree',
      fallbacks: MULTILINGUAL_FALLBACKS,
    },
    heading: {
      family: 'Figtree',
      fallbacks: MULTILINGUAL_FALLBACKS,
    },
  },
  motion: {
    fast: 175,
    medium: 200,
    slow: 350,
    ratio: 0.85,
  },
  adaptations: SHARED_ADAPTATIONS,
});

export type BrieforaThemePreset = 'default' | 'butter';

export const BRIEFORA_THEME_PRESETS: Record<BrieforaThemePreset, typeof brieforaTheme> = {
  default: brieforaTheme,
  butter: brieforaButterTheme,
};
