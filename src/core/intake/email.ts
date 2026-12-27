/**
 * F34: parseEml, parseMbox, and unknown-format refusal helpers.
 * Governing spec: Round 3 Stage 2 (I-3), BP §14.1, Fig 10.
 *
 * - parseEml decodes From, Date, Subject, plain-text body; supports quoted-printable
 *   and base64 Content-Transfer-Encoding; selects text/plain from multipart; strips
 *   quoted reply lines beginning with ">"; does NOT parse HTML layout or attachment
 *   binaries (lists attachment filenames only).
 * - parseMbox splits strictly on valid mbox "From " separators and parses each
 *   message via parseEml; refuses corrupt/missing separators with ZERO partial messages.
 * - Unknown/binary formats are refused cleanly with a message and ZERO partial import.
 *
 * Pure TypeScript only — zero DOM, network, Node Buffer, or storage dependencies.
 */

import { parseSlackExport } from './slack';
import {
  decodeUtf8Bytes,
  isBinaryPayload,
  readTextPayload,
  type IntakeErrorCode,
  type IntakeParseResult,
  type NormalizedIntakeMessage,
} from './types';

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_LOOKUP = new Map<string, number>();
for (let i = 0; i < BASE64_ALPHABET.length; i += 1) {
  const ch = BASE64_ALPHABET[i];
  if (ch !== undefined) {
    BASE64_LOOKUP.set(ch, i);
  }
}

const VALID_MBOX_FROM_RE =
  /^From\s+\S+\s+(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}(?:\s+[+-]\d{4}|\s+[A-Z]{2,5})?\s+\d{4}\s*$/;

const VALID_HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const RFC2047_WORD_RE = /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g;
const QUOTED_LINE_RE = /^\s*>/;

function failEmail(
  code: IntakeErrorCode,
  message: string,
  line?: number,
  channel: 'email' | 'unknown' = 'email',
): IntakeParseResult {
  return {
    ok: false,
    channel,
    messages: [],
    error: {
      code,
      message,
      ...(line !== undefined ? { line } : {}),
    },
  };
}

function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function decodeBase64ToBytes(encoded: string): Uint8Array | null {
  const cleaned = encoded.replace(/\s+/g, '');
  if (cleaned.length === 0) {
    return new Uint8Array(0);
  }
  if (cleaned.length % 4 !== 0) {
    return null;
  }

  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i += 4) {
    const c0 = cleaned[i];
    const c1 = cleaned[i + 1];
    const c2 = cleaned[i + 2];
    const c3 = cleaned[i + 3];
    if (c0 === undefined || c1 === undefined || c2 === undefined || c3 === undefined) {
      return null;
    }
    const v0 = BASE64_LOOKUP.get(c0);
    const v1 = BASE64_LOOKUP.get(c1);
    if (v0 === undefined || v1 === undefined) {
      return null;
    }

    const pad2 = c2 === '=';
    const pad3 = c3 === '=';
    if (pad2 && !pad3) {
      return null;
    }
    if ((pad2 || pad3) && i + 4 < cleaned.length) {
      return null;
    }

    const v2 = pad2 ? 0 : BASE64_LOOKUP.get(c2);
    const v3 = pad3 ? 0 : BASE64_LOOKUP.get(c3);
    if (v2 === undefined || v3 === undefined) {
      return null;
    }

    const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out.push((triple >> 16) & 0xff);
    if (!pad2) {
      out.push((triple >> 8) & 0xff);
    }
    if (!pad3) {
      out.push(triple & 0xff);
    }
  }

  return Uint8Array.from(out);
}

function decodeQuotedPrintableToBytes(input: string, underscoreAsSpace = false): Uint8Array {
  const normalized = normalizeLineEndings(input).replace(/=\n/g, '');
  const bytes: number[] = [];
  let i = 0;

  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === undefined) break;

    if (ch === '=' && i + 2 < normalized.length) {
      const hex = normalized.slice(i + 1, i + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(Number.parseInt(hex, 16));
        i += 3;
        continue;
      }
    }

    if (underscoreAsSpace && ch === '_') {
      bytes.push(0x20);
      i += 1;
      continue;
    }

    const code = normalized.charCodeAt(i);
    if (code <= 0x7f) {
      bytes.push(code);
    } else {
      // Preserve non-ASCII characters already present in decoded UTF-8 strings.
      const encoded = encodeUtf8Char(normalized, i);
      for (const b of encoded.bytes) {
        bytes.push(b);
      }
      i = encoded.nextIndex;
      continue;
    }
    i += 1;
  }

  return Uint8Array.from(bytes);
}

