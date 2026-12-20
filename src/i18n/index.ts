import type { UiLanguage } from '@/shared/schemas';
import enStrings from './en.json';
import hiStrings from './hi.json';
import taStrings from './ta.json';

/**
 * UI internationalisation dictionary loader and translator (BP §10; AGENTS.md §2.4).
 * Missing Tamil/Hindi UI strings are marked `TODO(i18n)` and fall back to English
 * without inventing unverified translations.
 */

export const TODO_I18N_PREFIX = 'TODO(i18n):';
export const SUPPORTED_UI_LANGUAGES: readonly UiLanguage[] = ['en', 'ta', 'hi'];

export type I18nCatalog = typeof enStrings;

type DotPaths<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends Record<string, unknown>
    ? DotPaths<T[K], `${Prefix}${K}.`>
    : `${Prefix}${K}`;
}[keyof T & string];

export type I18nKey = DotPaths<I18nCatalog>;

const CATALOGS: Record<UiLanguage, Record<string, unknown>> = {
  en: enStrings,
  ta: taStrings,
  hi: hiStrings,
};

function readPath(obj: Record<string, unknown>, key: string): string | undefined {
  const parts = key.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (typeof current !== 'object' || current === null || !(part in current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string' ? current : undefined;
}

function collectLeafKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      keys.push(path);
    } else if (typeof v === 'object' && v !== null) {
      keys.push(...collectLeafKeys(v as Record<string, unknown>, path));
    }
  }
  return keys;
}

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
    const value = params[name];
    return value !== undefined ? String(value) : `{{${name}}}`;
  });
}

/**
 * Returns true if the translation for `key` in `language` is missing or marked `TODO(i18n)`.
 */
export function isTranslationPending(language: UiLanguage, key: I18nKey): boolean {
  if (language === 'en') {
    return false;
  }
  const raw = readPath(CATALOGS[language], key);
  return raw === undefined || raw.trim().length === 0 || raw.startsWith(TODO_I18N_PREFIX);
}

/**
 * Lists all keys that are missing or marked `TODO(i18n)` in the given UI language.
 */
export function getPendingTranslationKeys(language: UiLanguage): I18nKey[] {
  const allKeys = collectLeafKeys(enStrings) as I18nKey[];
  return allKeys.filter((k) => isTranslationPending(language, k));
}

/**
 * Returns all canonical i18n keys defined in `en.json`.
 */
export function getAllI18nKeys(): I18nKey[] {
  return collectLeafKeys(enStrings) as I18nKey[];
}

/**
 * Resolves a UI string for `language`, falling back to `en.json` whenever a string is
 * missing or marked `TODO(i18n)` so no unverified translations are shown.
 */
export function t(
  language: UiLanguage,
  key: I18nKey,
  params?: Record<string, string | number>,
): string {
  const raw = readPath(CATALOGS[language], key);
  const english = readPath(CATALOGS.en, key) ?? key;

  let resolved: string;
  if (raw === undefined || raw.trim().length === 0 || raw.startsWith(TODO_I18N_PREFIX)) {
    resolved = english;
  } else {
    resolved = raw;
  }

  return interpolate(resolved, params);
}

/**
 * Convenience helper returning a bound translator for a single UI language.
 */
export function createTranslator(language: UiLanguage) {
  return (key: I18nKey, params?: Record<string, string | number>): string =>
    t(language, key, params);
}

export { enStrings, hiStrings, taStrings };
