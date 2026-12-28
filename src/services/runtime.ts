import type { DexieOptions } from 'dexie';
import {
  DEFAULT_EXPORT_DOCUMENT_OPTIONS,
  OUT_OF_SCOPE_DISPOSITION,
  buildOfflineAuditQrPayload,
  buildWhatsAppBriefTemplate,
  computeScopeHealthCounts,
  deriveProposalSummary,
  detectIndicScripts,
  extractUnresolvedRisks,
  getBilingualSectionLabels,
  resolveEffectiveBilingualLang,
  runExportPreFlightPiiCheck,
  type BilingualSecondLanguage,
  type CoBrandingConfig,
  type ExportAudienceMode,
  type ExportConfidenceEntry,
  type ExportDocumentOptions,
  type ExportDroppedClaim,
  type ExportPreFlightPiiResult,
  type ProvenanceEntry,
  type WhatsAppBriefInput,
} from '@/core/export-enhancements';
import type { EncryptedPayload } from '@/infra/crypto';
import { createDefaultExporterHooks, createDefaultParserHooks } from '@/infra/document-adapters';
import {
  ExporterNotAvailableError,
  exportBriefToDocx,
  exportBriefToMarkdown,
  exportBriefToPdf,
  exportBriefToPlainText,
  exportChangeOrderToPdf,
  exportEvidencePackToDocx,
  exportEvidencePackToPdf,
  formatEvidencePackMarkdown,
  registerDocumentExporters,
  type ChangeOrderApproverEntry,
  type ChangeOrderDocument,
  type ComposedBriefDocument,
  type DocumentExporterHooks,
  type EvidencePackDocument,
} from '@/infra/exporters';
import {
  ParserNotAvailableError,
  parseRequestInput,
  registerDocumentParsers,
  type BinaryFileLike,
  type DocumentParserHooks,
  type ImportedRequestPayload,
  type WhatsAppParseResult,
} from '@/infra/parsers';
import {
  createStore,
  type AuditEventType,
  type BrieforaStore,
  type ChangeRequestStatus,
  type DecryptedAuditEvent,
  type DecryptedChangeRequest,
  type DecryptedClaim,
  type DecryptedProject,
  type DecryptedRequest,
  type DecryptedSnapshot,
  type DeviceStyleProfileRow,
  type EditSignals,
  type RequestSourceType,
  type SnapshotClaimEntry,
  type SnapshotSource,
} from '@/infra/store';
import {
  CO_BRANDING_STORAGE_KEY,
  MAX_STUDIO_LOGO_BYTES,
  MAX_STUDIO_NAME_LENGTH,
  PNG_DATA_URL_PREFIX,
  clearCoBrandingConfig,
  readCoBrandingConfig,
  validateStudioLogoFile,
  writeCoBrandingConfig,
} from './co-branding';

/**
 * UI runtime bridge over infrastructure store, parsers, and exporters (Fig 10).
 * Governing spec: BP §7 (F01, F02, F03, F13, F14, F21), §14.1, §15, §19; Fig 10.
 * Allows `src/ui/**` to remain decoupled from `src/infra/*` and `src/core/*`.
 */

export {
  CO_BRANDING_STORAGE_KEY,
  DEFAULT_EXPORT_DOCUMENT_OPTIONS,
  ExporterNotAvailableError,
  MAX_STUDIO_LOGO_BYTES,
  MAX_STUDIO_NAME_LENGTH,
  OUT_OF_SCOPE_DISPOSITION,
  PNG_DATA_URL_PREFIX,
  ParserNotAvailableError,
  buildOfflineAuditQrPayload,
  buildWhatsAppBriefTemplate,
  clearCoBrandingConfig,
  computeScopeHealthCounts,
  deriveProposalSummary,
  detectIndicScripts,
  extractUnresolvedRisks,
  getBilingualSectionLabels,
  resolveEffectiveBilingualLang,
  readCoBrandingConfig,
  runExportPreFlightPiiCheck,
  validateStudioLogoFile,
  writeCoBrandingConfig,
  type AuditEventType,
  type BilingualSecondLanguage,
  type BinaryFileLike,
  type BrieforaStore,
  type ChangeOrderApproverEntry,
  type ChangeOrderDocument,
  type ChangeRequestStatus,
  type CoBrandingConfig,
  type ComposedBriefDocument,
  type DecryptedAuditEvent,
  type DecryptedChangeRequest,
  type DecryptedClaim,
  type DecryptedProject,
  type DecryptedRequest,
  type DecryptedSnapshot,
  type DeviceStyleProfileRow,
  type DocumentExporterHooks,
  type DocumentParserHooks,
  type EditSignals,
  type EncryptedPayload,
  type EvidencePackDocument,
  type ExportAudienceMode,
  type ExportConfidenceEntry,
  type ExportDocumentOptions,
  type ExportDroppedClaim,
  type ExportPreFlightPiiResult,
  type ImportedRequestPayload,
  type ProvenanceEntry,
  type RequestSourceType,
  type SnapshotClaimEntry,
  type SnapshotSource,
  type WhatsAppBriefInput,
  type WhatsAppParseResult,
};

