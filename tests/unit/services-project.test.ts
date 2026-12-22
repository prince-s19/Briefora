import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import { createStore, type BrieforaStore } from '@/infra/store';
import {
  GENERAL_CHATS_PROJECT_ID,
  copyChatToProject,
  createProject,
  deleteProject,
  ensureGeneralChatsProject,
  listProjects,
  listUserProjects,
  loadProjectHistory,
  retrieveProjectMemory,
  switchProject,
  updateProject,
} from '@/services/project';

function createTestStore(): BrieforaStore {
  return createStore({
    dbName: `briefora-proj-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

describe('project service & isolation (F01, F02, F23)', () => {
  const stores: BrieforaStore[] = [];

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.close();
    }
  });

  it('creates, switches, updates, lists, and crypto-shreds isolated projects', async () => {
    const store = createTestStore();
    stores.push(store);

    const projA = await createProject(store, {
      name: 'Bakery Website',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1000,
      currency: 'INR',
      revisionRounds: 2,
      extraRoundFee: 500,
    });

    const projB = await createProject(store, {
      name: 'Dental Clinic App',
      clientLabel: 'Dr. Karthik',
      language: 'ta',
      hourlyRate: 1500,
      currency: 'INR',
    });

    const loadedA = await switchProject(store, projA.id);
    expect(loadedA?.name).toBe('Bakery Website');
    expect(loadedA?.client_label).toBe('Meera');

    const updatedA = await updateProject(store, projA.id, {
      name: 'Bakery Redesign',
      hourlyRate: 1250,
    });
    expect(updatedA.name).toBe('Bakery Redesign');
    expect(updatedA.hourly_rate).toBe(1250);

    const all = await listProjects(store);
    expect(all.map((p) => p.id)).toContain(projA.id);
    expect(all.map((p) => p.id)).toContain(projB.id);

    await deleteProject(store, projA.id);
    expect(await switchProject(store, projA.id)).toBeNull();
    expect((await switchProject(store, projB.id))?.name).toBe('Dental Clinic App');
  });

  it('retrieves project memory strictly from the requested project sorted by keyword overlap', async () => {
    const store = createTestStore();
    stores.push(store);

    const projA = await createProject(store, {
      name: 'Bakery Site',
      clientLabel: 'Client A',
      language: 'en',
      hourlyRate: 800,
    });
    const projB = await createProject(store, {
      name: 'Fintech Dashboard',
      clientLabel: 'Client B',
      language: 'en',
      hourlyRate: 2000,
    });

    await store.saveClaims([
      {
        id: 'claim-a1',
        request_id: 'req-a',
        project_id: projA.id,
        point: 'Homepage and contact page with sourdough gallery',
        label: 'Confirmed',
        reason: 'Explicit',
        quote: 'Homepage and contact page with sourdough gallery',
        span_start: 0,
        span_end: 49,
        match_type: 'exact',
        confidence: 0.95,
      },
      {
        id: 'claim-b1',
        request_id: 'req-b',
        project_id: projB.id,
        point: 'KYB ledger reconciliation module for sourdough payouts',
        label: 'Confirmed',
        reason: 'Explicit',
        quote: 'KYB ledger reconciliation module',
        span_start: 0,
        span_end: 32,
        match_type: 'exact',
        confidence: 0.95,
      },
    ]);

    const memoryA = await retrieveProjectMemory(store, projA.id, 'sourdough gallery page', 5);
    expect(memoryA.length).toBe(1);
    expect(memoryA[0]).toContain('sourdough gallery');
    expect(memoryA.join(' ')).not.toContain('KYB ledger');
  });

  it('hides the independent general chats bucket from user projects and copies chats safely across keys', async () => {
    const store = createTestStore();
    stores.push(store);

    const general = await ensureGeneralChatsProject(store);
    expect(general.id).toBe(GENERAL_CHATS_PROJECT_ID);
    expect(await listUserProjects(store)).toHaveLength(0);

    const target = await createProject(store, {
      name: 'Studio Site',
      clientLabel: 'Asha',
      language: 'en',
      hourlyRate: 1200,
    });
    expect((await listUserProjects(store)).map((p) => p.id)).toEqual([target.id]);

    const sourceReq = await store.saveRequest({
      id: 'gen-req-1',
      project_id: general.id,
      source_type: 'paste',
      masked_text: 'Need a portfolio site with gallery.',
      original_text: 'Need a portfolio site with gallery.',
    });
    await store.saveClaims([
      {
        id: 'gen-claim-1',
        request_id: sourceReq.id,
        project_id: general.id,
        point: 'Portfolio site with gallery',
        label: 'Confirmed',
        reason: 'Explicit',
        quote: 'portfolio site with gallery',
        span_start: 7,
        span_end: 34,
        match_type: 'exact',
        confidence: 0.94,
      },
    ]);

    const copied = await copyChatToProject(store, {
      sourceProjectId: general.id,
      requestId: sourceReq.id,
      targetProjectId: target.id,
    });

    expect(copied.request.id).not.toBe(sourceReq.id);
    expect(copied.request.project_id).toBe(target.id);
    expect(copied.claims).toHaveLength(1);
    expect(copied.claims[0]?.id).not.toBe('gen-claim-1');
    expect(copied.claims[0]?.project_id).toBe(target.id);

    // Target project copy remains readable even after source independent bucket is shredded.
    await deleteProject(store, general.id);
    const targetHistory = await loadProjectHistory(store, target.id);
    expect(targetHistory.requests).toHaveLength(1);
    expect(targetHistory.requests[0]?.original_text).toBe('Need a portfolio site with gallery.');
    expect(targetHistory.auditEvents.some((e) => e.type === 'chat_copied_to_project')).toBe(true);
  });
});
