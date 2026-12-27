import type { IntakeErrorCode, NormalizedIntakeMessage } from '@/core/intake/types';
import type { RequestSourceType } from './store';

/**
 * Request input parsers (pasted text, WhatsApp .txt export, Slack JSON, .eml/.mbox,
 * and lazy-loaded PDF/DOCX hooks).
 * Governing spec: BP §7 (F03), §19, §21; Round 3 Stage 2 (F33, F34); Fig 10.
 * Heavy PDF/DOCX libraries are lazy-loaded via registered/injected adapters to keep initial bundle < 250 KB gzipped.
 */

export type ChatLineRole = 'client' | 'freelancer' | 'unknown';

export interface ParsedChatLine {
  timestamp: string;
  sender: string;
  role: ChatLineRole;
  text: string;
}

export interface WhatsAppParseResult {
  isWhatsAppFormat: boolean;
  lines: ParsedChatLine[];
  senders: string[];
  clientText: string;
  freelancerText: string;
  fullText: string;
}

export interface ImportedRequestPayload {
  sourceType: RequestSourceType;
  plainText: string;
  whatsapp?: WhatsAppParseResult;
  intakeChannel?: 'slack' | 'email';
  intakeMessages?: NormalizedIntakeMessage[];
  ignoredFieldsCount?: number;
}

export class IntakeImportError extends Error {
  readonly code: IntakeErrorCode;

  constructor(code: IntakeErrorCode, message: string) {
    super(message);
    this.name = 'IntakeImportError';
    this.code = code;
  }
}

export interface BinaryFileLike {
  name: string;
  text?: () => Promise<string>;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

export type PdfExtractFn = (buffer: ArrayBuffer) => Promise<string>;
export type DocxExtractFn = (buffer: ArrayBuffer) => Promise<string>;

export interface DocumentParserHooks {
  loadPdfExtractor?: () => Promise<PdfExtractFn>;
  loadDocxExtractor?: () => Promise<DocxExtractFn>;
}

export class ParserNotAvailableError extends Error {
  constructor(format: 'pdf' | 'docx') {
    super(
      `Lazy ${format.toUpperCase()} parser module is not registered yet (BP §19 lazy-load hook).`,
    );
    this.name = 'ParserNotAvailableError';
  }
}

let registeredHooks: DocumentParserHooks = {};

/**
 * Registers lazy-load factories for heavy PDF/DOCX parsers (e.g. pdfjs-dist / mammoth in P8).
 */
export function registerDocumentParsers(hooks: DocumentParserHooks): void {
  registeredHooks = { ...registeredHooks, ...hooks };
}

// iOS / Desktop WhatsApp format: [12/04/26, 10:30:15 AM] Sender Name: message
const IOS_WHATSAPP_LINE =
  /^\[(\d{1,4}[./-]\d{1,2}[./-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:[\s\u202f\u00a0]?[AaPp][Mm])?)\]\s+([^:]+):\s*(.*)$/;

// Android WhatsApp format: 12/04/26, 10:30 - Sender Name: message  OR  12/04/2026, 10:30 pm - Sender Name: message
const ANDROID_WHATSAPP_LINE =
  /^(\d{1,4}[./-]\d{1,2}[./-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:[\s\u202f\u00a0]?[AaPp][Mm])?)\s+[-–]\s+([^:]+):\s*(.*)$/;

// System message lines (no colon after sender): e.g. "12/04/26, 10:30 - Messages and calls are end-to-end encrypted."
const WHATSAPP_SYSTEM_LINE =
  /^(?:\[\d{1,4}[./-]\d{1,2}[./-]\d{2,4},?\s+\d{1,2}:\d{2}[^\]]*\]|\d{1,4}[./-]\d{1,2}[./-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:[\s\u202f\u00a0]?[AaPp][Mm])?\s+[-–])\s+/;

function normalizeSenderName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Parses a WhatsApp `.txt` chat export and separates client lines from freelancer lines (F03).
 */
