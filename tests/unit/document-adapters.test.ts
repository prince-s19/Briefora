import { describe, expect, it } from 'vitest';
import { createDefaultExporterHooks, createDefaultParserHooks } from '@/infra/document-adapters';
import type { ComposedBriefDocument, EvidencePackDocument } from '@/infra/exporters';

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

describe('Lazy document adapters (F03, F14, F21)', () => {
  it('registers lazy PDF and DOCX parser hooks', () => {
    const parsers = createDefaultParserHooks();
    expect(typeof parsers.loadPdfExtractor).toBe('function');
    expect(typeof parsers.loadDocxExtractor).toBe('function');
  });

  it('exports valid PDF bytes for both Brief and Evidence Pack', async () => {
    const exporters = createDefaultExporterHooks();
    if (!exporters.loadPdfBriefExporter || !exporters.loadPdfEvidenceExporter) {
      throw new Error('Expected PDF exporters to be registered');
    }

    const briefExporter = await exporters.loadPdfBriefExporter();
    const briefBytes = await briefExporter(sampleBrief);
    expect(briefBytes.byteLength).toBeGreaterThan(500);
    // PDF header magic bytes "%PDF-"
    expect(new TextDecoder().decode(briefBytes.slice(0, 5))).toBe('%PDF-');

    const evidenceExporter = await exporters.loadPdfEvidenceExporter();
    const evidenceBytes = await evidenceExporter(sampleEvidencePack);
    expect(evidenceBytes.byteLength).toBeGreaterThan(500);
    expect(new TextDecoder().decode(evidenceBytes.slice(0, 5))).toBe('%PDF-');
  }, 15_000);

  it('exports valid DOCX zip bytes for Brief', async () => {
    const exporters = createDefaultExporterHooks();
    if (!exporters.loadDocxBriefExporter) {
      throw new Error('Expected DOCX exporter to be registered');
    }

    const docxExporter = await exporters.loadDocxBriefExporter();
    const docxBytes = await docxExporter(sampleBrief);
    expect(docxBytes.byteLength).toBeGreaterThan(1_000);
    // DOCX / ZIP magic bytes "PK"
    expect(docxBytes[0]).toBe(0x50);
    expect(docxBytes[1]).toBe(0x4b);
  });

  it('handles non-WinAnsi Unicode scripts safely in PDF export without throwing', async () => {
    const exporters = createDefaultExporterHooks();
    if (!exporters.loadPdfBriefExporter) {
      throw new Error('Expected PDF exporter to be registered');
    }
    const briefExporter = await exporters.loadPdfBriefExporter();
    const bytes = await briefExporter({
      ...sampleBrief,
      projectTitle: 'பேக்கரி / बेकरी Website',
      scopeConfirmed: ['முகப்புப் பக்கம் தேவை'],
    });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  });
});
