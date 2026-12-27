import Dexie, { type DexieOptions, type Table } from 'dexie';
import {
  appendNextAuditEntry,
  exportAuditChainBundle,
  GENESIS_HASH,
  verifyApprovedTextHash,
  verifyAuditChain,
  verifyExportedAuditChainOffline,
  type AppendAuditEntryInput,
  type ApprovedTextHashVerificationResult,
  type AuditChainEntry,
  type AuditChainExportBundle,
  type AuditChainVerificationResult,
} from '@/core/audit-chain';
import {
  createDraftChangeOrder,
  isTransitionAllowed,
  SINGLE_DEVICE_LIMITATION_NOTE,
  transitionChangeOrder,
  type ChangeOrderAction,
  type ChangeOrderApprover,
  type ChangeOrderState,
  type ChangeOrderTransitionResult,
  type CreateDraftChangeOrderInput,
  type GovernedChangeOrder,
} from '@/core/change-order-fsm';
import {
  buildTicketExportPack,
  formatTicketPackJiraCsv,
  validateTicketPackV1,
  type BuildTicketExportPackInput,
  type JiraCsvOptions,
  type TicketPackApprover,
  type TicketPackSourceRef,
  type TicketPackV1,
  type TicketPackValidationResult,
} from '@/core/ticket-export';
import {
  decryptJson,
  encryptJson,
  generateProjectKey,
  type EncryptedPayload,
} from '@/infra/crypto';

export {
  buildTicketExportPack,
  formatTicketPackJiraCsv,
  GENESIS_HASH,
  isTransitionAllowed,
  SINGLE_DEVICE_LIMITATION_NOTE,
  validateTicketPackV1,
  type ApprovedTextHashVerificationResult,
  type AuditChainEntry,
  type AuditChainExportBundle,
  type AuditChainVerificationResult,
  type BuildTicketExportPackInput,
  type ChangeOrderAction,
  type ChangeOrderApprover,
  type ChangeOrderState,
  type ChangeOrderTransitionResult,
  type GovernedChangeOrder,
  type JiraCsvOptions,
  type TicketPackApprover,
  type TicketPackSourceRef,
  type TicketPackV1,
  type TicketPackValidationResult,
};

/**
 * Crypto-shreds all governed change orders, audit chain entries, and keyring material
 * for `projectId` from `briefora-governed-db` (key deleted first, then ciphertext rows).
 * No-ops gracefully in non-IndexedDB environments unless `dexieOptions.indexedDB` is provided.
 */
export async function cryptoShredGovernedProjectData(
  projectId: string,
  config?: { dbName?: string; dexieOptions?: DexieOptions },
): Promise<void> {
  if (!config?.dexieOptions?.indexedDB && typeof globalThis.indexedDB === 'undefined') {
    return;
  }
  const repo = createDexieGovernedRepository(config);
  try {
    await repo.deleteProjectData(projectId);
  } finally {
    repo.close();
  }
}

/**
 * Governed change-order workflow and tamper-evident encrypted audit log service.
 * Governing spec: Briefora Round 3 Stage 2 (I-1: F28, F29, F30); BP §15.1–§15.2; Fig 9, Fig 10.
 * Zero plain-text change-order content or audit payloads are stored in IndexedDB rows.
 */

export interface GovernedKeyringRow {
  project_id: string;
  key: CryptoKey;
  created_at: number;
}

export interface EncryptedGovernedChangeOrderRow {
  id: string;
  project_id: string;
  state: ChangeOrderState;
  updated_at: string;
  data_enc: EncryptedPayload;
}

export interface EncryptedAuditChainRow {
  pk: string;
  project_id: string;
  sequence: number;
  created_at: string;
  entry_enc: EncryptedPayload;
}

export class GovernedProjectKeyMissingError extends Error {
  constructor(projectId: string) {
    super(`Encryption key for governed project "${projectId}" is missing or has been shredded.`);
    this.name = 'GovernedProjectKeyMissingError';
  }
}

export class BrieforaGovernedDexieDB extends Dexie {
  keyring!: Table<GovernedKeyringRow, string>;
  governedChangeOrders!: Table<EncryptedGovernedChangeOrderRow, string>;
  auditChain!: Table<EncryptedAuditChainRow, string>;

  constructor(dbName = 'briefora-governed-db', options?: DexieOptions) {
    super(dbName, options);
    this.version(1).stores({
      keyring: 'project_id, created_at',
      governedChangeOrders: 'id, project_id, state, updated_at',
      auditChain: 'pk, project_id, [project_id+sequence], sequence, created_at',
    });
  }
}

