/**
 * Tamper-evident SHA-256 hash-chained audit log and offline bundle verification.
 * Governing spec: Briefora Round 3 Stage 2 (I-1: F29, F30); Fig 10 (pure core: no DOM, no network, no storage).
 */

export const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

export const AUDIT_BUNDLE_VERSION = '1';

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;

export interface AuditChainEntry {
  readonly sequence: number;
  readonly id: string;
  readonly projectId: string;
  readonly changeOrderId?: string;
  readonly eventType: string;
  readonly actor: string;
  readonly timestamp: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly prevHash: string;
  readonly entryHash: string;
}

export interface AppendAuditEntryInput {
  readonly id: string;
  readonly projectId: string;
  readonly changeOrderId?: string;
  readonly eventType: string;
  readonly actor: string;
  readonly timestamp: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export type AuditChainVerificationResult =
  | {
      readonly ok: true;
      readonly length: number;
      readonly headHash: string;
    }
  | {
      readonly ok: false;
      readonly brokenSequence: number;
      readonly reason: string;
    };

export type ApprovedTextHashVerificationResult =
  | {
      readonly ok: true;
      readonly expectedHash: string;
      readonly actualHash: string;
    }
  | {
      readonly ok: false;
      readonly expectedHash: string;
      readonly actualHash: string;
      readonly reason: string;
    };

export interface AuditChainExportBundle {
  readonly bundleVersion: typeof AUDIT_BUNDLE_VERSION;
  readonly projectId: string;
  readonly genesisHash: string;
  readonly exportedAt: string;
  readonly entryCount: number;
  readonly headHash: string;
  readonly entries: readonly AuditChainEntry[];
}

function getSubtleCrypto(): SubtleCrypto {
  if (typeof globalThis.crypto === 'undefined' || typeof globalThis.crypto.subtle === 'undefined') {
    throw new Error('Web Crypto API (globalThis.crypto.subtle) is required for SHA-256 hashing.');
  }
  return globalThis.crypto.subtle;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Serializes a JSON-compatible value into a canonical deterministic JSON string:
 * object keys sorted lexicographically, `undefined` object properties omitted.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  const kind = typeof value;
  if (kind === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (kind === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Canonical JSON does not support non-finite numbers (NaN or Infinity).');
    }
    return JSON.stringify(value);
  }
  if (kind === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => (item === undefined ? 'null' : canonicalizeJson(item)));
    return `[${items.join(',')}]`;
  }
  if (kind === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const propValue = record[key];
      if (propValue === undefined) {
        continue;
      }
      parts.push(`${JSON.stringify(key)}:${canonicalizeJson(propValue)}`);
    }
    return `{${parts.join(',')}}`;
  }
  throw new Error(`Unsupported value type in canonical JSON: ${kind}.`);
}

function clonePayload(payload: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return JSON.parse(canonicalizeJson(payload)) as Record<string, unknown>;
}

/**
 * Computes lowercase hex SHA-256 digest of a UTF-8 string using Web Crypto API.
 */
