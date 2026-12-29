import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDefaultExporterHooks, createDefaultParserHooks } from '@/infra/document-adapters';
import { formatReportDateTime } from '@/core/export-enhancements';
import {
  exportBriefToMarkdown,
  exportBriefToPlainText,
  exportChangeOrderToPdf,
  exportEvidencePackToDocx,
  formatEvidencePackMarkdown,
  type ChangeOrderDocument,
  type ComposedBriefDocument,
  type EvidencePackDocument,
} from '@/infra/exporters';

const localFontHooks = {
  loadTamilFont: () =>
    Promise.resolve(
      readFileSync(
        path.resolve(
          'node_modules/@expo-google-fonts/noto-sans-tamil/400Regular/NotoSansTamil_400Regular.ttf',
        ),
      ),
    ),
  loadDevanagariFont: () =>
    Promise.resolve(
      readFileSync(
        path.resolve(
          'node_modules/@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf',
        ),
      ),
    ),
  loadBrandLogo: () =>
    Promise.resolve(readFileSync(path.resolve('public/assets/brand/briefora_report_logo_v2.png'))),
  loadHolographicSeal: () =>
    Promise.resolve(
      readFileSync(path.resolve('public/assets/brand/briefora_holographic_seal.png')),
    ),
  loadBrandSymbol: () =>
    Promise.resolve(
      readFileSync(path.resolve('public/assets/brand/briefora_symbol_transparent.png')),
    ),
  loadEditorialFont: (fileName: string) =>
    Promise.resolve(readFileSync(path.resolve('public/assets/fonts', fileName))),
};

// 1x1 valid PNG data URL for co-branding test
const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const sampleBrief: ComposedBriefDocument = {
  projectTitle: 'Bakery Website',
  clientLabel: 'Meera',
  scopeConfirmed: ['Homepage and contact page', 'Mobile responsive layout'],
  paymentConfirmed: ['INR 15,000 total, 50% advance'],
  timeline: 'To be confirmed',
  clientResponsibilities: ['Provide logo next week'],
  styleNotes: 'Modern clean layout',
  otherNotes: ['Includes 2 rounds of revisions'],
  checklist: [
    { label: 'Pages', status: 'confirmed', quote: 'Homepage and contact page at least.' },
    { label: 'Deadline', status: 'unclear', quote: 'launch before Diwali' },
    { label: 'Hosting', status: 'missing' },
  ],
  questions: [
    { question: 'What is the exact target launch date?', impactsPriceOrDate: true },
    { question: 'Do you already own the domain name?', impactsPriceOrDate: false },
  ],
  readiness: 'partly_ready',
};

const sampleEvidencePack: EvidencePackDocument = {
  projectId: 'proj-1',
  projectName: 'Bakery Website',
  clientLabel: 'Meera',
  currency: 'INR',
  hourlyRate: 1000,
  generatedAtIso: '2026-12-22T15:30:00.000Z',
  dateRange: {},
  totals: {
    acceptedChangeOrderAmount: 4000,
    unpaidUnplannedHours: 2,
    paidUnplannedHours: 1,
    totalUnplannedHours: 3,
  },
  events: [
    {
      id: 'ev-1',
      timestampIso: '2026-12-22T14:00:00.000Z',
      createdAt: 1_797_948_000_000,
      type: 'change_accepted',
      quote: 'Please add WhatsApp ordering button.',
      rateUsed: 1000,
      amount: 4000,
      summary: 'Accepted extra ordering integration',
    },
  ],
};

const sampleChangeOrder: ChangeOrderDocument = {
  id: 'CO-001',
  projectId: 'proj-1',
  projectName: 'Bakery Website',
  clientLabel: 'Meera',
  state: 'approved',
  text: 'Add WhatsApp ordering button and cart summary.',
  hours: 4,
  hourlyRate: 1000,
  extraRoundFee: 500,
  amount: 4500,
  approvalLimit: 3000,
  currency: 'INR',
  submitter: 'Priya',
  submittedAt: '2026-12-23T09:00:00.000Z',
  approvers: [
    { name: 'Arun', role: 'Lead', approvedAt: '2026-12-23T10:00:00.000Z' },
    { name: 'Kavya', role: 'Reviewer', approvedAt: '2026-12-23T10:15:00.000Z' },
  ],
  approvedAt: '2026-12-23T10:15:00.000Z',
  approvedTextHash: 'a'.repeat(64),
  auditChainHead: 'f'.repeat(64),
  snapshotVersion: 2,
  createdAt: '2026-12-23T08:30:00.000Z',
  updatedAt: '2026-12-23T10:15:00.000Z',
};

