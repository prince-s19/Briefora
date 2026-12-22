import type {
  ComposedBriefDocument,
  DocumentExporterHooks,
  EvidencePackDocument,
} from './exporters';
import type { DocumentParserHooks } from './parsers';

/**
 * Lazy-loaded document parsers (`pdfjs-dist`, `mammoth`) and exporters (`pdf-lib`, `docx`).
 * Governing spec: BP §7 (F03, F14, F21), §18.1 (CSP worker-src 'self'), §19 (lazy-loading); Fig 10.
 *
 * Every heavy library is loaded via dynamic `import()` only when the user actually imports or
 * exports a PDF/DOCX file, keeping the initial PWA bundle lean.
 */

function sanitizeForPdfWinAnsi(input: string): string {
  // Standard PDF Helvetica uses WinAnsi encoding; replace unsupported scripts/emoji cleanly so
  // PDF generation never throws, while preserving full punctuation and Latin text.
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

function wrapLines(text: string, maxChars: number): string[] {
  const output: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const clean = sanitizeForPdfWinAnsi(rawLine).trimEnd();
    if (clean.length === 0) {
      output.push('');
      continue;
    }
    let remaining = clean;
    while (remaining.length > maxChars) {
      let splitAt = remaining.lastIndexOf(' ', maxChars);
      if (splitAt <= 0) {
        splitAt = maxChars;
      }
      output.push(remaining.slice(0, splitAt).trimEnd());
      remaining = remaining.slice(splitAt).trimStart();
    }
    if (remaining.length > 0) {
      output.push(remaining);
    }
  }
  return output;
}

interface PdfLine {
  text: string;
  isBold?: boolean;
  size?: number;
  spaceAfter?: number;
}

async function renderStructuredPdf(lines: PdfLine[]): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const regular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = 48;
  const contentWidth = pageWidth - margin * 2;

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < margin) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      cursorY = pageHeight - margin;
    }
  };

  for (const entry of lines) {
    const fontSize = entry.size ?? 10.5;
    const lineHeight = fontSize * 1.4;
    const maxChars = Math.max(40, Math.floor(contentWidth / (fontSize * 0.54)));
    const wrapped = wrapLines(entry.text, maxChars);

    for (const part of wrapped) {
      ensureSpace(lineHeight);
      if (part.length > 0) {
        page.drawText(part, {
          x: margin,
          y: cursorY - fontSize,
          size: fontSize,
          font: entry.isBold ? bold : regular,
          color: rgb(0.08, 0.1, 0.14),
        });
      }
      cursorY -= lineHeight;
    }

    if (entry.spaceAfter) {
      cursorY -= entry.spaceAfter;
    }
  }

  return pdfDoc.save();
}