export interface GovernedChangeRepository {
  saveChangeOrder(order: GovernedChangeOrder): Promise<void>;
  getChangeOrder(projectId: string, changeOrderId: string): Promise<GovernedChangeOrder | null>;
  listChangeOrders(projectId: string): Promise<GovernedChangeOrder[]>;
  saveAuditEntry(entry: AuditChainEntry): Promise<void>;
  getLatestAuditEntry(projectId: string): Promise<AuditChainEntry | null>;
  listAuditEntries(projectId: string): Promise<AuditChainEntry[]>;
  deleteProjectData(projectId: string): Promise<void>;
  hasProjectKey(projectId: string): Promise<boolean>;
  close(): void;
}

function makeAuditPk(projectId: string, sequence: number): string {
  return `${projectId}:${String(sequence).padStart(10, '0')}`;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Creates a Dexie/IndexedDB-backed encrypted repository using per-project AES-256-GCM keys
 * and fresh random 96-bit IVs per write via `src/infra/crypto.ts`.
 */
export function createDexieGovernedRepository(config?: {
  dbName?: string;
  dexieOptions?: DexieOptions;
}): GovernedChangeRepository & { readonly db: BrieforaGovernedDexieDB } {
  const db = new BrieforaGovernedDexieDB(
    config?.dbName ?? 'briefora-governed-db',
    config?.dexieOptions,
  );

  async function requireOrCreateKey(projectId: string): Promise<CryptoKey> {
    const existing = await db.keyring.get(projectId);
    if (existing) {
      return existing.key;
    }
    const key = await generateProjectKey();
    await db.keyring.put({
      project_id: projectId,
      key,
      created_at: Date.now(),
    });
    return key;
  }

  async function requireKey(projectId: string): Promise<CryptoKey> {
    const existing = await db.keyring.get(projectId);
    if (!existing) {
      throw new GovernedProjectKeyMissingError(projectId);
    }
    return existing.key;
  }

  return {
    db,

    async saveChangeOrder(order) {
      const key = await requireOrCreateKey(order.projectId);
      const data_enc = await encryptJson(key, order);
      await db.governedChangeOrders.put({
        id: order.id,
        project_id: order.projectId,
        state: order.state,
        updated_at: order.updatedAt,
        data_enc,
      });
    },

    async getChangeOrder(projectId, changeOrderId) {
      const row = await db.governedChangeOrders.get(changeOrderId);
      if (!row || row.project_id !== projectId) {
        return null;
      }
      const key = await requireKey(projectId);
      return decryptJson<GovernedChangeOrder>(key, row.data_enc);
    },

    async listChangeOrders(projectId) {
      const rows = await db.governedChangeOrders
        .where('project_id')
        .equals(projectId)
        .sortBy('updated_at');
      if (rows.length === 0) {
        return [];
      }
      const key = await requireKey(projectId);
      return Promise.all(rows.map((row) => decryptJson<GovernedChangeOrder>(key, row.data_enc)));
    },

    async saveAuditEntry(entry) {
      const key = await requireOrCreateKey(entry.projectId);
      const entry_enc = await encryptJson(key, entry);
      await db.auditChain.put({
        pk: makeAuditPk(entry.projectId, entry.sequence),
        project_id: entry.projectId,
        sequence: entry.sequence,
        created_at: entry.timestamp,
        entry_enc,
      });
    },

    async getLatestAuditEntry(projectId) {
      const row = await db.auditChain
        .where('[project_id+sequence]')
        .between([projectId, Dexie.minKey], [projectId, Dexie.maxKey])
        .last();
      if (!row) {
        return null;
      }
      const key = await requireKey(projectId);
      return decryptJson<AuditChainEntry>(key, row.entry_enc);
    },

    async listAuditEntries(projectId) {
      const rows = await db.auditChain
        .where('[project_id+sequence]')
        .between([projectId, Dexie.minKey], [projectId, Dexie.maxKey])
        .toArray();
      if (rows.length === 0) {
        return [];
      }
      const key = await requireKey(projectId);
      return Promise.all(rows.map((row) => decryptJson<AuditChainEntry>(key, row.entry_enc)));
    },

    async deleteProjectData(projectId) {
      // Crypto-shredding (BP §15.2, Fig 9): destroy the project key FIRST, then delete ciphertext rows.
      await db.keyring.delete(projectId);
      await db.governedChangeOrders.where('project_id').equals(projectId).delete();
      await db.auditChain.where('project_id').equals(projectId).delete();
    },

    async hasProjectKey(projectId) {
      return (await db.keyring.get(projectId)) !== undefined;
    },

    close() {
      db.close();
    },
  };
}

/**
 * Creates an encrypted in-memory repository using per-project AES-256-GCM keys
 * (no DOM or IndexedDB dependency; useful for isolated tests or ephemeral sessions).
 */
export function createInMemoryGovernedRepository(): GovernedChangeRepository {
  const keys = new Map<string, CryptoKey>();
  const orders = new Map<string, EncryptedGovernedChangeOrderRow>();
  const audits = new Map<string, EncryptedAuditChainRow[]>();

  async function requireOrCreateKey(projectId: string): Promise<CryptoKey> {
    let key = keys.get(projectId);
    if (!key) {
      key = await generateProjectKey();
      keys.set(projectId, key);
    }
    return key;
  }

  function requireKey(projectId: string): CryptoKey {
    const key = keys.get(projectId);
    if (!key) {
      throw new GovernedProjectKeyMissingError(projectId);
    }
    return key;
  }

  return {
    async saveChangeOrder(order) {
      const key = await requireOrCreateKey(order.projectId);
      const data_enc = await encryptJson(key, order);
      orders.set(order.id, {
        id: order.id,
        project_id: order.projectId,
        state: order.state,
        updated_at: order.updatedAt,
        data_enc,
      });
    },

    async getChangeOrder(projectId, changeOrderId) {
      const row = orders.get(changeOrderId);
      if (!row || row.project_id !== projectId) {
        return null;
      }
      const key = requireKey(projectId);
      return cloneJson(await decryptJson<GovernedChangeOrder>(key, row.data_enc));
    },

    async listChangeOrders(projectId) {
      const rows = Array.from(orders.values())
        .filter((row) => row.project_id === projectId)
        .sort((a, b) => a.updated_at.localeCompare(b.updated_at));
      if (rows.length === 0) {
        return [];
      }
      const key = requireKey(projectId);
      return Promise.all(rows.map((row) => decryptJson<GovernedChangeOrder>(key, row.data_enc)));
    },

    async saveAuditEntry(entry) {
      const key = await requireOrCreateKey(entry.projectId);
      const entry_enc = await encryptJson(key, entry);
      const list = audits.get(entry.projectId) ?? [];
      list.push({
        pk: makeAuditPk(entry.projectId, entry.sequence),
        project_id: entry.projectId,
        sequence: entry.sequence,
        created_at: entry.timestamp,
        entry_enc,
      });
      list.sort((a, b) => a.sequence - b.sequence);
      audits.set(entry.projectId, list);
    },

    async getLatestAuditEntry(projectId) {
      const list = audits.get(projectId);
      if (!list || list.length === 0) {
        return null;
      }
      const last = list[list.length - 1];
      if (!last) {
        return null;
      }
      const key = requireKey(projectId);
      return decryptJson<AuditChainEntry>(key, last.entry_enc);
    },

    async listAuditEntries(projectId) {
      const list = audits.get(projectId);
      if (!list || list.length === 0) {
        return [];
      }
      const key = requireKey(projectId);
      return Promise.all(list.map((row) => decryptJson<AuditChainEntry>(key, row.entry_enc)));
    },

    deleteProjectData(projectId) {
      keys.delete(projectId);
      for (const [id, row] of orders.entries()) {
        if (row.project_id === projectId) {
          orders.delete(id);
        }
      }
      audits.delete(projectId);
      return Promise.resolve();
    },

    hasProjectKey(projectId) {
      return Promise.resolve(keys.has(projectId));
    },

    close() {
      // No-op for in-memory repository.
    },
  };
}

export interface GovernedChangesService {
  createDraft(
    input: CreateDraftChangeOrderInput & { readonly actor: string; readonly eventId: string },
  ): Promise<{ changeOrder: GovernedChangeOrder; auditEntry: AuditChainEntry }>;
  transition(
    projectId: string,
    changeOrderId: string,
    action: ChangeOrderAction,
  ): Promise<{ result: ChangeOrderTransitionResult; auditEntry: AuditChainEntry }>;
  getChangeOrder(projectId: string, changeOrderId: string): Promise<GovernedChangeOrder | null>;
  listChangeOrders(projectId: string): Promise<GovernedChangeOrder[]>;
  verifyChangeOrderText(
    projectId: string,
    changeOrderId: string,
  ): Promise<ApprovedTextHashVerificationResult>;
  appendAuditEntry(projectId: string, input: AppendAuditEntryInput): Promise<AuditChainEntry>;
  listAuditEntries(projectId: string): Promise<AuditChainEntry[]>;
  verifyAuditChain(projectId: string): Promise<AuditChainVerificationResult>;
  exportAuditBundle(projectId: string, exportedAt?: string): Promise<AuditChainExportBundle>;
  verifyAuditBundleOffline(
    bundle: string | AuditChainExportBundle,
  ): Promise<AuditChainVerificationResult>;
  deleteProjectData(projectId: string): Promise<void>;
}

/**
 * Orchestrates governed change orders (F28) and tamper-evident audit chains (F29, F30)
 * over an encrypted repository port.
 */
export function createGovernedChangesService(
  repo: GovernedChangeRepository,
): GovernedChangesService {
  async function appendInternal(input: AppendAuditEntryInput): Promise<AuditChainEntry> {
    const prev = await repo.getLatestAuditEntry(input.projectId);
    const entry = await appendNextAuditEntry(prev, input);
    await repo.saveAuditEntry(entry);
    return entry;
  }

  return {
    // F28, F29: create draft change order and record creation event in hash-chained audit log.
    async createDraft(input) {
      const order = createDraftChangeOrder(input);
      await repo.saveChangeOrder(order);
      const auditEntry = await appendInternal({
        id: input.eventId,
        projectId: order.projectId,
        changeOrderId: order.id,
        eventType: 'change_order_created',
        actor: input.actor.trim(),
        timestamp: input.createdAt,
        payload: {
          changeOrderId: order.id,
          state: order.state,
          hours: order.hours,
          hourlyRate: order.hourlyRate,
          extraRoundFee: order.extraRoundFee,
          amount: order.amount,
          approvalLimit: order.approvalLimit,
          currency: order.currency,
          limitationNote: SINGLE_DEVICE_LIMITATION_NOTE,
        },
      });
      return { changeOrder: order, auditEntry };
    },

    // F28, F29: execute FSM transition; illegal transitions are refused without mutating state
    // and their refusal record is appended to the audit chain.
    async transition(projectId, changeOrderId, action) {
      const existing = await repo.getChangeOrder(projectId, changeOrderId);
      if (!existing) {
        throw new Error(
          `Governed change order "${changeOrderId}" not found for project "${projectId}".`,
        );
      }
      const result = await transitionChangeOrder(existing, action);
      if (result.ok) {
        await repo.saveChangeOrder(result.changeOrder);
      }
      const auditEntry = await appendInternal(result.auditInput);
      return { result, auditEntry };
    },

    // F28: read a single decrypted governed change order.
    getChangeOrder(projectId, changeOrderId) {
      return repo.getChangeOrder(projectId, changeOrderId);
    },

    // F28: list all decrypted governed change orders for a project.
    listChangeOrders(projectId) {
      return repo.listChangeOrders(projectId);
    },

    // F28, F30: verify approved change-order text matches its frozen SHA-256 hash.
    async verifyChangeOrderText(projectId, changeOrderId) {
      const order = await repo.getChangeOrder(projectId, changeOrderId);
      if (!order) {
        throw new Error(
          `Governed change order "${changeOrderId}" not found for project "${projectId}".`,
        );
      }
      if (order.approvedTextHash === undefined) {
        throw new Error(`Change order "${changeOrderId}" has not been approved yet.`);
      }
      return verifyApprovedTextHash(order.text, order.approvedTextHash);
    },

    // F29: append a tamper-evident SHA-256 hash-chained entry for a project.
    appendAuditEntry(projectId, input) {
      if (input.projectId !== projectId) {
        throw new Error('Audit entry projectId must match target project.');
      }
      return appendInternal(input);
    },

    // F30: list decrypted audit chain entries for a project in sequence order.
    listAuditEntries(projectId) {
      return repo.listAuditEntries(projectId);
    },

    // F30: recompute and verify the full hash chain from sequence 1.
    async verifyAuditChain(projectId) {
      const entries = await repo.listAuditEntries(projectId);
      return verifyAuditChain(entries);
    },

    // F30: export an offline-verifiable audit chain bundle.
    async exportAuditBundle(projectId, exportedAt) {
      const entries = await repo.listAuditEntries(projectId);
      return exportAuditChainBundle(projectId, entries, exportedAt);
    },

    // F30: verify an exported audit chain bundle with zero network calls.
    verifyAuditBundleOffline(bundle) {
      return verifyExportedAuditChainOffline(bundle);
    },

    // F28-F30: crypto-shredding delete (key destroyed first, then encrypted rows).
    deleteProjectData(projectId) {
      return repo.deleteProjectData(projectId);
    },
  };
}
