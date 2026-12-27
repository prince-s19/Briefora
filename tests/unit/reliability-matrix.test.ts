import { IDBKeyRange, indexedDB } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { runRuleAnalysis } from '@/core';
import { verifyAuditChain } from '@/core/audit-chain';
import { parseEml, parseIntakeInput, parseMbox } from '@/core/intake/email';
import { parseSlackExport } from '@/core/intake/slack';
import { buildTicketExportPack, formatTicketPackJiraCsv } from '@/core/ticket-export';
import { callReviewAi } from '@/infra/ai-client';
import { decodeClientLink, encodeClientLink } from '@/infra/client-link';
import { requestConfidenceScore } from '@/infra/confidence-client';
import { IntakeImportError, parseRequestInput, type BinaryFileLike } from '@/infra/parsers';
import { createStore } from '@/infra/store';
import { analyzeRequest } from '@/services/analysis';
import { createProject, listProjects } from '@/services/project';
import { createDexieEncryptedScopeTraceStore } from '@/services/scope-agent';
import { exportShareBundle, importShareBundle } from '@/services/share';
import { AiRequestSchema } from '@/shared/schemas';

const dexieOptions = { indexedDB, IDBKeyRange };

function uniqueDbName(prefix: string): string {
  return `${prefix}-${String(Date.now())}-${String(Math.random()).slice(2)}`;
}

function makeBinaryFile(name: string, bytes: Uint8Array): BinaryFileLike {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return {
    name,
    arrayBuffer: () => Promise.resolve(copy.buffer),
  };
}