export function createDefaultParserHooks(): DocumentParserHooks {
  return {
    async loadPdfExtractor() {
      const [pdfjs, workerModule] = await Promise.all([
        import('pdfjs-dist'),
        import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;

      return async (buffer: ArrayBuffer): Promise<string> => {
        const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
        const doc = await loadingTask.promise;
        const pageTexts: string[] = [];

        try {
          for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
            const page = await doc.getPage(pageNum);
            const content = await page.getTextContent();
            const textItems = content.items
              .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
              .filter((part) => part.length > 0);
            if (textItems.length > 0) {
              pageTexts.push(textItems.join(' '));
            }
          }
        } finally {
          await loadingTask.destroy();
        }

        return pageTexts.join('\n\n').trim();
      };
    },

    async loadDocxExtractor() {
      const mammoth = await import('mammoth');
      return async (buffer: ArrayBuffer): Promise<string> => {
        const result = await mammoth.extractRawText({ arrayBuffer: buffer });
        return result.value.trim();
      };
    },
  };
}

function buildBriefPdfLines(brief: ComposedBriefDocument): PdfLine[] {
  const lines: PdfLine[] = [
    { text: `Project Brief: ${brief.projectTitle}`, isBold: true, size: 16, spaceAfter: 4 },
    { text: `Client: ${brief.clientLabel}`, size: 10.5 },
    { text: `Quote readiness: ${brief.readiness.replace(/_/g, ' ')}`, size: 10.5, spaceAfter: 10 },
  ];

  const addSection = (title: string, items: string[], fallback = 'To be confirmed') => {
    lines.push({ text: title, isBold: true, size: 12, spaceAfter: 3 });
    if (items.length === 0) {
      lines.push({ text: `- ${fallback}` });
    } else {
      for (const item of items) {
        lines.push({ text: `- ${item}` });
      }
    }
    lines.push({ text: '', size: 6 });
  };

  addSection('Confirmed Scope', brief.scopeConfirmed);
  addSection('Confirmed Payment', brief.paymentConfirmed);
  addSection('Timeline', brief.timeline ? [brief.timeline] : []);
  addSection('Client Responsibilities', brief.clientResponsibilities);
  addSection('Style', brief.styleNotes ? [brief.styleNotes] : []);
  addSection('Other Notes (Revisions, Hosting, Domain, Sign-off)', brief.otherNotes);
  addSection(
    'Questions for Client',
    brief.questions.map(
      (q, idx) =>
        `${String(idx + 1)}. ${q.question}${q.impactsPriceOrDate ? ' (affects price/date)' : ''}`,
    ),
    'None',
  );

  return lines;
}

function buildEvidencePdfLines(pack: EvidencePackDocument): PdfLine[] {
  const lines: PdfLine[] = [
    { text: `Evidence Pack: ${pack.projectName}`, isBold: true, size: 16, spaceAfter: 4 },
    { text: `Client: ${pack.clientLabel}` },
    { text: `Hourly rate: ${pack.currency} ${String(pack.hourlyRate)}` },
    { text: `Generated: ${pack.generatedAtIso}` },
    ...(pack.dateRange.fromIso || pack.dateRange.toIso
      ? [
          {
            text: `Date range: ${pack.dateRange.fromIso ?? 'start'} to ${pack.dateRange.toIso ?? 'now'}`,
          },
        ]
      : []),
    { text: '', size: 8 },
    { text: 'Totals', isBold: true, size: 12, spaceAfter: 3 },
    {
      text: `- Accepted change orders: ${pack.currency} ${String(pack.totals.acceptedChangeOrderAmount)}`,
    },
    { text: `- Unpaid unplanned hours: ${String(pack.totals.unpaidUnplannedHours)}` },
    { text: `- Paid unplanned hours: ${String(pack.totals.paidUnplannedHours)}` },
    { text: `- Total unplanned hours: ${String(pack.totals.totalUnplannedHours)}`, spaceAfter: 10 },
    { text: 'Scope & Change Events', isBold: true, size: 12, spaceAfter: 3 },
  ];

  if (pack.events.length === 0) {
    lines.push({ text: '- No events recorded in this date range.' });
  } else {
    for (const ev of pack.events) {
      const details: string[] = [`[${ev.timestampIso}]`, ev.type, ev.summary];
      if (ev.quote) {
        details.push(`Quote: "${ev.quote}"`);
      }
      if (ev.rateUsed !== undefined) {
        details.push(`Rate: ${pack.currency} ${String(ev.rateUsed)}/hr`);
      }
      if (ev.amount !== undefined) {
        details.push(`Amount: ${pack.currency} ${String(ev.amount)}`);
      }
      lines.push({ text: `- ${details.join(' | ')}`, spaceAfter: 3 });
    }
  }

  return lines;
}

export function createDefaultExporterHooks(): DocumentExporterHooks {
  return {
    loadPdfBriefExporter() {
      return Promise.resolve(async (brief: ComposedBriefDocument): Promise<Uint8Array> =>
        renderStructuredPdf(buildBriefPdfLines(brief)),
      );
    },

    loadPdfEvidenceExporter() {
      return Promise.resolve(async (pack: EvidencePackDocument): Promise<Uint8Array> =>
        renderStructuredPdf(buildEvidencePdfLines(pack)),
      );
    },

    async loadDocxBriefExporter() {
      const { Document, HeadingLevel, Packer, Paragraph, TextRun } = await import('docx');

      return async (brief: ComposedBriefDocument): Promise<Uint8Array> => {
        const makeSection = (title: string, items: string[], fallback = 'To be confirmed') => [
          new Paragraph({
            text: title,
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 240, after: 80 },
          }),
          ...(items.length > 0
            ? items.map((item) => new Paragraph({ text: item, bullet: { level: 0 } }))
            : [new Paragraph({ text: fallback })]),
        ];

        const doc = new Document({
          sections: [
            {
              children: [
                new Paragraph({
                  text: `Project Brief: ${brief.projectTitle}`,
                  heading: HeadingLevel.HEADING_1,
                  spacing: { after: 120 },
                }),
                new Paragraph({
                  children: [
                    new TextRun({ text: 'Client: ', bold: true }),
                    new TextRun({ text: brief.clientLabel }),
                  ],
                }),
                new Paragraph({
                  children: [
                    new TextRun({ text: 'Quote readiness: ', bold: true }),
                    new TextRun({ text: brief.readiness.replace(/_/g, ' ') }),
                  ],
                  spacing: { after: 120 },
                }),
                ...makeSection('Confirmed Scope', brief.scopeConfirmed),
                ...makeSection('Confirmed Payment', brief.paymentConfirmed),
                ...makeSection('Timeline', brief.timeline ? [brief.timeline] : []),
                ...makeSection('Client Responsibilities', brief.clientResponsibilities),
                ...makeSection('Style', brief.styleNotes ? [brief.styleNotes] : []),
                ...makeSection('Other (Revisions, Hosting, Domain, Sign-off)', brief.otherNotes),
                ...makeSection(
                  'Questions for Client',
                  brief.questions.map(
                    (q, idx) =>
                      `${String(idx + 1)}. ${q.question}${q.impactsPriceOrDate ? ' (affects price/date)' : ''}`,
                  ),
                  'None',
                ),
              ],
            },
          ],
        });

        const blob = await Packer.toBlob(doc);
        const bytes = await blob.arrayBuffer();
        return new Uint8Array(bytes);
      };
    },
  };
}
