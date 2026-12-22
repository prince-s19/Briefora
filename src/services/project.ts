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
 */
export async function deleteProject(store: BrieforaStore, projectId: string): Promise<void> {
  await store.deleteProject(projectId);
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
