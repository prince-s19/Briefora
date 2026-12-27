import Dexie, { type DexieOptions, type Table } from 'dexie';
import {
  replayScopeRun,
  runScopeAgent,
  type ScopeAgentInput,
  type ScopeAgentOptions,
  type ScopeAgentRun,
  type ScopeReplayResult,
} from '@/core/scope-agent';
import {
  evaluateScopePolicy,
  formatConfidenceWithThreshold,
  type ScopePolicyInput,
  type ScopePolicyResult,
} from '@/core/scope-policy';
import {
  decryptJson,
  encryptJson,
  generateProjectKey,
  type EncryptedPayload,
} from '@/infra/crypto';

/**
 * Scope agent orchestration service with injectable encrypted trace storage port.
 * Governing spec: Round 3 Stage 2 (I-2), F31, F32; BP §15 (encrypted per-project storage), Fig 9, Fig 10.
 * Zero plain-text run or trace content is stored in IndexedDB rows.
 */

export const SCOPE_TRACES_DB_NAME = 'briefora-scope-traces-db';

export interface ScopeTraceKeyringRow {
  project_id: string;
  key: CryptoKey;
  created_at: number;
}

export interface EncryptedScopeTraceRow {
  id: string;
  project_id: string;
  created_at: number;
  payload: EncryptedPayload;
}

interface StoredEncryptedScopeTraceRow extends EncryptedScopeTraceRow {
  pk: string;
}

export interface EncryptedScopeTraceStorePort {
  getProjectKey(projectId: string): Promise<CryptoKey>;
  saveEncryptedTrace(row: EncryptedScopeTraceRow): Promise<void>;
  getEncryptedTrace(projectId: string, runId: string): Promise<EncryptedScopeTraceRow | null>;
  listEncryptedTraces(projectId: string): Promise<EncryptedScopeTraceRow[]>;
  deleteProjectTraces(projectId: string): Promise<void>;
}

export interface DexieEncryptedScopeTraceStore extends EncryptedScopeTraceStorePort {
  hasProjectKey(projectId: string): Promise<boolean>;
  close(): void;
}

export class BrieforaScopeTracesDexieDB extends Dexie {
  keyring!: Table<ScopeTraceKeyringRow, string>;
  traces!: Table<StoredEncryptedScopeTraceRow, string>;

  constructor(dbName = SCOPE_TRACES_DB_NAME, options?: DexieOptions) {
    super(dbName, options);
    this.version(1).stores({
      keyring: 'project_id, created_at',
      traces: 'pk, project_id, id, created_at',
    });
  }
}

function makeTracePk(projectId: string, runId: string): string {
  return `${projectId}::${runId}`;
}

function stripPk(row: StoredEncryptedScopeTraceRow): EncryptedScopeTraceRow {
  return {
    id: row.id,
    project_id: row.project_id,
    created_at: row.created_at,
    payload: row.payload,
  };
}

/**
 * Crypto-shreds all scope agent trace data for a project in `briefora-scope-traces-db`:
 * deletes the project key FIRST, then deletes all encrypted trace rows (BP §15.2, Fig 9).
 */
export async function deleteProjectTraces(
  projectId: string,
  options?: { dbName?: string; dexieOptions?: DexieOptions },
): Promise<void> {
  const db = new BrieforaScopeTracesDexieDB(
    options?.dbName ?? SCOPE_TRACES_DB_NAME,
    options?.dexieOptions,
  );
  try {
    // Crypto-shred: destroy the per-project encryption key before deleting ciphertext rows.
    await db.keyring.delete(projectId);
    await db.traces.where('project_id').equals(projectId).delete();
  } finally {
    db.close();
  }
}

/**
 * Dexie-backed encrypted trace store using separate `keyring` and `traces` tables in
 * `briefora-scope-traces-db`. Uses non-extractable per-project AES-256-GCM keys and fresh
 * 96-bit IVs via `src/infra/crypto.ts`.
 */
