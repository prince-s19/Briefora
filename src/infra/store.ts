import Dexie, { type DexieOptions, type Table } from 'dexie';
import type {
  ClaimLabel,
  MatchType,
  ScopeVerdict,
  StyleProfile,
  SupportedLanguage,
  TemplateSlot,
} from '@/shared/schemas';
import {
  decryptField,
  decryptJson,
  encryptField,
  encryptJson,
  generateProjectKey,
  type EncryptedPayload,
} from './crypto';

/**
 * Encrypted IndexedDB store using Dexie.
 * Governing spec: BP §15, §15.1, §15.2; Fig 8, Fig 9.
 * Every text field is encrypted with the project key; only ids, foreign keys, timestamps,
 * and non-text numbers/enums remain plain. Keyring and ciphertext live in separate tables.
 */

export type RequestSourceType = 'paste' | 'pdf' | 'docx' | 'txt' | 'whatsapp';
export type SnapshotSource = 'initial' | 'client_reply' | 'change_order' | 'manual_edit';
export type ChangeRequestStatus = 'draft' | 'proposed' | 'accepted' | 'rejected';
export type AuditEventType =
  | 'project_created'
  | 'snapshot_created'
  | 'claim_dropped'
  | 'claim_downgraded'
  | 'scope_checked'
  | 'change_order_drafted'
  | 'change_accepted'
  | 'change_rejected'
  | 'client_link_created'
  | 'client_reply_applied'
  | 'unplanned_work_logged'
  | 'chat_copied_to_project';

export interface KeyringRow {
  project_id: string;
  key: CryptoKey;
  created_at: number;
}

export interface EncryptedProjectRow {
  id: string;
  name_enc: EncryptedPayload;
  client_label_enc: EncryptedPayload;
  currency_enc: EncryptedPayload;
  language: SupportedLanguage;
  hourly_rate: number;
  revision_rounds: number;
  extra_round_fee: number;
  created_at: number;
}

export interface EncryptedRequestRow {
  id: string;
  project_id: string;
  source_type: RequestSourceType;
  masked_text_enc: EncryptedPayload;
  original_text_enc?: EncryptedPayload;
  created_at: number;
}

export interface EncryptedClaimRow {
  id: string;
  request_id: string;
  project_id: string;
  point_enc: EncryptedPayload;
  label: ClaimLabel;
  reason_enc: EncryptedPayload;
  quote_enc: EncryptedPayload;
  span_start: number;
  span_end: number;
  match_type: MatchType;
  confidence: number | null;
  slot?: TemplateSlot;
  created_at: number;
}

export interface EncryptedSnapshotRow {
  id: string;
  project_id: string;
  version: number;
  source: SnapshotSource;
  claims_json_enc: EncryptedPayload;
  created_at: number;
}

export interface EncryptedChangeRequestRow {
  id: string;
  project_id: string;
  verdict: ScopeVerdict;
  quote_enc: EncryptedPayload;
  item_enc: EncryptedPayload;
  reason_enc: EncryptedPayload;
  order_text_enc: EncryptedPayload;
  hours_est: number;
  amount: number;
  status: ChangeRequestStatus;
  paid: boolean;
  created_at: number;
}

export interface EncryptedAuditEventRow {
  id: string;
  project_id: string;
  type: AuditEventType;
  detail_enc: EncryptedPayload;
  created_at: number;
}

export interface EditSignals {
  shorter: number;
  longer: number;
  more_formal: number;
  more_friendly: number;
  total_edits: number;
}

export interface DeviceStyleProfileRow extends StyleProfile {
  id: 'device';
  edit_signals: EditSignals;
}

export interface DecryptedProject {
  id: string;
  name: string;
  client_label: string;
  currency: string;
  language: SupportedLanguage;
  hourly_rate: number;
  revision_rounds: number;
  extra_round_fee: number;
  created_at: number;
}