function encodeUtf8Char(str: string, index: number): { bytes: number[]; nextIndex: number } {
  const cp = str.codePointAt(index);
  if (cp === undefined) {
    return { bytes: [], nextIndex: index + 1 };
  }
  const nextIndex = cp > 0xffff ? index + 2 : index + 1;
  if (cp <= 0x7f) return { bytes: [cp], nextIndex };
  if (cp <= 0x7ff) return { bytes: [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)], nextIndex };
  if (cp <= 0xffff) {
    return {
      bytes: [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)],
      nextIndex,
    };
  }
  return {
    bytes: [
      0xf0 | (cp >> 18),
      0x80 | ((cp >> 12) & 0x3f),
      0x80 | ((cp >> 6) & 0x3f),
      0x80 | (cp & 0x3f),
    ],
    nextIndex,
  };
}

function decodeBytesToText(bytes: Uint8Array, charset: string): string {
  const lower = charset.trim().toLowerCase();
  if (lower === 'iso-8859-1' || lower === 'latin1' || lower === 'latin-1') {
    let out = '';
    for (const byte of bytes) {
      out += String.fromCharCode(byte);
    }
    return out;
  }
  const utf8 = decodeUtf8Bytes(bytes);
  if (utf8 !== null) {
    return utf8;
  }
  let fallback = '';
  for (const byte of bytes) {
    fallback += String.fromCharCode(byte);
  }
  return fallback;
}

function decodeRfc2047Header(value: string): string {
  const collapsed = value.replace(/(\?=)\s+(=\?)/g, '$1$2');
  return collapsed.replace(
    RFC2047_WORD_RE,
    (full: string, charset: string, encoding: string, payload: string) => {
      const mode = encoding.toLowerCase();
      if (mode === 'b') {
        const bytes = decodeBase64ToBytes(payload);
        if (bytes === null) return full;
        return decodeBytesToText(bytes, charset);
      }
      if (mode === 'q') {
        const bytes = decodeQuotedPrintableToBytes(payload, true);
        return decodeBytesToText(bytes, charset);
      }
      return full;
    },
  );
}

interface ParsedHeaders {
  headers: Map<string, string>;
  body: string;
}

function splitHeadersAndBody(rawNormalized: string): ParsedHeaders | null {
  const separatorIndex = rawNormalized.indexOf('\n\n');
  const headerBlock = separatorIndex >= 0 ? rawNormalized.slice(0, separatorIndex) : rawNormalized;
  const body = separatorIndex >= 0 ? rawNormalized.slice(separatorIndex + 2) : '';

  const lines = headerBlock.split('\n');
  const headers = new Map<string, string>();
  let currentKey: string | null = null;

  for (const line of lines) {
    if (line.length === 0) {
      break;
    }
    if ((line.startsWith(' ') || line.startsWith('\t')) && currentKey !== null) {
      const prev = headers.get(currentKey) ?? '';
      headers.set(currentKey, `${prev} ${line.trim()}`.trim());
      continue;
    }
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) {
      return null;
    }
    const name = line.slice(0, colonIdx).trim();
    if (!VALID_HEADER_NAME_RE.test(name)) {
      return null;
    }
    const value = line.slice(colonIdx + 1).trim();
    const key = name.toLowerCase();
    const existing = headers.get(key);
    headers.set(key, existing !== undefined ? `${existing}, ${value}` : value);
    currentKey = key;
  }

  if (headers.size === 0) {
    return null;
  }

  return { headers, body };
}

function extractHeaderParam(headerValue: string, paramName: string): string | undefined {
  const re = new RegExp(`;\\s*${paramName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^;\\s]+))`, 'i');
  const match = re.exec(headerValue);
  if (!match) return undefined;
  const raw = match[1] ?? match[2] ?? match[3];
  return raw !== undefined ? raw.trim() : undefined;
}

function getMimeType(contentTypeHeader: string | undefined): string {
  if (contentTypeHeader === undefined || contentTypeHeader.trim().length === 0) {
    return 'text/plain';
  }
  const semi = contentTypeHeader.indexOf(';');
  const raw = semi >= 0 ? contentTypeHeader.slice(0, semi) : contentTypeHeader;
  return raw.trim().toLowerCase();
}