export function createDexieEncryptedScopeTraceStore(
  dbName = SCOPE_TRACES_DB_NAME,
  options?: DexieOptions,
): DexieEncryptedScopeTraceStore {
  const db = new BrieforaScopeTracesDexieDB(dbName, options);

  return {
    async getProjectKey(projectId: string): Promise<CryptoKey> {
      const existing = await db.keyring.get(projectId);
      if (existing) {
        return existing.key;
      }
      const created = await generateProjectKey();
      await db.keyring.put({
        project_id: projectId,
        key: created,
        created_at: Date.now(),
      });
      return created;
    },
    async saveEncryptedTrace(row: EncryptedScopeTraceRow): Promise<void> {
      await db.traces.put({
        ...row,
        pk: makeTracePk(row.project_id, row.id),
      });
    },
    async getEncryptedTrace(
      projectId: string,
      runId: string,
    ): Promise<EncryptedScopeTraceRow | null> {
      const found = await db.traces.get(makeTracePk(projectId, runId));
      return found ? stripPk(found) : null;
    },
    async listEncryptedTraces(projectId: string): Promise<EncryptedScopeTraceRow[]> {
      const found = await db.traces.where('project_id').equals(projectId).toArray();
      return found.map(stripPk);
    },
    async deleteProjectTraces(projectId: string): Promise<void> {
      // Crypto-shred: destroy the key FIRST, then delete all encrypted trace rows.
      await db.keyring.delete(projectId);
      await db.traces.where('project_id').equals(projectId).delete();
    },
    async hasProjectKey(projectId: string): Promise<boolean> {
      const found = await db.keyring.get(projectId);
      return found !== undefined;
    },
    close(): void {
      db.close();
    },
  };
}

/**
 * In-memory encrypted trace store port using real per-project AES-256-GCM keys.
 * Useful for lightweight tests and ephemeral previews; never stores plain-text run or trace data.
 */
export function createInMemoryEncryptedScopeTraceStore(): EncryptedScopeTraceStorePort {
  const keys = new Map<string, CryptoKey>();
  const rows = new Map<string, EncryptedScopeTraceRow[]>();

  return {
    async getProjectKey(projectId: string): Promise<CryptoKey> {
      const existing = keys.get(projectId);
      if (existing) {
        return existing;
      }
      const created = await generateProjectKey();
      keys.set(projectId, created);
      return created;
    },
    saveEncryptedTrace(row: EncryptedScopeTraceRow): Promise<void> {
      const list = rows.get(row.project_id) ?? [];
      list.push(row);
      rows.set(row.project_id, list);
      return Promise.resolve();
    },
    getEncryptedTrace(projectId: string, runId: string): Promise<EncryptedScopeTraceRow | null> {
      const list = rows.get(projectId) ?? [];
      return Promise.resolve(list.find((r) => r.id === runId) ?? null);
    },
    listEncryptedTraces(projectId: string): Promise<EncryptedScopeTraceRow[]> {
      return Promise.resolve([...(rows.get(projectId) ?? [])]);
    },
    deleteProjectTraces(projectId: string): Promise<void> {
      // Crypto-shred: destroy the key FIRST, then delete ciphertext rows.
      keys.delete(projectId);
      rows.delete(projectId);
      return Promise.resolve();
    },
  };
}

/**
 * F31, F32: Execute a scope agent run and persist its trace encrypted with the project key.
 */
export async function executeAndStoreScopeAgentRun(
  port: EncryptedScopeTraceStorePort,
  projectId: string,
  input: ScopeAgentInput,
  options?: ScopeAgentOptions,
): Promise<ScopeAgentRun> {
  const run = runScopeAgent(input, options);
  const key = await port.getProjectKey(projectId);
  const payload = await encryptJson(key, run);

  await port.saveEncryptedTrace({
    id: run.runId,
    project_id: projectId,
    created_at: Date.now(),
    payload,
  });

  return run;
}

/**
 * F31: Load an encrypted trace row for a project, decrypt in memory, and replay deterministically.
 */
export async function loadAndReplayScopeAgentRun(
  port: EncryptedScopeTraceStorePort,
  projectId: string,
  runId: string,
): Promise<{ run: ScopeAgentRun; replay: ScopeReplayResult } | null> {
  const row = await port.getEncryptedTrace(projectId, runId);
  if (!row) {
    return null;
  }
  const key = await port.getProjectKey(projectId);
  const run = await decryptJson<ScopeAgentRun>(key, row.payload);
  const replay = replayScopeRun(run);
  return { run, replay };
}

/**
 * F32: Evaluate deterministic scope policy decision table.
 */
export function evaluatePolicyDecision(input: ScopePolicyInput): ScopePolicyResult {
  return evaluateScopePolicy(input);
}

/**
 * F32: Format confidence score with active threshold and calibration note.
 */
export function formatConfidenceDisplay(score: number, threshold: number): string {
  return formatConfidenceWithThreshold(score, threshold);
}
