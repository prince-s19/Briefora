import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_EXPORT_DOCUMENT_OPTIONS,
  MAX_SIGNATURE_IMAGE_BYTES,
  OUT_OF_SCOPE_DISPOSITION,
  SIGNATURE_PNG_DATA_URL_PREFIX,
  buildOfflineAuditQrPayload,
  buildWhatsAppBriefTemplate,
  computeScopeHealthCounts,
  deriveProposalSummary,
  detectIndicScripts,
  extractUnresolvedRisks,
  formatReportDateTime,
  getBilingualSectionLabels,
  resolveEffectiveBilingualLang,
  humanizeApprovalStatus,
  humanizeEventType,
  humanizeReadiness,
  isValidSignatureDataUrl,
  runExportPreFlightPiiCheck,
  shortHashFingerprint,
  type ExportChecklistInputItem,
  type ExportDocumentOptions,
} from '@/core/export-enhancements';
import {
  CO_BRANDING_STORAGE_KEY,
  MAX_STUDIO_LOGO_BYTES,
  PNG_DATA_URL_PREFIX,
  clearCoBrandingConfig,
  readCoBrandingConfig,
  validateStudioLogoFile,
  writeCoBrandingConfig,
} from '@/services/co-branding';
import { hiStrings, taStrings } from '@/i18n';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('export-enhancements pure core helpers (#1–#11)', () => {
  it('provides safe default export options', () => {
    expect(DEFAULT_EXPORT_DOCUMENT_OPTIONS).toEqual({
      audienceMode: 'client_safe',
      includeProvenance: false,
      includeSignOff: false,
      includeRisksBox: true,
      includeQr: false,
      proposalMode: false,
      bilingualLang: 'none',
    });
  });

  describe('computeScopeHealthCounts (#4)', () => {
    it('counts mixed-case checklist statuses accurately and preserves readiness', () => {
      const checklist: ExportChecklistInputItem[] = [
        { label: 'Pages', status: 'Confirmed' },
        { label: 'Features', status: 'confirmed' },
        { label: 'Deadline', status: 'Unclear', quote: 'soon' },
        { label: 'Hosting', status: 'missing' },
        { label: 'Domain', status: 'Missing' },
      ];

      expect(computeScopeHealthCounts(checklist, 'partly_ready')).toEqual({
        confirmed: 2,
        unclear: 1,
        missing: 2,
        readiness: 'partly_ready',
      });
    });

    it('handles an empty checklist', () => {
      expect(computeScopeHealthCounts([], 'not_ready')).toEqual({
        confirmed: 0,
        unclear: 0,
        missing: 0,
        readiness: 'not_ready',
      });
    });
  });

  describe('extractUnresolvedRisks (#5)', () => {
    it('extracts only unclear and missing items with explicit out-of-scope disposition', () => {
      const checklist: ExportChecklistInputItem[] = [
        { label: 'Pages: 5 static pages', status: 'confirmed', quote: '5 pages' },
        {
          label: 'Deadline: around Diwali',
          status: 'Unclear',
          quote: 'around Diwali',
          slot: 'deadline',
          reason: 'Relative festival date',
        },
        { label: 'Hosting', status: 'Missing', slot: 'hosting' },
      ];

      expect(extractUnresolvedRisks(checklist)).toEqual([
        {
          label: 'Deadline: around Diwali',
          status: 'unclear',
          quote: 'around Diwali',
          slot: 'deadline',
          reason: 'Relative festival date',
          disposition: OUT_OF_SCOPE_DISPOSITION,
        },
        {
          label: 'Hosting',
          status: 'missing',
          slot: 'hosting',
          disposition: OUT_OF_SCOPE_DISPOSITION,
        },
      ]);
    });
  });

  describe('buildWhatsAppBriefTemplate (#8)', () => {
    const sampleBrief = {
      projectTitle: 'Bakery Website',
      clientLabel: 'Local Client',
      scopeConfirmed: ['5 pages (Home, Menu, Gallery, About, Contact)', 'Mobile responsive layout'],
      paymentConfirmed: ['50% advance, 50% on launch (INR)'],
      timeline: '30 June 2026',
      questions: [
        { question: 'Who provides the product photos?', impactsPriceOrDate: false },
        { question: 'Do you already own the domain?', impactsPriceOrDate: true },
      ],
    };

    it('formats EN WhatsApp message with bold Confirmed / Need from you / Next step sections and client link', () => {
      const msg = buildWhatsAppBriefTemplate(sampleBrief, 'en', 'https://example.com/#q=abc');
      expect(msg).toContain('*Bakery Website*');
      expect(msg).toContain('*Confirmed*');
      expect(msg).toContain('*Need from you*');
      expect(msg).toContain('*Next step*');
      expect(msg).toContain('https://example.com/#q=abc');
      expect(msg).toContain('5 pages (Home, Menu, Gallery, About, Contact)');
    });

    it('formats TA and HI messages without translating client text', () => {
      const taMsg = buildWhatsAppBriefTemplate(sampleBrief, 'ta');
      expect(taMsg).toContain('வணக்கம்');
      expect(taMsg).toContain('உறுதிசெய்யப்பட்டது');
      expect(taMsg).toContain('5 pages (Home, Menu, Gallery, About, Contact)');

      const hiMsg = buildWhatsAppBriefTemplate(sampleBrief, 'hi');
      expect(hiMsg).toContain('नमस्ते');
      expect(hiMsg).toContain('पुष्ट');
      expect(hiMsg).toContain('5 pages (Home, Menu, Gallery, About, Contact)');
    });

    it('truncates cleanly at or below maxChars', () => {
      const longBrief = {
        ...sampleBrief,
        scopeConfirmed: Array.from({ length: 80 }, (_, idx) => `Deliverable item ${String(idx)}`),
      };
      const truncated = buildWhatsAppBriefTemplate(longBrief, 'en', undefined, 250);
      expect(truncated.length).toBeLessThanOrEqual(250);
      expect(truncated).toContain('shortened for WhatsApp');
    });

    it('handles empty brief and zero maxChars safely', () => {
      const empty = buildWhatsAppBriefTemplate(
        { projectTitle: '', scopeConfirmed: [], questions: [] },
        'en',
      );
      expect(empty).toContain('To be confirmed');
      expect(empty).toContain('No open questions right now.');
      expect(buildWhatsAppBriefTemplate(sampleBrief, 'en', undefined, 0)).toBe('');
    });
  });

  describe('runExportPreFlightPiiCheck (#11)', () => {
    it('detects phone, email, PAN, and bank account numbers and returns masked texts', () => {
      const inputs = [
        'Call me at +91 98765 43210 or email owner@bakery.in',
        'PAN ABCDE1234F and account number 123456789012',
        'Clean scope note: 5 static pages.',
      ];

      const result = runExportPreFlightPiiCheck(inputs);
      expect(result.hasPii).toBe(true);
      expect(result.totalMatches).toBeGreaterThanOrEqual(4);
      expect(result.counts.phone).toBeGreaterThanOrEqual(1);
      expect(result.counts.email).toBeGreaterThanOrEqual(1);
      expect(result.counts.id).toBeGreaterThanOrEqual(1);
      expect(result.counts.bank_account).toBeGreaterThanOrEqual(1);

      expect(result.maskedTexts[0]).not.toContain('98765');
      expect(result.maskedTexts[0]).not.toContain('owner@bakery.in');
      expect(result.maskedTexts[1]).not.toContain('ABCDE1234F');
      expect(result.maskedTexts[1]).not.toContain('123456789012');
      expect(result.maskedTexts[2]).toBe('Clean scope note: 5 static pages.');
    });

    it('reports hasPii false when no sensitive data is present', () => {
      const result = runExportPreFlightPiiCheck(['Home page, menu page, contact form.']);
      expect(result).toEqual({
        hasPii: false,
        totalMatches: 0,
        counts: { email: 0, phone: 0, bank_account: 0, id: 0 },
        maskedTexts: ['Home page, menu page, contact form.'],
      });
    });

    it('keeps sum(counts) strictly equal to totalMatches even with repeated PII occurrences', () => {
      const repeatedInputs = [
        'Primary kavya.owner@example.com and backup kavya.owner@example.com; call +91 98765 01042 or +91 98765 01042',
        'GST 29ABCDE1234F1Z5 repeated 29ABCDE1234F1Z5; bank 123456789012 and 123456789012',
        'Email again: kavya.owner@example.com and phone +91 98765 01042',
      ];
      const result = runExportPreFlightPiiCheck(repeatedInputs);
      const countsSum = Object.values(result.counts).reduce((acc, n) => acc + n, 0);
      expect(countsSum).toBe(result.totalMatches);
      expect(result.counts.email).toBe(3);
      expect(result.counts.phone).toBe(3);
      expect(result.counts.id).toBe(2);
      expect(result.counts.bank_account).toBe(2);
      expect(result.totalMatches).toBe(10);
    });
  });

  describe('buildOfflineAuditQrPayload (#2)', () => {
    it('returns compact JSON with zero PII even when projectLabel contains contact details', () => {
      const payloadStr = buildOfflineAuditQrPayload({
        projectLabel: 'Site for owner@bakery.in +91 98765 43210 ABCDE1234F',
        chainHead: 'abc123def456',
        state: 'APPROVED',
        amount: 12000,
      });

      expect(payloadStr).not.toContain('owner@bakery.in');
      expect(payloadStr).not.toContain('98765');
      expect(payloadStr).not.toContain('ABCDE1234F');

      const parsed = JSON.parse(payloadStr) as Record<string, unknown>;
      expect(parsed).toMatchObject({
        v: 1,
        kind: 'briefora-audit',
        head: 'abc123def456',
        state: 'APPROVED',
        amount: 12000,
      });
    });

    it('omits absent optional fields and ignores non-finite amounts', () => {
      const parsed = JSON.parse(
        buildOfflineAuditQrPayload({
          projectLabel: 'Client Portal',
          chainHead: 'head-hash',
          amount: Number.NaN,
        }),
      ) as Record<string, unknown>;

      expect(parsed).toEqual({
        v: 1,
        kind: 'briefora-audit',
        project: 'Client Portal',
        head: 'head-hash',
      });
    });
  });

  describe('deriveProposalSummary (#7)', () => {
    it('never invents prices when no confirmed amount is supplied', () => {
      const summary = deriveProposalSummary({
        scopeConfirmed: ['  5 pages  ', ''],
        unresolvedItems: ['SEO package'],
        paymentConfirmed: ['50% advance'],
      });

      expect(summary).toEqual({
        fixedScope: ['5 pages'],
        optionalAddOns: ['SEO package'],
        paymentTerms: ['50% advance'],
        pricingStatus: 'to_be_confirmed',
        totalLabel: 'To be confirmed',
        validityNote: 'Subject to client confirmation of all unresolved items before work begins.',
      });
      expect(summary.confirmedAmount).toBeUndefined();
    });

    it('preserves user-confirmed amount, currency, and validity note deterministically', () => {
      const summary = deriveProposalSummary({
        scopeConfirmed: ['Landing page'],
        unresolvedItems: [],
        paymentConfirmed: ['100% milestone sign-off'],
        totalConfirmedAmount: 25000,
        currency: 'INR',
        validityNote: 'Valid until 30 June 2026.',
      });

      expect(summary).toEqual({
        fixedScope: ['Landing page'],
        optionalAddOns: [],
        paymentTerms: ['100% milestone sign-off'],
        pricingStatus: 'confirmed',
        confirmedAmount: 25000,
        currency: 'INR',
        totalLabel: 'INR 25000',
        validityNote: 'Valid until 30 June 2026.',
      });
    });

    it('rejects negative or NaN amounts instead of displaying them as confirmed', () => {
      const neg = deriveProposalSummary({
        scopeConfirmed: ['Landing page'],
        unresolvedItems: [],
        paymentConfirmed: [],
        totalConfirmedAmount: -100,
      });
      expect(neg.pricingStatus).toBe('to_be_confirmed');
      expect(neg.confirmedAmount).toBeUndefined();
    });
  });

  describe('getBilingualSectionLabels (#9)', () => {
    it('returns English-only labels when secondLang is none', () => {
      const labels = getBilingualSectionLabels('none');
      expect(labels.confirmedScope).toEqual({
        en: 'Confirmed Scope',
        combined: 'Confirmed Scope',
      });
      expect(labels.statusConfirmed.secondary).toBeUndefined();
    });

    it('pairs Tamil and Hindi labels aligned with src/i18n/{ta,hi}.json', () => {
      const ta = getBilingualSectionLabels('ta');
      expect(ta.statusConfirmed.secondary).toBe(taStrings.labels.Confirmed);
      expect(ta.statusUnclear.secondary).toBe(taStrings.labels.Unclear);
      expect(ta.statusMissing.secondary).toBe(taStrings.labels.Missing);
      expect(ta.toBeConfirmed.secondary).toBe(taStrings.labels.toBeConfirmed);
      expect(ta.confirmedScope.combined).toContain('Confirmed Scope / ');

      const hi = getBilingualSectionLabels('hi');
      expect(hi.statusConfirmed.secondary).toBe(hiStrings.labels.Confirmed);
      expect(hi.statusUnclear.secondary).toBe(hiStrings.labels.Unclear);
      expect(hi.statusMissing.secondary).toBe(hiStrings.labels.Missing);
      expect(hi.toBeConfirmed.secondary).toBe(hiStrings.labels.toBeConfirmed);
      expect(hi.confirmedScope.combined).toContain('Confirmed Scope / ');
    });

    it('detectIndicScripts detects Tamil and Devanagari accurately (BP §10 ranges)', () => {
      expect(detectIndicScripts(['Bakery Website', 'Homepage and contact page'])).toEqual({
        hasTamil: false,
        hasHindi: false,
      });
      expect(detectIndicScripts(['Bakery Website / பேக்கரி இணையதளம்'])).toEqual({
        hasTamil: true,
        hasHindi: false,
      });
      expect(detectIndicScripts(['बेकरी वेबसाइट चाहिए'])).toEqual({
        hasTamil: false,
        hasHindi: true,
      });
      expect(detectIndicScripts(['தமிழ்', 'हिन्दी'])).toEqual({
        hasTamil: true,
        hasHindi: true,
      });
    });

    it('resolveEffectiveBilingualLang gates Tamil/Hindi to matching user script only', () => {
      const englishOnly = ['Bakery Website', 'Homepage and contact page'];
      expect(resolveEffectiveBilingualLang('none', englishOnly)).toBe('none');
      expect(resolveEffectiveBilingualLang('ta', englishOnly)).toBe('none');
      expect(resolveEffectiveBilingualLang('hi', englishOnly)).toBe('none');

      const tamilTexts = ['Bakery Website', 'பேக்கரி இணையதளம் வேண்டும்'];
      expect(resolveEffectiveBilingualLang('ta', tamilTexts)).toBe('ta');
      expect(resolveEffectiveBilingualLang('hi', tamilTexts)).toBe('none');
      expect(resolveEffectiveBilingualLang('none', tamilTexts)).toBe('none');

      const hindiTexts = ['Bakery Website', 'मुझे बेकरी वेबसाइट चाहिए'];
      expect(resolveEffectiveBilingualLang('hi', hindiTexts)).toBe('hi');
      expect(resolveEffectiveBilingualLang('ta', hindiTexts)).toBe('none');
      expect(resolveEffectiveBilingualLang('none', hindiTexts)).toBe('none');
    });
  });

  describe('Redesign Phase helpers (e-signature, seal, human-readable labels)', () => {
    it('accepts optional redesign metadata fields on ExportDocumentOptions', () => {
      const opts: ExportDocumentOptions = {
        ...DEFAULT_EXPORT_DOCUMENT_OPTIONS,
        freelancerName: 'Prince S',
        clientOrCompanyName: 'Sunrise Bakery Pvt Ltd',
        signatureMode: 'drawn',
        typedSignature: 'Prince S',
        signatureImageDataUrl: TINY_PNG_DATA_URL,
        includeVerifiedSeal: true,
        generatedAtIso: '2026-12-26T14:15:00Z',
      };
      expect(opts.signatureMode).toBe('drawn');
      expect(opts.includeVerifiedSeal).toBe(true);
    });

    it('validates signature PNG data URLs strictly (prefix, base64, <= 150 KB)', () => {
      expect(isValidSignatureDataUrl(TINY_PNG_DATA_URL)).toBe(true);
      expect(isValidSignatureDataUrl(undefined)).toBe(false);
      expect(isValidSignatureDataUrl('')).toBe(false);
      expect(isValidSignatureDataUrl('data:image/jpeg;base64,/9j/4AAQ')).toBe(false);
      expect(isValidSignatureDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
      expect(isValidSignatureDataUrl(SIGNATURE_PNG_DATA_URL_PREFIX)).toBe(false);
      expect(isValidSignatureDataUrl(`${SIGNATURE_PNG_DATA_URL_PREFIX}!!!`)).toBe(false);

      const exactLimitBase64 = 'A'.repeat((MAX_SIGNATURE_IMAGE_BYTES / 3) * 4);
      expect(isValidSignatureDataUrl(`${SIGNATURE_PNG_DATA_URL_PREFIX}${exactLimitBase64}`)).toBe(
        true,
      );

      const overLimitBase64 = 'A'.repeat(Math.ceil((MAX_SIGNATURE_IMAGE_BYTES + 3) / 3) * 4);
      expect(isValidSignatureDataUrl(`${SIGNATURE_PNG_DATA_URL_PREFIX}${overLimitBase64}`)).toBe(
        false,
      );
    });

    it('formats report date/time in local timezone by default, supports explicit UTC, and guards invalid dates', () => {
      const sample = new Date('2026-12-26T14:15:00Z');
      const localHour24 = sample.getHours();
      const localPeriod = localHour24 >= 12 ? 'PM' : 'AM';
      const localHour12 = String(localHour24 % 12 === 0 ? 12 : localHour24 % 12).padStart(2, '0');
      const localMin = String(sample.getMinutes()).padStart(2, '0');
      const localDay = String(sample.getDate()).padStart(2, '0');
      const localMonths = [
        'Jan',
        'Feb',
        'Mar',
        'Apr',
        'May',
        'Jun',
        'Jul',
        'Aug',
        'Sep',
        'Oct',
        'Nov',
        'Dec',
      ];
      const expectedLocal = `${localDay} ${localMonths[sample.getMonth()] ?? 'Jan'} ${String(sample.getFullYear())}, ${localHour12}:${localMin} ${localPeriod}`;

      expect(formatReportDateTime('2026-12-26T14:15:00Z')).toBe(expectedLocal);
      expect(formatReportDateTime('2026-12-26T14:15:00Z', 'utc')).toBe('26 Dec 2026, 02:15 PM');
      expect(formatReportDateTime('2026-01-05T00:07:00Z', 'utc')).toBe('05 Jan 2026, 12:07 AM');
      expect(formatReportDateTime(new Date('2026-07-04T12:00:00Z'), 'utc')).toBe(
        '04 Jul 2026, 12:00 PM',
      );
      expect(formatReportDateTime(Date.UTC(2026, 11, 26, 9, 5), 'utc')).toBe(
        '26 Dec 2026, 09:05 AM',
      );
      expect(formatReportDateTime('not-a-date')).toBe('Date unavailable');
      expect(formatReportDateTime(Number.NaN)).toBe('Date unavailable');
      expect(formatReportDateTime()).not.toContain('Invalid');
    });

    it('humanizes readiness states into plain English', () => {
      expect(humanizeReadiness('ready_to_quote')).toBe('Ready to Quote');
      expect(humanizeReadiness('partly_ready')).toBe('Partly Ready to Quote');
      expect(humanizeReadiness('not_ready')).toBe('Needs More Info Before Quoting');
    });

    it('humanizes all known audit event types and falls back cleanly for unknown codes', () => {
      expect(humanizeEventType('project_created')).toBe('Project Created');
      expect(humanizeEventType('snapshot_created')).toBe('Scope Snapshot Saved');
      expect(humanizeEventType('claim_dropped')).toBe('Unverified Claim Removed');
      expect(humanizeEventType('claim_downgraded')).toBe('Claim Downgraded to Unclear');
      expect(humanizeEventType('scope_checked')).toBe('Scope Check Completed');
      expect(humanizeEventType('change_order_drafted')).toBe('Change Order Drafted');
      expect(humanizeEventType('change_accepted')).toBe('Change Order Accepted');
      expect(humanizeEventType('change_rejected')).toBe('Change Order Rejected');
      expect(humanizeEventType('client_link_created')).toBe('Client Answer Link Created');
      expect(humanizeEventType('client_reply_applied')).toBe('Client Reply Applied');
      expect(humanizeEventType('unplanned_work_logged')).toBe('Unplanned Work Logged');
      expect(humanizeEventType('chat_copied_to_project')).toBe('Chat Request Added to Project');
      expect(humanizeEventType('custom_audit_event')).toBe('Custom Audit Event');
      expect(humanizeEventType('')).toBe('Activity Recorded');
    });

    it('humanizes approval statuses cleanly across casing and separators', () => {
      expect(humanizeApprovalStatus()).toBe('Draft');
      expect(humanizeApprovalStatus('')).toBe('Draft');
      expect(humanizeApprovalStatus('draft')).toBe('Draft');
      expect(humanizeApprovalStatus('pending_approval')).toBe('Pending Approval');
      expect(humanizeApprovalStatus('PENDING APPROVAL')).toBe('Pending Approval');
      expect(humanizeApprovalStatus('approved')).toBe('Approved');
      expect(humanizeApprovalStatus('sent_to_client')).toBe('Sent to Client');
      expect(humanizeApprovalStatus('accepted')).toBe('Accepted');
      expect(humanizeApprovalStatus('rejected')).toBe('Rejected');
      expect(humanizeApprovalStatus('withdrawn')).toBe('Withdrawn');
      expect(humanizeApprovalStatus('under_review')).toBe('Under Review');
    });

    it('shortens hash fingerprints to first 6 and last 6 chars safely', () => {
      expect(shortHashFingerprint('a3f8c2112233445591b4e0')).toBe('a3f8c2...91b4e0');
      expect(shortHashFingerprint('  abcdef1234567890  ')).toBe('abcdef...567890');
      expect(shortHashFingerprint('short123')).toBe('short123');
      expect(shortHashFingerprint('123456789012')).toBe('123456789012');
      expect(shortHashFingerprint('   ')).toBe('');
      expect(shortHashFingerprint(undefined)).toBe('');
    });
  });
});

describe('device-local co-branding service (#12)', () => {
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

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  afterEach(() => {
    clearCoBrandingConfig();
    vi.unstubAllGlobals();
  });

  it('reads defaults when empty or when stored JSON is corrupted', () => {
    expect(readCoBrandingConfig()).toEqual({ studioName: '', enabled: false });

    globalThis.localStorage.setItem(CO_BRANDING_STORAGE_KEY, '{not valid json');
    expect(readCoBrandingConfig()).toEqual({ studioName: '', enabled: false });
  });

  it('writes, reads, and clears valid co-branding config under briefora:co-branding', () => {
    const saved = writeCoBrandingConfig({
      studioName: '  Northstar Studio  ',
      logoDataUrl: TINY_PNG_DATA_URL,
      enabled: true,
    });

    expect(saved).toEqual({
      studioName: 'Northstar Studio',
      logoDataUrl: TINY_PNG_DATA_URL,
      enabled: true,
    });
    expect(globalThis.localStorage.getItem(CO_BRANDING_STORAGE_KEY)).toBeTruthy();
    expect(readCoBrandingConfig()).toEqual(saved);

    clearCoBrandingConfig();
    expect(globalThis.localStorage.getItem(CO_BRANDING_STORAGE_KEY)).toBeNull();
    expect(readCoBrandingConfig()).toEqual({ studioName: '', enabled: false });
  });

  it('rejects non-PNG data URLs and oversized PNG payloads over 250 KB', () => {
    expect(() =>
      writeCoBrandingConfig({
        studioName: 'Test Studio',
        logoDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
        enabled: true,
      }),
    ).toThrow(/PNG data URL/i);

    expect(() =>
      writeCoBrandingConfig({
        studioName: 'Test Studio',
        logoDataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        enabled: true,
      }),
    ).toThrow(/PNG data URL/i);

    const oversizedBase64 = 'A'.repeat(Math.ceil((MAX_STUDIO_LOGO_BYTES + 3) / 3) * 4);
    expect(() =>
      writeCoBrandingConfig({
        studioName: 'Test Studio',
        logoDataUrl: `${PNG_DATA_URL_PREFIX}${oversizedBase64}`,
        enabled: true,
      }),
    ).toThrow(/250 KB/i);
  });

  it('drops invalid stored logoDataUrl when reading while preserving studioName and enabled', () => {
    globalThis.localStorage.setItem(
      CO_BRANDING_STORAGE_KEY,
      JSON.stringify({
        studioName: 'Studio X',
        logoDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
        enabled: true,
      }),
    );

    expect(readCoBrandingConfig()).toEqual({
      studioName: 'Studio X',
      enabled: true,
    });
  });

  it('validates logo files strictly for image/png and <= 250 KB', () => {
    expect(validateStudioLogoFile({ type: 'image/png', size: 1024 })).toEqual({ ok: true });
    expect(validateStudioLogoFile({ type: 'image/png', size: MAX_STUDIO_LOGO_BYTES })).toEqual({
      ok: true,
    });
    expect(validateStudioLogoFile({ type: 'image/jpeg', size: 1024 }).ok).toBe(false);
    expect(validateStudioLogoFile({ type: 'image/png', size: 0 }).ok).toBe(false);
    expect(validateStudioLogoFile({ type: 'image/png', size: MAX_STUDIO_LOGO_BYTES + 1 }).ok).toBe(
      false,
    );
  });

  it('stays safe when localStorage is unavailable (SSR / restricted mode)', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readCoBrandingConfig()).toEqual({ studioName: '', enabled: false });
    expect(
      writeCoBrandingConfig({
        studioName: 'Offline Studio',
        enabled: true,
      }),
    ).toEqual({
      studioName: 'Offline Studio',
      enabled: true,
    });
    expect(() => {
      clearCoBrandingConfig();
    }).not.toThrow();
  });
});
