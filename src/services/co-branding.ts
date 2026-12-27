import type { CoBrandingConfig } from '@/core/export-enhancements';

/**
 * Device-wide local-only studio co-branding configuration (#12).
 * Governing spec: BP §6 (principle 5 — no project facts in device preferences), §14.1, Fig 10.
 *
 * Stored exclusively in `localStorage` under `'briefora:co-branding'`.
 * Never linked to any project, never sent to a server.
 */

export type { CoBrandingConfig } from '@/core/export-enhancements';

export const CO_BRANDING_STORAGE_KEY = 'briefora:co-branding';
export const MAX_STUDIO_LOGO_BYTES = 250 * 1024;
export const MAX_STUDIO_NAME_LENGTH = 100;
export const PNG_DATA_URL_PREFIX = 'data:image/png;base64,';

const BASE64_BODY_RE = /^[A-Za-z0-9+/]*={0,2}$/;

const DEFAULT_CO_BRANDING_CONFIG: CoBrandingConfig = {
  studioName: '',
  enabled: false,
};

function getSafeLocalStorage(): Storage | null {
  try {
    const candidate: unknown = (globalThis as { localStorage?: unknown }).localStorage;
    if (
      typeof candidate === 'object' &&
      candidate !== null &&
      typeof (candidate as Storage).getItem === 'function' &&
      typeof (candidate as Storage).setItem === 'function' &&
      typeof (candidate as Storage).removeItem === 'function'
    ) {
      return candidate as Storage;
    }
    return null;
  } catch {
    return null;
  }
}

function computeBase64DecodedByteLength(base64: string): number {
  let padding = 0;
  if (base64.endsWith('==')) {
    padding = 2;
  } else if (base64.endsWith('=')) {
    padding = 1;
  }
  return Math.floor((base64.length * 3) / 4) - padding;
}

function validatePngDataUrl(
  dataUrl: string,
): { ok: true; byteSize: number } | { ok: false; error: string } {
  if (!dataUrl.startsWith(PNG_DATA_URL_PREFIX)) {
    return {
      ok: false,
      error: `Studio logo must be a PNG data URL starting with "${PNG_DATA_URL_PREFIX}".`,
    };
  }

  const base64Body = dataUrl.slice(PNG_DATA_URL_PREFIX.length);
  if (base64Body.length === 0 || base64Body.length % 4 !== 0 || !BASE64_BODY_RE.test(base64Body)) {
    return {
      ok: false,
      error: 'Studio logo PNG data URL contains invalid base64 content.',
    };
  }

  const byteSize = computeBase64DecodedByteLength(base64Body);
  if (byteSize <= 0) {
    return {
      ok: false,
      error: 'Studio logo PNG data URL is empty.',
    };
  }

  if (byteSize > MAX_STUDIO_LOGO_BYTES) {
    return {
      ok: false,
      error: `Studio logo exceeds the ${String(Math.round(MAX_STUDIO_LOGO_BYTES / 1024))} KB limit.`,
    };
  }

  return { ok: true, byteSize };
}

/**
 * Validate a selected logo file before reading it as a PNG data URL (#12).
 * Accepts browser `File` objects or minimal `{ type, size }` descriptors.
 */
export function validateStudioLogoFile(file: {
  type: string;
  size: number;
  name?: string;
}): { ok: true } | { ok: false; error: string } {
  if (file.type !== 'image/png') {
    return {
      ok: false,
      error: 'Only PNG studio logos (image/png) are supported.',
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      error: 'Studio logo file is empty.',
    };
  }

  if (file.size > MAX_STUDIO_LOGO_BYTES) {
    return {
      ok: false,
      error: `Studio logo must be ${String(Math.round(MAX_STUDIO_LOGO_BYTES / 1024))} KB or smaller.`,
    };
  }

  return { ok: true };
}

/**
 * Read the device-wide co-branding config from `localStorage` (#12).
 * Safe in SSR, private mode, and when stored JSON is missing or corrupted.
 */
export function readCoBrandingConfig(): CoBrandingConfig {
  const storage = getSafeLocalStorage();
  if (storage === null) {
    return { ...DEFAULT_CO_BRANDING_CONFIG };
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(CO_BRANDING_STORAGE_KEY);
  } catch {
    return { ...DEFAULT_CO_BRANDING_CONFIG };
  }

  if (raw === null || raw.trim().length === 0) {
    return { ...DEFAULT_CO_BRANDING_CONFIG };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return { ...DEFAULT_CO_BRANDING_CONFIG };
    }

    const record = parsed as Record<string, unknown>;
    const studioName =
      typeof record.studioName === 'string'
        ? record.studioName.trim().slice(0, MAX_STUDIO_NAME_LENGTH)
        : '';
    const enabled = record.enabled === true;

    let logoDataUrl: string | undefined;
    if (typeof record.logoDataUrl === 'string' && record.logoDataUrl.length > 0) {
      const check = validatePngDataUrl(record.logoDataUrl);
      if (check.ok) {
        logoDataUrl = record.logoDataUrl;
      }
    }

    return {
      studioName,
      enabled,
      ...(logoDataUrl !== undefined ? { logoDataUrl } : {}),
    };
  } catch {
    return { ...DEFAULT_CO_BRANDING_CONFIG };
  }
}

/**
 * Validate and persist the device-wide co-branding config in `localStorage` (#12).
 * Throws an `Error` if `logoDataUrl` fails PNG prefix or 250 KB size validation.
 * Safely no-ops storage writes in SSR or restricted private browsing environments.
 */
export function writeCoBrandingConfig(config: CoBrandingConfig): CoBrandingConfig {
  const studioName = config.studioName.trim().slice(0, MAX_STUDIO_NAME_LENGTH);
  const enabled = config.enabled;

  let logoDataUrl: string | undefined;
  if (config.logoDataUrl !== undefined && config.logoDataUrl.length > 0) {
    const check = validatePngDataUrl(config.logoDataUrl);
    if (!check.ok) {
      throw new Error(check.error);
    }
    logoDataUrl = config.logoDataUrl;
  }

  const normalized: CoBrandingConfig = {
    studioName,
    enabled,
    ...(logoDataUrl !== undefined ? { logoDataUrl } : {}),
  };

  const storage = getSafeLocalStorage();
  if (storage !== null) {
    try {
      storage.setItem(CO_BRANDING_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Safe no-op on quota or private-mode write errors.
    }
  }

  return normalized;
}

/**
 * Remove the device-wide co-branding config from `localStorage` (#12).
 * Safe in SSR and private mode.
 */
export function clearCoBrandingConfig(): void {
  const storage = getSafeLocalStorage();
  if (storage === null) {
    return;
  }
  try {
    storage.removeItem(CO_BRANDING_STORAGE_KEY);
  } catch {
    // Safe no-op in restricted storage environments.
  }
}