export async function hashTextSha256(text: string): Promise<string> {
  const subtle = getSubtleCrypto();
  const encoded = new TextEncoder().encode(text);
  const digest = await subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Computes the canonical SHA-256 entry hash over all entry fields (excluding `entryHash`) + `prevHash`.
 */
export async function computeAuditEntryHash(
  fields: Omit<AuditChainEntry, 'entryHash'>,
): Promise<string> {
  const canonicalPayload = canonicalizeJson({
    sequence: fields.sequence,
    id: fields.id,
    projectId: fields.projectId,
    ...(fields.changeOrderId !== undefined ? { changeOrderId: fields.changeOrderId } : {}),
    eventType: fields.eventType,
    actor: fields.actor,
    timestamp: fields.timestamp,
    payload: fields.payload,
    prevHash: fields.prevHash,
  });
  return hashTextSha256(canonicalPayload);
}

/**
 * F29 helper: builds the next audit chain entry linked to `prevEntry` (or GENESIS_HASH).
 * Useful for O(1) persistent appends while keeping `verifyAuditChain` strictly O(n) from sequence 1.
 */
export async function appendNextAuditEntry(
  prevEntry: AuditChainEntry | null,
  input: AppendAuditEntryInput,
): Promise<AuditChainEntry> {
  const sequence = prevEntry === null ? 1 : prevEntry.sequence + 1;
  const prevHash = prevEntry === null ? GENESIS_HASH : prevEntry.entryHash;
  const fields: Omit<AuditChainEntry, 'entryHash'> = {
    sequence,
    id: input.id,
    projectId: input.projectId,
    ...(input.changeOrderId !== undefined ? { changeOrderId: input.changeOrderId } : {}),
    eventType: input.eventType,
    actor: input.actor,
    timestamp: input.timestamp,
    payload: clonePayload(input.payload),
    prevHash,
  };
  const entryHash = await computeAuditEntryHash(fields);
  return {
    ...fields,
    entryHash,
  };
}

/**
 * F29: appends a new tamper-evident SHA-256 hash-chained entry without mutating the input chain.
 */
export async function appendAuditEntry(
  chain: readonly AuditChainEntry[],
  input: AppendAuditEntryInput,
): Promise<{ entry: AuditChainEntry; chain: AuditChainEntry[] }> {
  const prevEntry = chain.length === 0 ? null : (chain[chain.length - 1] ?? null);
  if (prevEntry !== null && prevEntry.sequence !== chain.length) {
    throw new Error(
      `Cannot append to non-contiguous audit chain: expected tail sequence ${String(chain.length)}, got ${String(prevEntry.sequence)}.`,
    );
  }
  const entry = await appendNextAuditEntry(prevEntry, input);
  return {
    entry,
    chain: [...chain, entry],
  };
}

/**
 * F30: recomputes and verifies the full audit chain starting at sequence 1 against GENESIS_HASH.
 */
export async function verifyAuditChain(
  entries: readonly AuditChainEntry[],
): Promise<AuditChainVerificationResult> {
  if (entries.length === 0) {
    return { ok: true, length: 0, headHash: GENESIS_HASH };
  }

  let expectedPrevHash = GENESIS_HASH;

  for (let i = 0; i < entries.length; i += 1) {
    const expectedSequence = i + 1;
    const entry = entries[i];
    if (!entry) {
      return {
        ok: false,
        brokenSequence: expectedSequence,
        reason: `Missing audit entry at sequence ${String(expectedSequence)}.`,
      };
    }

    if (!Number.isInteger(entry.sequence) || entry.sequence !== expectedSequence) {
      return {
        ok: false,
        brokenSequence: expectedSequence,
        reason: `Sequence mismatch at position ${String(expectedSequence)}: found sequence ${String(entry.sequence)}.`,
      };
    }

    if (entry.prevHash !== expectedPrevHash) {
      return {
        ok: false,
        brokenSequence: expectedSequence,
        reason: `prevHash mismatch at sequence ${String(expectedSequence)}.`,
      };
    }

    if (!SHA256_HEX_REGEX.test(entry.entryHash)) {
      return {
        ok: false,
        brokenSequence: expectedSequence,
        reason: `Invalid entryHash format at sequence ${String(expectedSequence)}.`,
      };
    }

    let recomputedHash: string;
    try {
      recomputedHash = await computeAuditEntryHash({
        sequence: entry.sequence,
        id: entry.id,
        projectId: entry.projectId,
        ...(entry.changeOrderId !== undefined ? { changeOrderId: entry.changeOrderId } : {}),
        eventType: entry.eventType,
        actor: entry.actor,
        timestamp: entry.timestamp,
        payload: entry.payload,
        prevHash: entry.prevHash,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Canonicalization failed';
      return {
        ok: false,
        brokenSequence: expectedSequence,
        reason: `Failed to recompute hash at sequence ${String(expectedSequence)}: ${detail}.`,
      };
    }

    if (recomputedHash !== entry.entryHash) {
      return {
        ok: false,
        brokenSequence: expectedSequence,
        reason: `Entry hash mismatch at sequence ${String(expectedSequence)}: entry content has been tampered with.`,
      };
    }

    expectedPrevHash = entry.entryHash;
  }

  return {
    ok: true,
    length: entries.length,
    headHash: expectedPrevHash,
  };
}

/**
 * Verifies that approved change-order text has not been edited since approval.
 */
export async function verifyApprovedTextHash(
  approvedText: string,
  expectedSha256: string,
): Promise<ApprovedTextHashVerificationResult> {
  const actualHash = await hashTextSha256(approvedText);
  if (!SHA256_HEX_REGEX.test(expectedSha256)) {
    return {
      ok: false,
      expectedHash: expectedSha256,
      actualHash,
      reason: 'Stored approved text hash is not a valid SHA-256 hex digest.',
    };
  }
  if (actualHash !== expectedSha256) {
    return {
      ok: false,
      expectedHash: expectedSha256,
      actualHash,
      reason: 'Approved change-order text hash mismatch: text was modified after approval.',
    };
  }
  return {
    ok: true,
    expectedHash: expectedSha256,
    actualHash,
  };
}

/**
 * Exports a self-contained, offline-verifiable audit chain bundle after verifying integrity.
 */
export async function exportAuditChainBundle(
  projectId: string,
  entries: readonly AuditChainEntry[],
  exportedAt: string = new Date().toISOString(),
): Promise<AuditChainExportBundle> {
  const verification = await verifyAuditChain(entries);
  if (!verification.ok) {
    throw new Error(
      `Cannot export broken audit chain at sequence ${String(verification.brokenSequence)}: ${verification.reason}`,
    );
  }
  for (const entry of entries) {
    if (entry.projectId !== projectId) {
      throw new Error(
        `Cannot export audit chain: entry at sequence ${String(entry.sequence)} belongs to a different project.`,
      );
    }
  }
  const clonedEntries = JSON.parse(canonicalizeJson(entries)) as AuditChainEntry[];
  return {
    bundleVersion: AUDIT_BUNDLE_VERSION,
    projectId,
    genesisHash: GENESIS_HASH,
    exportedAt,
    entryCount: clonedEntries.length,
    headHash: verification.headHash,
    entries: clonedEntries,
  };
}

function isAuditEntryShape(value: unknown): value is AuditChainEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.sequence === 'number' &&
    typeof obj.id === 'string' &&
    typeof obj.projectId === 'string' &&
    (obj.changeOrderId === undefined || typeof obj.changeOrderId === 'string') &&
    typeof obj.eventType === 'string' &&
    typeof obj.actor === 'string' &&
    typeof obj.timestamp === 'string' &&
    typeof obj.payload === 'object' &&
    obj.payload !== null &&
    !Array.isArray(obj.payload) &&
    typeof obj.prevHash === 'string' &&
    typeof obj.entryHash === 'string'
  );
}

/**
 * Verifies an exported audit chain bundle completely offline with zero network calls.
 */
export async function verifyExportedAuditChainOffline(
  bundleInput: string | AuditChainExportBundle,
): Promise<AuditChainVerificationResult> {
  let parsed: unknown;
  if (typeof bundleInput === 'string') {
    try {
      parsed = JSON.parse(bundleInput) as unknown;
    } catch {
      return {
        ok: false,
        brokenSequence: 0,
        reason: 'Invalid JSON in exported audit chain bundle.',
      };
    }
  } else {
    parsed = bundleInput;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      brokenSequence: 0,
      reason: 'Exported audit chain bundle must be a JSON object.',
    };
  }

  const bundle = parsed as Record<string, unknown>;
  if (bundle.bundleVersion !== AUDIT_BUNDLE_VERSION) {
    return {
      ok: false,
      brokenSequence: 0,
      reason: `Unsupported audit chain bundle version: ${JSON.stringify(bundle.bundleVersion)}.`,
    };
  }
  if (typeof bundle.projectId !== 'string' || bundle.projectId.length === 0) {
    return {
      ok: false,
      brokenSequence: 0,
      reason: 'Exported audit chain bundle is missing a valid projectId.',
    };
  }
  if (bundle.genesisHash !== GENESIS_HASH) {
    return {
      ok: false,
      brokenSequence: 0,
      reason: 'Exported audit chain bundle genesisHash does not match the canonical genesis hash.',
    };
  }
  if (!Array.isArray(bundle.entries)) {
    return {
      ok: false,
      brokenSequence: 0,
      reason: 'Exported audit chain bundle entries must be an array.',
    };
  }
  if (bundle.entryCount !== bundle.entries.length) {
    return {
      ok: false,
      brokenSequence: 0,
      reason: `Exported audit chain bundle entryCount (${JSON.stringify(bundle.entryCount)}) does not match entries length (${String(bundle.entries.length)}).`,
    };
  }
  if (typeof bundle.headHash !== 'string' || !SHA256_HEX_REGEX.test(bundle.headHash)) {
    return {
      ok: false,
      brokenSequence: 0,
      reason: 'Exported audit chain bundle headHash is missing or malformed.',
    };
  }

  const entries: AuditChainEntry[] = [];
  for (let i = 0; i < bundle.entries.length; i += 1) {
    const rawEntry: unknown = bundle.entries[i];
    if (!isAuditEntryShape(rawEntry)) {
      return {
        ok: false,
        brokenSequence: i + 1,
        reason: `Malformed audit entry shape at position ${String(i + 1)}.`,
      };
    }
    if (rawEntry.projectId !== bundle.projectId) {
      return {
        ok: false,
        brokenSequence: i + 1,
        reason: `Project ID mismatch at sequence ${String(i + 1)}.`,
      };
    }
    entries.push(rawEntry);
  }

  const chainResult = await verifyAuditChain(entries);
  if (!chainResult.ok) {
    return chainResult;
  }

  if (chainResult.headHash !== bundle.headHash) {
    return {
      ok: false,
      brokenSequence: entries.length,
      reason: 'Exported audit chain bundle headHash does not match the recomputed chain head.',
    };
  }

  return chainResult;
}
