import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import {
  decodeClientLink,
  decodeReplyCode,
  encodeClientLink,
  encodeReplyCode,
  MAX_CLIENT_QUESTIONS,
} from '@/infra/client-link';
import { createStore, type BrieforaStore } from '@/infra/store';
import { createProject } from '@/services/project';
import {
  applyClientReply,
  buildClientReplyCode,
  createClientLink,
  exportShareBundle,
  importShareBundle,
} from '@/services/share';
import {
  EDIT_SIGNAL_THRESHOLD,
  getStyleProfile,
  recordDraftEditSignal,
  respondToStyleProposal,
} from '@/services/style';

function createTestStore(): BrieforaStore {
  return createStore({
    dbName: `briefora-shr-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

describe('share, client link, reply code, and style personalisation (F19, F20, F22, F26)', () => {
  const stores: BrieforaStore[] = [];

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.close();
    }
  });

  it('encodes client questions after # and splits long reply codes into WhatsApp-safe parts', () => {
    const questions = [
      { id: 'q1', text: 'What calendar date is the launch target?', slot: 'deadline' },
      { id: 'q2', text: 'Is the 15k budget in INR?', slot: 'currency' },
    ];
    const link = encodeClientLink({
      baseUrl: 'https://briefora.app/client',
      projectId: 'p1',
      projectTitle: 'Bakery Site',
      questions,
    });
    expect(link.url).toContain('#q=');
    const decodedLink = decodeClientLink(link.url);
    expect(decodedLink.ok).toBe(true);
    if (decodedLink.ok) {
      expect(decodedLink.data.questions.length).toBe(2);
    }

    // Enforce <= 20 questions limit (BP §13.2)
    const tooMany = Array.from({ length: MAX_CLIENT_QUESTIONS + 1 }, (_, i) => ({
      id: `q${String(i)}`,
      text: `Question ${String(i)}`,
    }));
    expect(() =>
      encodeClientLink({ baseUrl: 'https://briefora.app', projectId: 'p1', questions: tooMany }),
    ).toThrow();

    // Multi-part reply code splitting & reassembly (even out of order)
    const encoded = encodeReplyCode(
      {
        v: 1,
        projectId: 'p1',
        answeredAt: 1_700_000_000_000,
        answers: [
          {
            questionId: 'q1',
            question: 'What calendar date is the launch target?',
            answer: 'November 10, 2026 before the festival rush starts in all stores.',
            slot: 'deadline',
          },
          {
            questionId: 'q2',
            question: 'Is the 15k budget in INR?',
            answer: 'Yes, 15,000 INR excluding hosting and domain registration fees.',
            slot: 'currency',
          },
        ],
      },
      { maxPartLength: 80 },
    );
    expect(encoded.totalParts).toBeGreaterThan(1);
    for (const part of encoded.parts) {
      expect(part.length).toBeLessThanOrEqual(80);
    }

    const reordered = [...encoded.parts].reverse();
    const decodedReply = decodeReplyCode(reordered);
    expect(decodedReply.ok).toBe(true);
    if (decodedReply.ok) {
      expect(decodedReply.data.answers[0]?.answer).toContain('November 10, 2026');
    }

    // Reject missing part or bad code cleanly
    const incomplete = decodeReplyCode(encoded.parts.slice(0, encoded.parts.length - 1));
    expect(incomplete.ok).toBe(false);
    const corrupted = decodeReplyCode('BR1:not-valid-lz-data!!!');
    expect(corrupted.ok).toBe(false);
  });

  it('applies client reply code to create Snapshot v(n+1) and per-answer audit events', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Bakery Site',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1000,
    });

    const link = await createClientLink(store, {
      projectId: project.id,
      baseUrl: 'https://briefora.app/client',
      questions: [{ id: 'q1', text: 'Launch date?', slot: 'deadline' }],
    });
    expect(link.questionCount).toBe(1);

    const reply = buildClientReplyCode({
      v: 1,
      projectId: project.id,
      answeredAt: Date.now(),
      answers: [
        {
          questionId: 'q1',
          question: 'Launch date?',
          answer: '12 November 2026',
          slot: 'deadline',
        },
      ],
    });

    const applied = await applyClientReply(store, project.id, reply.fullCode);
    expect(applied.appliedAnswersCount).toBe(1);
    expect(applied.snapshot.version).toBe(1);
    expect(applied.snapshot.source).toBe('client_reply');

    const events = await store.listAuditEvents(project.id);
    expect(events.some((e) => e.type === 'client_reply_applied')).toBe(true);
  });

  it('exports an encrypted share bundle and imports it cleanly on a second device store (F26)', async () => {
    const storeDeviceA = createTestStore();
    const storeDeviceB = createTestStore();
    stores.push(storeDeviceA, storeDeviceB);

    const proj = await createProject(storeDeviceA, {
      name: 'Clinic App',
      clientLabel: 'Dr. Rao',
      language: 'en',
      hourlyRate: 1500,
    });
    await storeDeviceA.saveRequest({
      id: 'req-1',
      project_id: proj.id,
      source_type: 'paste',
      masked_text: 'Appointment booking for clinic.',
      original_text: 'Appointment booking for clinic.',
    });
    await storeDeviceA.saveSnapshot({
      id: 'snap-1',
      project_id: proj.id,
      version: 1,
      source: 'initial',
      claims: [
        {
          id: 'c1',
          point: 'Appointment booking',
          label: 'Confirmed',
          quote: 'Appointment booking for clinic.',
          reason: 'Explicit',
          match_type: 'exact',
          confidence: 0.9,
        },
      ],
    });

    const exported = await exportShareBundle(storeDeviceA, proj.id);
    expect(exported.shareUrl).toContain('#share=');
    expect(exported.warning).toContain('Anyone with the share bundle and link');

    const imported = await importShareBundle(
      storeDeviceB,
      exported.encryptedBundle,
      exported.shareUrl,
    );
    expect(imported.project.name).toBe('Clinic App');
    expect(imported.counts.snapshots).toBe(1);
    const restoredSnaps = await storeDeviceB.listSnapshots(imported.project.id);
    expect(restoredSnaps[0]?.claims[0]?.quote).toBe('Appointment booking for clinic.');
  });

  it('tracks edit signals and proposes StyleProfile changes only after >= 5 same-direction edits', async () => {
    const store = createTestStore();
    stores.push(store);

    const initial = await getStyleProfile(store);
    expect(initial.reply_length).toBe('medium');

    const longDraft =
      'Hello! Thank you so much for sharing the detailed requirements for your project. Let us review every single detail carefully together.';
    const shortFinal = 'Thanks! Let us review these details.';

    for (let i = 1; i < EDIT_SIGNAL_THRESHOLD; i += 1) {
      const res = await recordDraftEditSignal(store, longDraft, shortFinal);
      expect(res.proposal).toBeNull();
      expect(res.profile.reply_length).toBe('medium'); // never changes silently
    }

    const fifth = await recordDraftEditSignal(store, longDraft, shortFinal);
    expect(fifth.proposal).not.toBeNull();
    expect(fifth.proposal?.suggestedValue).toBe('short');
    expect(fifth.profile.reply_length).toBe('medium'); // still unchanged until user accepts

    if (!fifth.proposal) {
      throw new Error('Expected proposal on 5th edit');
    }
    const accepted = await respondToStyleProposal(store, fifth.proposal, true);
    expect(accepted.reply_length).toBe('short');
    expect(accepted.edit_signals.shorter).toBe(0);
  });
});