function sanitizeAttachmentFilename(raw: string): string {
  const decoded = decodeRfc2047Header(raw).trim();
  const base = decoded.split(/[\\/]/).pop() ?? decoded;
  return base.trim();
}

function decodeBodyByTransferEncoding(
  body: string,
  transferEncodingHeader: string | undefined,
  charset: string,
): { ok: true; text: string } | { ok: false; message: string } {
  const enc = (transferEncodingHeader ?? '7bit').trim().toLowerCase();

  if (enc === 'quoted-printable') {
    const bytes = decodeQuotedPrintableToBytes(body, false);
    return { ok: true, text: decodeBytesToText(bytes, charset) };
  }

  if (enc === 'base64') {
    const bytes = decodeBase64ToBytes(body);
    if (bytes === null) {
      return { ok: false, message: 'Malformed base64 Content-Transfer-Encoding payload.' };
    }
    return { ok: true, text: decodeBytesToText(bytes, charset) };
  }

  return { ok: true, text: body };
}

interface ExtractedMimeContent {
  plainText: string | null;
  attachments: string[];
  ignoredPartsCount: number;
}

function splitMultipartParts(body: string, boundary: string): string[] | null {
  const delimiter = `--${boundary}`;
  const closeDelimiter = `--${boundary}--`;
  const lines = normalizeLineEndings(body).split('\n');

  const parts: string[] = [];
  let inPart = false;
  let current: string[] = [];
  let sawDelimiter = false;

  for (const line of lines) {
    const trimmedEnd = line.trimEnd();
    if (trimmedEnd === closeDelimiter) {
      if (inPart) {
        parts.push(current.join('\n'));
      }
      sawDelimiter = true;
      break;
    }
    if (trimmedEnd === delimiter) {
      if (inPart) {
        parts.push(current.join('\n'));
      }
      current = [];
      inPart = true;
      sawDelimiter = true;
      continue;
    }
    if (inPart) {
      current.push(line);
    }
  }

  if (!sawDelimiter) {
    return null;
  }

  return parts;
}

function extractMimeEntity(
  headers: Map<string, string>,
  body: string,
): { ok: true; value: ExtractedMimeContent } | { ok: false; message: string } {
  const contentType = headers.get('content-type');
  const mimeType = getMimeType(contentType);
  const disposition = headers.get('content-disposition') ?? '';
  const lowerDisp = disposition.toLowerCase();
  const isAttachment =
    lowerDisp.startsWith('attachment') ||
    (extractHeaderParam(disposition, 'filename') !== undefined && mimeType !== 'multipart/mixed');

  const attachmentName =
    extractHeaderParam(disposition, 'filename') ??
    (contentType !== undefined ? extractHeaderParam(contentType, 'name') : undefined);

  if (isAttachment || (attachmentName !== undefined && !mimeType.startsWith('text/plain'))) {
    const safeName = attachmentName !== undefined ? sanitizeAttachmentFilename(attachmentName) : '';
    return {
      ok: true,
      value: {
        plainText: null,
        attachments: safeName.length > 0 ? [safeName] : [],
        ignoredPartsCount: 1,
      },
    };
  }

  if (mimeType.startsWith('multipart/')) {
    const boundary =
      contentType !== undefined ? extractHeaderParam(contentType, 'boundary') : undefined;
    if (boundary === undefined || boundary.length === 0) {
      return { ok: false, message: 'Multipart email is missing a boundary parameter.' };
    }
    const rawParts = splitMultipartParts(body, boundary);
    if (rawParts === null) {
      return { ok: false, message: `Multipart email boundary "--${boundary}" was not found.` };
    }

    let plainText: string | null = null;
    const attachments: string[] = [];
    let ignoredPartsCount = 0;

    for (const part of rawParts) {
      const parsedPart = splitHeadersAndBody(part);
      if (parsedPart === null) {
        continue;
      }
      const sub = extractMimeEntity(parsedPart.headers, parsedPart.body);
      if (!sub.ok) {
        return sub;
      }
      if (plainText === null && sub.value.plainText !== null) {
        plainText = sub.value.plainText;
      }
      attachments.push(...sub.value.attachments);
      ignoredPartsCount += sub.value.ignoredPartsCount;
    }

    return { ok: true, value: { plainText, attachments, ignoredPartsCount } };
  }

  if (mimeType === 'text/plain') {
    const charset =
      (contentType !== undefined ? extractHeaderParam(contentType, 'charset') : undefined) ??
      'utf-8';
    const decoded = decodeBodyByTransferEncoding(
      body,
      headers.get('content-transfer-encoding'),
      charset,
    );
    if (!decoded.ok) {
      return decoded;
    }
    return {
      ok: true,
      value: {
        plainText: decoded.text,
        attachments: [],
        ignoredPartsCount: 0,
      },
    };
  }

  // Explicitly ignore HTML layout (text/html) and any non-text binary parts.
  return {
    ok: true,
    value: {
      plainText: null,
      attachments: attachmentName !== undefined ? [sanitizeAttachmentFilename(attachmentName)] : [],
      ignoredPartsCount: 1,
    },
  };
}