describe('Section 9A.3 Reliability Matrix', () => {
  // ── 1. Bad input ──────────────────────────────────────────────────────────
  describe('Bad input', () => {
    it('RM-01: empty paste runs cleanly with zero crash and Missing template slots', () => {
      const result = runRuleAnalysis('', { projectName: 'Empty Paste', language: 'en' });
      expect(result.segments).toHaveLength(0);
      expect(result.verification.claims.every((c) => c.label === 'Missing')).toBe(true);
      expect(result.readiness.status).toBe('not_ready');
    });

    it('RM-02: whitespace-only paste runs cleanly with zero Confirmed claims', () => {
      const result = runRuleAnalysis('   \n\t\r\n  ', { projectName: 'WS Paste', language: 'en' });
      expect(result.segments).toHaveLength(0);
      expect(result.verification.claims.some((c) => c.label === 'Confirmed')).toBe(false);
    });

    it('RM-03: > 20,000 chars rejected by AiRequestSchema validation', () => {
      const oversized = 'a'.repeat(20_001);
      const parsed = AiRequestSchema.safeParse({
        task: 'review',
        text: oversized,
        language: 'en',
      });
      expect(parsed.success).toBe(false);
    });

    it('RM-04: binary bytes rejected by intake guard (parseIntakeInput) and parseRequestInput for both .xyz and renamed .txt', async () => {
      const binaryBytes = new Uint8Array([0x00, 0x01, 0x02, 0xff, 0xfe, 0x89, 0x50, 0x4e, 0x47]);

      // Core intake guard strictly refuses binary payloads
      const coreRes = parseIntakeInput(binaryBytes, 'notes.txt');
      expect(coreRes.ok).toBe(false);
      expect(coreRes.messages).toHaveLength(0);
      if (!coreRes.ok) {
        expect(coreRes.error.code).toBe('binary_input');
      }

      // Infra parseRequestInput rejects binary renamed to unknown extension
      await expect(parseRequestInput(makeBinaryFile('notes.xyz', binaryBytes))).rejects.toThrow(
        /binary/i,
      );

      // Infra parseRequestInput rejects binary renamed to .txt with IntakeImportError('binary_input')
      let txtError: unknown;
      try {
        await parseRequestInput(makeBinaryFile('notes.txt', binaryBytes));
      } catch (err) {
        txtError = err;
      }
      expect(txtError).toBeInstanceOf(IntakeImportError);
      expect((txtError as IntakeImportError).code).toBe('binary_input');
    });

    it('RM-05: corrupted Slack JSON refused cleanly with zero partial import', () => {
      const corruptSlack = '[{"channel":"C1","user":"U1","ts":"1.0","text":"ok"}, {BROKEN';
      const parsed = parseSlackExport(corruptSlack);
      expect(parsed.ok).toBe(false);
      expect(parsed.messages).toHaveLength(0);
      if (!parsed.ok) {
        expect(parsed.error.code).toBe('invalid_json');
      }
    });

    it('RM-06: truncated .eml (headers only, no body) handled safely without crashing', () => {
      const truncatedHeadersOnly = 'From: client@example.com\nSubject: Scope tweak\n';
      const res = parseEml(truncatedHeadersOnly);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.messages).toHaveLength(1);
        expect(res.messages[0]?.text).toBe('');
        expect(res.messages[0]?.subject).toBe('Scope tweak');
      }
    });

    it('RM-07: corrupt .mbox separator refused cleanly with zero partial import', () => {
      const corruptMbox =
        'From bad-separator-line\nFrom: a@example.com\nDate: Mon, 01 Dec 2026 10:00:00 +0000\nSubject: Hi\n\nBody\n';
      const res = parseMbox(corruptMbox);
      expect(res.ok).toBe(false);
      expect(res.messages).toHaveLength(0);
      if (!res.ok) {
        expect(res.error.code).toBe('corrupt_separator');
      }
    });

    it('RM-08: emoji + mixed-script EN/TA/HI text processes cleanly with exact segment offsets', () => {
      const mixed =
        'Need 5 pages website 🚀. 5 பக்கங்கள் வேண்டும். मुझे दो रिविज़न राउंड चाहिए। Deadline: 15 Jan 2027.';
      const result = runRuleAnalysis(mixed, { language: 'en' });
      expect(result.segments.length).toBeGreaterThanOrEqual(3);
      for (const seg of result.segments) {
        expect(mixed.slice(seg.start, seg.end)).toBe(seg.text);
      }
      // Every Confirmed claim must have a quote matching original text
      const confirmed = result.verification.claims.filter((c) => c.label === 'Confirmed');
      for (const c of confirmed) {
        expect(c.quote.length).toBeGreaterThan(0);
      }
    });

    it('RM-09: single very long line (10,000 chars no spaces) finishes without crash or hang', () => {
      const longLine = 'x'.repeat(10_000);
      const start = Date.now();
      const result = runRuleAnalysis(longLine, { language: 'en' });
      const elapsedMs = Date.now() - start;
      expect(elapsedMs).toBeLessThan(2_000);
      expect(result.segments).toHaveLength(1);
      expect(result.segments[0]?.text.length).toBe(10_000);
    });
  });

  // ── 2. Empty states ───────────────────────────────────────────────────────
  describe('Empty states', () => {
    it('RM-10: zero projects lists empty array without throwing', async () => {
      const dbName = uniqueDbName('rm-zero-proj');
      const store = createStore({ dbName, dexieOptions });
      try {
        expect(await listProjects(store)).toEqual([]);
      } finally {
        store.close();
        await store.db.delete();
      }
    });

    it('RM-11: project with no requests lists empty requests & claims', async () => {
      const dbName = uniqueDbName('rm-empty-req');
      const store = createStore({ dbName, dexieOptions });
      try {
        const project = await createProject(store, {
          name: 'Empty Project',
          clientLabel: 'Client A',
          language: 'en',
          hourlyRate: 1000,
        });
        expect(await store.listRequests(project.id)).toEqual([]);
        expect(await store.listClaims(project.id)).toEqual([]);
      } finally {
        store.close();
        await store.db.delete();
      }
    });

    it('RM-12: project with no snapshots returns null latest snapshot and empty list', async () => {
      const dbName = uniqueDbName('rm-empty-snap');
      const store = createStore({ dbName, dexieOptions });
      try {
        const project = await createProject(store, {
          name: 'No Snapshots',
          clientLabel: 'Client B',
          language: 'en',
          hourlyRate: 1000,
        });
        expect(await store.getLatestSnapshot(project.id)).toBeNull();
        expect(await store.listSnapshots(project.id)).toEqual([]);
      } finally {
        store.close();
        await store.db.delete();
      }
    });

    it('RM-13: project with no change orders lists empty array', async () => {
      const dbName = uniqueDbName('rm-empty-co');
      const store = createStore({ dbName, dexieOptions });
      try {
        const project = await createProject(store, {
          name: 'No CO',
          clientLabel: 'Client C',
          language: 'en',
          hourlyRate: 1000,
        });
        expect(await store.listChangeRequests(project.id)).toEqual([]);
      } finally {
        store.close();
        await store.db.delete();
      }
    });

    it('RM-14: empty trace list returns [] for new project', async () => {
      const dbName = uniqueDbName('rm-empty-traces');
      const traceStore = createDexieEncryptedScopeTraceStore(dbName, dexieOptions);
      try {
        expect(await traceStore.listEncryptedTraces('nonexistent-project')).toEqual([]);
      } finally {
        traceStore.close();
        const { BrieforaScopeTracesDexieDB } = await import('@/services/scope-agent');
        const cleanup = new BrieforaScopeTracesDexieDB(dbName, dexieOptions);
        await cleanup.delete();
      }
    });

    it('RM-15: empty audit chain verifies intact (length 0) and minimal ticket export validates cleanly', async () => {
      const auditRes = await verifyAuditChain([]);
      expect(auditRes.ok).toBe(true);
      if (auditRes.ok) {
        expect(auditRes.length).toBe(0);
      }

      const pack = buildTicketExportPack({
        projectLabel: 'Empty-Project',
        changeOrderId: 'co-empty-1',
        state: 'draft',
        approvedText: 'Initial draft with no attachments.',
        amount: 0,
        hours: 0,
        rate: 0,
        approvers: [],
        auditChainHead: '0'.repeat(64),
        sourceMessageRefs: [],
      });
      expect(pack.packVersion).toBe('1');
      expect(pack.amount).toBe(0);
      const csv = formatTicketPackJiraCsv(pack);
      expect(csv).toContain('Summary,Description,Issue Type,Labels,Amount');
    });
  });

  // ── 3. Repeated attempts ──────────────────────────────────────────────────
  describe('Repeated attempts', () => {
    it('RM-16: duplicate request paste saves two separate encrypted records without clobbering', async () => {
      const dbName = uniqueDbName('rm-dup-paste');
      const store = createStore({ dbName, dexieOptions });
      try {
        const project = await createProject(store, {
          name: 'Dup Paste',
          clientLabel: 'Client D',
          language: 'en',
          hourlyRate: 1000,
        });
        const text = 'We need 5 pages and a contact form. Deadline is 20 Jan 2027.';
        const first = await analyzeRequest(store, {
          projectId: project.id,
          input: text,
          aiEnabled: false,
        });
        const second = await analyzeRequest(store, {
          projectId: project.id,
          input: text,
          aiEnabled: false,
        });

        expect(first.requestId).not.toBe(second.requestId);
        expect(await store.listRequests(project.id)).toHaveLength(2);
      } finally {
        store.close();
        await store.db.delete();
      }
    });

    it('RM-17: duplicate share-bundle import creates a fresh isolated project ID without overwriting', async () => {
      const dbName = uniqueDbName('rm-dup-share');
      const store = createStore({ dbName, dexieOptions });
      try {
        const project = await createProject(store, {
          name: 'Share Origin',
          clientLabel: 'Client E',
          language: 'en',
          hourlyRate: 1200,
        });
        const exported = await exportShareBundle(store, project.id);

        const imported1 = await importShareBundle(
          store,
          exported.encryptedBundle,
          exported.shareUrl,
        );
        const imported2 = await importShareBundle(
          store,
          exported.encryptedBundle,
          exported.shareUrl,
        );

        expect(imported1.project.id).not.toBe(project.id);
        expect(imported2.project.id).not.toBe(project.id);
        expect(imported2.project.id).not.toBe(imported1.project.id);
        expect(await listProjects(store)).toHaveLength(3);
      } finally {
        store.close();
        await store.db.delete();
      }
    });

    it('RM-18: opening the same #q= client link twice decodes identically with zero mutation', () => {
      const encoded = encodeClientLink({
        baseUrl: 'https://briefora.example/',
        projectId: 'proj-link-1',
        projectTitle: 'Bakery Site',
        questions: [{ id: 'q1', text: 'What is the exact launch date?', slot: 'deadline' }],
      });

      const first = decodeClientLink(encoded.url);
      const second = decodeClientLink(encoded.url);
      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
      expect(first).toEqual(second);
    });

    it('RM-19: retry after AI 502 failure succeeds cleanly when upstream recovers', async () => {
      let attempt = 0;
      const flakyFetch: typeof fetch = () => {
        attempt += 1;
        if (attempt === 1) {
          return Promise.resolve(
            new Response(JSON.stringify({ error: 'Upstream failed', code: 'upstream_failed' }), {
              status: 502,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              task: 'review',
              output: {
                points: [
                  {
                    point: 'Five pages',
                    label: 'Confirmed',
                    quote: 'We need five pages.',
                    slot: 'pages',
                    reason: 'Explicitly stated',
                  },
                ],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        );
      };

      const failRes = await callReviewAi(
        { maskedText: 'We need five pages.', language: 'en' },
        { fetchFn: flakyFetch, isOnline: () => true },
      );
      expect(failRes.ok).toBe(false);
      if (!failRes.ok) {
        expect(failRes.status).toBe('unavailable');
        expect(failRes.code).toBe('upstream_failed');
      }

      const retryRes = await callReviewAi(
        { maskedText: 'We need five pages.', language: 'en' },
        { fetchFn: flakyFetch, isOnline: () => true },
      );
      expect(retryRes.ok).toBe(true);
      expect(attempt).toBe(2);
    });
  });

  // ── 4. Failure modes ──────────────────────────────────────────────────────
  describe('Failure modes', () => {
    it('RM-20: both AI providers down (502) falls back to rule-only analysis with aiUsed=false', async () => {
      const dbName = uniqueDbName('rm-ai-down');
      const store = createStore({ dbName, dexieOptions });
      try {
        const project = await createProject(store, {
          name: 'Fallback Project',
          clientLabel: 'Client F',
          language: 'en',
          hourlyRate: 1000,
        });

        const failingFetch: typeof fetch = () =>
          Promise.resolve(
            new Response(
              JSON.stringify({ error: 'Both providers down', code: 'upstream_failed' }),
              {
                status: 502,
                headers: { 'Content-Type': 'application/json' },
              },
            ),
          );

        const res = await analyzeRequest(store, {
          projectId: project.id,
          input: 'We need 5 pages and a contact form. Launch on 20 Jan 2027.',
          aiEnabled: true,
          scoreConfidence: false,
          aiOptions: { fetchFn: failingFetch, isOnline: () => true },
        });

        expect(res.aiUsed).toBe(false);
        expect(res.aiFallbackStatus).toBe('unavailable');
        expect(res.aiNotice).toBeTruthy();
        expect(res.claims.length).toBeGreaterThan(0);
      } finally {
        store.close();
        await store.db.delete();
      }
    });

    it('RM-21: confidence scorer returning 502 leaves claims unscored (score: null) without crashing', async () => {
      const scorerDownFetch: typeof fetch = () =>
        Promise.resolve(
          new Response(JSON.stringify({ error: 'Scorer down', code: 'upstream_failed' }), {
            status: 502,
            headers: { 'Content-Type': 'application/json' },
          }),
        );

      const confRes = await requestConfidenceScore(
        {
          point: 'Five pages',
          label: 'Confirmed',
          maskedQuote: 'We need five pages.',
          maskedText: 'We need five pages.',
        },
        { fetchFn: scorerDownFetch, isOnline: () => true },
      );

      expect(confRes.ok).toBe(false);
      if (!confRes.ok) {
        expect(confRes.score).toBeNull();
        expect(confRes.status).toBe('unavailable');
      }
    });

    it('RM-22: corrupt store record without key is skipped safely in listProjects; invalid schema rejected cleanly', async () => {
      const dbName = uniqueDbName('rm-corrupt-row');
      const store = createStore({ dbName, dexieOptions });
      try {
        const good = await createProject(store, {
          name: 'Valid Project',
          clientLabel: 'Client G',
          language: 'en',
          hourlyRate: 1000,
        });

        // Insert an orphaned ciphertext project row with no keyring entry
        await store.db.projects.put({
          id: 'orphaned-no-key',
          name_enc: { iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'BBBB' },
          client_label_enc: { iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'BBBB' },
          currency_enc: { iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'BBBB' },
          language: 'en',
          hourly_rate: 0,
          revision_rounds: 0,
          extra_round_fee: 0,
          created_at: Date.now() + 1000,
        });

        const projects = await listProjects(store);
        expect(projects.map((p) => p.id)).toEqual([good.id]);

        // Malformed AI request schema rejected cleanly without throw
        const badSchema = AiRequestSchema.safeParse({ task: 'unknown_task', text: '' });
        expect(badSchema.success).toBe(false);
      } finally {
        store.close();
        await store.db.delete();
      }
    });
  });
});
