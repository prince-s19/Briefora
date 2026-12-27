import LZString from 'lz-string';
import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLIENT_LINK_PRIVACY_WARNING,
  COMPACT_DOUBT_PHRASE_MAX_CHARS,
  COMPACT_DOUBT_REASON_MAX_CHARS,
  COMPACT_SCOPE_MAX_ITEMS,
  COMPACT_SUMMARY_MAX_CHARS,
  decodeClientLink,
  decodeReplyCode,
  deriveQuestionOptions,
  encodeClientLink,
  encodeReplyCode,
  generateCompactFormId,
  getFormSubmissionRecord,
  hasFormBeenSubmitted,
  markFormSubmitted,
  MAX_CLIENT_QUESTIONS,
} from '@/infra/client-link';
import {
  buildEmailShareUrl,
  buildWhatsAppShareUrl,
  tryCopyPosterImageToClipboard,
} from '@/infra/qr-poster';
import { createStore, type BrieforaStore } from '@/infra/store';
import { createProject } from '@/services/project';
import {
  createClientLink,
  formatClientReplyForAiAnalysis,
  reopenClientLink,
} from '@/services/share';

function createTestStore(): BrieforaStore {
  return createStore({
    dbName: `briefora-cl-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('client-link backwards compatibility, rich metadata, reopen, and guards', () => {
  const stores: BrieforaStore[] = [];

  afterEach(() => {
    vi.unstubAllGlobals();
    while (stores.length > 0) {
      stores.pop()?.close();
    }
  });

  it('keeps legacy v1 #q= JSON payloads 100% readable after upgrading encoder to compact v2', () => {
    const legacyV1Json = {
      v: 1,
      projectId: 'proj-v1-legacy',
      projectTitle: 'Legacy Bakery',
      formId: '550e8400-e29b-41d4-a716-446655440000',
      revision: 2,
      clientName: 'Meera',
      questions: [
        {
          id: 'q1',
          text: 'What is your launch date?',
          slot: 'deadline',
          doubtPhrase: 'soon',
          doubtReason: 'No calendar date given.',
        },
        { id: 'q2', text: 'Who provides the copy?' },
      ],
    };
    const legacyCompressed = LZString.compressToEncodedURIComponent(JSON.stringify(legacyV1Json));
    const legacyDecoded = decodeClientLink(`https://briefora.app/#q=${legacyCompressed}`);
    expect(legacyDecoded.ok).toBe(true);
    if (legacyDecoded.ok) {
      expect(legacyDecoded.data.v).toBe(1);
      expect(legacyDecoded.data.projectId).toBe('proj-v1-legacy');
      expect(legacyDecoded.data.projectTitle).toBe('Legacy Bakery');
      expect(legacyDecoded.data.formId).toBe('550e8400-e29b-41d4-a716-446655440000');
      expect(legacyDecoded.data.revision).toBe(2);
      expect(legacyDecoded.data.questions[0]?.doubtPhrase).toBe('soon');
    }

    const encoded = encodeClientLink({
      baseUrl: 'https://briefora.app/client',
      projectId: 'proj-legacy',
      projectTitle: 'Legacy Site',
      questions: [
        { id: 'q1', text: 'What is your launch date?', slot: 'deadline' },
        { id: 'q2', text: 'Who provides the copy?' },
      ],
    });

    expect(encoded.url).toContain('#q=');
    expect(encoded.privacyWarning).toBe(CLIENT_LINK_PRIVACY_WARNING);

    const decoded = decodeClientLink(encoded.url);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.data.v).toBe(1);
      expect(decoded.data.projectId).toBe('proj-legacy');
      expect(decoded.data.projectTitle).toBe('Legacy Site');
      expect(decoded.data.formId).toBeUndefined();
      expect(decoded.data.revision).toBeUndefined();
      expect(decoded.data.questions).toHaveLength(2);
      expect(decoded.data.questions[0]?.doubtPhrase).toBeUndefined();
    }

    const tooMany = Array.from({ length: MAX_CLIENT_QUESTIONS + 1 }, (_, i) => ({
      id: `q${String(i)}`,
      text: `Question ${String(i)}`,
    }));
    expect(() =>
      encodeClientLink({
        baseUrl: 'https://briefora.app/client',
        projectId: 'proj-legacy',
        questions: tooMany,
      }),
    ).toThrow();
  });

  it('produces compact v2 URLs significantly shorter than v1 and strips default options while preserving custom ones', () => {
    const baseUrl = 'https://briefora.app/';
    const tenQuestionParams = {
      baseUrl,
      projectId: 'proj-sunrise-bakery',
      projectTitle: 'Sunrise Bakery',
      formId: '550e8400-e29b-41d4-a716-446655440000',
      revision: 1,
      clientName: 'Meera Nair',
      freelancerName: 'Arjun',
      companyName: 'Sunrise Bakery',
      projectSummary:
        'A responsive bakery website with homepage, menu showcase, contact page, and festival launch before Diwali within the agreed starter budget.',
      confirmedScope: [
        'Homepage with hero section and bakery story',
        'Contact page with enquiry form',
        'Mobile-responsive layout across phones',
        'Basic SEO meta tags for local bakery search',
        'One final walkthrough before launch',
        'Handover guide for text updates',
        'Extra scope item truncated beyond six items',
      ],
      timeline: 'Launch before Diwali (exact date needed)',
      paymentNotes: 'Budget mentioned as 15k — milestone split and currency confirmation needed',
      createdAtIso: '2026-12-26T10:30:00.000Z',
      questions: [
        {
          id: 'q1',
          text: 'What exact calendar date is the launch target?',
          slot: 'deadline',
          doubtPhrase: 'launch before Diwali quickly for my bakery with homepage and contact page',
          doubtReason:
            'No exact calendar date was stated in the message so scheduling cannot be confirmed.',
          options: deriveQuestionOptions('What exact calendar date is the launch target?'),
        },
        {
          id: 'q2',
          text: 'What kind of website do you need?',
          slot: 'features',
          doubtPhrase: 'i want website quickly for my bakery',
          doubtReason: 'Too vague to estimate effort, integrations, or page complexity.',
          options: deriveQuestionOptions('What kind of website do you need?'),
        },
        {
          id: 'q3',
          text: 'Is the 15k budget in INR?',
          slot: 'currency',
          doubtPhrase: 'budget 15k',
          doubtReason: 'Currency and tax inclusion were not specified.',
          options: deriveQuestionOptions('Is the 15k budget in INR?'),
        },
        {
          id: 'q4',
          text: 'How many pages do you need?',
          slot: 'pages',
          doubtPhrase: 'homepage and contact page',
          doubtReason: 'Menu, gallery, or checkout pages are not confirmed.',
          options: deriveQuestionOptions('How many pages do you need?'),
        },
        {
          id: 'q5',
          text: 'Who will provide the text and photos?',
          slot: 'content_owner',
          doubtPhrase: 'my bakery',
          doubtReason: 'Content ownership is missing from the initial brief.',
          options: deriveQuestionOptions('Who will provide the text and photos?'),
        },
        {
          id: 'q6',
          text: 'How many revision rounds are included?',
          slot: 'revisions',
          doubtPhrase: 'quickly for my bakery',
          doubtReason: 'Revision count was not mentioned.',
          options: deriveQuestionOptions('How many revision rounds are included?'),
        },
        {
          id: 'q7',
          text: 'Who gives final sign-off before launch?',
          slot: 'sign_off',
          doubtPhrase: 'launch before Diwali',
          doubtReason: 'Approval owner is missing.',
          options: deriveQuestionOptions('Who gives final sign-off before launch?'),
        },
        {
          id: 'q8',
          text: 'Do you already have hosting?',
          slot: 'hosting',
          doubtPhrase: 'i want website',
          doubtReason: 'Hosting plan is unspecified.',
          options: deriveQuestionOptions('Do you already have hosting?'),
        },
        {
          id: 'q9',
          text: 'Do you already own a domain name?',
          slot: 'domain',
          doubtPhrase: 'i want website',
          doubtReason: 'Domain ownership is unspecified.',
          options: deriveQuestionOptions('Do you already own a domain name?'),
        },
        {
          id: 'q10',
          text: 'What payment schedule works best?',
          slot: 'payment_trigger',
          doubtPhrase: 'budget 15k',
          doubtReason: 'Advance and milestone triggers are not confirmed.',
          options: ['50/50 split', '100% upfront', 'Custom milestones'],
        },
      ],
    };

    const legacyV1Ten = `${baseUrl}#q=${LZString.compressToEncodedURIComponent(
      JSON.stringify({ v: 1, ...tenQuestionParams }),
    )}`;
    const compactFormId = generateCompactFormId();
    expect(compactFormId).toMatch(/^[0-9a-z]{8}$/);

    const compactV2Ten = encodeClientLink({ ...tenQuestionParams, formId: compactFormId });

    // Confirm massive URL reduction for 10-question Sunrise Bakery payload
    expect(compactV2Ten.url.length).toBeLessThan(legacyV1Ten.length * 0.65);

    const decodedTen = decodeClientLink(compactV2Ten.url);
    expect(decodedTen.ok).toBe(true);
    if (!decodedTen.ok) return;

    expect(decodedTen.data.formId).toBe(compactFormId);
    expect(decodedTen.data.revision).toBe(1);
    expect(decodedTen.data.projectSummary?.length).toBeLessThanOrEqual(COMPACT_SUMMARY_MAX_CHARS);
    expect(decodedTen.data.confirmedScope?.length).toBeLessThanOrEqual(COMPACT_SCOPE_MAX_ITEMS);
    expect(decodedTen.data.questions[0]?.doubtPhrase?.length).toBeLessThanOrEqual(
      COMPACT_DOUBT_PHRASE_MAX_CHARS,
    );
    expect(decodedTen.data.questions[0]?.doubtReason?.length).toBeLessThanOrEqual(
      COMPACT_DOUBT_REASON_MAX_CHARS,
    );
    // Default options were stripped from the URL; custom options on q10 were preserved!
    expect(decodedTen.data.questions[0]?.options).toBeUndefined();
    expect(decodedTen.data.questions[9]?.options).toEqual([
      '50/50 split',
      '100% upfront',
      'Custom milestones',
    ]);

    // Also verify raw wire JSON uses compact v2 keys and omits default options
    const decompressedTen = LZString.decompressFromEncodedURIComponent(
      compactV2Ten.fragment.slice(3),
    );
    expect(decompressedTen).not.toBeNull();
    const rawJson = JSON.parse(decompressedTen) as { v: number; q: unknown[][] };
    expect(rawJson.v).toBe(2);
    expect(rawJson.q[0]?.[5]).toBeUndefined();

    // 3-question realistic sample comparison
    const threeQuestionParams = {
      ...tenQuestionParams,
      questions: tenQuestionParams.questions.slice(0, 3),
    };
    const legacyV1Three = `${baseUrl}#q=${LZString.compressToEncodedURIComponent(
      JSON.stringify({ v: 1, ...threeQuestionParams }),
    )}`;
    const compactV2Three = encodeClientLink({ ...threeQuestionParams, formId: compactFormId });
    expect(compactV2Three.url.length).toBeLessThan(legacyV1Three.length * 0.65);

    console.info(
      `[client-link v1->v2] 10q: ${String(legacyV1Ten.length)} -> ${String(compactV2Ten.url.length)} chars | 3q: ${String(legacyV1Three.length)} -> ${String(compactV2Three.url.length)} chars`,
    );
  });

  it('round-trips rich metadata, doubt phrases, doubt reasons, and quick-reply options', () => {
    const encoded = encodeClientLink({
      baseUrl: 'https://briefora.app/client',
      projectId: 'proj-rich',
      projectTitle: 'Bakery Redesign',
      formId: 'form-101',
      revision: 1,
      clientName: 'Meera',
      freelancerName: 'Arjun',
      companyName: 'Sweet Crumbs Bakery',
      projectSummary: 'Redesigning the bakery site with menu showcase and online enquiries.',
      confirmedScope: ['Home page and menu page', 'WhatsApp enquiry button'],
      timeline: '4 weeks from kickoff',
      paymentNotes: '50% upfront, 50% on launch',
      createdAtIso: '2026-12-26T10:30:00.000Z',
      questions: [
        {
          id: 'q1',
          text: 'What kind of website do you need?',
          slot: 'features',
          doubtPhrase: 'i want website',
          doubtReason: 'Too broad to estimate pages, checkout, or booking effort.',
          options: ['Business website', 'Online store', 'Landing page'],
        },
        {
          id: 'q2',
          text: 'What is your target launch date?',
          slot: 'deadline',
          doubtPhrase: 'soon please',
          doubtReason: 'No calendar date was stated.',
        },
      ],
    });

    const decoded = decodeClientLink(encoded.fragment);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.data.formId).toBe('form-101');
    expect(decoded.data.revision).toBe(1);
    expect(decoded.data.clientName).toBe('Meera');
    expect(decoded.data.freelancerName).toBe('Arjun');
    expect(decoded.data.companyName).toBe('Sweet Crumbs Bakery');
    expect(decoded.data.projectSummary).toContain('menu showcase');
    expect(decoded.data.confirmedScope).toEqual([
      'Home page and menu page',
      'WhatsApp enquiry button',
    ]);
    expect(decoded.data.timeline).toBe('4 weeks from kickoff');
    expect(decoded.data.paymentNotes).toBe('50% upfront, 50% on launch');
    expect(decoded.data.createdAtIso).toBe('2026-12-26T10:30:00.000Z');
    expect(decoded.data.questions[0]?.doubtPhrase).toBe('i want website');
    expect(decoded.data.questions[0]?.doubtReason).toContain('Too broad');
    expect(decoded.data.questions[0]?.options).toEqual([
      'Business website',
      'Online store',
      'Landing page',
    ]);
    expect(decoded.data.questions[1]?.options).toBeUndefined();
  });

  it('threads rich metadata in createClientLink and bumps revision in reopenClientLink while preserving formId', async () => {
    const store = createTestStore();
    stores.push(store);

    const project = await createProject(store, {
      name: 'Studio Portfolio',
      clientLabel: 'Karthik',
      language: 'en',
      hourlyRate: 1500,
    });

    const created = await createClientLink(store, {
      projectId: project.id,
      baseUrl: 'https://briefora.app/client',
      freelancerName: 'Priya',
      companyName: 'Karthik Studio',
      projectSummary: 'Portfolio site with gallery and contact form.',
      confirmedScope: ['Home & Gallery pages'],
      timeline: '3 weeks',
      paymentNotes: '50% advance',
      questions: [
        {
          id: 'q1',
          text: 'Will you provide the photos and bio text?',
          slot: 'content_owner',
          doubtPhrase: 'make it look clean',
          doubtReason: 'Content ownership is not confirmed.',
        },
      ],
    });

    expect(created.revision).toBe(1);
    expect(created.formId).toMatch(/^[0-9a-z]{8}$/);
    expect(created.payload.clientName).toBe('Karthik');
    expect(created.payload.freelancerName).toBe('Priya');

    const reopenedFromUrl = reopenClientLink(created.url);
    expect(reopenedFromUrl.formId).toBe(created.formId);
    expect(reopenedFromUrl.revision).toBe(2);
    expect(reopenedFromUrl.url).toContain('https://briefora.app/client#q=');
    expect(reopenedFromUrl.payload.companyName).toBe('Karthik Studio');
    expect(reopenedFromUrl.payload.confirmedScope).toEqual(['Home & Gallery pages']);
    expect(reopenedFromUrl.payload.questions[0]?.doubtPhrase).toBe('make it look clean');

    const reopenedFromPayload = reopenClientLink(
      reopenedFromUrl.payload,
      'https://custom.briefora.app/form',
    );
    expect(reopenedFromPayload.formId).toBe(created.formId);
    expect(reopenedFromPayload.revision).toBe(3);
    expect(reopenedFromPayload.url).toContain('https://custom.briefora.app/form#q=');

    expect(() => reopenClientLink('#q=broken-invalid-payload')).toThrow();
  });

  it('guards one-time submissions per (formId, revision) and safely handles missing storage', () => {
    // Node environment without localStorage should not throw
    vi.stubGlobal('localStorage', undefined);
    expect(hasFormBeenSubmitted('form-ssr', 1)).toBe(false);
    expect(getFormSubmissionRecord('form-ssr', 1)).toBeNull();
    const ssrRecord = markFormSubmitted('form-ssr', 1, '2026-12-26T12:00:00.000Z');
    expect(ssrRecord.formId).toBe('form-ssr');
    expect(hasFormBeenSubmitted('form-ssr', 1)).toBe(false);

    // Browser-like storage isolates revisions cleanly
    const mockStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', mockStorage);

    expect(hasFormBeenSubmitted('form-abc', 1)).toBe(false);
    markFormSubmitted('form-abc', 1, '2026-12-26T12:00:00.000Z', 'BR1:samplecode');

    expect(hasFormBeenSubmitted('form-abc', 1)).toBe(true);
    expect(hasFormBeenSubmitted('form-abc', 2)).toBe(false); // unlocked after reopen!

    const rec = getFormSubmissionRecord('form-abc', 1);
    expect(rec?.submittedAtIso).toBe('2026-12-26T12:00:00.000Z');
    expect(rec?.replyCode).toBe('BR1:samplecode');
  });

  it('derives sensible quick-reply options for common clarification question types', () => {
    expect(
      deriveQuestionOptions('What kind of website do you need?').length,
    ).toBeGreaterThanOrEqual(3);
    expect(deriveQuestionOptions('What is your target launch deadline?')).toContain(
      'Within 1 month',
    );
    expect(
      deriveQuestionOptions('What is your budget range in INR?').some((o) => o.includes('₹')),
    ).toBe(true);
    expect(deriveQuestionOptions('How many pages do you expect?')).toContain('3–5 pages');
    expect(
      deriveQuestionOptions('Who will provide the text and images?').length,
    ).toBeGreaterThanOrEqual(3);
    expect(deriveQuestionOptions('Is hosting already purchased?')).toContain(
      'I already have hosting',
    );
    expect(deriveQuestionOptions('Should we keep the existing footer?')).toEqual([
      'Yes',
      'No',
      'Partially / need to discuss',
    ]);
    expect(
      deriveQuestionOptions('Anything else we should keep in mind?').length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('formats client answers cleanly for follow-up AI analysis and preserves reply code round-trip', () => {
    const reply = encodeReplyCode({
      v: 1,
      projectId: 'proj-1',
      answeredAt: 1_700_000_000_000,
      formId: 'form-1',
      revision: 2,
      clientName: 'Meera',
      answers: [
        {
          questionId: 'q1',
          question: 'What kind of website do you need?',
          answer: 'Business website with menu page',
          slot: 'features',
        },
        {
          questionId: 'q2',
          question: 'Target launch date?',
          answer: '15 January 2027',
          slot: 'deadline',
        },
      ],
    });
    const decoded = decodeReplyCode(reply.fullCode);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;

    expect(decoded.data.formId).toBe('form-1');
    expect(decoded.data.revision).toBe(2);

    const formatted = formatClientReplyForAiAnalysis('Bakery Site', 'Meera', decoded.data.answers);
    expect(formatted).toContain('Bakery Site');
    expect(formatted).toContain('Meera');
    expect(formatted).toContain('1. Q [features]: What kind of website do you need?');
    expect(formatted).toContain('A: Business website with menu page');
    expect(formatted).toContain('2. Q [deadline]: Target launch date?');
    expect(formatted).toContain('A: 15 January 2027');

    const waUrl = buildWhatsAppShareUrl(
      'https://briefora.app/client#q=abc',
      'Bakery Site',
      'Meera',
      'Arjun',
    );
    expect(waUrl.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(waUrl)).toContain('Bakery Site');
    expect(decodeURIComponent(waUrl)).toContain('Arjun');

    const mailUrl = buildEmailShareUrl(
      'https://briefora.app/client#q=abc',
      'Bakery Site',
      'Meera',
      'Arjun',
    );
    expect(mailUrl.startsWith('mailto:?subject=')).toBe(true);
    expect(decodeURIComponent(mailUrl)).toContain('https://briefora.app/client#q=abc');
    expect(decodeURIComponent(mailUrl)).toContain('Quick questions: Bakery Site');
    expect(decodeURIComponent(waUrl)).toContain('please answer a few quick questions');
  });

  it('safely returns false from tryCopyPosterImageToClipboard when ClipboardItem is unavailable', async () => {
    const dummyBlob = new Blob(['png'], { type: 'image/png' });
    const copied = await tryCopyPosterImageToClipboard(dummyBlob);
    expect(copied).toBe(false);
  });
});
