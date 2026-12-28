import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { getBriefStatus } from '@/core';
import { buildWhatsAppBriefTemplate } from '@/core/export-enhancements';
import { deriveQuestionOptions, encodeReplyCode } from '@/infra/client-link';
import { createStore, type BrieforaStore } from '@/infra/store';
import { analyzeRequest, reconstructAnalysisResult } from '@/services/analysis';
import { createProject } from '@/services/project';
import { applyClientReply } from '@/services/share';

function createTestStore(): BrieforaStore {
  return createStore({
    dbName: `briefora-p2-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

describe('Phase 2 P0 Client Loop & Client-Safe Outputs (FX-04, FX-05, FX-14)', () => {
  it('FX-05: deriveQuestionOptions keys strictly by slot so sign_off never gets payment options and deadline includes relative date', () => {
    const signOffOptions = deriveQuestionOptions(
      'Who has final sign-off authority on each milestone?',
      'sign_off',
    );
    expect(signOffOptions.some((o) => /me|someone else|team/i.test(o))).toBe(true);
    expect(signOffOptions.some((o) => /50% upfront/i.test(o))).toBe(false);

    const hostingOptions = deriveQuestionOptions('Who provides and pays for hosting?', 'hosting');
    expect(hostingOptions.some((o) => /hosting/i.test(o))).toBe(true);
    expect(hostingOptions.some((o) => /₹15,000/i.test(o))).toBe(false);

    const deadlineOptions = deriveQuestionOptions(
      'What exact calendar date is the launch target?',
      'deadline',
      "Let's launch before Diwali.",
    );
    expect(deadlineOptions.some((o) => /before diwali/i.test(o))).toBe(true);
  });

  it('FX-04: applyClientReply updates claims, marks "I\'m not sure yet" as Unclear, creates Snapshot v2, and updates getBriefStatus counts', async () => {
    const store = createTestStore();
    const project = await createProject(store, {
      name: 'Meera Bakery',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1000,
    });

    const analyzed = await analyzeRequest(store, {
      projectId: project.id,
      input:
        'Need a modern website quickly for my bakery. Homepage and contact page at least. Must work on phones. Budget 15k, half now.',
      aiEnabled: false,
      scoreConfidence: false,
    });

    const beforeStatus = getBriefStatus(analyzed.claims);

    const replyCode = encodeReplyCode({
      v: 1,
      projectId: project.id,
      revision: 1,
      answeredAt: Date.now(),
      answers: [
        {
          questionId: 'q1',
          slot: 'hosting',
          question: 'Who provides hosting?',
          answer: 'Meera Bakes will provide hosting',
        },
        {
          questionId: 'q2',
          slot: 'domain',
          question: 'Do you own the domain?',
          answer: 'Yes, meerabakes.in',
        },
        {
          questionId: 'q3',
          slot: 'sign_off',
          question: 'Who approves?',
          answer: "I'm not sure yet",
        },
      ],
    });

    const applied = await applyClientReply(store, project.id, replyCode.fullCode);
    expect(applied.snapshot.version).toBe(2);
    expect(applied.appliedAnswersCount).toBe(3);

    const requests = await store.listRequests(project.id);
    const latestReq = requests[0];
    if (!latestReq) {
      throw new Error('Expected saved request after analysis');
    }
    const updatedClaims = await store.listClaims(project.id, latestReq.id);
    const restored = reconstructAnalysisResult(
      project,
      latestReq,
      updatedClaims,
      applied.snapshot,
    );
    const afterStatus = getBriefStatus(restored.claims);

    // Hosting and domain moved from Missing -> Confirmed
    expect(afterStatus.counts.confirmed).toBeGreaterThan(beforeStatus.counts.confirmed);
    const byId = new Map(afterStatus.fields.map((f) => [f.id, f]));
    expect(byId.get('hosting')?.status).toBe('Confirmed');
    expect(byId.get('domain')?.status).toBe('Confirmed');
    // "I'm not sure yet" must NOT become Confirmed
    expect(byId.get('sign_off')?.status).toBe('Unclear');
  });

  it('FX-14: buildWhatsAppBriefTemplate strips internal tags and never outputs "General Chats" or "Independent"', () => {
    const text = buildWhatsAppBriefTemplate({
      projectTitle: 'General Chats',
      clientLabel: 'Independent',
      scopeConfirmed: ['Homepage and contact page'],
      paymentConfirmed: ['Half now'],
      timeline: 'To be confirmed',
      questions: [
        { question: 'Which currency? (affects price or date)', impactsPriceOrDate: true },
      ],
      readiness: 'partly_ready',
    });

    expect(text).not.toContain('General Chats');
    expect(text).not.toContain('Independent');
    expect(text).not.toContain('affects price or date');
    expect(text).toContain('Which currency?');
  });
});