export function parseWhatsAppExport(
  rawText: string,
  options?: { freelancerNames?: string[]; clientNames?: string[] },
): WhatsAppParseResult {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');

  const freelancerSet = new Set((options?.freelancerNames ?? []).map(normalizeSenderName));
  const clientSet = new Set((options?.clientNames ?? []).map(normalizeSenderName));

  const lines: ParsedChatLine[] = [];
  const senderOrder: string[] = [];
  const senderSeen = new Set<string>();

  let currentLine: ParsedChatLine | null = null;
  let matchedChatHeaders = 0;

  for (const rawLine of rawLines) {
    const cleanLine = rawLine.replace(/^\uFEFF/, '');
    const iosMatch = IOS_WHATSAPP_LINE.exec(cleanLine);
    const androidMatch = iosMatch ? null : ANDROID_WHATSAPP_LINE.exec(cleanLine);
    const match = iosMatch ?? androidMatch;

    if (match) {
      matchedChatHeaders += 1;
      const timestamp = (match[1] ?? '').replace(/[\u202f\u00a0]/g, ' ').trim();
      const sender = (match[2] ?? '').trim();
      const text = (match[3] ?? '').trim();
      const senderKey = normalizeSenderName(sender);

      if (!senderSeen.has(senderKey)) {
        senderSeen.add(senderKey);
        senderOrder.push(sender);
      }

      let role: ChatLineRole = 'unknown';
      if (freelancerSet.has(senderKey)) {
        role = 'freelancer';
      } else if (clientSet.has(senderKey) || freelancerSet.size > 0) {
        role = 'client';
      }

      currentLine = { timestamp, sender, role, text };
      lines.push(currentLine);
      continue;
    }

    if (WHATSAPP_SYSTEM_LINE.test(cleanLine)) {
      currentLine = null;
      continue;
    }

    if (currentLine && cleanLine.trim().length > 0) {
      currentLine.text =
        currentLine.text.length > 0 ? `${currentLine.text}\n${cleanLine.trim()}` : cleanLine.trim();
    }
  }

  // If caller did not specify freelancerNames or clientNames, keep role as 'unknown' unless
  // exactly one sender exists, or leave caller to pick which sender is the freelancer.
  const isWhatsAppFormat = matchedChatHeaders > 0;
  const clientLines = lines.filter((l) => l.role === 'client').map((l) => l.text);
  const freelancerLines = lines.filter((l) => l.role === 'freelancer').map((l) => l.text);

  return {
    isWhatsAppFormat,
    lines,
    senders: senderOrder,
    clientText: clientLines.join('\n'),
    freelancerText: freelancerLines.join('\n'),
    fullText: isWhatsAppFormat ? lines.map((l) => l.text).join('\n') : rawText,
  };
}

/**
 * Parses pasted text or uploaded `.txt` / `.pdf` / `.docx` into plain text and sender tags (F03).
 */