export type BriefExportFormat = 'md' | 'txt' | 'pdf' | 'docx';

export interface ExportedBriefFile {
  filename: string;
  mimeType: string;
  content: string | Uint8Array;
}

export interface ClipboardWriter {
  writeText(text: string): Promise<void>;
}

/**
 * F01/F02: createAppStore — Creates an encrypted Dexie IndexedDB store instance for the UI runtime.
 */
export function createAppStore(config?: {
  dbName?: string;
  dexieOptions?: DexieOptions;
}): BrieforaStore {
  return createStore(config);
}

/**
 * F03: registerRuntimeParsers — Registers lazy-loaded PDF/DOCX parser adapters for runtime file imports.
 */
export function registerRuntimeParsers(hooks: DocumentParserHooks): void {
  registerDocumentParsers(hooks);
}

/**
 * F14/F21: registerRuntimeExporters — Registers lazy-loaded DOCX/PDF exporter adapters.
 */
export function registerRuntimeExporters(hooks: DocumentExporterHooks): void {
  registerDocumentExporters(hooks);
}

/**
 * F03/F14/F21: registerDefaultDocumentAdapters — Registers Briefora's built-in lazy-loaded
 * `pdfjs-dist`, `mammoth`, `pdf-lib`, and `docx` adapters via dynamic `import()`.
 */
export function registerDefaultDocumentAdapters(): void {
  registerDocumentParsers(createDefaultParserHooks());
  registerDocumentExporters(createDefaultExporterHooks());
}

/**
 * F03: parseUploadedRequestFile — Parses pasted text or uploaded `.txt`/`.pdf`/`.docx` files via `@/infra/parsers`.
 */
export async function parseUploadedRequestFile(
  input: string | BinaryFileLike,
  options?: {
    sourceType?: RequestSourceType;
    freelancerNames?: string[];
    clientNames?: string[];
    hooks?: DocumentParserHooks;
  },
): Promise<ImportedRequestPayload> {
  return parseRequestInput(input, options);
}

/**
 * F14: exportBriefMarkdownText — Formats a composed brief as Markdown.
 */
export function exportBriefMarkdownText(
  brief: ComposedBriefDocument,
  options?: Partial<ExportDocumentOptions>,
): string {
  return exportBriefToMarkdown(brief, options);
}

/**
 * F13: exportBriefPlainText — Formats a composed brief as clipboard/WhatsApp plain text.
 */
export function exportBriefPlainText(
  brief: ComposedBriefDocument,
  options?: Partial<ExportDocumentOptions>,
): string {
  return exportBriefToPlainText(brief, options);
}

/**
 * F21: formatEvidenceMarkdown — Formats an evidence pack as Markdown.
 */
export function formatEvidenceMarkdown(
  pack: EvidencePackDocument,
  options?: Partial<ExportDocumentOptions>,
): string {
  return formatEvidencePackMarkdown(pack, options);
}

/**
 * F21: exportEvidencePdf — Exports an evidence pack to PDF via lazy-loaded adapter.
 */
export async function exportEvidencePdf(
  pack: EvidencePackDocument,
  hooks?: DocumentExporterHooks,
  options?: Partial<ExportDocumentOptions>,
): Promise<Uint8Array> {
  return exportEvidencePackToPdf(pack, hooks, options);
}

/**
 * F21: exportEvidencePackDocument — Exports an evidence pack PDF with filename and MIME metadata.
 */
export async function exportEvidencePackDocument(
  pack: EvidencePackDocument,
  options?: Partial<ExportDocumentOptions>,
  hooks?: DocumentExporterHooks,
): Promise<ExportedBriefFile> {
  const baseName = sanitizeFilenameBase(pack.projectName);
  const bytes = await exportEvidencePackToPdf(pack, hooks, options);
  return {
    filename: `${baseName}-evidence.pdf`,
    mimeType: 'application/pdf',
    content: bytes,
  };
}