export interface DecryptedRequest {
  id: string;
  project_id: string;
  source_type: RequestSourceType;
  masked_text: string;
  original_text?: string;
  created_at: number;
}

export interface DecryptedClaim {
  id: string;
  request_id: string;
  project_id: string;
  point: string;
  label: ClaimLabel;
  reason: string;
  quote: string;
  span_start: number;
  span_end: number;
  match_type: MatchType;
  confidence: number | null;
  slot?: TemplateSlot;
  created_at: number;
}

export interface SnapshotClaimEntry {
  id: string;
  point: string;
  label: ClaimLabel;
  quote: string;
  reason: string;
  slot?: TemplateSlot;
  match_type: MatchType;
  confidence: number | null;
}

export interface DecryptedSnapshot {
  id: string;
  project_id: string;
  version: number;
  source: SnapshotSource;
  claims: SnapshotClaimEntry[];
  created_at: number;
}

export interface DecryptedChangeRequest {
  id: string;
  project_id: string;
  verdict: ScopeVerdict;
  quote: string;
  item: string;
  reason: string;
  order_text: string;
  hours_est: number;
  amount: number;
  status: ChangeRequestStatus;
  paid: boolean;
  created_at: number;
}

export interface DecryptedAuditEvent {
  id: string;
  project_id: string;
  type: AuditEventType;
  detail: Record<string, unknown>;
  created_at: number;
}

export class ProjectKeyMissingError extends Error {
  constructor(projectId: string) {
    super(`Encryption key for project "${projectId}" is missing or has been shredded.`);
    this.name = 'ProjectKeyMissingError';
  }
}

export class BrieforaDexieDB extends Dexie {
  keyring!: Table<KeyringRow, string>;
  projects!: Table<EncryptedProjectRow, string>;
  requests!: Table<EncryptedRequestRow, string>;
  claims!: Table<EncryptedClaimRow, string>;
  snapshots!: Table<EncryptedSnapshotRow, string>;
  changeRequests!: Table<EncryptedChangeRequestRow, string>;
  auditEvents!: Table<EncryptedAuditEventRow, string>;
  styleProfile!: Table<DeviceStyleProfileRow, string>;

  constructor(dbName = 'briefora-db', options?: DexieOptions) {
    super(dbName, options);
    this.version(1).stores({
      keyring: 'project_id, created_at',
      projects: 'id, created_at',
      requests: 'id, project_id, created_at',
      claims: 'id, request_id, project_id, label, created_at',
      snapshots: 'id, project_id, version, created_at',
      changeRequests: 'id, project_id, status, created_at',
      auditEvents: 'id, project_id, type, created_at',
      styleProfile: 'id',
    });
  }
}

export const DEFAULT_STYLE_PROFILE: DeviceStyleProfileRow = {
  id: 'device',
  tone: 'friendly',
  reply_length: 'medium',
  rounding: 'none',
  language: 'en',
  revision_text: '',
  updated_at: 0,
  edit_signals: {
    shorter: 0,
    longer: 0,
    more_formal: 0,
    more_friendly: 0,
    total_edits: 0,
  },
};

export interface BrieforaStore {
  readonly db: BrieforaDexieDB;
  createProject(
    input: Omit<DecryptedProject, 'created_at'> & { created_at?: number },
  ): Promise<DecryptedProject>;
  getProject(projectId: string): Promise<DecryptedProject | null>;
  listProjects(): Promise<DecryptedProject[]>;
  updateProject(
    projectId: string,
    patch: Partial<
      Pick<
        DecryptedProject,
        | 'name'
        | 'client_label'
        | 'currency'
        | 'language'
        | 'hourly_rate'
        | 'revision_rounds'
        | 'extra_round_fee'
      >
    >,
  ): Promise<DecryptedProject>;
  deleteProject(projectId: string): Promise<void>;
  hasProjectKey(projectId: string): Promise<boolean>;

