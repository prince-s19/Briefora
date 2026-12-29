import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import { createStore, type BrieforaStore, type DecryptedAuditEvent } from '@/infra/store';
import { draftChangeOrder, respondToChangeOrder, trackUnplannedWork } from '@/services/change';
import { createProject } from '@/services/project';
import { createClientLink } from '@/services/share';
import { recordDraftEditSignal } from '@/services/style';
import { buildPrefilledQuestionsFromAnalysis } from '@/ui/screens/client-link-prefill';
import {
  createInitialBriefState,
  formatBriefAndQuestionsText,
  formatBriefMarkdown,
  getPendingChecklistItems,
  getRankedQuestions,
  getReadinessText,
  MAX_CLIENT_LINK_QUESTIONS,
  parseEditableLines,
  prepareClientLinkQuestions,
  TO_BE_CONFIRMED_LABEL,
  type ComposedBriefView,
} from '@/ui/screens/BriefScreen';
import {
  calculateDeterministicChangePreview,
  formatAuditEventSummary,
  formatChangeOrderFormula,
  getScopeVerdictText,
  sortAuditEventsNewestFirst,
} from '@/ui/screens/ChangesScreen';

function createTestStore(): BrieforaStore {
  return createStore({
    dbName: `briefora-ui-bc-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

function makeSampleBrief(overrides: Partial<ComposedBriefView> = {}): ComposedBriefView {
  return {
    projectTitle: 'Bakery Website',
    clientLabel: 'Ananya',
    scopeConfirmed: ['Homepage and contact page ("Homepage and contact page at least.")'],
    paymentConfirmed: [],
    timeline: '',
    clientResponsibilities: [],
    styleNotes: '',
    otherNotes: [],
    checklist: [
      {
        label: 'Pages & screen list: Homepage and contact page',
        status: 'confirmed',
        quote: 'Homepage and contact page at least.',
      },
      { label: 'Launch deadline: before Diwali', status: 'unclear', quote: 'before Diwali' },
      { label: 'Revision rounds', status: 'missing' },
    ],
    questions: [
      { question: 'Who signs off the final version?', impactsPriceOrDate: false },
      { question: 'What exact calendar date is the launch target?', impactsPriceOrDate: true },
      { question: 'Which websites do you like for the look?', impactsPriceOrDate: false },
      { question: 'Is the 15k budget in INR?', impactsPriceOrDate: true },
    ],
    readiness: 'partly_ready',
    ...overrides,
  };
}

describe('BriefScreen pure view-model helpers (P3, F11-F14, F19, F24)', () => {
  it('initializes brief from Confirmed claims only and defaults missing slots to To be confirmed', () => {
    const initialized = createInitialBriefState(makeSampleBrief());
    expect(initialized.scopeConfirmed).toHaveLength(1);
    expect(initialized.paymentConfirmed).toEqual([]);
    expect(initialized.timeline).toBe(TO_BE_CONFIRMED_LABEL);
    expect(initialized.styleNotes).toBe(TO_BE_CONFIRMED_LABEL);
  });

  it('parses editable lines while stripping blank lines and To be confirmed placeholders', () => {
    expect(
      parseEditableLines('  Homepage  \n\nTo be confirmed\n  to be confirmed \nContact page\r\n'),
    ).toEqual(['Homepage', 'Contact page']);
  });

  it('ranks price-or-date questions first while preserving relative order', () => {
    const ranked = getRankedQuestions(makeSampleBrief().questions);
    expect(ranked.map((q) => q.impactsPriceOrDate)).toEqual([true, true, false, false]);
    expect(ranked[0]?.question).toContain('calendar date');
    expect(ranked[1]?.question).toContain('15k budget');
    expect(ranked[2]?.question).toContain('signs off');
  });

  it('maps quote readiness and pending checklist items explicitly without colour dependence', () => {
    expect(getReadinessText('not_ready')).toBe('Not ready to quote');
    expect(getReadinessText('partly_ready')).toBe('Partly ready to quote');
    expect(getReadinessText('ready_to_quote')).toBe('Ready to quote');

    const pending = getPendingChecklistItems(makeSampleBrief().checklist);
    expect(pending.map((item) => item.status)).toEqual(['unclear', 'missing']);
  });

  it('formats plain text and markdown with To be confirmed for empty slots and filtered questions', () => {
    const state = createInitialBriefState(makeSampleBrief());
    const text = formatBriefAndQuestionsText(state, [0, 2]);
    expect(text).toContain('PROJECT BRIEF: Bakery Website (Ananya)');
    expect(text).toContain('BUDGET & PAYMENT TERMS:\n- To be confirmed');
    expect(text).toContain('TIMELINE: To be confirmed');
    expect(text).toContain(
      '1. What exact calendar date is the launch target? (affects price or date)',
    );
    expect(text).toContain('2. Who signs off the final version?');
    expect(text).not.toContain('Is the 15k budget in INR?');

    const md = formatBriefMarkdown(state);
    expect(md).toContain('# Project Brief: Bakery Website');
    expect(md).toContain('- **Quote readiness:** Partly ready to quote');
    expect(md).toContain('## Budget & Payment Terms\n- To be confirmed');
  });

  it('caps client link questions at 20 and clamps text to 500 characters', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({
      question: `Question ${String(i + 1)} ${'x'.repeat(550)}`,
      impactsPriceOrDate: i % 2 === 0,
    }));
    const prepared = prepareClientLinkQuestions(many);
    expect(prepared).toHaveLength(MAX_CLIENT_LINK_QUESTIONS);
    for (const item of prepared) {
      expect(item.text.length).toBeLessThanOrEqual(500);
    }
  });

  it('preserves question provenance and does not attach a sign-off claim to a pages question', () => {
    const prepared = prepareClientLinkQuestions([
      {
        question: 'Which pages beyond the stated minimum do you need?',
        impactsPriceOrDate: true,
        slot: 'pages',
        sourceLabel: 'Unclear',
        sourceQuote: 'Homepage and contact page at least.',
      },
      {
        question: 'Who has final sign-off authority?',
        impactsPriceOrDate: false,
        slot: 'sign_off',
        sourceLabel: 'Missing',
      },
    ]);

    const questions = buildPrefilledQuestionsFromAnalysis(
      prepared.map((question) => ({
        id: question.id,
        question: question.text,
        ...(question.slot !== undefined ? { slot: question.slot } : {}),
        ...(question.sourceLabel !== undefined ? { sourceLabel: question.sourceLabel } : {}),
        ...(question.sourceQuote !== undefined ? { sourceQuote: question.sourceQuote } : {}),
      })),
      [
        {
          point: 'No sign-off owner stated',
          label: 'Missing',
          quote: '',
          reason: 'Template slot "sign_off" has no matching claim in the request',
          slot: 'sign_off',
        },
      ],
    );

    expect(questions[0]).toMatchObject({
      id: 'q-1',
      slot: 'pages',
      options: ['1 page (landing page)', '3–5 pages', '6–10 pages', "I'm not sure yet"],
    });
    expect(questions[0]).not.toHaveProperty('doubtReason');
    expect(questions[1]).toMatchObject({
      id: 'q-2',
      slot: 'sign_off',
      doubtReason: 'Template slot "sign_off" has no matching claim in the request',
    });
  });
});

describe('ChangesScreen pure logic helpers (P7, F15-F18, BP §13.1)', () => {
  it('computes deterministic change order amount and explicit formula beside it', () => {
    const base = calculateDeterministicChangePreview('4.5', 1200, 600, false, 'INR');
    expect(base).toEqual({
      valid: true,
      hours: 4.5,
      amount: 5400,
      formula: '4.5 hrs × INR 1200/hr = INR 5400',
    });

    const withExtra = calculateDeterministicChangePreview('4.5', 1200, 600, true, 'INR');
    expect(withExtra).toEqual({
      valid: true,
      hours: 4.5,
      amount: 6000,
      formula: '4.5 hrs × INR 1200/hr + INR 600 (extra round) = INR 6000',
    });

    expect(formatChangeOrderFormula(2, 1000, 'USD', 0, true, 2000)).toBe(
      '2 hrs × USD 1000/hr = USD 2000',
    );
  });

  it('rejects empty, non-numeric, or negative hours', () => {
    expect(calculateDeterministicChangePreview('', 1000, 0, false, 'INR').valid).toBe(false);
    expect(calculateDeterministicChangePreview('abc', 1000, 0, false, 'INR').valid).toBe(false);
    expect(calculateDeterministicChangePreview('-2', 1000, 0, false, 'INR').valid).toBe(false);
  });

  it('maps scope verdicts to explicit text and formats/sorts audit events newest first', () => {
    expect(getScopeVerdictText('in_scope')).toBe('In scope');
    expect(getScopeVerdictText('ambiguous')).toBe('Ambiguous');
    expect(getScopeVerdictText('out_of_scope')).toBe('Out of scope');

    const older: DecryptedAuditEvent = {
      id: 'ev-1',
      project_id: 'p-1',
      type: 'scope_checked',
      detail: { verdict: 'out_of_scope', quote: 'Add blog', snapshot_version: 1 },
      created_at: 1000,
    };
    const newer: DecryptedAuditEvent = {
      id: 'ev-2',
      project_id: 'p-1',
      type: 'change_accepted',
      detail: {
        item: 'Blog module',
        snapshot_version: 2,
        quote: 'Add blog',
        rate_used: 1200,
        amount: 3600,
      },
      created_at: 2000,
    };

    const sorted = sortAuditEventsNewestFirst([older, newer]);
    expect(sorted.map((e) => e.id)).toEqual(['ev-2', 'ev-1']);
    expect(formatAuditEventSummary(newer)).toContain('Blog module');
    expect(formatAuditEventSummary(newer)).toContain('Snapshot v2');
    expect(formatAuditEventSummary(newer)).toContain('Rate: 1200/hr');
    expect(formatAuditEventSummary(newer)).toContain('Amount: 3600');
  });
});

describe('BriefScreen and ChangesScreen service workflow integration', () => {
  const stores: BrieforaStore[] = [];

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.close();
    }
  });

  it('wires brief edit signals, client link creation, deterministic change orders, and unplanned work', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Studio Site',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1500,
      currency: 'INR',
      revisionRounds: 2,
      extraRoundFee: 500,
    });

    const initialBrief = createInitialBriefState(makeSampleBrief({ projectTitle: project.name }));
    const draftText = formatBriefAndQuestionsText(initialBrief);
    const editedText = formatBriefAndQuestionsText({
      ...initialBrief,
      timeline: '15 May 2026',
    });

    const signalRes = await recordDraftEditSignal(store, draftText, editedText);
    expect(signalRes.profile.edit_signals.total_edits).toBe(1);

    const linkQuestions = prepareClientLinkQuestions(initialBrief.questions);
    const link = await createClientLink(store, {
      projectId: project.id,
      baseUrl: 'https://briefora.app/',
      questions: linkQuestions,
    });
    expect(link.url).toContain('#q=');
    expect(link.questionCount).toBe(linkQuestions.length);

    const preview = calculateDeterministicChangePreview(
      '3',
      project.hourly_rate,
      project.extra_round_fee,
      true,
      project.currency,
    );
    expect(preview.valid).toBe(true);
    if (!preview.valid) return;

    const drafted = await draftChangeOrder(store, {
      projectId: project.id,
      item: 'Blog pages',
      quote: 'Add a blog section',
      reason: 'Not in initial snapshot',
      hoursEst: preview.hours,
      includeExtraRound: true,
      status: 'proposed',
    });
    expect(drafted.changeRequest.amount).toBe(preview.amount);

    const accepted = await respondToChangeOrder(store, {
      projectId: project.id,
      changeRequestId: drafted.changeRequest.id,
      accepted: true,
    });
    expect(accepted.changeRequest.status).toBe('accepted');
    expect(accepted.snapshot?.version).toBe(1);

    const tracked = await trackUnplannedWork(store, {
      projectId: project.id,
      item: 'Extra mobile QA',
      quote: 'Check older browser',
      estimatedHours: 1.5,
      paid: false,
    });
    expect(tracked.summary.unpaidHours).toBe(1.5);
  });
});
