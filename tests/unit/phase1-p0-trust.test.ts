import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { extractPoints, getBriefStatus, labelPoints, segment, verifyQuotes } from '@/core';
import { exportBriefToMarkdown, exportBriefToPlainText } from '@/infra/exporters';
import { createStore, type BrieforaStore } from '@/infra/store';
import { analyzeRequest, createDefaultAnalysisCorePort } from '@/services/analysis';
import { copyChatToProject, createProject, ensureGeneralChatsProject } from '@/services/project';

function createTestStore(): BrieforaStore {
  return createStore({
    dbName: `briefora-p1-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

const BAKERY_FIXTURE =
  "Need a modern website quickly for my bakery. Homepage and contact page at least. Logo coming next week from my cousin. Must work on phones. Budget 15k, half now. Let's launch before Diwali.";

function runDeterministicCore(text: string) {
  const sentences = segment(text, 'en').map((s) => ({
    index: s.index,
    text: s.text,
    start: s.start,
    end: s.end,
    language: s.language,
  }));
  const extracted = extractPoints(sentences, 'en');
  const labeled = labelPoints(extracted, text, { language: 'en', includeMissingSlots: true });
  return verifyQuotes(labeled, text, { language: 'en' });
}

describe('Phase 1 P0 Data Trust (FX-01, FX-02, FX-03, FX-08, FX-10)', () => {
  it('FX-02 & FX-03: getBriefStatus produces one canonical checklist and splits compound budget/payment fields on bakery fixture', () => {
    const { claims } = runDeterministicCore(BAKERY_FIXTURE);
    const status = getBriefStatus(claims);

    // Total counts always equal the fixed checklist field count
    expect(status.counts.confirmed + status.counts.unclear + status.counts.missing).toBe(
      status.counts.total,
    );
    expect(status.fields.length).toBe(status.counts.total);

    const byId = new Map(status.fields.map((f) => [f.id, f]));

    // Confirmed: devices ("Must work on phones."), budget_amount ("15k"), payment_advance ("half now")
    expect(byId.get('features')?.status).toBe('Confirmed');
    expect(byId.get('budget_amount')?.status).toBe('Confirmed');
    expect(byId.get('payment_advance')?.status).toBe('Confirmed');

    // Currency was NOT stated in "Budget 15k, half now."
    expect(byId.get('budget_currency')?.status).toBe('Missing');
    // Balance was NOT stated
    expect(byId.get('payment_balance')?.status).toBe('Missing');
    // Revisions, hosting, domain, sign_off were NOT mentioned
    expect(byId.get('revisions')?.status).toBe('Missing');
    expect(byId.get('hosting')?.status).toBe('Missing');
    expect(byId.get('domain')?.status).toBe('Missing');
    expect(byId.get('sign_off')?.status).toBe('Missing');
    // Deadline "before Diwali" needs detail
    expect(byId.get('deadline')?.status).toBe('Unclear');
  });

  it('FX-01: keeps freelancer defaults out of clientFacts and renders them only under "Your terms (not from client)"', () => {
    const { claims } = runDeterministicCore(BAKERY_FIXTURE);
    const core = createDefaultAnalysisCorePort();
    const coreClaims = claims.map((c) => ({
      point: c.point,
      label: c.label,
      quote: c.quote,
      reason: c.reason,
      ...(c.slot !== undefined ? { slot: c.slot } : {}),
      span_start: c.span_start ?? -1,
      span_end: c.span_end ?? -1,
      match_type: c.match_type,
    }));
    const brief = core.composeBrief(coreClaims, {
      projectTitle: 'Bakery Website',
      clientLabel: 'Meera',
    });

    const md = exportBriefToMarkdown(brief, {
      freelancerTerms: {
        currency: 'INR',
        hourlyRate: 1000,
        includedRevisions: 2,
        source: 'default',
      },
    });
    expect(md).toContain('Your terms (not from client)');
    expect(md).toContain('2 included revision rounds');
    // Must not appear inside Confirmed Scope or Budget & Payment Terms sections
    const beforeYourTerms = md.split('Your terms (not from client)')[0] ?? '';
    expect(beforeYourTerms).not.toContain('2 included revision rounds');

    const txt = exportBriefToPlainText(brief, {
      freelancerTerms: {
        currency: 'INR',
        hourlyRate: 1000,
        includedRevisions: 2,
        source: 'default',
      },
    });
    expect(txt).toContain('YOUR TERMS (NOT FROM CLIENT)');
    const txtBeforeTerms = txt.split('YOUR TERMS (NOT FROM CLIENT)')[0] ?? '';
    expect(txtBeforeTerms).not.toContain('2 included revision rounds');
  });

  it('FX-08: deterministic analysis pipeline produces identical field statuses across 5 runs', async () => {
    const store = createTestStore();
    const project = await createProject(store, {
      name: 'Bakery',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1000,
    });

    const snapshots: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const result = await analyzeRequest(store, {
        projectId: project.id,
        input: BAKERY_FIXTURE,
        aiEnabled: false,
        scoreConfidence: false,
      });
      const status = getBriefStatus(result.claims);
      snapshots.push(
        JSON.stringify(status.fields.map((f) => ({ id: f.id, status: f.status, quote: f.quote }))),
      );
    }

    expect(new Set(snapshots).size).toBe(1);
  });

  it('FX-10: copying an analyzed chat to a new project creates Snapshot v1 (never Snapshot v0)', async () => {
    const store = createTestStore();
    const sourceBucket = await ensureGeneralChatsProject(store);
    const analyzed = await analyzeRequest(store, {
      projectId: sourceBucket.id,
      input: BAKERY_FIXTURE,
      aiEnabled: false,
      scoreConfidence: false,
    });
    expect(analyzed.snapshot.version).toBe(1);

    const targetProject = await createProject(store, {
      name: 'Bakery Copy',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1000,
    });
    await copyChatToProject(store, {
      sourceProjectId: sourceBucket.id,
      requestId: analyzed.requestId,
      targetProjectId: targetProject.id,
    });

    const targetSnapshots = await store.listSnapshots(targetProject.id);
    expect(targetSnapshots.length).toBeGreaterThanOrEqual(1);
    expect(targetSnapshots[0]?.version).toBe(1);
  });
});