export async function parseRequestInput(
  input: string | BinaryFileLike,
  options?: {
    sourceType?: RequestSourceType;
    freelancerNames?: string[];
    clientNames?: string[];
    hooks?: DocumentParserHooks;
  },
): Promise<ImportedRequestPayload> {
  if (typeof input === 'string') {
    const wa = parseWhatsAppExport(input, {
      ...(options?.freelancerNames !== undefined
        ? { freelancerNames: options.freelancerNames }
        : {}),
      ...(options?.clientNames !== undefined ? { clientNames: options.clientNames } : {}),
    });

    if (options?.sourceType === 'whatsapp' || wa.isWhatsAppFormat) {
      const preferredText =
        wa.clientText.length > 0 ? wa.clientText : wa.fullText.length > 0 ? wa.fullText : input;
      return {
        sourceType: 'whatsapp',
        plainText: preferredText,
        whatsapp: wa,
      };
    }

    return {
      sourceType: options?.sourceType ?? 'paste',
      plainText: input,
    };
  }

  const lowerName = input.name.toLowerCase();
  const hooks = options?.hooks ?? registeredHooks;

  if (lowerName.endsWith('.json')) {
    const [{ parseSlackExport }, buffer] = await Promise.all([
      import('@/core/intake/slack'),
      input.arrayBuffer(),
    ]);
    const bytes = new Uint8Array(buffer);
    const result = parseSlackExport(bytes);
    if (!result.ok) {
      throw new IntakeImportError(result.error.code, result.error.message);
    }
    return {
      sourceType: options?.sourceType ?? 'txt',
      plainText: result.messages.map((m) => m.text).join('\n\n'),
      intakeChannel: 'slack',
      intakeMessages: result.messages,
      ignoredFieldsCount: result.ignoredFieldsCount,
    };
  }

  if (lowerName.endsWith('.eml')) {
    const [{ parseEml }, buffer] = await Promise.all([
      import('@/core/intake/email'),
      input.arrayBuffer(),
    ]);
    const bytes = new Uint8Array(buffer);
    const result = parseEml(bytes);
    if (!result.ok) {
      throw new IntakeImportError(result.error.code, result.error.message);
    }
    return {
      sourceType: options?.sourceType ?? 'txt',
      plainText: result.messages.map((m) => m.text).join('\n\n'),
      intakeChannel: 'email',
      intakeMessages: result.messages,
      ignoredFieldsCount: result.ignoredFieldsCount,
    };
  }

  if (lowerName.endsWith('.mbox')) {
    const [{ parseMbox }, buffer] = await Promise.all([
      import('@/core/intake/email'),
      input.arrayBuffer(),
    ]);
    const bytes = new Uint8Array(buffer);
    const result = parseMbox(bytes);
    if (!result.ok) {
      throw new IntakeImportError(result.error.code, result.error.message);
    }
    return {
      sourceType: options?.sourceType ?? 'txt',
      plainText: result.messages.map((m) => m.text).join('\n\n'),
      intakeChannel: 'email',
      intakeMessages: result.messages,
      ignoredFieldsCount: result.ignoredFieldsCount,
    };
  }

  if (lowerName.endsWith('.txt')) {
    const [{ isBinaryPayload }, buffer] = await Promise.all([
      import('@/core/intake/types'),
      input.arrayBuffer(),
    ]);
    const bytes = new Uint8Array(buffer);
    if (isBinaryPayload(bytes)) {
      throw new IntakeImportError(
        'binary_input',
        `Unsupported binary file "${input.name}". Expected UTF-8 text content.`,
      );
    }
    const textContent = input.text ? await input.text() : new TextDecoder().decode(bytes);
    if (isBinaryPayload(textContent)) {
      throw new IntakeImportError(
        'binary_input',
        `Unsupported binary file "${input.name}". Expected UTF-8 text content.`,
      );
    }
    return parseRequestInput(textContent, {
      ...options,
      sourceType: options?.sourceType ?? 'txt',
    });
  }

  if (lowerName.endsWith('.pdf')) {
    if (!hooks.loadPdfExtractor) {
      throw new ParserNotAvailableError('pdf');
    }
    const extractPdf = await hooks.loadPdfExtractor();
    const buffer = await input.arrayBuffer();
    const plainText = await extractPdf(buffer);
    return { sourceType: 'pdf', plainText };
  }

  if (lowerName.endsWith('.docx')) {
    if (!hooks.loadDocxExtractor) {
      throw new ParserNotAvailableError('docx');
    }
    const extractDocx = await hooks.loadDocxExtractor();
    const buffer = await input.arrayBuffer();
    const plainText = await extractDocx(buffer);
    return { sourceType: 'docx', plainText };
  }

  const [{ isBinaryPayload }, buffer] = await Promise.all([
    import('@/core/intake/types'),
    input.arrayBuffer(),
  ]);
  const probeBytes = new Uint8Array(buffer);
  if (isBinaryPayload(probeBytes)) {
    throw new IntakeImportError(
      'binary_input',
      `Unsupported binary file "${input.name}". Expected .txt, .json (Slack), .eml, .mbox, .pdf, or .docx.`,
    );
  }

  throw new IntakeImportError(
    'unsupported_format',
    `Unsupported file type for "${input.name}". Expected .txt, .json (Slack), .eml, .mbox, .pdf, or .docx.`,
  );
}

/**
 * Alias for parseRequestInput covering multi-channel intake imports (F03, F33, F34).
 */
export const importRequest = parseRequestInput;
