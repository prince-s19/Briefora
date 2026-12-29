import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import { parseRequestInput, parseWhatsAppExport, ParserNotAvailableError } from '@/infra/parsers';
import { createStore, type BrieforaStore } from '@/infra/store';
import { analyzeRequest, applyConfidenceGate, NoActionableDetailsError } from '@/services/analysis';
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
    expect(result.aiUsed).toBe(true);
    expect(sentBodies.length).toBe(1);
    expect(sentBodies[0]).not.toContain('9876543210');
    expect(sentBodies[0]).not.toContain('riya@example.com');
    expect(sentBodies[0]).toContain('[PHONE_1]');
    expect(sentBodies[0]).toContain('[EMAIL_1]');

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
    expect(res.claims.some((c) => c.slot === 'pages' && c.label === 'Confirmed')).toBe(true);
    expect(
      res.claims.some((c) => c.label === 'Unclear' && c.quote.toLowerCase().includes('modern')),
    ).toBe(true);
    expect(res.claims.some((c) => c.slot === 'deadline' && c.label === 'Unclear')).toBe(true);
    expect(res.claims.some((c) => c.label === 'Missing')).toBe(true);
    expect(res.brief.scopeConfirmed.length).toBe(1);
    expect(res.brief.questions.length).toBeGreaterThan(0);
    expect(res.brief.questions[0]?.impactsPriceOrDate).toBe(true);
    expect(res.brief.questions.some((question) => question.slot === 'deadline')).toBe(true);
    expect(
      res.brief.questions.find((question) => question.slot === 'deadline')?.sourceQuote,
    ).toBeTruthy();
    expect(res.brief.readiness).toBe('not_ready');
  });

  it('does not persist an empty analysis until the user confirms clarification questions', async () => {
    const store = createTestStore();
    stores.push(store);
    const project = await createProject(store, {
      name: 'Vague request',
      clientLabel: 'Client',
      language: 'en',
      hourlyRate: 1000,
    });
    const fetchEmptyReview: typeof fetch = () =>
      Promise.resolve(
        new Response(JSON.stringify({ task: 'review', output: { points: [] } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    const request = {
      projectId: project.id,
      input: 'Can you help me with something?',
      aiOptions: { fetchFn: fetchEmptyReview, isOnline: () => true },
      confidenceOptions: { isOnline: () => false },
    } as const;

    await expect(analyzeRequest(store, request)).rejects.toBeInstanceOf(NoActionableDetailsError);
    expect(await store.listRequests(project.id)).toHaveLength(0);
    expect(await store.listSnapshots(project.id)).toHaveLength(0);

    const confirmed = await analyzeRequest(store, {
      ...request,
      confirmNoActionableDetails: true,
    });
    expect(confirmed.claims).toHaveLength(0);
    expect(confirmed.brief.questions.length).toBeGreaterThan(0);
    expect(await store.listRequests(project.id)).toHaveLength(1);
    expect(await store.listSnapshots(project.id)).toHaveLength(1);
  });

  it('runs real src/core engine by default for full PII masking, >=95% fuzzy verification, and multilingual lexicons', async () => {
    const store = createTestStore();
    stores.push(store);

    const tanglishProject = await createProject(store, {
      name: 'Tanglish Bakery',
      clientLabel: 'Karthik',
      language: 'tanglish',
      hourlyRate: 1000,
    });

    const tanglishRes = await analyzeRequest(store, {
      projectId: tanglishProject.id,
      input: 'Home page venum. Design konjam modern-a seekiram pannunga.',
      aiEnabled: false,
    });

    expect(tanglishRes.aiUsed).toBe(false);
    expect(tanglishRes.claims.some((c) => c.slot === 'pages' && c.label === 'Confirmed')).toBe(
      true,
    );
    expect(
      tanglishRes.claims.some(
        (c) => c.label === 'Unclear' && c.quote.toLowerCase().includes('seekiram'),
      ),
    ).toBe(true);

    const enProject = await createProject(store, {
      name: 'Portfolio Fuzzy & PII',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1200,
    });

    const aiBodies: string[] = [];
    const fuzzyRes = await analyzeRequest(store, {
      projectId: enProject.id,
      input:
        'Aadhaar 2345 6789 0123, PAN ABCDE1234F, UPI meera@okaxis, phone +91 9876543210. Build a five page portfolio website with contact form.',
      scoreConfidence: false,
      aiOptions: {
        isOnline: () => true,
        fetchFn: (_url, init) => {
          if (typeof init?.body === 'string') {
            aiBodies.push(init.body);
          }
          return Promise.resolve(
            new Response(
              JSON.stringify({
                task: 'review',
                output: {
                  points: [
                    {
                      point: 'Five page portfolio website with contact form',
                      label: 'Confirmed',
                      // 1-char typo in 53 chars (>95% similarity) -> fuzzy match passes
                      quote: 'Build a five page portfolio websit with contact form.',
                      slot: 'pages',
                      reason: 'Explicit site scope',
                    },
                    {
                      point: 'Blog and CMS',
                      label: 'Confirmed',
                      quote: 'Build a blog portal with headless CMS.',
                      reason: 'Below 95% match -> dropped',
                    },
                  ],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        },
      },
    });

    expect(aiBodies.length).toBe(1);
    expect(aiBodies[0]).not.toContain('2345 6789 0123');
    expect(aiBodies[0]).not.toContain('ABCDE1234F');
    expect(aiBodies[0]).not.toContain('meera@okaxis');
    expect(aiBodies[0]).not.toContain('9876543210');

    const fuzzyClaim = fuzzyRes.claims.find(
      (c) => c.point === 'Five page portfolio website with contact form',
    );
    expect(fuzzyClaim).toBeDefined();
    expect(fuzzyClaim?.match_type).toBe('fuzzy');
    expect(fuzzyClaim?.quote).toBe('Build a five page portfolio website with contact form.');
    expect(fuzzyRes.claims.some((c) => c.point === 'Blog and CMS')).toBe(false);
    expect(fuzzyRes.dropLog.some((d) => d.resultingLabel === 'Dropped')).toBe(true);
  });

  it('masks PII in projectMemory and confidence payloads before leaving the browser to /api/ai or /api/confidence', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Bakery Memory Privacy',
      clientLabel: 'Anita',
      language: 'en',
      hourlyRate: 1100,
    });

    // Seed prior snapshot and change request containing raw PII
    await store.saveSnapshot({
      id: 'snap-mem-1',
      project_id: project.id,
      version: 1,
      source: 'initial',
      claims: [
        {
          id: 'claim-mem-1',
          point: 'Bakery homepage menu contact +91 9876543210',
          label: 'Confirmed',
          quote: 'Email secret@client.in or PAN ABCDE1234F for bakery homepage.',
          reason: 'Confirmed',
          slot: 'pages',
          match_type: 'exact',
          confidence: 0.95,
        },
      ],
    });
    await store.saveChangeRequest({
      id: 'chg-mem-1',
      project_id: project.id,
      verdict: 'out_of_scope',
      quote: 'Send bakery invoice to vendor@okaxis or account 123456789012',
      item: 'Bakery billing integration',
      reason: 'Added billing',
      order_text: 'Change order',
      hours_est: 2,
      amount: 2200,
      status: 'proposed',
      paid: false,
    });

    const aiBodies: string[] = [];
    const confBodies: string[] = [];

    await analyzeRequest(store, {
      projectId: project.id,
      input: 'Update the bakery homepage menu and contact page.',
      aiOptions: {
        isOnline: () => true,
        fetchFn: (_url, init) => {
          if (typeof init?.body === 'string') {
            aiBodies.push(init.body);
          }
          return Promise.resolve(
            new Response(
              JSON.stringify({
                task: 'review',
                output: {
                  points: [
                    {
                      point: 'Update bakery homepage menu (call +91 9988776655)',
                      label: 'Confirmed',
                      quote: 'Update the bakery homepage menu and contact page.',
                      slot: 'pages',
                      reason: 'Explicit update',
                    },
                  ],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        },
      },
      confidenceOptions: {
        isOnline: () => true,
        fetchFn: (_url, init) => {
          if (typeof init?.body === 'string') {
            confBodies.push(init.body);
          }
          return Promise.resolve(
            new Response(JSON.stringify({ score: 0.92 }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        },
      },
    });

    expect(aiBodies.length).toBe(1);
    const parsedAi = JSON.parse(aiBodies[0] ?? '{}') as { projectMemory?: string[] };
    expect(parsedAi.projectMemory).toBeDefined();
    expect(parsedAi.projectMemory?.length).toBeGreaterThan(0);

    const rawAiBody = aiBodies[0] ?? '';
    expect(rawAiBody).not.toContain('9876543210');
    expect(rawAiBody).not.toContain('secret@client.in');
    expect(rawAiBody).not.toContain('ABCDE1234F');
    expect(rawAiBody).not.toContain('vendor@okaxis');
    expect(rawAiBody).not.toContain('123456789012');

    const joinedMemory = (parsedAi.projectMemory ?? []).join('\n');
    expect(joinedMemory).toMatch(/\[(?:PHONE|EMAIL|ID|ACCOUNT)_\d+\]/);

    expect(confBodies.length).toBe(1);
    expect(confBodies[0]).not.toContain('9988776655');
    expect(confBodies[0]).toContain('[PHONE_1]');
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

  it('skips /api/confidence calls for Missing or empty-quote items (saves Laya tokens)', async () => {
    const store = createTestStore();
    stores.push(store);
    const project = await createProject(store, {
      name: 'Skip Missing Test',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1000,
    });

    const confCalls: string[] = [];
    const res = await analyzeRequest(store, {
      projectId: project.id,
      input: 'Homepage and contact page. Budget 15k, half now.',
      scoreConfidence: true,
      aiOptions: {
        isOnline: () => true,
        fetchFn: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                task: 'review',
                output: {
                  points: [
                    {
                      point: 'Homepage and contact page',
                      label: 'Confirmed',
                      quote: 'Homepage and contact page.',
                      slot: 'pages',
                      reason: 'Explicit pages',
                    },
                    {
                      point: 'Domain ownership not specified',
                      label: 'Missing',
                      quote: '',
                      slot: 'domain',
                      reason: 'Not mentioned',
                    },
                    {
                      point: 'Hosting arrangement missing',
                      label: 'Missing',
                      quote: '',
                      slot: 'hosting',
                      reason: 'Not mentioned',
                    },
                  ],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          ),
      },
      confidenceOptions: {
        isOnline: () => true,
        fetchFn: (_url, init) => {
          if (typeof init?.body === 'string') {
            confCalls.push(init.body);
          }
          return Promise.resolve(
            new Response(JSON.stringify({ score: 0.91 }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          );
        },
      },
    });

    expect(confCalls).toHaveLength(1);
    const confirmed = res.claims.find((c) => c.label === 'Confirmed');
    const missingItems = res.claims.filter((c) => c.label === 'Missing');
    expect(confirmed?.confidence).toBe(0.91);
    expect(confirmed?.gate).toBe('auto_apply');
    expect(missingItems).toHaveLength(2);
    for (const m of missingItems) {
      expect(m.confidence).toBeNull();
      expect(m.gate).toBe('unscored');
    }
  });
});
