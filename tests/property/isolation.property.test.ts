import fc from 'fast-check';
import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { createStore } from '@/infra/store';
import { createProject, retrieveProjectMemory } from '@/services/project';

describe('project isolation property (BP §6, §12.4, §24; AGENTS.md §7)', () => {
  it('never returns any fact from Project B when retrieving memory for Project A', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.stringMatching(/^[a-z]{5,12}$/), { minLength: 1, maxLength: 4 }),
        fc.array(fc.stringMatching(/^[a-z]{5,12}$/), { minLength: 1, maxLength: 4 }),
        fc.stringMatching(/^[a-z ]{3,20}$/),
        async (rawTokensA, rawTokensB, query) => {
          const store = createStore({
            dbName: `briefora-iso-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
            dexieOptions: {
              indexedDB: fakeIndexedDB,
              IDBKeyRange: fakeIDBKeyRange,
            },
          });

          try {
            const projA = await createProject(store, {
              name: 'Project Alpha',
              clientLabel: 'Alpha Client',
              language: 'en',
              hourlyRate: 1000,
            });
            const projB = await createProject(store, {
              name: 'Project Beta',
              clientLabel: 'Beta Client',
              language: 'en',
              hourlyRate: 1500,
            });

            // Prefix with project-unique markers so even random string collisions stay distinct
            const factsA = rawTokensA.map((t, idx) => `ALPHA_FACT_${String(idx)}_${t}`);
            const factsB = rawTokensB.map((t, idx) => `BETA_SECRET_${String(idx)}_${t}`);

            await store.saveClaims(
              factsA.map((fact, idx) => ({
                id: `ca-${String(idx)}`,
                request_id: 'ra-1',
                project_id: projA.id,
                point: fact,
                label: 'Confirmed',
                reason: 'Explicit',
                quote: fact,
                span_start: 0,
                span_end: fact.length,
                match_type: 'exact',
                confidence: 0.9,
              })),
            );

            await store.saveClaims(
              factsB.map((fact, idx) => ({
                id: `cb-${String(idx)}`,
                request_id: 'rb-1',
                project_id: projB.id,
                point: fact,
                label: 'Confirmed',
                reason: 'Explicit',
                quote: fact,
                span_start: 0,
                span_end: fact.length,
                match_type: 'exact',
                confidence: 0.9,
              })),
            );

            // Query using tokens from B as well to try to trick retrieval
            const adversarialQuery = `${query} ${factsB.join(' ')}`;
            const retrievedA = await retrieveProjectMemory(store, projA.id, adversarialQuery, 10);

            for (const item of retrievedA) {
              expect(item).not.toContain('BETA_SECRET_');
              for (const factB of factsB) {
                expect(item).not.toContain(factB);
              }
            }
          } finally {
            store.close();
          }
        },
      ),
      { numRuns: 15 },
    );
  });
});
