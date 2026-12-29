import { describe, expect, it } from 'vitest';
import { validateClientRequestText } from '@/core';
import type { ComposedBriefDocument, DocumentExporterHooks } from '@/infra/exporters';
import { exportBriefDocument } from '@/services/runtime';

const SAMPLE_BRIEF: ComposedBriefDocument = {
  projectTitle: 'General Chats',
  clientLabel: 'Independent',
  scopeConfirmed: ['Homepage and contact page'],
  paymentConfirmed: ['Half now'],
  timeline: 'To be confirmed',
  clientResponsibilities: [],
  styleNotes: 'To be confirmed',
  otherNotes: [],
  checklist: [],
  questions: [],
  readiness: 'partly_ready',
};

describe('Phase 4 Input Guard & Export Filenames (FX-11, FX-13)', () => {
  it('FX-11: rejects non-request greetings like "hi" while allowing valid client requests', () => {
    const greeting = validateClientRequestText('hi');
    expect(greeting.isValidRequest).toBe(false);
    expect(greeting.notice).toContain("doesn't look like a client request");

    const shortNoise = validateClientRequestText('hello there');
    expect(shortNoise.isValidRequest).toBe(false);

    const sixWordSmallTalk = validateClientRequestText('ok thanks see you tomorrow bro');
    expect(sixWordSmallTalk.isValidRequest).toBe(false);
    expect(sixWordSmallTalk.notice).toContain("doesn't look like a client request");

    const conversationalGreeting = validateClientRequestText('Hey, how are you doing today?');
    expect(conversationalGreeting.isValidRequest).toBe(false);

    const shortValid = validateClientRequestText('Need website budget 15k');
    expect(shortValid.isValidRequest).toBe(true);

    expect(validateClientRequestText('Need help with my project').isValidRequest).toBe(true);
    expect(validateClientRequestText('Can you build something?').isValidRequest).toBe(true);
    expect(
      validateClientRequestText('Hey, how are you doing today? I need a website.').isValidRequest,
    ).toBe(true);

    const bakery = validateClientRequestText(
      'Need a modern website quickly for my bakery. Homepage and contact page at least.',
    );
    expect(bakery.isValidRequest).toBe(true);
  });

  it('FX-13: generates unique non-colliding filenames for Brief vs Proposal and strips "General Chats"', async () => {
    const mockHooks: DocumentExporterHooks = {
      loadPdfBriefExporter: () =>
        Promise.resolve(() => Promise.resolve(new Uint8Array([37, 80, 68, 70]))),
    };

    const briefFile = await exportBriefDocument('pdf', SAMPLE_BRIEF, mockHooks, {
      proposalMode: false,
      snapshotVersion: 2,
      generatedAtIso: '2026-12-28T10:00:00Z',
    });
    const proposalFile = await exportBriefDocument('pdf', SAMPLE_BRIEF, mockHooks, {
      proposalMode: true,
      snapshotVersion: 2,
      generatedAtIso: '2026-12-28T10:00:00Z',
    });

    expect(briefFile.filename).not.toBe(proposalFile.filename);
    expect(briefFile.filename).toContain('brief-v2');
    expect(proposalFile.filename).toContain('proposal-v2');
    expect(briefFile.filename).not.toContain('general-chats');
    expect(proposalFile.filename).not.toContain('general-chats');
  });
});
