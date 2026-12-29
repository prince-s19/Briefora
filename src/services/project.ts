import type { SupportedLanguage } from '@/shared/schemas';
import type {
  BrieforaStore,
  DecryptedAuditEvent,
  DecryptedChangeRequest,
  DecryptedClaim,
  DecryptedProject,
  DecryptedRequest,
  DecryptedSnapshot,
} from '@/infra/store';

export interface ProjectHistoryData {
  requests: DecryptedRequest[];
  claimsByRequest: Record<string, DecryptedClaim[]>;
  snapshots: DecryptedSnapshot[];
  changeRequests: DecryptedChangeRequest[];
  auditEvents: DecryptedAuditEvent[];
}

/**
 * Project lifecycle and isolated per-project memory retrieval.
 * Governing spec: BP §7 (F01, F02, F23), §12.4, §15; Fig 8, Fig 9, Fig 10.
 */

export interface CreateProjectInput {
  id?: string;
  name: string;
  clientLabel: string;
  language: SupportedLanguage;
  hourlyRate: number;
  currency?: string;
  revisionRounds?: number;
  extraRoundFee?: number;
}

export interface UpdateProjectInput {
  name?: string;
  clientLabel?: string;
  language?: SupportedLanguage;
  hourlyRate?: number;
  currency?: string;
  revisionRounds?: number;
  extraRoundFee?: number;
}

const MAX_MEMORY_ITEM_CHARS = 500;
const MAX_MEMORY_RESULTS = 10;

function generateId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `proj_${String(Date.now())}_${Math.random().toString(36).slice(2, 10)}`;
}

function tokenizeQuery(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s,.;:!?'"()[\]{}<>/\\|-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function clampMemoryText(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= MAX_MEMORY_ITEM_CHARS) {
    return clean;
  }
  return `${clean.slice(0, MAX_MEMORY_ITEM_CHARS - 3)}...`;
}

/**
 * F01: createProject — Creates an isolated project record with its own non-extractable AES-256-GCM key.
 */
export async function createProject(
  store: BrieforaStore,
  input: CreateProjectInput,
): Promise<DecryptedProject> {
  if (input.name.trim().length === 0) {
    throw new Error('Project name is required.');
  }
  if (!Number.isFinite(input.hourlyRate) || input.hourlyRate < 0) {
    throw new Error('Hourly rate must be a non-negative number.');
  }

  const id = input.id ?? generateId();
  const project = await store.createProject({
    id,
    name: input.name.trim(),
    client_label: input.clientLabel.trim() || 'Client',
    currency: input.currency?.trim() || 'INR',
    language: input.language,
    hourly_rate: input.hourlyRate,
    revision_rounds: input.revisionRounds ?? 2,
    extra_round_fee: input.extraRoundFee ?? 0,
  });

  await store.saveAuditEvent({
    id: generateId(),
    project_id: project.id,
    type: 'project_created',
    detail: {
      language: project.language,
      hourly_rate: project.hourly_rate,
      revision_rounds: project.revision_rounds,
    },
  });

  return project;
}

/**
 * F01: switchProject — Loads and decrypts a single project by id in memory only.
 */
export async function switchProject(
  store: BrieforaStore,
  projectId: string,
): Promise<DecryptedProject | null> {
  return store.getProject(projectId);
}

/**
 * F01: listProjects — Lists all non-shredded projects decrypted in memory.
 */
export async function listProjects(store: BrieforaStore): Promise<DecryptedProject[]> {
  return store.listProjects();
}

/**
 * F01: updateProject — Updates project metadata and re-encrypts changed text fields with the project key.
 */
export async function updateProject(
  store: BrieforaStore,
  projectId: string,
  patch: UpdateProjectInput,
): Promise<DecryptedProject> {
  return store.updateProject(projectId, {
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.clientLabel !== undefined ? { client_label: patch.clientLabel } : {}),
    ...(patch.language !== undefined ? { language: patch.language } : {}),
    ...(patch.hourlyRate !== undefined ? { hourly_rate: patch.hourlyRate } : {}),
    ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
    ...(patch.revisionRounds !== undefined ? { revision_rounds: patch.revisionRounds } : {}),
    ...(patch.extraRoundFee !== undefined ? { extra_round_fee: patch.extraRoundFee } : {}),
  });
}