  saveRequest(
    input: Omit<DecryptedRequest, 'created_at'> & { created_at?: number },
  ): Promise<DecryptedRequest>;
  listRequests(projectId: string): Promise<DecryptedRequest[]>;
  deleteRequest(projectId: string, requestId: string): Promise<void>;

  saveClaims(
    claims: Array<Omit<DecryptedClaim, 'created_at'> & { created_at?: number }>,
  ): Promise<DecryptedClaim[]>;
  listClaims(projectId: string, requestId?: string): Promise<DecryptedClaim[]>;

  saveSnapshot(
    input: Omit<DecryptedSnapshot, 'created_at'> & { created_at?: number },
  ): Promise<DecryptedSnapshot>;
  listSnapshots(projectId: string): Promise<DecryptedSnapshot[]>;
  getLatestSnapshot(projectId: string): Promise<DecryptedSnapshot | null>;

  saveChangeRequest(
    input: Omit<DecryptedChangeRequest, 'created_at'> & { created_at?: number },
  ): Promise<DecryptedChangeRequest>;
  updateChangeRequest(
    projectId: string,
    changeId: string,
    patch: Partial<
      Pick<
        DecryptedChangeRequest,
        'hours_est' | 'amount' | 'status' | 'paid' | 'order_text' | 'reason' | 'item'
      >
    >,
  ): Promise<DecryptedChangeRequest>;
  listChangeRequests(projectId: string): Promise<DecryptedChangeRequest[]>;

  saveAuditEvent(
    input: Omit<DecryptedAuditEvent, 'created_at'> & { created_at?: number },
  ): Promise<DecryptedAuditEvent>;
  listAuditEvents(projectId: string): Promise<DecryptedAuditEvent[]>;

  getStyleProfile(): Promise<DeviceStyleProfileRow>;
  saveStyleProfile(profile: DeviceStyleProfileRow): Promise<DeviceStyleProfileRow>;
  close(): void;
}

/**
 * Creates a Briefora encrypted store backed by IndexedDB (Dexie).
 */