async function extractPdfText(bytes: Uint8Array): Promise<{ fullText: string; pages: string[] }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({ data: bytes });
  const doc = await loadingTask.promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    pages.push(content.items.map((it) => ('str' in it ? it.str : '')).join(' '));
  }

  await loadingTask.destroy();
  return { fullText: pages.join('\n'), pages };
}

it('labels client-stated budgets separately from payment terms in brief exports', () => {
  const markdown = exportBriefToMarkdown(sampleBrief);
  const plainText = exportBriefToPlainText(sampleBrief);

  expect(markdown).toContain('## Budget & Payment Terms');
  expect(markdown).not.toContain('## Confirmed Payment');
  expect(plainText).toContain('BUDGET & PAYMENT TERMS:');
});

describe('Lazy document adapters (F03, F14, F21, F28)', () => {
  it('registers lazy PDF, DOCX, and Change Order exporter hooks', () => {
    const parsers = createDefaultParserHooks();
    expect(typeof parsers.loadPdfExtractor).toBe('function');
    expect(typeof parsers.loadDocxExtractor).toBe('function');

    const exporters = createDefaultExporterHooks(localFontHooks);
    expect(typeof exporters.loadPdfBriefExporter).toBe('function');
    expect(typeof exporters.loadPdfEvidenceExporter).toBe('function');
    expect(typeof exporters.loadPdfChangeOrderExporter).toBe('function');
    expect(typeof exporters.loadDocxBriefExporter).toBe('function');
    expect(typeof exporters.loadDocxEvidenceExporter).toBe('function');
  });

  it('exports valid PDF bytes for both Brief and Evidence Pack', async () => {
    const exporters = createDefaultExporterHooks(localFontHooks);
    if (!exporters.loadPdfBriefExporter || !exporters.loadPdfEvidenceExporter) {
      throw new Error('Expected PDF exporters to be registered');
    }

    const briefExporter = await exporters.loadPdfBriefExporter();
    const briefBytes = await briefExporter(sampleBrief);
    expect(briefBytes.byteLength).toBeGreaterThan(500);
    expect(new TextDecoder().decode(briefBytes.slice(0, 5))).toBe('%PDF-');

    const evidenceExporter = await exporters.loadPdfEvidenceExporter();
    const evidenceBytes = await evidenceExporter(sampleEvidencePack);
    expect(evidenceBytes.byteLength).toBeGreaterThan(500);
    expect(new TextDecoder().decode(evidenceBytes.slice(0, 5))).toBe('%PDF-');
  }, 30_000);

  it('(a) exports Brief PDF with all enhancements (provenance, QR, sign-off, risks, health strip, bilingual TA/HI, proposal mode, internal audit, co-branding, PII mask)', async () => {
    const exporters = createDefaultExporterHooks(localFontHooks);
    if (!exporters.loadPdfBriefExporter) {
      throw new Error('Expected PDF brief exporter to be registered');
    }
    const briefExporter = await exporters.loadPdfBriefExporter();

    // Client-safe mode hides dropped claims & confidence scores; masks raw PII when enabled.
    const piiBrief: ComposedBriefDocument = {
      ...sampleBrief,
      projectTitle: 'Bakery Website / பேக்கரி இணையதளம்',
      clientLabel: 'Meera (meera@example.com, +91 9876543210)',
      scopeConfirmed: ['Homepage and contact page', 'PAN ABCDE1234F verification note'],
    };
    const clientSafeBytes = await briefExporter(piiBrief, {
      audienceMode: 'client_safe',
      includeProvenance: true,
      includeSignOff: true,
      includeRisksBox: true,
      includeQr: true,
      proposalMode: true,
      bilingualLang: 'ta',
      snapshotVersion: 3,
      clientLinkUrl: 'https://briefora.example/#q=abc123',
      auditChainHead: 'b'.repeat(64),
      exclusions: ['SEO copywriting'],
      revisionLimit: '2 rounds',
      validityNote: 'Valid until scope confirmation',
      paymentMilestones: [{ label: 'Advance', trigger: 'On kickoff', amount: 7500 }],
      quoteAmount: 15000,
      currency: 'INR',
      coBranding: { enabled: true, studioName: 'Kala Studio', logoDataUrl: TINY_PNG_DATA_URL },
      droppedClaims: [{ point: 'Free SEO', originalLabel: 'Confirmed', reason: 'Missing quote' }],
      confidenceEntries: [{ point: 'Homepage', score: 0.42 }],
      preFlightMaskPii: true,
      provenanceEntries: [
        {
          point: 'Homepage and contact page',
          quote: 'Need homepage and contact page',
          spanStart: 0,
          spanEnd: 30,
          channel: 'whatsapp',
          sender: 'Meera',
          timestamp: '2026-12-22T10:00:00Z',
        },
      ],
    });

    const clientParsed = await extractPdfText(clientSafeBytes);
    const clientText = clientParsed.fullText.replace(/\s+/g, ' ');
    expect(clientParsed.pages.length).toBeGreaterThanOrEqual(2);
    // Running header/footer on pages
    expect(clientText).toContain('Page 1 of');
    expect(clientText).toContain('Snapshot v3');
    // Co-branding + Scope Health + Risks + Proposal + Sign-Off + Provenance
    expect(clientText).toContain('Kala Studio');
    expect(clientText).toContain('Verified with Briefora');
    expect(clientText).toContain('Proposal / Quotation Summary');
    expect(clientText).toContain('Confirmed: 1');
    expect(clientText).toContain('Unclear: 1');
    expect(clientText).toContain('Missing: 1');
    expect(clientText).toContain('Out of Scope / Not Included Unless Confirmed');
    expect(clientText).toContain('INR 15000');
    expect(clientText).toContain('Approved Scope Version: v3');
    expect(clientText).toContain('Revision Limit: 2 rounds');
    expect(clientText).toContain('SEO copywriting');
    expect(clientText).toContain('Quote-Provenance Appendix');
    expect(clientText).toContain('Span: 0-30');
    // Bilingual Tamil glyphs survived
    expect(/[\u0B80-\u0BFF]/.test(clientParsed.fullText)).toBe(true);
    // Pre-flight PII masking removed raw email/phone/PAN
    expect(clientParsed.fullText).not.toContain('meera@example.com');
    expect(clientParsed.fullText).not.toContain('9876543210');
    expect(clientParsed.fullText).not.toContain('ABCDE1234F');
    // Client-safe hides dropped claims and confidence scores
    expect(clientParsed.fullText).not.toContain('Free SEO');
    expect(clientParsed.fullText).not.toContain('uncalibrated until WP-6');

    // Internal audit mode WITH Hindi user text & Hindi bilingual headings shows dropped claims + confidence scores.
    const hindiBrief: ComposedBriefDocument = {
      ...sampleBrief,
      projectTitle: 'Bakery Website / बेकरी वेबसाइट',
    };
    const auditBytes = await briefExporter(hindiBrief, {
      audienceMode: 'internal_audit',
      bilingualLang: 'hi',
      includeRisksBox: true,
      droppedClaims: [{ point: 'Free SEO', originalLabel: 'Confirmed', reason: 'Missing quote' }],
      confidenceEntries: [{ point: 'Homepage', score: 0.42 }],
    });
    const auditParsed = await extractPdfText(auditBytes);
    expect(auditParsed.fullText).toContain('Free SEO');
    expect(auditParsed.fullText).toContain('uncalibrated until WP-6');
    expect(auditParsed.fullText).toContain('0.42');
    expect(/[\u0900-\u097F]/.test(auditParsed.fullText)).toBe(true);
  }, 30_000);

  it('(b) exports Evidence Pack PDF with audit-chain QR, running header/footer, and audience gating', async () => {
    const exporters = createDefaultExporterHooks(localFontHooks);
    if (!exporters.loadPdfEvidenceExporter) {
      throw new Error('Expected PDF evidence exporter to be registered');
    }
    const evidenceExporter = await exporters.loadPdfEvidenceExporter();

    const manyEvents = Array.from({ length: 18 }, (_, i) => ({
      id: `ev-${String(i + 1)}`,
      timestampIso: '2026-12-22T14:00:00.000Z',
      createdAt: 1_797_948_000_000 + i * 1000,
      type: 'change_accepted' as const,
      quote: `Approved addition #${String(i + 1)} with extra scope details and clear confirmation.`,
      rateUsed: 1000,
      amount: 1000,
      summary: `Accepted scope item ${String(i + 1)}`,
    }));

    const bytes = await evidenceExporter(
      { ...sampleEvidencePack, events: manyEvents },
      {
        audienceMode: 'client_safe',
        includeQr: true,
        auditChainHead: 'c'.repeat(64),
        snapshotVersion: 4,
      },
    );
    const parsed = await extractPdfText(bytes);
    expect(parsed.pages.length).toBeGreaterThanOrEqual(2);
    expect(parsed.fullText).toContain('Offline Audit-Chain Verification');
    expect(parsed.fullText).toContain('Snapshot v4');
    expect(parsed.fullText).toContain(`Page 1 of ${String(parsed.pages.length)}`);
    expect(parsed.fullText).toContain(
      `Page ${String(parsed.pages.length)} of ${String(parsed.pages.length)}`,
    );
    // Client-safe hides hourly rate breakdown
    expect(parsed.fullText).not.toContain('Hourly rate:');
    expect(parsed.fullText).not.toContain('/hr');
  }, 20_000);

  it('(c) exports Change Order PDF with APPROVED watermark, QR code, and audience mode gating', async () => {
    const exporters = createDefaultExporterHooks(localFontHooks);

    const clientBytes = await exportChangeOrderToPdf(
      sampleChangeOrder,
      { audienceMode: 'client_safe', includeQr: true, includeSignOff: true },
      exporters,
    );
    expect(new TextDecoder().decode(clientBytes.slice(0, 5))).toBe('%PDF-');
    const clientParsed = await extractPdfText(clientBytes);
    expect(clientParsed.fullText).toContain('APPROVED');
    expect(clientParsed.fullText).toContain('Offline Audit-Chain Verification');
    expect(clientParsed.fullText).toContain('INR 4500');
    // Client-safe hides hourly rate breakdown
    expect(clientParsed.fullText).not.toContain('1000/hr');

    const auditBytes = await exportChangeOrderToPdf(
      sampleChangeOrder,
      { audienceMode: 'internal_audit', includeQr: true },
      exporters,
    );
    const auditParsed = await extractPdfText(auditBytes);
    expect(auditParsed.fullText).toContain('APPROVED');
    expect(auditParsed.fullText).toContain('1000/hr');
    expect(auditParsed.fullText).toContain('Arun');
    expect(auditParsed.fullText).toContain('Kavya');
    expect(auditParsed.fullText).toContain('Single-device approvers');
  }, 20_000);

  it('(d) exports valid DOCX with provenance, bilingual headers, risks box, and co-branding', async () => {
    const exporters = createDefaultExporterHooks(localFontHooks);
    if (!exporters.loadDocxBriefExporter) {
      throw new Error('Expected DOCX exporter to be registered');
    }

    const docxExporter = await exporters.loadDocxBriefExporter();
    const tamilBrief: ComposedBriefDocument = {
      ...sampleBrief,
      projectTitle: 'Bakery Website / பேக்கரி இணையதளம்',
    };
    const docxBytes = await docxExporter(tamilBrief, {
      includeProvenance: true,
      includeRisksBox: true,
      includeSignOff: true,
      bilingualLang: 'ta',
      snapshotVersion: 2,
      clientLinkUrl: 'https://briefora.example/#q=xyz',
      coBranding: { enabled: true, studioName: 'Kala Studio', logoDataUrl: TINY_PNG_DATA_URL },
      provenanceEntries: [
        {
          point: 'Pages',
          quote: 'Homepage and contact page at least.',
          spanStart: 5,
          spanEnd: 40,
          channel: 'email',
          sender: 'Meera',
        },
      ],
    });
    expect(docxBytes.byteLength).toBeGreaterThan(2_000);
    // DOCX / ZIP magic bytes "PK"
    expect(docxBytes[0]).toBe(0x50);
    expect(docxBytes[1]).toBe(0x4b);

    // Extract raw text via mammoth (Node expects `buffer`) to confirm rendered sections survived inside DOCX XML.
    const mammoth = await import('mammoth');
    const extracted = await mammoth.extractRawText({
      buffer: Buffer.from(docxBytes),
    });
    expect(extracted.value).toContain('Kala Studio');
    expect(extracted.value).toContain('Verified with Briefora');
    expect(extracted.value).toContain('Out of Scope / Not Included Unless Confirmed');
    expect(extracted.value).toContain('Quote-Provenance Appendix');
    expect(extracted.value).toContain('Chars 5-40');
    expect(/[\u0B80-\u0BFF]/.test(extracted.value)).toBe(true);
  }, 15_000);

  it('applies pre-flight PII masking and audience gating in Markdown & plain text exporters', () => {
    const piiBrief: ComposedBriefDocument = {
      ...sampleBrief,
      clientLabel: 'Meera meera@example.com 9876543210',
    };
    const md = exportBriefToMarkdown(piiBrief, {
      preFlightMaskPii: true,
      audienceMode: 'client_safe',
      includeRisksBox: true,
      includeProvenance: true,
      proposalMode: true,
      quoteAmount: 15000,
      currency: 'INR',
      droppedClaims: [{ point: 'Secret dropped claim', reason: 'no quote' }],
      confidenceEntries: [{ point: 'Homepage', score: 0.4 }],
    });
    expect(md).not.toContain('meera@example.com');
    expect(md).not.toContain('9876543210');
    expect(md).not.toContain('Secret dropped claim');
    expect(md).not.toContain('uncalibrated until WP-6');
    expect(md).toContain('Out of Scope / Not Included Unless Confirmed');
    expect(md).toContain('INR 15000');

    const txt = exportBriefToPlainText(piiBrief, {
      preFlightMaskPii: true,
      coBranding: { enabled: true, studioName: 'Kala Studio' },
    });
    expect(txt).toContain('Kala Studio · Verified with Briefora');
    expect(txt).not.toContain('meera@example.com');

    const evClient = formatEvidencePackMarkdown(sampleEvidencePack, {
      audienceMode: 'client_safe',
    });
    expect(evClient).not.toContain('Hourly rate');
    expect(evClient).not.toContain('/hr');
    const evAudit = formatEvidencePackMarkdown(sampleEvidencePack, {
      audienceMode: 'internal_audit',
    });
    expect(evAudit).toContain('Hourly rate');
  });

  it('embeds Unicode Tamil and Devanagari fonts with zero ? substitutions in PDF export (WP-2)', async () => {
    const exporters = createDefaultExporterHooks(localFontHooks);
    if (!exporters.loadPdfBriefExporter) {
      throw new Error('Expected PDF exporters to be registered');
    }
    const briefExporter = await exporters.loadPdfBriefExporter();
    const bytes = await briefExporter({
      ...sampleBrief,
      projectTitle: 'பேக்கரி / बेकरी Website',
      scopeConfirmed: ['முகப்புப் பக்கம் தேவை', 'होमपेज और कॉन्टैक्ट पेज चाहिए'],
    });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect(bytes.byteLength).toBeGreaterThan(8_000);

    const { fullText } = await extractPdfText(bytes);
    expect(fullText).toContain('Website');
    const titleSection = fullText.split('PREPARED FOR')[0] ?? '';
    expect(titleSection).not.toContain('?');
    const scopeSection = fullText.split('Budget & Payment Terms')[0] ?? '';
    expect(scopeSection).not.toContain('?');
    expect(/[\u0B80-\u0BFF]/.test(fullText)).toBe(true);
    expect(/[\u0900-\u097F]/.test(fullText)).toBe(true);
  }, 20_000);

  it('renders modern editorial masthead, typed/drawn E-Signatures, Verified Seal, and human-readable dates/events', async () => {
    const exporters = createDefaultExporterHooks(localFontHooks);
    if (!exporters.loadPdfBriefExporter || !exporters.loadPdfEvidenceExporter) {
      throw new Error('Expected PDF exporters to be registered');
    }
    const briefExporter = await exporters.loadPdfBriefExporter();

    // Typed signature (NothingYouCouldDo handwriting font) + Verified Seal
    const typedBytes = await briefExporter(sampleBrief, {
      includeSignOff: true,
      includeVerifiedSeal: true,
      freelancerName: 'Prince S',
      clientOrCompanyName: 'Meera Bakes Pvt Ltd',
      signatureMode: 'typed',
      typedSignature: 'Prince S',
      generatedAtIso: '2026-12-26T14:15:00.000Z',
    });
    const typedParsed = await extractPdfText(typedBytes);
    expect(typedParsed.fullText).toContain('Prince S');
    expect(typedParsed.fullText).toContain('Meera Bakes Pvt Ltd');
    expect(typedParsed.fullText).toContain(formatReportDateTime('2026-12-26T14:15:00.000Z'));
    expect(typedParsed.fullText).toContain('Partly Ready to Quote');
    expect(typedParsed.fullText).toContain('VERIFIED');
    expect(typedParsed.fullText).toContain('not a legal notarization');
    // Zero raw snake_case jargon in rendered human text
    expect(typedParsed.fullText).not.toContain('partly_ready');

    // Drawn PNG signature + Evidence Pack humanized events
    const drawnBytes = await briefExporter(sampleBrief, {
      includeSignOff: true,
      includeVerifiedSeal: true,
      freelancerName: 'Prince S',
      clientOrCompanyName: 'Meera Bakes Pvt Ltd',
      signatureMode: 'drawn',
      signatureImageDataUrl: TINY_PNG_DATA_URL,
      generatedAtIso: '2026-12-26T14:15:00.000Z',
    });
    expect(new TextDecoder().decode(drawnBytes.slice(0, 5))).toBe('%PDF-');
    expect(drawnBytes.byteLength).toBeGreaterThan(typedBytes.byteLength - 50_000);

    const evidenceExporter = await exporters.loadPdfEvidenceExporter();
    const evBytes = await evidenceExporter(sampleEvidencePack, {
      audienceMode: 'internal_audit',
      generatedAtIso: '2026-12-26T14:15:00.000Z',
    });
    const evParsed = await extractPdfText(evBytes);
    expect(evParsed.fullText).toContain('Change Order Accepted');
    expect(evParsed.fullText).not.toContain('change_accepted');
    expect(evParsed.fullText).toContain(formatReportDateTime('2026-12-26T14:15:00.000Z'));
  }, 30_000);

  it('exports Evidence Pack DOCX with chronological oldest-first events and financial totals (Brand Kit v2)', async () => {
    const exporters = createDefaultExporterHooks(localFontHooks);
    const unorderedPack: EvidencePackDocument = {
      ...sampleEvidencePack,
      events: [
        {
          id: 'ev-late',
          timestampIso: '2026-12-25T16:00:00.000Z',
          createdAt: 1_798_214_400_000,
          type: 'change_rejected',
          summary: 'Second later event rejected',
          quote: 'Skip custom blog for now.',
        },
        {
          id: 'ev-early',
          timestampIso: '2026-12-20T09:00:00.000Z',
          createdAt: 1_797_757_200_000,
          type: 'change_accepted',
          summary: 'First earlier event accepted',
          quote: 'Add WhatsApp button.',
          rateUsed: 1000,
          amount: 4000,
        },
      ],
    };

    const docxBytes = await exportEvidencePackToDocx(unorderedPack, exporters, {
      audienceMode: 'internal_audit',
      auditChainHead: 'e'.repeat(64),
    });
    expect(docxBytes[0]).toBe(0x50);
    expect(docxBytes[1]).toBe(0x4b);

    const mammoth = await import('mammoth');
    const extracted = await mammoth.extractRawText({ buffer: Buffer.from(docxBytes) });
    expect(extracted.value).toContain('Project evidence pack');
    expect(extracted.value).toContain('INR 4000');
    expect(extracted.value).toContain('1 accepted · 1 rejected');
    expect(extracted.value).toContain('First earlier event accepted');
    expect(extracted.value).toContain('Second later event rejected');
    expect(extracted.value.indexOf('First earlier event accepted')).toBeLessThan(
      extracted.value.indexOf('Second later event rejected'),
    );
    expect(extracted.value).not.toContain('{{');
    expect(extracted.value).not.toContain('}}');
  }, 20_000);

  it('covers all 7 change-order states, empty/partial projects, long names, and zero placeholders', async () => {
    const exporters = createDefaultExporterHooks(localFontHooks);
    const allStates = [
      'draft',
      'pending_approval',
      'approved',
      'sent_to_client',
      'accepted',
      'rejected',
      'withdrawn',
    ] as const;

    for (const state of allStates) {
      const pdfBytes = await exportChangeOrderToPdf(
        {
          ...sampleChangeOrder,
          id: `CO-${state.toUpperCase()}`,
          state,
          projectName: 'Enterprise Multi-Region Retail Platform Rebuild & Seasonal Campaign Portal',
          clientLabel: 'Sri Venkateswara Heritage Confectionery & Bakery Private Limited',
        },
        { audienceMode: 'client_safe', includeQr: true, includeSignOff: false },
        exporters,
      );
      const parsed = await extractPdfText(pdfBytes);
      expect(parsed.fullText).toContain('Change order');
      expect(parsed.fullText).toContain(`CO-${state.toUpperCase()}`);
      expect(parsed.fullText).not.toContain('{{');
      expect(parsed.fullText).not.toContain('}}');
    }

    if (!exporters.loadPdfBriefExporter) {
      throw new Error('Expected PDF brief exporter');
    }
    const emptyBriefPdf = await (
      await exporters.loadPdfBriefExporter()
    )({
      projectTitle: 'Partial Draft Project',
      clientLabel: '',
      scopeConfirmed: [],
      paymentConfirmed: [],
      timeline: '',
      clientResponsibilities: [],
      styleNotes: '',
      otherNotes: [],
      checklist: [],
      questions: [],
      readiness: 'not_ready',
    });
    const emptyParsed = await extractPdfText(emptyBriefPdf);
    expect(emptyParsed.fullText).toContain('To be confirmed');
    expect(emptyParsed.fullText).not.toContain('{{');
    expect(emptyParsed.fullText).not.toContain('}}');
    // Unverified empty draft must not claim "Verified with Briefora"
    expect(emptyParsed.fullText).not.toContain('Verified with Briefora');
  }, 45_000);

  it('keeps PDF, DOCX, and Markdown strictly English-only when user text has no Tamil/Hindi script', async () => {
    const exporters = createDefaultExporterHooks(localFontHooks);
    if (!exporters.loadPdfBriefExporter || !exporters.loadDocxBriefExporter) {
      throw new Error('Expected PDF and DOCX exporters to be registered');
    }
    const briefPdfExporter = await exporters.loadPdfBriefExporter();
    const docxExporter = await exporters.loadDocxBriefExporter();

    for (const requestedLang of ['ta', 'hi'] as const) {
      // Markdown
      const md = exportBriefToMarkdown(sampleBrief, {
        bilingualLang: requestedLang,
        includeRisksBox: true,
        includeSignOff: true,
      });
      expect(/[\u0B80-\u0BFF]/.test(md)).toBe(false);
      expect(/[\u0900-\u097F]/.test(md)).toBe(false);

      // PDF
      const pdfBytes = await briefPdfExporter(sampleBrief, {
        bilingualLang: requestedLang,
        proposalMode: true,
        includeRisksBox: true,
        includeSignOff: true,
      });
      const pdfParsed = await extractPdfText(pdfBytes);
      expect(/[\u0B80-\u0BFF]/.test(pdfParsed.fullText)).toBe(false);
      expect(/[\u0900-\u097F]/.test(pdfParsed.fullText)).toBe(false);

      // DOCX
      const docxBytes = await docxExporter(sampleBrief, {
        bilingualLang: requestedLang,
        includeRisksBox: true,
        includeSignOff: true,
      });
      const mammoth = await import('mammoth');
      const docxResult = await mammoth.extractRawText({ buffer: Buffer.from(docxBytes) });
      expect(/[\u0B80-\u0BFF]/.test(docxResult.value)).toBe(false);
      expect(/[\u0900-\u097F]/.test(docxResult.value)).toBe(false);
    }
  }, 45_000);
});
