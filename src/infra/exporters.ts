import type { AuditEventType } from './store';

/**
 * Document exporters for briefs (Markdown, plain text, lazy DOCX/PDF) and evidence packs (PDF/Markdown).
 * Governing spec: BP §7 (F13, F14, F21), §19, §21, Appendix A; Fig 10.
 */

export interface ComposedBriefDocument {
  projectTitle: string;
  clientLabel: string;
  scopeConfirmed: string[];
  paymentConfirmed: string[];
  timeline: string;
  clientResponsibilities: string[];
  styleNotes: string;
  otherNotes: string[];
  checklist: Array<{ label: string; status: 'confirmed' | 'unclear' | 'missing'; quote?: string }>;
  questions: Array<{ question: string; impactsPriceOrDate: boolean }>;
  readiness: 'not_ready' | 'partly_ready' | 'ready_to_quote';
}

export interface EvidencePackEvent {
  id: string;
  timestampIso: string;
  createdAt: number;
  type: AuditEventType;
  quote?: string;
  rateUsed?: number;
  amount?: number;
  summary: string;
}

export interface EvidencePackDocument {
  projectId: string;
  projectName: string;
  clientLabel: string;
  currency: string;
  hourlyRate: number;
  generatedAtIso: string;
  dateRange: { fromIso?: string; toIso?: string };
  totals: {
    acceptedChangeOrderAmount: number;
    unpaidUnplannedHours: number;
    paidUnplannedHours: number;
    totalUnplannedHours: number;
  };
  events: EvidencePackEvent[];
}

export type DocxExportAdapter = (brief: ComposedBriefDocument) => Promise<Uint8Array>;
export type PdfBriefExportAdapter = (brief: ComposedBriefDocument) => Promise<Uint8Array>;
export type PdfEvidenceExportAdapter = (pack: EvidencePackDocument) => Promise<Uint8Array>;

export interface DocumentExporterHooks {
  loadDocxBriefExporter?: () => Promise<DocxExportAdapter>;
  loadPdfBriefExporter?: () => Promise<PdfBriefExportAdapter>;
  loadPdfEvidenceExporter?: () => Promise<PdfEvidenceExportAdapter>;
}

export class ExporterNotAvailableError extends Error {
  constructor(format: 'docx' | 'pdf') {
    super(
      `Lazy ${format.toUpperCase()} exporter module is not registered yet (BP §19 lazy-load hook).`,
    );
    this.name = 'ExporterNotAvailableError';
  }
}

let registeredExporters: DocumentExporterHooks = {};

/**
 * Registers lazy-load factories for heavy DOCX/PDF exporter libraries (`docx`, `jspdf`/`pdf-lib`).
 */
export function registerDocumentExporters(hooks: DocumentExporterHooks): void {
  registeredExporters = { ...registeredExporters, ...hooks };
}

/**
 * Formats a verified brief as clean Markdown (F14).
 */
export function exportBriefToMarkdown(brief: ComposedBriefDocument): string {
  const lines: string[] = [
    `# Project Brief: ${brief.projectTitle}`,
    '',
    `- **Client:** ${brief.clientLabel}`,
    `- **Quote readiness:** ${brief.readiness}`,
    '',
    '## Confirmed Scope',
    ...(brief.scopeConfirmed.length > 0
      ? brief.scopeConfirmed.map((item) => `- ${item}`)
      : ['- To be confirmed']),
    '',
    '## Confirmed Payment',
    ...(brief.paymentConfirmed.length > 0
      ? brief.paymentConfirmed.map((item) => `- ${item}`)
      : ['- To be confirmed']),
    '',
    '## Timeline',
    brief.timeline || 'To be confirmed',
    '',
    '## Client Responsibilities',
    ...(brief.clientResponsibilities.length > 0
      ? brief.clientResponsibilities.map((item) => `- ${item}`)
      : ['- To be confirmed']),
    '',
    '## Style',
    brief.styleNotes || 'To be confirmed',
    '',
    '## Other (Revisions, Hosting, Domain, Sign-off)',
    ...(brief.otherNotes.length > 0
      ? brief.otherNotes.map((item) => `- ${item}`)
      : ['- To be confirmed']),
    '',
    '## Questions for Client',
    ...(brief.questions.length > 0
      ? brief.questions.map(
          (q, idx) =>
            `${String(idx + 1)}. ${q.question}${q.impactsPriceOrDate ? ' *(affects price/date)*' : ''}`,
        )
      : ['None']),
  ];
  return lines.join('\n');
}