/**
 * F02: deleteProject — Permanently deletes a project via crypto-shredding (keyring entry deleted first).
 * Also crypto-shreds companion governed change-order/audit-chain and scope-trace IndexedDB stores.
 */
export async function deleteProject(store: BrieforaStore, projectId: string): Promise<void> {
  await store.deleteProject(projectId);
  if (typeof globalThis.indexedDB !== 'undefined') {
    const [{ cryptoShredGovernedProjectData }, { deleteProjectTraces }] = await Promise.all([
      import('./governed-changes'),
      import('./scope-agent'),
    ]);
    await Promise.all([cryptoShredGovernedProjectData(projectId), deleteProjectTraces(projectId)]);
  }
}

const BRIEF_COMPANION_DBS = ['briefora-governed-db', 'briefora-scope-traces-db'] as const;

function deleteIndexedDbByName(dbName: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const request = globalThis.indexedDB.deleteDatabase(dbName);
      request.onsuccess = () => {
        resolve();
      };
      request.onerror = () => {
        resolve();
      };
      request.onblocked = () => {
        resolve();
      };
    } catch {
      resolve();
    }
  });
}

/**
 * Permanently wipes ALL local Briefora data on this device:
 * 1. Crypto-shreds every project (destroying non-extractable keys first, then rows).
 * 2. Deletes companion encrypted IndexedDB databases (`briefora-governed-db`, `briefora-scope-traces-db`).
 * 3. Clears `localStorage` and `sessionStorage` (preferences, co-branding, tour flag).
 * Data cannot be recovered after this operation completes.
 */