function stripQuotedReplyLines(text: string): string {
  const lines = normalizeLineEndings(text).split('\n');
  const kept = lines.filter((line) => !QUOTED_LINE_RE.test(line));
  return kept.join('\n').trim();
}

function parseEmailDateToIso(dateHeader: string | undefined): string {
  if (dateHeader === undefined || dateHeader.trim().length === 0) {
    return '';
  }
  const parsed = Date.parse(dateHeader.trim());
  if (Number.isNaN(parsed)) {
    return dateHeader.trim();
  }
  return new Date(parsed).toISOString();
}

function stripAngleBrackets(value: string): string {
  return value
    .trim()
    .replace(/^<+|>+$/g, '')
    .trim();
}

export interface ParseEmlOptions {
  id?: string;
  index?: number;
}

/**
 * F34: Parse a single RFC 5322 `.eml` email message into a normalized record.
 * Supports quoted-printable and base64 Transfer-Encoding, multipart `text/plain`
 * selection, `>` quoted-line stripping, and attachment filename extraction only.
 */
export function parseEml(
  raw: string | Uint8Array,
  options: ParseEmlOptions = {},
): IntakeParseResult {
  const text = readTextPayload(raw);
  if (text === null) {
    return failEmail('binary_input', 'Email input appears to be binary or invalid UTF-8.');
  }

  const normalized = normalizeLineEndings(text).replace(/^\n+/, '');
  if (normalized.trim().length === 0) {
    return failEmail('empty_input', 'Email input is empty.');
  }

  const split = splitHeadersAndBody(normalized);
  if (split === null) {
    return failEmail(
      'invalid_format',
      'Malformed .eml input: invalid or missing RFC 5322 headers.',
    );
  }

  const fromRaw = split.headers.get('from');
  const dateRaw = split.headers.get('date');
  const subjectRaw = split.headers.get('subject');
  if (fromRaw === undefined && dateRaw === undefined && subjectRaw === undefined) {
    return failEmail(
      'invalid_format',
      'Malformed .eml input: expected at least one of From, Date, or Subject headers.',
    );
  }

  const extracted = extractMimeEntity(split.headers, split.body);
  if (!extracted.ok) {
    return failEmail('invalid_format', extracted.message);
  }

  const messageIdRaw = split.headers.get('message-id');
  const id =
    options.id ??
    (messageIdRaw !== undefined && messageIdRaw.trim().length > 0
      ? `email:${stripAngleBrackets(messageIdRaw)}`
      : `email:${String(options.index ?? 0)}`);

  const inReplyTo = split.headers.get('in-reply-to');
  const references = split.headers.get('references');
  const threadId =
    inReplyTo !== undefined && inReplyTo.trim().length > 0
      ? stripAngleBrackets(inReplyTo)
      : references !== undefined && references.trim().length > 0
        ? stripAngleBrackets(references.split(/\s+/)[0] ?? '')
        : undefined;

  const sender = fromRaw !== undefined ? decodeRfc2047Header(fromRaw).trim() : '';
  const subject = subjectRaw !== undefined ? decodeRfc2047Header(subjectRaw).trim() : undefined;
  const timestamp = parseEmailDateToIso(dateRaw);
  const bodyText = stripQuotedReplyLines(extracted.value.plainText ?? '');

  const message: NormalizedIntakeMessage = {
    id,
    channel: 'email',
    sender,
    timestamp,
    ...(subject !== undefined ? { subject } : {}),
    ...(threadId !== undefined && threadId.length > 0 ? { threadId } : {}),
    ...(extracted.value.attachments.length > 0 ? { attachments: extracted.value.attachments } : {}),
    text: bodyText,
  };

  return {
    ok: true,
    channel: 'email',
    messages: [message],
    ignoredFieldsCount: extracted.value.ignoredPartsCount,
  };
}

