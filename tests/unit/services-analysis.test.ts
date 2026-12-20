import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import { parseRequestInput, parseWhatsAppExport, ParserNotAvailableError } from '@/infra/parsers';
import { createStore, type BrieforaStore } from '@/infra/store';
import { analyzeRequest, applyConfidenceGate } from '@/services/analysis';
import { createProject } from '@/services/project';

function createTestStore(): BrieforaStore {
  return createStore({
    dbName: `briefora-ana-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

describe('analysis service, confidence gating, and WhatsApp parser (F03-F12)', () => {
  const stores: BrieforaStore[] = [];

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.close();
    }
  });

  it('enforces confidence gating thresholds per BP §11.1', () => {
    expect(applyConfidenceGate(0.92).decision).toBe('auto_apply');
    expect(applyConfidenceGate(0.8).autoApply).toBe(true);
    expect(applyConfidenceGate(0.65).decision).toBe('quick_check');
    expect(applyConfidenceGate(0.5).needsQuickCheck).toBe(true);
    expect(applyConfidenceGate(0.49).decision).toBe('manual_decision');
    expect(applyConfidenceGate(0.1).requiresFreelancerDecision).toBe(true);
    expect(applyConfidenceGate(null).decision).toBe('unscored');
  });

  it('sends masked text only to /api/ai and excludes <0.50 confidence claims from brief until decided', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Bakery Site',
      clientLabel: 'Riya',
      language: 'en',
      hourlyRate: 1000,
    });

    const sentBodies: string[] = [];
    const mockAiFetch: typeof fetch = (_url, init) => {
      if (typeof init?.body === 'string') {
        sentBodies.push(init.body);
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            task: 'review',
            output: {
              points: [
                {
                  point: 'Homepage and contact page at least',
                  label: 'Confirmed',
                  quote: 'Homepage and contact page at least.',
                  slot: 'pages',
                  reason: 'Explicit pages requested',
                },
                {
                  point: 'Possible gallery section',
                  label: 'Confirmed',
                  quote: 'Must work on phones.',
                  slot: 'features',
                  reason: 'Low confidence item',
                },
                {
                  point: 'Hallucinated SSL cert',
                  label: 'Confirmed',
                  quote: 'Include enterprise wildcard SSL',
                  reason: 'Not in request',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    };

    let confCallCount = 0;
    const mockConfidenceFetch: typeof fetch = () => {
      confCallCount += 1;
      const score = confCallCount === 1 ? 0.91 : 0.35; // 2nd verified claim is < 0.50
      return Promise.resolve(
        new Response(JSON.stringify({ score }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    };

    const result = await analyzeRequest(store, {
      projectId: project.id,
      input:
        'Call me at +91 9876543210 or riya@example.com. Homepage and contact page at least. Must work on phones.',
      aiOptions: { fetchFn: mockAiFetch, isOnline: () => true },
      confidenceOptions: { fetchFn: mockConfidenceFetch, isOnline: () => true },
    });

    expect(result.aiUsed).toBe(true);
    expect(sentBodies.length).toBe(1);
    expect(sentBodies[0]).not.toContain('9876543210');
    expect(sentBodies[0]).not.toContain('riya@example.com');
    expect(sentBodies[0]).toContain('[PHONE]');
    expect(sentBodies[0]).toContain('[EMAIL]');

    // Hallucinated quote was dropped by Quote-or-Drop
    expect(result.dropLog.some((d) => d.resultingLabel === 'Dropped')).toBe(true);
    expect(result.claims.some((c) => c.point === 'Hallucinated SSL cert')).toBe(false);

    // <0.50 claim is held for manual decision and excluded from snapshot & brief
    expect(result.claims.some((c) => c.gate === 'manual_decision')).toBe(true);
    expect(result.snapshot.claims.length).toBe(1);
    expect(result.brief.scopeConfirmed.length).toBe(1);
  });

  it('falls back gracefully to rule-only mode when offline or proxy returns 503', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Offline Project',
      clientLabel: 'Sam',
      language: 'en',
      hourlyRate: 900,
    });

    const res = await analyzeRequest(store, {
      projectId: project.id,
      input: 'Homepage and contact page at least. Need a modern website quickly.',
      aiOptions: { isOnline: () => false },
      confidenceOptions: { isOnline: () => false },
    });

    expect(res.aiUsed).toBe(false);
    expect(res.aiFallbackStatus).toBe('offline');
    expect(res.aiNotice).toContain('offline');
    expect(res.claims.length).toBe(2);
    expect(res.claims[0]?.label).toBe('Confirmed');
    expect(res.claims[1]?.label).toBe('Unclear');
  });

  it('splits WhatsApp iOS and Android exports into client vs freelancer lines and supports lazy PDF/DOCX hooks', async () => {
    const iosChat = [
      '[12/04/26, 10:30:15 AM] Priya Client: Need a bakery website.',
      'With homepage and menu page.',
      '[12/04/26, 10:31:00 AM] Prince Dev: Sure, what is your deadline?',
      '[12/04/26, 10:32:10 AM] Priya Client: Launch by 15 May.',
    ].join('\n');

    const parsedIos = parseWhatsAppExport(iosChat, { freelancerNames: ['Prince Dev'] });
    expect(parsedIos.isWhatsAppFormat).toBe(true);
    expect(parsedIos.senders).toEqual(['Priya Client', 'Prince Dev']);
    expect(parsedIos.clientText).toContain('Need a bakery website.');
    expect(parsedIos.clientText).toContain('With homepage and menu page.');
    expect(parsedIos.clientText).not.toContain('Sure, what is your deadline?');
    expect(parsedIos.freelancerText).toContain('Sure, what is your deadline?');

    const androidChat = [
      '12/04/26, 10:30 - Messages and calls are end-to-end encrypted.',
      '12/04/26, 10:31 - Client Arun: Need 3 landing pages.',
      '12/04/26, 10:32 - Freelancer Dev: Got it, sending quote.',
    ].join('\n');

    const parsedAndroid = parseWhatsAppExport(androidChat, {
      freelancerNames: ['Freelancer Dev'],
    });
    expect(parsedAndroid.isWhatsAppFormat).toBe(true);
    expect(parsedAndroid.clientText).toBe('Need 3 landing pages.');
    expect(parsedAndroid.freelancerText).toBe('Got it, sending quote.');

    await expect(
      parseRequestInput({
        name: 'brief.pdf',
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      }),
    ).rejects.toThrow(ParserNotAvailableError);

    const pdfRes = await parseRequestInput(
      {
        name: 'brief.pdf',
        arrayBuffer: () => Promise.resolve(new Uint8Array([1, 2, 3]).buffer),
      },
      {
        hooks: {
          loadPdfExtractor: () => Promise.resolve(() => Promise.resolve('Extracted PDF scope')),
        },
      },
    );
    expect(pdfRes.sourceType).toBe('pdf');
    expect(pdfRes.plainText).toBe('Extracted PDF scope');
  });
});
