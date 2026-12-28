import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it } from 'vitest';
import { revisionPolicy } from '@/services/change';
import {
  createProject,
  deleteProject,
  listProjects,
  switchProject,
  updateProject,
} from '@/services/project';
import {
  copyTextToClipboard,
  createAppStore,
  exportBriefDocument,
  ExporterNotAvailableError,
  parseUploadedRequestFile,
  ParserNotAvailableError,
  type BrieforaStore,
  type ComposedBriefDocument,
} from '@/services/runtime';
import {
  EDIT_SIGNAL_THRESHOLD,
  getStyleProfile,
  recordDraftEditSignal,
  respondToStyleProposal,
  updateStyleProfile,
} from '@/services/style';
import {
  APP_SCREENS,
  createInitialAppState,
  deriveInitialScreenFromHash,
  ensureQuickStartProject,
  getPendingStyleProposals,
  getScreenAvailability,
  validateDeleteConfirmation,
} from '@/ui/state/app-state';

function createTestStore(): BrieforaStore {
  return createAppStore({
    dbName: `briefora-ui-shell-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

describe('runtime bridge, app shell state, Projects, and Settings workflows', () => {
  const stores: BrieforaStore[] = [];

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.close();
    }
  });

  it('exposes all 11 shell screens (including landing, project_home, and chat_history) and derives initial screen from URL hash', () => {
    expect(APP_SCREENS).toEqual([
      'landing',
      'project_home',
      'projects',
      'request',
      'chat_history',
      'review',
      'brief',
      'changes',
      'client_link',
      'share',
      'settings',
    ]);

    expect(deriveInitialScreenFromHash('')).toBe('landing');
    expect(deriveInitialScreenFromHash('#q=abc123')).toBe('client_link');
    expect(deriveInitialScreenFromHash('#share=keyXYZ')).toBe('share');

    const defaultState = createInitialAppState(true, '');
    expect(defaultState.screen).toBe('landing');

    const offlineState = createInitialAppState(false, '#q=test');
    expect(offlineState.isOnline).toBe(false);
    expect(offlineState.screen).toBe('client_link');
  });

  it('keeps independent chat and chat history open without a project while gating project-only screens', () => {
    expect(getScreenAvailability('landing', null).available).toBe(true);
    expect(getScreenAvailability('projects', null).available).toBe(true);
    expect(getScreenAvailability('request', null).available).toBe(true);
    expect(getScreenAvailability('chat_history', null).available).toBe(true);
    expect(getScreenAvailability('settings', null).available).toBe(true);
    expect(getScreenAvailability('client_link', null).available).toBe(true);
    expect(getScreenAvailability('share', null).available).toBe(true);

    expect(getScreenAvailability('project_home', null).available).toBe(false);
    expect(getScreenAvailability('review', null).available).toBe(false);
    expect(getScreenAvailability('brief', null).available).toBe(false);
    expect(getScreenAvailability('changes', null).available).toBe(false);
  });

  it('creates a default Quick Brief project or reuses the active/first project for startWorkspace()', async () => {
    const store = createTestStore();
    stores.push(store);

    const firstStart = await ensureQuickStartProject(store, null);
    expect(firstStart.project.name).toBe('Quick Brief');
    expect(firstStart.project.language).toBe('en');
    expect(firstStart.project.hourly_rate).toBe(0);
    expect(firstStart.projects).toHaveLength(1);

    const reuseFirst = await ensureQuickStartProject(store, null);
    expect(reuseFirst.project.id).toBe(firstStart.project.id);
    expect(reuseFirst.projects).toHaveLength(1);

    const custom = await createProject(store, {
      name: 'Bakery Site',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1500,
      currency: 'INR',
    });
    const reuseActive = await ensureQuickStartProject(store, custom);
    expect(reuseActive.project.id).toBe(custom.id);
    expect(reuseActive.projects).toHaveLength(2);
  });

  it('requires both checkbox confirmation and exact typed project name for permanent delete (BP §8.2)', () => {
    expect(validateDeleteConfirmation('Bakery Site', 'Bakery Site', false).valid).toBe(false);
    expect(validateDeleteConfirmation('Bakery Site', 'Bakery', true).valid).toBe(false);
    expect(validateDeleteConfirmation('Bakery Site', 'bakery site', true).valid).toBe(false);
    expect(validateDeleteConfirmation('Bakery Site', 'Bakery Site', true).valid).toBe(true);
  });

  it('bridges store creation, project lifecycle, revision settings (F25), and crypto-shred delete (F01, F02)', async () => {
    const store = createTestStore();
    stores.push(store);

    const created = await createProject(store, {
      name: 'Bakery Website',
      clientLabel: 'Meera',
      language: 'en',
      hourlyRate: 1200,
      currency: 'INR',
    });

    const availability = getScreenAvailability('request', created);
    expect(availability.available).toBe(true);

    const updated = await updateProject(store, created.id, {
      hourlyRate: 1500,
      language: 'tanglish',
      revisionRounds: 3,
      extraRoundFee: 750,
    });
    expect(updated.hourly_rate).toBe(1500);
    expect(updated.revision_rounds).toBe(3);
    expect(updated.extra_round_fee).toBe(750);
    expect(revisionPolicy(3, 750, 'INR', 'tanglish')).toContain('3 rounds');

    await deleteProject(store, created.id);
    expect(await switchProject(store, created.id)).toBeNull();
    expect(await listProjects(store)).toHaveLength(0);
  });

  it('parses uploaded WhatsApp .txt files and enforces lazy parser errors for PDF/DOCX (F03)', async () => {
    const waText = [
      '12/04/26, 10:30 - Meera: Need a bakery website with menu and contact page.',
      '12/04/26, 10:31 - Freelancer: Sure, sharing the brief questions.',
    ].join('\n');

    const parsed = await parseUploadedRequestFile(
      {
        name: 'chat.txt',
        text: () => Promise.resolve(waText),
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      },
      { freelancerNames: ['Freelancer'] },
    );

    expect(parsed.sourceType).toBe('whatsapp');
    expect(parsed.plainText).toContain('Need a bakery website');
    expect(parsed.plainText).not.toContain('sharing the brief questions');

    await expect(
      parseUploadedRequestFile({
        name: 'spec.pdf',
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
      }),
    ).rejects.toBeInstanceOf(ParserNotAvailableError);
  });

  it('exports brief documents and copies plain text via runtime bridge (F13, F14)', async () => {
    const brief: ComposedBriefDocument = {
      projectTitle: 'Bakery Website',
      clientLabel: 'Meera',
      scopeConfirmed: ['Homepage and menu page'],
      paymentConfirmed: ['INR 15,000 total'],
      timeline: 'To be confirmed',
      clientResponsibilities: ['Provide menu photos'],
      styleNotes: 'Clean layout',
      otherNotes: ['2 revision rounds included'],
      checklist: [{ label: 'Pages', status: 'confirmed', quote: 'Homepage and menu page' }],
      questions: [{ question: 'What is the exact launch date?', impactsPriceOrDate: true }],
      readiness: 'partly_ready',
    };

    const mdFile = await exportBriefDocument('md', brief);
    expect(mdFile.filename).toMatch(/^bakery-website-brief-v1-\d{4}-\d{2}-\d{2}\.md$/);
    expect(typeof mdFile.content === 'string' && mdFile.content).toContain(
      '# Project Brief: Bakery Website',
    );

    const txtFile = await exportBriefDocument('txt', brief);
    expect(txtFile.filename).toMatch(/^bakery-website-brief-v1-\d{4}-\d{2}-\d{2}\.txt$/);
    expect(typeof txtFile.content === 'string' && txtFile.content).toContain('CONFIRMED SCOPE:');

    await expect(exportBriefDocument('docx', brief)).rejects.toBeInstanceOf(
      ExporterNotAvailableError,
    );

    const copied: string[] = [];
    await copyTextToClipboard('Hello brief', {
      writeText: (value) => {
        copied.push(value);
        return Promise.resolve();
      },
    });
    expect(copied).toEqual(['Hello brief']);
  });

  it('surfaces pending StyleProfile proposals after >= 5 same-direction edits and applies only on approval (F22)', async () => {
    const store = createTestStore();
    stores.push(store);

    await updateStyleProfile(store, {
      tone: 'friendly',
      reply_length: 'medium',
      rounding: '100',
      language: 'ta',
      revision_text: 'Includes 2 rounds of revisions.',
    });

    const longDraft =
      'Hello! Thank you so much for sharing the full details for your bakery website project and timeline.';
    const shortFinal = 'Thanks! Reviewing these details now.';

    for (let i = 0; i < EDIT_SIGNAL_THRESHOLD; i += 1) {
      await recordDraftEditSignal(store, longDraft, shortFinal);
    }

    const loaded = await getStyleProfile(store);
    expect(loaded.reply_length).toBe('medium');
    expect(loaded.language).toBe('ta');

    const proposals = getPendingStyleProposals(loaded);
    expect(proposals).toHaveLength(1);
    const proposal = proposals[0];
    expect(proposal?.suggestedValue).toBe('short');

    if (!proposal) {
      throw new Error('Expected pending style proposal');
    }

    const rejected = await respondToStyleProposal(store, proposal, false);
    expect(rejected.reply_length).toBe('medium');
    expect(getPendingStyleProposals(rejected)).toHaveLength(0);

    for (let i = 0; i < EDIT_SIGNAL_THRESHOLD; i += 1) {
      await recordDraftEditSignal(store, longDraft, shortFinal);
    }
    const afterSecondRun = await getStyleProfile(store);
    const secondProposal = getPendingStyleProposals(afterSecondRun)[0];
    if (!secondProposal) {
      throw new Error('Expected pending style proposal after 5 more edits');
    }
    const approved = await respondToStyleProposal(store, secondProposal, true);
    expect(approved.reply_length).toBe('short');
    expect(approved.edit_signals.shorter).toBe(0);
  });
});