export async function deleteAllLocalData(store: BrieforaStore): Promise<void> {
  const projects = await store.listProjects();
  for (const project of projects) {
    await deleteProject(store, project.id);
  }

  if (typeof globalThis.indexedDB !== 'undefined') {
    await Promise.all(BRIEF_COMPANION_DBS.map((name) => deleteIndexedDbByName(name)));
    // Delete primary DB last after all per-project keys and rows have been crypto-shredded.
    await deleteIndexedDbByName('briefora-db');
  }

  try {
    globalThis.localStorage.clear();
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }

  try {
    globalThis.sessionStorage.clear();
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
}

/**
 * F23: retrieveProjectMemory — Returns top relevant earlier facts from `projectId` ONLY by keyword overlap.
 * Strictly enforces project isolation: never queries or decrypts rows from any other project.
 */
export async function retrieveProjectMemory(
  store: BrieforaStore,
  projectId: string,
  query: string,
  limit = 5,
): Promise<string[]> {
  const safeLimit = Math.max(0, Math.min(limit, MAX_MEMORY_RESULTS));
  if (safeLimit === 0) {
    return [];
  }

  const hasKey = await store.hasProjectKey(projectId);
  if (!hasKey) {
    return [];
  }

  const [latestSnapshot, claims, changeRequests, requests] = await Promise.all([
    store.getLatestSnapshot(projectId),
    store.listClaims(projectId),
    store.listChangeRequests(projectId),
    store.listRequests(projectId),
  ]);

  interface MemoryCandidate {
    text: string;
    priority: number;
    timestamp: number;
  }

  const candidates: MemoryCandidate[] = [];
  const seen = new Set<string>();

  const pushCandidate = (rawText: string, priority: number, timestamp: number) => {
    const text = clampMemoryText(rawText);
    if (text.length === 0 || seen.has(text)) {
      return;
    }
    seen.add(text);
    candidates.push({ text, priority, timestamp });
  };

  if (latestSnapshot) {
    for (const c of latestSnapshot.claims) {
      const summary = c.quote
        ? `[${c.label}] ${c.point} ("${c.quote}")`
        : `[${c.label}] ${c.point}`;
      pushCandidate(summary, c.label === 'Confirmed' ? 3 : 2, latestSnapshot.created_at);
    }
  }

  for (const c of claims) {
    const summary = c.quote ? `[${c.label}] ${c.point} ("${c.quote}")` : `[${c.label}] ${c.point}`;
    pushCandidate(summary, c.label === 'Confirmed' ? 3 : 2, c.created_at);
  }

  for (const cr of changeRequests) {
    const summary = `[Change:${cr.verdict}/${cr.status}] ${cr.item} ("${cr.quote}")`;
    pushCandidate(summary, 2, cr.created_at);
  }

  for (const req of requests) {
    pushCandidate(`[Request:${req.source_type}] ${req.masked_text}`, 1, req.created_at);
  }

  const queryTokens = new Set(tokenizeQuery(query));

  const scored = candidates.map((candidate) => {
    let overlap = 0;
    if (queryTokens.size > 0) {
      const candidateTokens = new Set(tokenizeQuery(candidate.text));
      for (const qt of queryTokens) {
        if (candidateTokens.has(qt)) {
          overlap += 1;
        }
      }
    }
    return { candidate, overlap };
  });

  scored.sort((a, b) => {
    if (b.overlap !== a.overlap) {
      return b.overlap - a.overlap;
    }
    if (b.candidate.priority !== a.candidate.priority) {
      return b.candidate.priority - a.candidate.priority;
    }
    return b.candidate.timestamp - a.candidate.timestamp;
  });

  return scored.slice(0, safeLimit).map((item) => item.candidate.text);
}

export const GENERAL_CHATS_PROJECT_ID = '__general_chats__';

export function isSystemProject(projectId: string): boolean {
  return projectId === GENERAL_CHATS_PROJECT_ID;
}

/**
 * F01: ensureGeneralChatsProject — Ensures the dedicated, separately encrypted bucket
 * used for independent (no-project-selected) chats exists on device.
 * It is hidden from "All Projects" so general chats never clutter or mix with user projects.
 */
export async function ensureGeneralChatsProject(store: BrieforaStore): Promise<DecryptedProject> {
  const existing = await store.getProject(GENERAL_CHATS_PROJECT_ID);
  if (existing) {
    return existing;
  }
  return store.createProject({
    id: GENERAL_CHATS_PROJECT_ID,
    name: 'General Chats',
    client_label: 'Independent',
    currency: 'INR',
    language: 'en',
    hourly_rate: 0,
    revision_rounds: 2,
    extra_round_fee: 0,
  });
}

/**
 * F01: listUserProjects — Lists only user-created projects, excluding the reserved
 * independent-chats bucket.
 */
export async function listUserProjects(store: BrieforaStore): Promise<DecryptedProject[]> {
  const all = await store.listProjects();
  return all.filter((project) => !isSystemProject(project.id));
}

export interface CopyChatToProjectInput {
  sourceProjectId: string;
  requestId: string;
  targetProjectId: string;
}

/**
 * F01/F23: copyChatToProject — Copies a single saved chat (request + its verified claims)
 * into a target project by decrypting in memory from sourceProjectId and re-encrypting
 * under targetProjectId's own AES-256-GCM key with fresh IDs.
 * Never shares keys or ciphertext across projects (Fig 8, Fig 9).
 */
export async function copyChatToProject(
  store: BrieforaStore,
  input: CopyChatToProjectInput,
): Promise<{ request: DecryptedRequest; claims: DecryptedClaim[] }> {
  const { sourceProjectId, requestId, targetProjectId } = input;
  if (sourceProjectId === targetProjectId) {
    throw new Error('Choose a different project to copy this chat into.');
  }

  const [sourceHasKey, targetProject] = await Promise.all([
    store.hasProjectKey(sourceProjectId),
    store.getProject(targetProjectId),
  ]);
  if (!sourceHasKey) {
    throw new Error('Source chat storage key is missing.');
  }
  if (!targetProject) {
    throw new Error('Target project was not found.');
  }

  const sourceRequests = await store.listRequests(sourceProjectId);
  const sourceRequest = sourceRequests.find((r) => r.id === requestId);
  if (!sourceRequest) {
    throw new Error('Chat could not be found.');
  }

  const sourceClaims = await store.listClaims(sourceProjectId, requestId);
  const newRequestId = generateId();
  const createdAt = Date.now();

  const savedRequest = await store.saveRequest({
    id: newRequestId,
    project_id: targetProjectId,
    source_type: sourceRequest.source_type,
    masked_text: sourceRequest.masked_text,
    ...(sourceRequest.original_text !== undefined
      ? { original_text: sourceRequest.original_text }
      : {}),
    created_at: createdAt,
  });

  const savedClaims =
    sourceClaims.length > 0
      ? await store.saveClaims(
          sourceClaims.map((claim) => ({
            id: generateId(),
            request_id: newRequestId,
            project_id: targetProjectId,
            point: claim.point,
            label: claim.label,
            reason: claim.reason,
            quote: claim.quote,
            span_start: claim.span_start,
            span_end: claim.span_end,
            match_type: claim.match_type,
            confidence: claim.confidence,
            ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
            created_at: createdAt,
          })),
        )
      : [];

  if (savedClaims.length > 0) {
    const existingSnapshots = await store.listSnapshots(targetProjectId);
    if (existingSnapshots.length === 0) {
      await store.saveSnapshot({
        id: generateId(),
        project_id: targetProjectId,
        version: 1,
        source: 'initial',
        claims: savedClaims.map((c) => ({
          id: c.id,
          point: c.point,
          label: c.label,
          quote: c.quote,
          reason: c.reason,
          ...(c.slot !== undefined ? { slot: c.slot } : {}),
          match_type: c.match_type,
          confidence: c.confidence,
        })),
        created_at: createdAt,
      });
    }
  }

  await store.saveAuditEvent({
    id: generateId(),
    project_id: targetProjectId,
    type: 'chat_copied_to_project',
    detail: {
      source_type: sourceRequest.source_type,
      copied_from_independent: isSystemProject(sourceProjectId),
      claim_count: savedClaims.length,
    },
  });

  return { request: savedRequest, claims: savedClaims };
}

/**
 * F01/F23: loadProjectHistory — Loads all encrypted records belonging strictly to `projectId`
 * (requests/chats, claims grouped by requestId, snapshots, change requests, and audit events).
 * Never queries or decrypts rows from any other project.
 */
export async function loadProjectHistory(
  store: BrieforaStore,
  projectId: string,
): Promise<ProjectHistoryData> {
  const hasKey = await store.hasProjectKey(projectId);
  if (!hasKey) {
    return {
      requests: [],
      claimsByRequest: {},
      snapshots: [],
      changeRequests: [],
      auditEvents: [],
    };
  }

  const [requests, allClaims, snapshots, changeRequests, auditEvents] = await Promise.all([
    store.listRequests(projectId),
    store.listClaims(projectId),
    store.listSnapshots(projectId),
    store.listChangeRequests(projectId),
    store.listAuditEvents(projectId),
  ]);

  const claimsByRequest: Record<string, DecryptedClaim[]> = {};
  for (const claim of allClaims) {
    const bucket = claimsByRequest[claim.request_id];
    if (bucket) {
      bucket.push(claim);
    } else {
      claimsByRequest[claim.request_id] = [claim];
    }
  }

  return {
    requests: [...requests].sort((a, b) => b.created_at - a.created_at),
    claimsByRequest,
    snapshots: [...snapshots].sort((a, b) => b.version - a.version),
    changeRequests: [...changeRequests].sort((a, b) => b.created_at - a.created_at),
    auditEvents: [...auditEvents].sort((a, b) => b.created_at - a.created_at),
  };
}

/**
 * F02: deleteChatFromProject — Permanently removes a single chat request and its claims
 * strictly scoped to `projectId` (used by both Independent Chats and project Chat History).
 */
export async function deleteChatFromProject(
  store: BrieforaStore,
  projectId: string,
  requestId: string,
): Promise<void> {
  await store.deleteRequest(projectId, requestId);
}
