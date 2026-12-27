import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';

export type ThemeMode = 'light' | 'dark' | 'system';
export type ThemePreset = 'default' | 'butter';

export const THEME_STORAGE_KEY = 'briefora:theme-mode';
export const THEME_PRESET_STORAGE_KEY = 'briefora:theme-preset';

function isThemePreset(value: string | null): value is ThemePreset {
  return value === 'default' || value === 'butter';
}

export function readStoredThemePreset(): ThemePreset {
  if (typeof window === 'undefined') {
    return 'default';
  }
  try {
    const raw = window.localStorage.getItem(THEME_PRESET_STORAGE_KEY);
    return isThemePreset(raw) ? raw : 'default';
  } catch {
    return 'default';
  }
}

export function writeStoredThemePreset(preset: ThemePreset): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(THEME_PRESET_STORAGE_KEY, preset);
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function useThemePreset(): {
  preset: ThemePreset;
  setPreset: (next: ThemePreset) => void;
} {
  const [preset, setPresetState] = useState<ThemePreset>(() => readStoredThemePreset());

  const setPreset = useCallback((next: ThemePreset) => {
    setPresetState(next);
    writeStoredThemePreset(next);
  }, []);

  return { preset, setPreset };
}

function isThemeMode(value: string | null): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

/**
 * Reads the device-only display mode preference (`'light' | 'dark' | 'system'`).
 * Stores no project data (BP §6 principle 5). Safe in SSR and restricted storage environments.
 */
export function readStoredThemeMode(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'light';
  }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeMode(raw) ? raw : 'light';
  } catch {
    return 'light';
  }
}

/**
 * Persists only `'light' | 'dark' | 'system'` on the device (BP §6 principle 5).
 */
export function writeStoredThemeMode(mode: ThemeMode): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota or private-mode restrictions; runtime mode still works.
  }
}

const FAVICON_HREFS: Readonly<Record<string, { readonly light: string; readonly dark: string }>> = {
  ico: { light: '/favicon.ico', dark: '/favicon-dark.ico' },
  '16': { light: '/favicon-16.png', dark: '/favicon-dark-16.png' },
  '32': { light: '/favicon-32.png', dark: '/favicon-dark-32.png' },
  '48': { light: '/favicon-48.png', dark: '/favicon-dark-48.png' },
  '64': { light: '/favicon-64.png', dark: '/favicon-dark-64.png' },
  '180': { light: '/favicon-180.png', dark: '/favicon-dark-180.png' },
};

const THEME_COLORS: Readonly<Record<'light' | 'dark', string>> = {
  light: '#ffffff',
  dark: '#000000',
};

/**
 * Swaps browser favicons and `<meta name="theme-color">` in place for the effective
 * light/dark surface mode while keeping `/site.webmanifest` intact for PWA installability.
 */
function syncFaviconsAndThemeColor(effectiveMode: 'light' | 'dark'): void {
  if (typeof document === 'undefined') {
    return;
  }

  for (const [key, hrefs] of Object.entries(FAVICON_HREFS)) {
    const link = document.querySelector<HTMLLinkElement>(`link[data-briefora-favicon="${key}"]`);
    const nextHref = hrefs[effectiveMode];
    if (link && link.getAttribute('href') !== nextHref) {
      link.setAttribute('href', nextHref);
    }
  }

  const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const nextThemeColor = THEME_COLORS[effectiveMode];
  if (themeColorMeta && themeColorMeta.getAttribute('content') !== nextThemeColor) {
    themeColorMeta.setAttribute('content', nextThemeColor);
  }
}

/**
 * Syncs `<html>` with both Astryx's official `data-theme` attribute and
 * Briefora's `data-color-scheme` + inline `style.colorScheme` so native form
 * controls, scrollbars, and CSS `light-dark()` resolve consistently.
 * Also swaps favicons and `<meta name="theme-color">` for the resolved mode.
 */
export function applyThemeModeToDocument(mode: ThemeMode): void {
  if (typeof document === 'undefined') {
    return;
  }
  const root = document.documentElement;
  if (mode === 'light' || mode === 'dark') {
    root.setAttribute('data-theme', mode);
    root.setAttribute('data-color-scheme', mode);
    root.style.colorScheme = mode;
  } else {
    root.removeAttribute('data-theme');
    root.removeAttribute('data-color-scheme');
    root.style.colorScheme = 'light dark';
  }
  syncFaviconsAndThemeColor(resolveEffectiveThemeMode(mode));
}