export function createStore(config?: {
  dbName?: string;
  dexieOptions?: DexieOptions;
}): BrieforaStore {
  const db = new BrieforaDexieDB(config?.dbName ?? 'briefora-db', config?.dexieOptions);

  async function requireKey(projectId: string): Promise<CryptoKey> {
    const entry = await db.keyring.get(projectId);
    if (!entry) {
      throw new ProjectKeyMissingError(projectId);
    }
    return entry.key;
  }

  async function decryptProjectRow(
    row: EncryptedProjectRow,
    key: CryptoKey,
  ): Promise<DecryptedProject> {
    const [name, client_label, currency] = await Promise.all([
      decryptField(key, row.name_enc),
      decryptField(key, row.client_label_enc),
      decryptField(key, row.currency_enc),
    ]);
    return {
      id: row.id,
      name,
      client_label,
      currency,
      language: row.language,
      hourly_rate: row.hourly_rate,
      revision_rounds: row.revision_rounds,
      extra_round_fee: row.extra_round_fee,
      created_at: row.created_at,
    };
  }

  return {
    db,

    async createProject(input) {
      const createdAt = input.created_at ?? Date.now();
      const key = await generateProjectKey();
      const [name_enc, client_label_enc, currency_enc] = await Promise.all([
        encryptField(key, input.name),
        encryptField(key, input.client_label),
        encryptField(key, input.currency),
      ]);

      await db.keyring.put({ project_id: input.id, key, created_at: createdAt });
      await db.projects.put({
        id: input.id,
        name_enc,
        client_label_enc,
        currency_enc,
        language: input.language,
        hourly_rate: input.hourly_rate,
        revision_rounds: input.revision_rounds,
        extra_round_fee: input.extra_round_fee,
        created_at: createdAt,
      });

      return { ...input, created_at: createdAt };
    },

    async getProject(projectId) {
      const row = await db.projects.get(projectId);
      if (!row) {
        return null;
      }
      const key = await requireKey(projectId);
      return decryptProjectRow(row, key);
    },

    async listProjects() {
      const rows = await db.projects.orderBy('created_at').reverse().toArray();
      const out: DecryptedProject[] = [];
      for (const row of rows) {
        const entry = await db.keyring.get(row.id);
        if (!entry) {
          continue;
        }
        out.push(await decryptProjectRow(row, entry.key));
      }
      return out;
    },

    async updateProject(projectId, patch) {
      const row = await db.projects.get(projectId);
      if (!row) {
        throw new Error(`Project "${projectId}" not found.`);
      }
      const key = await requireKey(projectId);
      const updatedRow: EncryptedProjectRow = {
        ...row,
        name_enc: patch.name !== undefined ? await encryptField(key, patch.name) : row.name_enc,
        client_label_enc:
          patch.client_label !== undefined
            ? await encryptField(key, patch.client_label)
            : row.client_label_enc,
        currency_enc:
          patch.currency !== undefined ? await encryptField(key, patch.currency) : row.currency_enc,
        language: patch.language ?? row.language,
        hourly_rate: patch.hourly_rate ?? row.hourly_rate,
        revision_rounds: patch.revision_rounds ?? row.revision_rounds,
        extra_round_fee: patch.extra_round_fee ?? row.extra_round_fee,
      };
      await db.projects.put(updatedRow);
      return decryptProjectRow(updatedRow, key);
    },

    async deleteProject(projectId) {
      // Fig 9 & BP §15.2: Crypto-shredding — destroy keyring entry FIRST, then delete ciphertext rows.
      await db.keyring.delete(projectId);
      await db.claims.where('project_id').equals(projectId).delete();
      await db.requests.where('project_id').equals(projectId).delete();
      await db.snapshots.where('project_id').equals(projectId).delete();
      await db.changeRequests.where('project_id').equals(projectId).delete();
      await db.auditEvents.where('project_id').equals(projectId).delete();
      await db.projects.delete(projectId);
    },

    async hasProjectKey(projectId) {
      const entry = await db.keyring.get(projectId);
      return entry !== undefined;
    },

    async saveRequest(input) {
      const key = await requireKey(input.project_id);
      const createdAt = input.created_at ?? Date.now();
      const masked_text_enc = await encryptField(key, input.masked_text);
      const original_text_enc =
        input.original_text !== undefined
          ? await encryptField(key, input.original_text)
          : undefined;

      const row: EncryptedRequestRow = {
        id: input.id,
        project_id: input.project_id,
        source_type: input.source_type,
        masked_text_enc,
        ...(original_text_enc !== undefined ? { original_text_enc } : {}),
        created_at: createdAt,
      };
      await db.requests.put(row);
      return { ...input, created_at: createdAt };
    },

    async listRequests(projectId) {
      const key = await requireKey(projectId);
      const rows = await db.requests.where('project_id').equals(projectId).sortBy('created_at');
      return Promise.all(
        rows.map(async (row) => {
          const masked_text = await decryptField(key, row.masked_text_enc);
          const original_text = row.original_text_enc
            ? await decryptField(key, row.original_text_enc)
            : undefined;
          return {
            id: row.id,
            project_id: row.project_id,
            source_type: row.source_type,
            masked_text,
            ...(original_text !== undefined ? { original_text } : {}),
            created_at: row.created_at,
          };
        }),
      );
    },

    async deleteRequest(projectId, requestId) {
      await db.transaction('rw', [db.requests, db.claims], async () => {
        const row = await db.requests.get(requestId);
        if (!row || row.project_id !== projectId) {
          return;
        }
        await db.claims
          .where('request_id')
          .equals(requestId)
          .and((claim) => claim.project_id === projectId)
          .delete();
        await db.requests.delete(requestId);
      });
    },

    async saveClaims(claims) {
      if (claims.length === 0) {
        return [];
      }
      const keyCache = new Map<string, CryptoKey>();
      const rows: EncryptedClaimRow[] = [];
      const result: DecryptedClaim[] = [];

      for (const claim of claims) {
        let key = keyCache.get(claim.project_id);
        if (!key) {
          key = await requireKey(claim.project_id);
          keyCache.set(claim.project_id, key);
        }
        const createdAt = claim.created_at ?? Date.now();
        const [point_enc, reason_enc, quote_enc] = await Promise.all([
          encryptField(key, claim.point),
          encryptField(key, claim.reason),
          encryptField(key, claim.quote),
        ]);
        rows.push({
          id: claim.id,
          request_id: claim.request_id,
          project_id: claim.project_id,
          point_enc,
          label: claim.label,
          reason_enc,
          quote_enc,
          span_start: claim.span_start,
          span_end: claim.span_end,
          match_type: claim.match_type,
          confidence: claim.confidence,
          ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
          created_at: createdAt,
        });
        result.push({ ...claim, created_at: createdAt });
      }
      await db.claims.bulkPut(rows);
      return result;
    },

    async listClaims(projectId, requestId) {
      const key = await requireKey(projectId);
      const rows = requestId
        ? (await db.claims.where('request_id').equals(requestId).toArray()).filter(
            (r) => r.project_id === projectId,
          )
        : await db.claims.where('project_id').equals(projectId).sortBy('created_at');

      return Promise.all(
        rows.map(async (row) => {
          const [point, reason, quote] = await Promise.all([
            decryptField(key, row.point_enc),
            decryptField(key, row.reason_enc),
            decryptField(key, row.quote_enc),
          ]);
          return {
            id: row.id,
            request_id: row.request_id,
            project_id: row.project_id,
            point,
            label: row.label,
            reason,
            quote,
            span_start: row.span_start,
            span_end: row.span_end,
            match_type: row.match_type,
            confidence: row.confidence,
            ...(row.slot !== undefined ? { slot: row.slot } : {}),
            created_at: row.created_at,
          };
        }),
      );
    },

    async saveSnapshot(input) {
      const key = await requireKey(input.project_id);
      const createdAt = input.created_at ?? Date.now();
      const claims_json_enc = await encryptJson(key, input.claims);
      await db.snapshots.put({
        id: input.id,
        project_id: input.project_id,
        version: input.version,
        source: input.source,
        claims_json_enc,
        created_at: createdAt,
      });
      return { ...input, created_at: createdAt };
    },

    async listSnapshots(projectId) {
      const key = await requireKey(projectId);
      const rows = await db.snapshots.where('project_id').equals(projectId).sortBy('version');
      return Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          project_id: row.project_id,
          version: row.version,
          source: row.source,
          claims: await decryptJson<SnapshotClaimEntry[]>(key, row.claims_json_enc),
          created_at: row.created_at,
        })),
      );
    },

    async getLatestSnapshot(projectId) {
      const snapshots = await this.listSnapshots(projectId);
      if (snapshots.length === 0) {
        return null;
      }
      return snapshots[snapshots.length - 1] ?? null;
    },

    async saveChangeRequest(input) {
      const key = await requireKey(input.project_id);
      const createdAt = input.created_at ?? Date.now();
      const [quote_enc, item_enc, reason_enc, order_text_enc] = await Promise.all([
        encryptField(key, input.quote),
        encryptField(key, input.item),
        encryptField(key, input.reason),
        encryptField(key, input.order_text),
      ]);
      await db.changeRequests.put({
        id: input.id,
        project_id: input.project_id,
        verdict: input.verdict,
        quote_enc,
        item_enc,
        reason_enc,
        order_text_enc,
        hours_est: input.hours_est,
        amount: input.amount,
        status: input.status,
        paid: input.paid,
        created_at: createdAt,
      });
      return { ...input, created_at: createdAt };
    },

    async updateChangeRequest(projectId, changeId, patch) {
      const row = await db.changeRequests.get(changeId);
      if (!row || row.project_id !== projectId) {
        throw new Error(`ChangeRequest "${changeId}" not found for project "${projectId}".`);
      }
      const key = await requireKey(projectId);
      const updated: EncryptedChangeRequestRow = {
        ...row,
        item_enc: patch.item !== undefined ? await encryptField(key, patch.item) : row.item_enc,
        reason_enc:
          patch.reason !== undefined ? await encryptField(key, patch.reason) : row.reason_enc,
        order_text_enc:
          patch.order_text !== undefined
            ? await encryptField(key, patch.order_text)
            : row.order_text_enc,
        hours_est: patch.hours_est ?? row.hours_est,
        amount: patch.amount ?? row.amount,
        status: patch.status ?? row.status,
        paid: patch.paid ?? row.paid,
      };
      await db.changeRequests.put(updated);
      const [quote, item, reason, order_text] = await Promise.all([
        decryptField(key, updated.quote_enc),
        decryptField(key, updated.item_enc),
        decryptField(key, updated.reason_enc),
        decryptField(key, updated.order_text_enc),
      ]);
      return {
        id: updated.id,
        project_id: updated.project_id,
        verdict: updated.verdict,
        quote,
        item,
        reason,
        order_text,
        hours_est: updated.hours_est,
        amount: updated.amount,
        status: updated.status,
        paid: updated.paid,
        created_at: updated.created_at,
      };
    },

    async listChangeRequests(projectId) {
      const key = await requireKey(projectId);
      const rows = await db.changeRequests
        .where('project_id')
        .equals(projectId)
        .sortBy('created_at');
      return Promise.all(
        rows.map(async (row) => {
          const [quote, item, reason, order_text] = await Promise.all([
            decryptField(key, row.quote_enc),
            decryptField(key, row.item_enc),
            decryptField(key, row.reason_enc),
            decryptField(key, row.order_text_enc),
          ]);
          return {
            id: row.id,
            project_id: row.project_id,
            verdict: row.verdict,
            quote,
            item,
            reason,
            order_text,
            hours_est: row.hours_est,
            amount: row.amount,
            status: row.status,
            paid: row.paid,
            created_at: row.created_at,
          };
        }),
      );
    },

    async saveAuditEvent(input) {
      const key = await requireKey(input.project_id);
      const createdAt = input.created_at ?? Date.now();
      const detail_enc = await encryptJson(key, input.detail);
      await db.auditEvents.put({
        id: input.id,
        project_id: input.project_id,
        type: input.type,
        detail_enc,
        created_at: createdAt,
      });
      return { ...input, created_at: createdAt };
    },

    async listAuditEvents(projectId) {
      const key = await requireKey(projectId);
      const rows = await db.auditEvents.where('project_id').equals(projectId).sortBy('created_at');
      return Promise.all(
        rows.map(async (row) => ({
          id: row.id,
          project_id: row.project_id,
          type: row.type,
          detail: await decryptJson<Record<string, unknown>>(key, row.detail_enc),
          created_at: row.created_at,
        })),
      );
    },

    async getStyleProfile() {
      const existing = await db.styleProfile.get('device');
      if (existing) {
        return existing;
      }
      const fresh: DeviceStyleProfileRow = {
        ...DEFAULT_STYLE_PROFILE,
        updated_at: Date.now(),
        edit_signals: { ...DEFAULT_STYLE_PROFILE.edit_signals },
      };
      await db.styleProfile.put(fresh);
      return fresh;
    },

    async saveStyleProfile(profile) {
      const row: DeviceStyleProfileRow = {
        ...profile,
        id: 'device',
      };
      await db.styleProfile.put(row);
      return row;
    },

    close() {
      db.close();
    },
  };
}