/**
 * F34: Parse an mbox email archive strictly by valid `From ` separators.
 * Refuses corrupt or missing separators with a clear error and ZERO partial messages.
 */
export function parseMbox(raw: string | Uint8Array): IntakeParseResult {
  const text = readTextPayload(raw);
  if (text === null) {
    return failEmail('binary_input', 'Mbox archive appears to be binary or invalid UTF-8.');
  }

  const normalized = normalizeLineEndings(text);
  if (normalized.trim().length === 0) {
    return failEmail('empty_input', 'Mbox archive is empty.');
  }

  const lines = normalized.split('\n');
  let firstNonEmptyIdx = 0;
  while (firstNonEmptyIdx < lines.length && (lines[firstNonEmptyIdx] ?? '').trim().length === 0) {
    firstNonEmptyIdx += 1;
  }

  const firstLine = lines[firstNonEmptyIdx] ?? '';
  if (!VALID_MBOX_FROM_RE.test(firstLine)) {
    return failEmail(
      'corrupt_separator',
      'Invalid or missing mbox "From " separator at start of archive.',
      firstNonEmptyIdx + 1,
    );
  }

  const chunks: { startLine: number; content: string }[] = [];
  let currentStart = firstNonEmptyIdx + 2;
  let currentLines: string[] = [];

  for (let i = firstNonEmptyIdx + 1; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (line.startsWith('From ')) {
      const prevLine = lines[i - 1] ?? '';
      if (VALID_MBOX_FROM_RE.test(line)) {
        chunks.push({ startLine: currentStart, content: currentLines.join('\n') });
        currentStart = i + 2;
        currentLines = [];
        continue;
      }
      // A line beginning with "From " immediately after a blank separator (or looking like a broken separator)
      // fails strict mbox validation instead of silently swallowing/corrupting messages.
      if (prevLine.trim().length === 0) {
        return failEmail(
          'corrupt_separator',
          `Corrupt mbox "From " separator at line ${String(i + 1)}.`,
          i + 1,
        );
      }
    }
    currentLines.push(line);
  }

  chunks.push({ startLine: currentStart, content: currentLines.join('\n') });

  const messages: NormalizedIntakeMessage[] = [];
  let ignoredFieldsCount = 0;

  for (let idx = 0; idx < chunks.length; idx += 1) {
    const chunk = chunks[idx];
    if (!chunk || chunk.content.trim().length === 0) {
      return failEmail(
        'corrupt_separator',
        `Empty mbox message section starting at line ${String(chunk?.startLine ?? 1)}.`,
        chunk?.startLine ?? 1,
      );
    }

    const parsed = parseEml(chunk.content, { index: idx });
    if (!parsed.ok) {
      return failEmail(
        parsed.error.code,
        `Mbox message #${String(idx + 1)} failed to parse: ${parsed.error.message}`,
        chunk.startLine,
      );
    }

    messages.push(...parsed.messages);
    ignoredFieldsCount += parsed.ignoredFieldsCount;
  }

  return {
    ok: true,
    channel: 'email',
    messages,
    ignoredFieldsCount,
  };
}

/**
 * Safely route an intake file by extension/format while refusing binary or unknown
 * formats with a clear error message and ZERO partial import.
 */
export function parseIntakeInput(raw: string | Uint8Array, filename?: string): IntakeParseResult {
  if (isBinaryPayload(raw)) {
    return failEmail(
      'binary_input',
      `Unsupported binary input${filename ? ` ("${filename}")` : ''}. Only UTF-8 Slack JSON, .eml, and .mbox exports are accepted.`,
      undefined,
      'unknown',
    );
  }

  const lower = filename?.trim().toLowerCase() ?? '';
  if (lower.endsWith('.json')) {
    return parseSlackExport(raw);
  }
  if (lower.endsWith('.eml')) {
    return parseEml(raw);
  }
  if (lower.endsWith('.mbox')) {
    return parseMbox(raw);
  }

  return failEmail(
    'unsupported_format',
    `Unsupported intake format${filename ? ` ("${filename}")` : ''}. Expected .json (Slack), .eml, or .mbox.`,
    undefined,
    'unknown',
  );
}