/**
 * F21: exportEvidencePackDocxDocument — Exports an evidence pack DOCX with filename and MIME metadata.
 */
export async function exportEvidencePackDocxDocument(
  pack: EvidencePackDocument,
  options?: Partial<ExportDocumentOptions>,
  hooks?: DocumentExporterHooks,
): Promise<ExportedBriefFile> {
  const baseName = sanitizeFilenameBase(pack.projectName);
  const bytes = await exportEvidencePackToDocx(pack, hooks, options);
  return {
    filename: `${baseName}-evidence.docx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    content: bytes,
  };
}

/**
 * F28: exportChangeOrderPdf — Exports a governed change order PDF with watermark, QR, and options.
 */
export async function exportChangeOrderPdf(
  order: ChangeOrderDocument,
  options?: Partial<ExportDocumentOptions>,
  hooks?: DocumentExporterHooks,
): Promise<ExportedBriefFile> {
  const baseName = sanitizeFilenameBase(order.id);
  const bytes = await exportChangeOrderToPdf(order, options, hooks);
  return {
    filename: `${baseName}-change-order.pdf`,
    mimeType: 'application/pdf',
    content: bytes,
  };
}

function sanitizeFilenameBase(title: string): string {
  const trimmed = title.trim();
  if (/^(?:general chats|unsaved chat|independent)$/i.test(trimmed)) {
    return 'project-brief';
  }
  const cleaned = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'project-brief';
}

function formatFilenameDate(isoOrDate?: string | number | Date): string {
  const d = isoOrDate === undefined ? new Date() : new Date(isoOrDate);
  const ts = d.getTime();
  const safe = Number.isFinite(ts) ? d : new Date();
  const yyyy = String(safe.getFullYear());
  const mm = String(safe.getMonth() + 1).padStart(2, '0');
  const dd = String(safe.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * F14: exportBriefDocument — Exports a brief as Markdown, plain text, DOCX, or PDF via `@/infra/exporters`.
 */
export async function exportBriefDocument(
  format: BriefExportFormat,
  brief: ComposedBriefDocument,
  hooks?: DocumentExporterHooks,
  options?: Partial<ExportDocumentOptions>,
): Promise<ExportedBriefFile> {
  const baseName = sanitizeFilenameBase(brief.projectTitle);
  const kind = options?.proposalMode ? 'proposal' : 'brief';
  const versionSuffix =
    options?.snapshotVersion !== undefined ? `-v${String(options.snapshotVersion)}` : '-v1';
  const dateSuffix = formatFilenameDate(options?.generatedAtIso);
  const fileStem = `${baseName}-${kind}${versionSuffix}-${dateSuffix}`;

  if (format === 'md') {
    return {
      filename: `${fileStem}.md`,
      mimeType: 'text/markdown;charset=utf-8',
      content: exportBriefToMarkdown(brief, options),
    };
  }

  if (format === 'txt') {
    return {
      filename: `${fileStem}.txt`,
      mimeType: 'text/plain;charset=utf-8',
      content: exportBriefToPlainText(brief, options),
    };
  }

  if (format === 'docx') {
    const bytes = await exportBriefToDocx(brief, hooks, options);
    return {
      filename: `${fileStem}.docx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      content: bytes,
    };
  }

  const bytes = await exportBriefToPdf(brief, hooks, options);
  return {
    filename: `${fileStem}.pdf`,
    mimeType: 'application/pdf',
    content: bytes,
  };
}

/**
 * F13: copyTextToClipboard — Copies plain text to the device clipboard.
 */
export async function copyTextToClipboard(
  text: string,
  clipboard?: ClipboardWriter,
): Promise<void> {
  const nav =
    typeof navigator !== 'undefined' ? (navigator as { clipboard?: ClipboardWriter }) : undefined;
  const writer = clipboard ?? nav?.clipboard;

  if (!writer || typeof writer.writeText !== 'function') {
    throw new Error('Clipboard API is unavailable in this browser context.');
  }

  await writer.writeText(text);
}

/**
 * F14: downloadFileInBrowser — Triggers a local browser file download without network transmission.
 */
export function downloadFileInBrowser(
  filename: string,
  content: string | Uint8Array,
  mimeType: string,
): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return false;
  }

  const blobPart: BlobPart = typeof content === 'string' ? content : new Uint8Array(content);
  const blob = new Blob([blobPart], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);

  try {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return true;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