/**
 * Formats a verified brief as clean WhatsApp/clipboard-friendly plain text (F13).
 */
export function exportBriefToPlainText(brief: ComposedBriefDocument): string {
  const parts: string[] = [
    `PROJECT BRIEF: ${brief.projectTitle} (${brief.clientLabel})`,
    '',
    'CONFIRMED SCOPE:',
    ...(brief.scopeConfirmed.length > 0
      ? brief.scopeConfirmed.map((item) => `- ${item}`)
      : ['- To be confirmed']),
    '',
    'PAYMENT:',
    ...(brief.paymentConfirmed.length > 0
      ? brief.paymentConfirmed.map((item) => `- ${item}`)
      : ['- To be confirmed']),
    '',
    `TIMELINE: ${brief.timeline || 'To be confirmed'}`,
    '',
    'QUESTIONS FOR CLIENT:',
    ...(brief.questions.length > 0
      ? brief.questions.map((q, idx) => `${String(idx + 1)}. ${q.question}`)
      : ['None']),
  ];
  return parts.join('\n');
}

/**
 * Exports a brief to DOCX using the lazy-loaded DOCX exporter hook (F14).
 */
export async function exportBriefToDocx(
  brief: ComposedBriefDocument,
  hooks?: DocumentExporterHooks,
): Promise<Uint8Array> {
  const active = hooks ?? registeredExporters;
  if (!active.loadDocxBriefExporter) {
    throw new ExporterNotAvailableError('docx');
  }
  const exporter = await active.loadDocxBriefExporter();
  return exporter(brief);
}

/**
 * Exports a brief to PDF using the lazy-loaded PDF exporter hook (F14).
 */
export async function exportBriefToPdf(
  brief: ComposedBriefDocument,
  hooks?: DocumentExporterHooks,
): Promise<Uint8Array> {
  const active = hooks ?? registeredExporters;
  if (!active.loadPdfBriefExporter) {
    throw new ExporterNotAvailableError('pdf');
  }
  const exporter = await active.loadPdfBriefExporter();
  return exporter(brief);
}

/**
 * Formats an Evidence Pack as Markdown (and fallback representation when PDF renderer is lazy-loaded) (F21).
 */
export function formatEvidencePackMarkdown(pack: EvidencePackDocument): string {
  const lines: string[] = [
    `# Evidence Pack: ${pack.projectName}`,
    '',
    `- **Client:** ${pack.clientLabel}`,
    `- **Hourly rate:** ${pack.currency} ${String(pack.hourlyRate)}`,
    `- **Generated:** ${pack.generatedAtIso}`,
    ...(pack.dateRange.fromIso || pack.dateRange.toIso
      ? [
          `- **Date range:** ${pack.dateRange.fromIso ?? 'start'} to ${pack.dateRange.toIso ?? 'now'}`,
        ]
      : []),
    '',
    '## Totals',
    `- **Accepted change orders:** ${pack.currency} ${String(pack.totals.acceptedChangeOrderAmount)}`,
    `- **Unpaid unplanned hours:** ${String(pack.totals.unpaidUnplannedHours)}`,
    `- **Paid unplanned hours:** ${String(pack.totals.paidUnplannedHours)}`,
    `- **Total unplanned hours:** ${String(pack.totals.totalUnplannedHours)}`,
    '',
    '## Scope & Change Events',
  ];

  if (pack.events.length === 0) {
    lines.push('- No events recorded in this date range.');
  } else {
    for (const ev of pack.events) {
      const details: string[] = [`[${ev.timestampIso}]`, `**${ev.type}**`, ev.summary];
      if (ev.quote) {
        details.push(`Quote: "${ev.quote}"`);
      }
      if (ev.rateUsed !== undefined) {
        details.push(`Rate: ${pack.currency} ${String(ev.rateUsed)}/hr`);
      }
      if (ev.amount !== undefined) {
        details.push(`Amount: ${pack.currency} ${String(ev.amount)}`);
      }
      lines.push(`- ${details.join(' | ')}`);
    }
  }

  return lines.join('\n');
}

/**
 * Exports an Evidence Pack to PDF via the lazy-loaded PDF adapter (F21).
 */
export async function exportEvidencePackToPdf(
  pack: EvidencePackDocument,
  hooks?: DocumentExporterHooks,
): Promise<Uint8Array> {
  const active = hooks ?? registeredExporters;
  if (!active.loadPdfEvidenceExporter) {
    throw new ExporterNotAvailableError('pdf');
  }
  const exporter = await active.loadPdfEvidenceExporter();
  return exporter(pack);
}
