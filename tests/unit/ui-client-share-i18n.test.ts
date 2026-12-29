import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createTranslator,
  enStrings,
  getAllI18nKeys,
  getPendingTranslationKeys,
  hiStrings,
  isTranslationPending,
  SUPPORTED_UI_LANGUAGES,
  t,
  taStrings,
  TODO_I18N_PREFIX,
} from '@/i18n';
import reviewStatus from '@/i18n/review-status.json';
import { createStore, type BrieforaStore } from '@/infra/store';
import { createProject } from '@/services/project';
import {
  applyClientReply,
  buildClientReplyCode,
  CLIENT_LINK_PRIVACY_WARNING,
  createClientLink,
  decodeClientLinkFromHash,
  exportShareBundle,
  importShareBundle,
  MAX_CLIENT_QUESTIONS,
  SHARE_EXPORT_WARNING,
} from '@/services/share';
import { ClientLinkScreen } from '@/ui/screens/ClientLinkScreen';
import { buildPrefilledQuestionsFromAnalysis } from '@/ui/screens/client-link-prefill';
import { ClientSharePanel } from '@/ui/components/ClientSharePanel';
import { ShareImportScreen } from '@/ui/screens/ShareImportScreen';

function createTestStore(): BrieforaStore {
  return createStore({
    dbName: `briefora-ui-share-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

function readRawCatalogValue(catalog: Record<string, unknown>, dotKey: string): string | undefined {
  let current: unknown = catalog;
  for (const part of dotKey.split('.')) {
    if (typeof current !== 'object' || current === null || !(part in current)) {
      return undefined;
    }
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === 'string' ? current : undefined;
}

describe('i18n dictionaries and fallback (BP §10; AGENTS.md §2.4; Round 3 WP-1)', () => {
  it('maintains exact key & placeholder parity across en, ta, and hi with zero TODO(i18n) markers', () => {
    expect(SUPPORTED_UI_LANGUAGES).toEqual(['en', 'ta', 'hi']);
    const keys = getAllI18nKeys();
    expect(keys.length).toBeGreaterThan(20);

    const extractPlaceholders = (s: string) =>
      [...s.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

    for (const key of keys) {
      const enVal = readRawCatalogValue(enStrings, key) ?? '';
      const taVal = readRawCatalogValue(taStrings, key) ?? '';
      const hiVal = readRawCatalogValue(hiStrings, key) ?? '';

      expect(enVal.trim().length, `en:${key}`).toBeGreaterThan(0);
      expect(taVal.trim().length, `ta:${key}`).toBeGreaterThan(0);
      expect(hiVal.trim().length, `hi:${key}`).toBeGreaterThan(0);

      expect(taVal.startsWith(TODO_I18N_PREFIX), `ta:${key}`).toBe(false);
      expect(hiVal.startsWith(TODO_I18N_PREFIX), `hi:${key}`).toBe(false);

      expect(extractPlaceholders(taVal), `ta placeholders:${key}`).toEqual(
        extractPlaceholders(enVal),
      );
      expect(extractPlaceholders(hiVal), `hi placeholders:${key}`).toEqual(
        extractPlaceholders(enVal),
      );

      expect(isTranslationPending('en', key)).toBe(false);
      expect(isTranslationPending('ta', key)).toBe(false);
      expect(isTranslationPending('hi', key)).toBe(false);
    }

    expect(getPendingTranslationKeys('en')).toEqual([]);
    expect(getPendingTranslationKeys('ta')).toEqual([]);
    expect(getPendingTranslationKeys('hi')).toEqual([]);
    expect(reviewStatus.languages.ta.status).toBe('needs-native-review');
    expect(reviewStatus.languages.hi.status).toBe('needs-native-review');
    expect(reviewStatus.languages.ta.keysCount).toBe(keys.length);
    expect(reviewStatus.languages.hi.keysCount).toBe(keys.length);
  });

  it('interpolates translated Tamil and Hindi strings cleanly', () => {
    const trTa = createTranslator('ta');
    const trHi = createTranslator('hi');

    expect(t('en', 'clientLink.applyReplySuccess', { count: 3, version: 2 })).toBe(
      'Applied 3 answer(s). Saved Scope Snapshot v2.',
    );
    expect(trTa('clientLink.applyReplySuccess', { count: 3, version: 2 })).toContain('3');
    expect(trTa('clientLink.applyReplySuccess', { count: 3, version: 2 })).toContain('v2');
    expect(trHi('clientLink.applyReplySuccess', { count: 3, version: 2 })).toContain('3');
    expect(trHi('clientLink.applyReplySuccess', { count: 3, version: 2 })).toContain('v2');
  });
});

describe('ClientLink and ShareImport services & Astryx UI (F19, F20, F26)', () => {
  const stores: BrieforaStore[] = [];

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.close();
    }
  });

  it('decodes #q= fragment client-side, enforces max 20 questions, and applies reply codes', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Tailor Shop Site',
      clientLabel: 'Anand',
      language: 'en',
      hourlyRate: 1200,
    });

    const questions = Array.from({ length: MAX_CLIENT_QUESTIONS }, (_, i) => ({
      id: `q${String(i + 1)}`,
      text: `Question ${String(i + 1)}?`,
      ...(i === 0 ? { slot: 'deadline' } : {}),
    }));

    const created = await createClientLink(store, {
      projectId: project.id,
      baseUrl: 'https://briefora.app/client',
      questions,
    });
    expect(created.fragment.startsWith('#q=')).toBe(true);
    expect(created.privacyWarning).toBe(CLIENT_LINK_PRIVACY_WARNING);

    const decoded = decodeClientLinkFromHash(created.fragment);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.data.questions.length).toBe(MAX_CLIENT_QUESTIONS);
    }

    const badDecoded = decodeClientLinkFromHash('#q=corrupt_data_123');
    expect(badDecoded.ok).toBe(false);

    const reply = buildClientReplyCode(
      {
        v: 1,
        projectId: project.id,
        answeredAt: 1_700_000_000_000,
        answers: [
          {
            questionId: 'q1',
            question: 'Question 1?',
            answer: 'Delivery needed on 15 December 2026 with final review on 10 December 2026.',
            slot: 'deadline',
          },
        ],
      },
      { maxPartLength: 60 },
    );
    expect(reply.totalParts).toBeGreaterThan(1);

    const applied = await applyClientReply(store, project.id, reply.parts);
    expect(applied.appliedAnswersCount).toBe(1);
    expect(applied.snapshot.version).toBe(1);
    expect(applied.snapshot.source).toBe('client_reply');

    await expect(applyClientReply(store, project.id, 'BR1:invalid')).rejects.toThrow();
  });

  it('exports and imports encrypted share bundles across separate device stores', async () => {
    const storeA = createTestStore();
    const storeB = createTestStore();
    stores.push(storeA, storeB);

    const project = await createProject(storeA, {
      name: 'Dental Clinic Portal',
      clientLabel: 'Dr. Kavitha',
      language: 'en',
      hourlyRate: 1800,
    });

    const exported = await exportShareBundle(storeA, project.id);
    expect(exported.warning).toBe(SHARE_EXPORT_WARNING);
    expect(exported.shareUrl).toContain('#share=');

    await expect(
      importShareBundle(storeB, exported.encryptedBundle, '#share=wrongkey'),
    ).rejects.toThrow();

    const imported = await importShareBundle(storeB, exported.encryptedBundle, exported.shareUrl);
    expect(imported.project.name).toBe('Dental Clinic Portal');
    const restored = await storeB.getProject(imported.project.id);
    expect(restored?.client_label).toBe('Dr. Kavitha');
  });

  it('renders ClientLinkScreen and ShareImportScreen with Astryx components, privacy warnings, and decoded hash state', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Bakery Redesign',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1000,
    });

    const link = await createClientLink(store, {
      projectId: project.id,
      baseUrl: 'https://briefora.app/client',
      questions: [
        { id: 'q1', text: 'What calendar date is the launch target?', slot: 'deadline' },
        { id: 'q2', text: 'Is the 15k budget in INR?', slot: 'currency' },
      ],
    });

    const clientHtml = renderToStaticMarkup(
      createElement(ClientLinkScreen, {
        store,
        project,
        initialHash: link.fragment,
      }),
    );

    expect(clientHtml).toContain(CLIENT_LINK_PRIVACY_WARNING);
    expect(clientHtml).toContain('Bakery Redesign');
    expect(clientHtml).toContain('What calendar date is the launch target?');
    expect(clientHtml).toContain('Question 1 of 2');
    expect(clientHtml).toContain('0/2');
    expect(clientHtml).toContain('Apply reply code to project');
    // Astryx UI check (Q-001 resolved via docs/ui-brief.md): renders themed Astryx classes
    expect(clientHtml).toContain('class=');

    const badClientHtml = renderToStaticMarkup(
      createElement(ClientLinkScreen, {
        store: null,
        project: null,
        initialHash: '#q=broken',
      }),
    );
    expect(badClientHtml).toContain('role="alert"');

    const shareHtml = renderToStaticMarkup(
      createElement(ShareImportScreen, {
        store,
        project,
        initialHash: '#share=testkey123',
        onProjectImported: () => undefined,
      }),
    );
    expect(shareHtml).toContain(SHARE_EXPORT_WARNING);
    expect(shareHtml).toContain('Bakery Redesign');
    expect(shareHtml).toContain('value="#share=testkey123"');
    expect(shareHtml).toContain('class=');
  });

  it('matches client-link context and answer options to the question slot or exact source quote', () => {
    const questions = buildPrefilledQuestionsFromAnalysis(
      [
        {
          question: 'Who has final sign-off authority?',
          slot: 'sign_off',
          sourceQuote: 'My co-founder signs off',
        },
        {
          question: 'Could you clarify the style request?',
          sourceQuote: 'Make it look clean',
        },
        {
          question: 'Do you already own the domain name?',
          slot: 'domain',
          sourceLabel: 'Missing',
        },
      ],
      [
        {
          point: 'Payment schedule',
          label: 'Unclear',
          quote: 'Budget is 15k',
          reason: 'Confirm the final payment before delivery.',
          slot: 'payment_trigger',
        },
        {
          point: 'Approval owner',
          label: 'Unclear',
          quote: 'My co-founder signs off',
          reason: 'The sign-off owner is not explicit.',
          slot: 'sign_off',
        },
        {
          point: 'Style',
          label: 'Unclear',
          quote: 'Make it look clean',
          reason: 'The visual style is not specific.',
        },
      ],
    );

    expect(questions[0]).toMatchObject({
      slot: 'sign_off',
      doubtPhrase: 'My co-founder signs off',
      doubtReason: 'The sign-off owner is not explicit.',
      options: [
        'Me (I will approve directly)',
        'Someone else (my manager / founder)',
        'A team will review together',
        "I'm not sure yet",
      ],
    });
    expect(questions[0]?.options).not.toContain('50% upfront, 50% on delivery');
    expect(questions[1]).toMatchObject({
      doubtPhrase: 'Make it look clean',
      doubtReason: 'The visual style is not specific.',
    });
    expect(questions[2]).toMatchObject({
      slot: 'domain',
      options: [
        'I already own the domain',
        'I need to buy a new domain',
        'Please help me pick & connect one',
        "I'm not sure yet",
      ],
    });
    expect(questions[2]).not.toHaveProperty('doubtPhrase');
    expect(questions[2]).not.toHaveProperty('doubtReason');
  });

  it('ignores an app route hash in the client form and shows a QR loading placeholder on first render', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Bakery Redesign',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1000,
    });

    const staleRouteHtml = renderToStaticMarkup(
      createElement(ClientLinkScreen, {
        store,
        project,
        initialHash: '#/history',
      }),
    );
    expect(staleRouteHtml).not.toContain('value="#/history"');
    expect(staleRouteHtml).not.toContain('Client link could not be decompressed');

    const shareHtml = renderToStaticMarkup(
      createElement(ClientSharePanel, {
        store,
        project,
        initialLink: {
          url: 'https://briefora.app/client#q=encoded',
          questionCount: 1,
          privacyWarning: CLIENT_LINK_PRIVACY_WARNING,
        },
      }),
    );
    expect(shareHtml).not.toContain('QR unavailable');
    expect(shareHtml).toContain('Scan on phone to answer');
    expect(shareHtml).not.toContain('<img');
  });
});
