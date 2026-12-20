import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import {
  decryptField,
  encryptField,
  exportWithShareKey,
  generateProjectKey,
  importWithShareKey,
} from '@/infra/crypto';
import { createStore, ProjectKeyMissingError, type BrieforaStore } from '@/infra/store';

function createTestStore(): BrieforaStore {
  const dbName = `briefora-test-${String(Date.now())}-${Math.random().toString(36).slice(2)}`;
  return createStore({
    dbName,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

describe('crypto & encrypted store (BP §15, Fig 8, Fig 9)', () => {
  const stores: BrieforaStore[] = [];

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.close();
    }
  });

  it('generates non-extractable AES-256-GCM project keys and uses fresh 96-bit IVs per write', async () => {
    const key = await generateProjectKey();
    expect(key.extractable).toBe(false);
    expect(key.algorithm.name).toBe('AES-GCM');
    expect(key.usages).toContain('encrypt');
    expect(key.usages).toContain('decrypt');

    const first = await encryptField(key, 'Homepage and contact page at least.');
    const second = await encryptField(key, 'Homepage and contact page at least.');
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
    expect(Buffer.from(first.iv, 'base64').byteLength).toBe(12);

    expect(await decryptField(key, first)).toBe('Homepage and contact page at least.');
    expect(await decryptField(key, second)).toBe('Homepage and contact page at least.');
  });

  it('encrypts and decrypts share bundles with a fresh random exportable key K', async () => {
    const payloadJson = JSON.stringify({ project: 'Bakery Site', budget: 15000 });
    const { payload, shareKey } = await exportWithShareKey(payloadJson);

    expect(shareKey.length).toBeGreaterThan(20);
    expect(payload.ciphertext).not.toContain('Bakery Site');

    const restored = await importWithShareKey(payload, shareKey);
    expect(restored).toBe(payloadJson);

    await expect(
      importWithShareKey({ ...payload, ciphertext: 'AAAA' }, shareKey),
    ).rejects.toThrow();
  });

  it('stores ciphertext only in IndexedDB tables and destroys key first on deleteProject (crypto-shredding)', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await store.createProject({
      id: 'proj-shred-1',
      name: 'Secret Bakery Portal',
      client_label: 'Asha Bakery',
      currency: 'INR',
      language: 'en',
      hourly_rate: 1200,
      revision_rounds: 2,
      extra_round_fee: 500,
    });

    await store.saveRequest({
      id: 'req-1',
      project_id: project.id,
      source_type: 'paste',
      masked_text: 'Need 5 pages for my bakery before Diwali.',
      original_text: 'Need 5 pages for my bakery before Diwali.',
    });

    // Verify raw IndexedDB rows contain ciphertext only, never plaintext
    const rawProjectRow = await store.db.projects.get(project.id);
    const rawRequestRow = await store.db.requests.get('req-1');
    const rawKeyEntry = await store.db.keyring.get(project.id);

    expect(rawProjectRow).toBeDefined();
    expect(rawRequestRow).toBeDefined();
    expect(rawKeyEntry).toBeDefined();
    expect(JSON.stringify(rawProjectRow)).not.toContain('Secret Bakery Portal');
    expect(JSON.stringify(rawProjectRow)).not.toContain('Asha Bakery');
    expect(JSON.stringify(rawRequestRow)).not.toContain('Need 5 pages');

    // Simulate a backup holding old ciphertext from before deletion (BP §15.2)
    if (!rawRequestRow || !rawKeyEntry) {
      throw new Error('Expected raw rows to exist');
    }
    const backedUpCiphertext = rawRequestRow.masked_text_enc;
    const otherProject = await store.createProject({
      id: 'proj-other-2',
      name: 'Other Client',
      client_label: 'Other',
      currency: 'USD',
      language: 'en',
      hourly_rate: 50,
      revision_rounds: 1,
      extra_round_fee: 0,
    });
    const otherKeyEntry = await store.db.keyring.get(otherProject.id);

    // Perform crypto-shredding delete
    await store.deleteProject(project.id);

    expect(await store.hasProjectKey(project.id)).toBe(false);
    expect(await store.db.keyring.get(project.id)).toBeUndefined();
    expect(await store.db.projects.get(project.id)).toBeUndefined();
    expect(await store.db.requests.get('req-1')).toBeUndefined();
    expect(await store.getProject(project.id)).toBeNull();
    await expect(store.listRequests(project.id)).rejects.toThrow(ProjectKeyMissingError);

    // Even with backed-up ciphertext, another project's key cannot decrypt it
    if (!otherKeyEntry) {
      throw new Error('Expected other project key');
    }
    await expect(decryptField(otherKeyEntry.key, backedUpCiphertext)).rejects.toThrow();
  });

  it('keeps device-wide StyleProfile unlinked from any projectId', async () => {
    const store = createTestStore();
    stores.push(store);

    const profile = await store.getStyleProfile();
    expect(profile.id).toBe('device');
    expect('project_id' in profile).toBe(false);
  });
});