export function resolveEffectiveThemeMode(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light' || mode === 'dark') {
    return mode;
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export interface UseThemeModeResult {
  mode: ThemeMode;
  resolvedMode: 'light' | 'dark';
  setMode: (next: ThemeMode) => void;
  toggleMode: () => void;
}

/**
 * Manages the device-wide `'light' | 'dark' | 'system'` theme mode preference.
 * Pass `mode` directly to Astryx's root `<Theme theme={brieforaTheme} mode={mode}>`.
 */
export function useThemeMode(): UseThemeModeResult {
  const [mode, setModeState] = useState<ThemeMode>(() => readStoredThemeMode());
  const [resolvedMode, setResolvedMode] = useState<'light' | 'dark'>(() =>
    resolveEffectiveThemeMode(readStoredThemeMode()),
  );

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    writeStoredThemeMode(next);
    applyThemeModeToDocument(next);
    setResolvedMode(resolveEffectiveThemeMode(next));
  }, []);

  const toggleMode = useCallback(() => {
    const current = resolveEffectiveThemeMode(mode);
    setMode(current === 'dark' ? 'light' : 'dark');
  }, [mode, setMode]);

  useEffect(() => {
    applyThemeModeToDocument(mode);
    setResolvedMode(resolveEffectiveThemeMode(mode));

    if (
      mode !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      const nextEffective = mediaQuery.matches ? 'dark' : 'light';
      syncFaviconsAndThemeColor(nextEffective);
      setResolvedMode(nextEffective);
    };
    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, [mode]);

  return { mode, resolvedMode, setMode, toggleMode };
}

function SunGlyph() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

function MoonGlyph() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  );
}

function SystemGlyph() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </svg>
  );
}

export interface ThemeToggleProps {
  mode?: ThemeMode;
  onChange?: (mode: ThemeMode) => void;
  /** Compact mode renders a single Light/Dark toggle button; default shows Light / Dark / System. */
  compact?: boolean;
  size?: 'sm' | 'md';
}

const MODE_OPTIONS: ReadonlyArray<{
  value: ThemeMode;
  label: string;
  ariaLabel: string;
}> = [
  { value: 'light', label: 'Light', ariaLabel: 'Use light theme' },
  { value: 'dark', label: 'Dark', ariaLabel: 'Use dark theme' },
  { value: 'system', label: 'System', ariaLabel: 'Follow system theme' },
];

/**
 * Accessible Astryx Light / Dark / System theme toggler.
 * Stores only `'light' | 'dark' | 'system'` on the device (BP §6 principle 5).
 * Works either controlled (`mode` + `onChange`) or standalone via `useThemeMode()`.
 */
export function ThemeToggle({
  mode: controlledMode,
  onChange,
  compact = false,
  size = 'sm',
}: ThemeToggleProps) {
  const internal = useThemeMode();
  const activeMode = controlledMode ?? internal.mode;
  const resolvedMode = resolveEffectiveThemeMode(activeMode);

  const handleSelect = useCallback(
    (next: ThemeMode) => {
      if (controlledMode === undefined) {
        internal.setMode(next);
      } else {
        writeStoredThemeMode(next);
        applyThemeModeToDocument(next);
      }
      onChange?.(next);
    },
    [controlledMode, internal, onChange],
  );

  if (compact) {
    const nextMode: ThemeMode = resolvedMode === 'dark' ? 'light' : 'dark';
    const nextLabel = resolvedMode === 'dark' ? 'Light' : 'Dark';
    return (
      <Button
        size={size}
        variant="secondary"
        label={nextLabel}
        aria-label={resolvedMode === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        aria-pressed={resolvedMode === 'dark'}
        icon={resolvedMode === 'dark' ? <SunGlyph /> : <MoonGlyph />}
        onClick={() => {
          handleSelect(nextMode);
        }}
      />
    );
  }

  return (
    <HStack
      gap={1}
      vAlign="center"
      role="group"
      aria-label="Colour theme"
      className="rounded-full border border-border p-1 bg-surface"
    >
      {MODE_OPTIONS.map((option) => {
        const isSelected = activeMode === option.value;
        const icon =
          option.value === 'light' ? (
            <SunGlyph />
          ) : option.value === 'dark' ? (
            <MoonGlyph />
          ) : (
            <SystemGlyph />
          );

        return (
          <Button
            key={option.value}
            size={size}
            variant={isSelected ? 'primary' : 'ghost'}
            label={option.label}
            aria-label={option.ariaLabel}
            aria-pressed={isSelected}
            icon={icon}
            onClick={() => {
              handleSelect(option.value);
            }}
          />
        );
      })}
    </HStack>
  );
}

export interface ThemePresetToggleProps {
  preset: ThemePreset;
  onChange: (preset: ThemePreset) => void;
  size?: 'sm' | 'md';
}

const PRESET_OPTIONS: ReadonlyArray<{
  value: ThemePreset;
  label: string;
  ariaLabel: string;
}> = [
  { value: 'default', label: 'Default', ariaLabel: 'Use default soft neutral theme' },
  { value: 'butter', label: 'Butter', ariaLabel: 'Use Butter warm theme' },
];

/**
 * Accessible toggle switching between Briefora's default soft-neutral theme and Astryx Butter.
 */
export function ThemePresetToggle({ preset, onChange, size = 'sm' }: ThemePresetToggleProps) {
  return (
    <HStack
      gap={1}
      vAlign="center"
      role="group"
      aria-label="Theme style"
      className="rounded-full border border-border p-1 bg-surface"
    >
      {PRESET_OPTIONS.map((option) => {
        const isSelected = preset === option.value;
        return (
          <Button
            key={option.value}
            size={size}
            variant={isSelected ? 'primary' : 'ghost'}
            label={option.label}
            aria-label={option.ariaLabel}
            aria-pressed={isSelected}
            onClick={() => {
              onChange(option.value);
            }}
          />
        );
      })}
    </HStack>
  );
}
