import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import { exportBriefToMarkdown, exportBriefToPlainText } from '@/infra/exporters';
import { createStore, type BrieforaStore } from '@/infra/store';
import {
  checkScopeChange,
  computeChangeOrderAmount,
  draftChangeOrder,
  exportEvidencePack,
  getUnplannedWorkSummary,
  respondToChangeOrder,
  revisionPolicy,
  trackUnplannedWork,
} from '@/services/change';
import { createProject } from '@/services/project';

function createTestStore(): BrieforaStore {
  return createStore({
    dbName: `briefora-chg-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

describe('change orders, scope check, unplanned work, and evidence pack (F14-F18, F21, F25)', () => {
  const stores: BrieforaStore[] = [];

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.close();
    }
  });

  it('computes change order amount deterministically as hours * rate + optional extra round fee', () => {
    expect(computeChangeOrderAmount(5, 1000)).toBe(5000);
    expect(computeChangeOrderAmount(5, 1000, 750, false)).toBe(5000);
    expect(computeChangeOrderAmount(5, 1000, 750, true)).toBe(5750);
    expect(() => computeChangeOrderAmount(-1, 1000)).toThrow();
    expect(revisionPolicy(2, 500, 'INR')).toContain('INR 500');
  });

  it('verifies scope check quote against new message and runs change order acceptance loop (Fig 6)', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Bakery Site',
      clientLabel: 'Ananya',
      language: 'en',
      hourlyRate: 1200,
      currency: 'INR',
      revisionRounds: 2,
      extraRoundFee: 600,
    });

    await store.saveSnapshot({
      id: 'snap-1',
      project_id: project.id,
      version: 1,
      source: 'initial',
      claims: [
        {
          id: 'c-1',
          point: 'Homepage and contact page',
          label: 'Confirmed',
          quote: 'Homepage and contact page at least.',
          reason: 'Explicit',
          match_type: 'exact',
          confidence: 0.95,
        },
      ],
    });

    // AI returns a hallucinated quote not in newMessage -> verifier downgrades to ambiguous
    const unverifiedScope = await checkScopeChange(store, {
      projectId: project.id,
      newMessage: 'Can you also add Razorpay checkout and order tracking?',
      aiOptions: {
        isOnline: () => true,
        fetchFn: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                task: 'scope',
                output: {
                  verdict: 'out_of_scope',
                  quote: 'Add Stripe billing portal',
                  reason: 'Payment integration was not in v1',
                },
              }),
              { status: 200 },
            ),
          ),
      },
    });
    expect(unverifiedScope.verdict).toBe('ambiguous');
    expect(unverifiedScope.quote).toBe('');

    // Valid out_of_scope check with exact quote
    const validScope = await checkScopeChange(store, {
      projectId: project.id,
      newMessage: 'Can you also add Razorpay checkout and order tracking?',
      aiOptions: {
        isOnline: () => true,
        fetchFn: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                task: 'scope',
                output: {
                  verdict: 'out_of_scope',
                  quote: 'add Razorpay checkout and order tracking',
                  reason: 'Payment integration was not in v1',
                },
              }),
              { status: 200 },
            ),
          ),
      },
    });
    expect(validScope.verdict).toBe('out_of_scope');
    expect(validScope.quote).toBe('add Razorpay checkout and order tracking');

    // Draft change order (F18 + F25)
    const drafted = await draftChangeOrder(store, {
      projectId: project.id,
      item: 'Razorpay checkout and order tracking',
      quote: validScope.quote,
      reason: validScope.reason,
      hoursEst: 6,
      includeExtraRound: true,
    });
    expect(drafted.changeRequest.amount).toBe(6 * 1200 + 600);
    expect(drafted.formula).toContain('6 hrs');
    expect(drafted.changeRequest.order_text).toContain(drafted.revisionText);

    await expect(
      respondToChangeOrder(store, {
        projectId: project.id,
        changeRequestId: drafted.changeRequest.id,
        accepted: true,
      }),
    ).rejects.toThrow('Client response can only be recorded for a proposed change order.');

    await store.updateChangeRequest(project.id, drafted.changeRequest.id, { status: 'proposed' });

    // Client accepts -> creates Snapshot v2 + audit event with quote & rate used
    const accepted = await respondToChangeOrder(store, {
      projectId: project.id,
      changeRequestId: drafted.changeRequest.id,
      accepted: true,
    });
    expect(accepted.changeRequest.status).toBe('accepted');
    expect(accepted.changeRequest.amount).toBe(drafted.changeRequest.amount);
    expect(accepted.snapshot?.version).toBe(2);
    expect(accepted.snapshot?.claims.length).toBe(2);
  });

  it('tracks unplanned work hours and exports evidence pack & brief documents', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Portfolio',
      clientLabel: 'Vikram',
      language: 'en',
      hourlyRate: 1000,
    });

    await trackUnplannedWork(store, {
      projectId: project.id,
      item: 'Extra hero banner iteration',
      quote: 'Can we try 3 more banners?',
      estimatedHours: 2.5,
      paid: false,
    });
    await trackUnplannedWork(store, {
      projectId: project.id,
      item: 'Rush weekend deployment',
      quote: 'Please push on Sunday',
      estimatedHours: 1.5,
      paid: true,
    });

    const summary = await getUnplannedWorkSummary(store, project.id);
    expect(summary.unpaidHours).toBe(2.5);
    expect(summary.paidHours).toBe(1.5);
    expect(summary.totalHours).toBe(4);

    const evidence = await exportEvidencePack(store, project.id);
    expect(evidence.pack.events.length).toBeGreaterThanOrEqual(2);
    expect(evidence.pack.totals.unpaidUnplannedHours).toBe(2.5);
    expect(evidence.markdown).toContain('Extra hero banner iteration');

    const briefDoc = {
      projectTitle: 'Portfolio',
      clientLabel: 'Vikram',
      scopeConfirmed: ['Home page'],
      paymentConfirmed: [],
      timeline: 'To be confirmed',
      clientResponsibilities: [],
      styleNotes: 'To be confirmed',
      otherNotes: [],
      checklist: [{ label: 'Home page', status: 'confirmed' as const, quote: 'Home page' }],
      questions: [{ question: 'What is the launch date?', impactsPriceOrDate: true }],
      readiness: 'partly_ready' as const,
    };
    expect(exportBriefToMarkdown(briefDoc)).toContain('# Project Brief: Portfolio');
    expect(exportBriefToPlainText(briefDoc)).toContain('CONFIRMED SCOPE:');
  });

  it('runs real src/core engine by default for scope rules, >=95% fuzzy quote verification, and localized revision policy', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Chennai Shop',
      clientLabel: 'Aravind',
      language: 'tanglish',
      hourlyRate: 1000,
      currency: 'INR',
      revisionRounds: 2,
      extraRoundFee: 500,
    });

    await store.saveSnapshot({
      id: 'snap-ta-1',
      project_id: project.id,
      version: 1,
      source: 'initial',
      claims: [
        {
          id: 'c-ta-1',
          point: 'Homepage and menu page',
          label: 'Confirmed',
          quote: 'Homepage and menu page.',
          reason: 'Explicit',
          match_type: 'exact',
          confidence: 0.95,
        },
      ],
    });

    // Rule-only core scope check (AI offline)
    const outScope = await checkScopeChange(store, {
      projectId: project.id,
      newMessage: 'Also blog venum and Razorpay payment gateway add pannunga.',
      aiOptions: { isOnline: () => false },
    });
    expect(outScope.aiUsed).toBe(false);
    expect(outScope.verdict).toBe('out_of_scope');

    const inScope = await checkScopeChange(store, {
      projectId: project.id,
      newMessage: 'Update the homepage and menu text.',
      aiOptions: { isOnline: () => false },
    });
    expect(inScope.verdict).toBe('in_scope');

    const vagueAmbiguous = await checkScopeChange(store, {
      projectId: project.id,
      newMessage: 'Design konjam modern seekiram pannunga.',
      aiOptions: { isOnline: () => false },
    });
    expect(vagueAmbiguous.verdict).toBe('ambiguous');

    // >=95% fuzzy quote match passes and recovers exact span from newMessage
    const fuzzyAiScope = await checkScopeChange(store, {
      projectId: project.id,
      newMessage: 'Can you please add a multi-vendor marketplace dashboard?',
      aiOptions: {
        isOnline: () => true,
        fetchFn: () =>
          Promise.resolve(
            new Response(
              JSON.stringify({
                task: 'scope',
                output: {
                  verdict: 'out_of_scope',
                  // 1-char typo in 41 chars (~97.5% >= 95%)
                  quote: 'add a multi-vendor marketplac dashboard?',
                  reason: 'Marketplace dashboard not in v1',
                },
              }),
              { status: 200 },
            ),
          ),
      },
    });
    expect(fuzzyAiScope.verdict).toBe('out_of_scope');
    expect(fuzzyAiScope.quote).toBe('add a multi-vendor marketplace dashboard?');

    // Localized revision policy from src/core/scope.ts
    const drafted = await draftChangeOrder(store, {
      projectId: project.id,
      item: 'Marketplace dashboard',
      quote: fuzzyAiScope.quote,
      reason: fuzzyAiScope.reason,
      hoursEst: 4,
    });
    expect(drafted.revisionText).toContain('Idhula 2 rounds revisions serndhadhu');
  });

  it('masks PII in snapshot and projectMemory before sending to /api/ai', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Privacy Scope Check',
      clientLabel: 'Divya',
      language: 'en',
      hourlyRate: 1500,
    });

    await store.saveSnapshot({
      id: 'snap-pii-1',
      project_id: project.id,
      version: 1,
      source: 'initial',
      claims: [
        {
          id: 'c-pii-1',
          point: 'Homepage contact +91 9876543210 and PAN ABCDE1234F',
          label: 'Confirmed',
          quote: 'Send leads to owner@bakery.in on homepage.',
          reason: 'Confirmed',
          match_type: 'exact',
          confidence: 0.95,
        },
      ],
    });

    await store.saveChangeRequest({
      id: 'chg-pii-1',
      project_id: project.id,
      verdict: 'out_of_scope',
      quote: 'Call 9123456789 or billing@bakery.in for homepage checkout',
      item: 'Homepage checkout integration',
      reason: 'Added checkout',
      order_text: 'Change order',
      hours_est: 3,
      amount: 4500,
      status: 'proposed',
      paid: false,
    });

    const sentBodies: string[] = [];
    await checkScopeChange(store, {
      projectId: project.id,
      newMessage: 'Also update homepage checkout for +91 9988776655.',
      aiOptions: {
        isOnline: () => true,
        fetchFn: (_url, init) => {
          if (typeof init?.body === 'string') {
            sentBodies.push(init.body);
          }
          return Promise.resolve(
            new Response(
              JSON.stringify({
                task: 'scope',
                output: {
                  verdict: 'out_of_scope',
                  quote: 'Also update homepage checkout',
                  reason: 'Adds new checkout flow',
                },
              }),
              { status: 200 },
            ),
          );
        },
      },
    });

    expect(sentBodies.length).toBe(1);
    const rawBody = sentBodies[0] ?? '';
    expect(rawBody).not.toContain('9876543210');
    expect(rawBody).not.toContain('ABCDE1234F');
    expect(rawBody).not.toContain('owner@bakery.in');
    expect(rawBody).not.toContain('9123456789');
    expect(rawBody).not.toContain('billing@bakery.in');
    expect(rawBody).not.toContain('9988776655');

    const parsed = JSON.parse(rawBody) as {
      text: string;
      snapshot: string;
      projectMemory?: string[];
    };
    expect(parsed.text).toContain('[PHONE_1]');
    expect(parsed.snapshot).toContain('[PHONE_1]');
    expect(parsed.snapshot).toContain('[ID_1]');
    expect(parsed.snapshot).toContain('[EMAIL_1]');
    expect(parsed.projectMemory).toBeDefined();
    expect(parsed.projectMemory?.join('\n')).toMatch(/\[(?:PHONE|EMAIL|ID|ACCOUNT)_\d+\]/);
  });
});
