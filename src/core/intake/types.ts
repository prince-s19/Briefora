/**
 * Shared types and PII masking helpers for multi-channel intake parsers (F33, F34).
 * Governing spec: Round 3 Stage 2 (I-3), BP §14.1, Fig 10.
 *
 * Pure TypeScript only — zero DOM, network, or storage dependencies.
 */

import { maskPersonalData } from '../mask';

export type IntakeChannel = 'slack' | 'email' | 'whatsapp' | 'paste';

export interface NormalizedIntakeMessage {
  id: string;
  channel: IntakeChannel;
  sender: string;
  timestamp: string;
  subject?: string;
  threadId?: string;
  attachments?: string[];
  text: string;
}

export type IntakeErrorCode =
  | 'invalid_json'
  | 'invalid_shape'
  | 'invalid_format'
  | 'corrupt_separator'
  | 'unsupported_format'
  | 'binary_input'
  | 'empty_input';

export interface IntakeParseError {
  code: IntakeErrorCode;
  message: string;
  line?: number;
}

export type IntakeParseResult =
  | {
      ok: true;
      channel: IntakeChannel;
      messages: NormalizedIntakeMessage[];
      ignoredFieldsCount: number;
    }
  | {
      ok: false;
      channel: IntakeChannel | 'unknown';
      messages: [];
      error: IntakeParseError;
    };

/**
 * Mask personal data (phones, emails, bank/account numbers, IDs) in a normalized
 * intake message before any model call leaves the device (F04, Fig 1).
 */
export function maskIntakeMessage(message: NormalizedIntakeMessage): NormalizedIntakeMessage {
  const maskedText = maskPersonalData(message.text).maskedText;
  const maskedSender = maskPersonalData(message.sender).maskedText;
  const maskedSubject =
    message.subject !== undefined ? maskPersonalData(message.subject).maskedText : undefined;

  return {
    ...message,
    sender: maskedSender,
    ...(maskedSubject !== undefined ? { subject: maskedSubject } : {}),
    text: maskedText,
  };
}

/**
 * Mask personal data across a batch of normalized intake messages before any model call.
 */
export function maskIntakeMessages(
  messages: readonly NormalizedIntakeMessage[],
): NormalizedIntakeMessage[] {
  return messages.map(maskIntakeMessage);
}

/**
 * Pure UTF-8 byte decoder with zero DOM/Node Buffer dependencies.
 */
export function decodeUtf8Bytes(bytes: Uint8Array): string | null {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 === undefined) return null;
    if (b0 <= 0x7f) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if (b0 >= 0xc2 && b0 <= 0xdf) {
      const b1 = bytes[i + 1];
      if (b1 === undefined || (b1 & 0xc0) !== 0x80) return null;
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
      i += 2;
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      if (b1 === undefined || b2 === undefined || (b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) {
        return null;
      }
      if (b0 === 0xe0 && b1 < 0xa0) return null;
      if (b0 === 0xed && b1 >= 0xa0) return null;
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      out += String.fromCharCode(cp);
      i += 3;
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      if (
        b1 === undefined ||
        b2 === undefined ||
        b3 === undefined ||
        (b1 & 0xc0) !== 0x80 ||
        (b2 & 0xc0) !== 0x80 ||
        (b3 & 0xc0) !== 0x80
      ) {
        return null;
      }
      if (b0 === 0xf0 && b1 < 0x90) return null;
      if (b0 === 0xf4 && b1 >= 0x90) return null;
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      const adj = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
      i += 4;
    } else {
      return null;
    }
  }
  return out;
}

/**
 * Pure check for binary or non-text payloads (null bytes, magic signatures, high control-char ratio).
 */
export function isBinaryPayload(input: string | Uint8Array): boolean {
  if (typeof input === 'string') {
    if (input.length === 0) return false;
    let controlCount = 0;
    for (let i = 0; i < input.length; i += 1) {
      const code = input.charCodeAt(i);
      if (code === 0x00 || code === 0xfffd) {
        return true;
      }
      if ((code >= 0x01 && code <= 0x08) || code === 0x0b || (code >= 0x0e && code <= 0x1f)) {
        controlCount += 1;
      }
    }
    return controlCount / input.length > 0.05;
  }

  if (input.length === 0) return false;

  // Common binary magic headers: PNG, PDF, ZIP/DOCX/XLSX, GIF, JPEG, ELF, GZIP
  const b0 = input[0];
  const b1 = input[1];
  const b2 = input[2];
  const b3 = input[3];
  if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) return true;
  if (b0 === 0x25 && b1 === 0x50 && b2 === 0x44 && b3 === 0x46) return true;
  if (b0 === 0x50 && b1 === 0x4b && b2 === 0x03 && b3 === 0x04) return true;
  if (b0 === 0x47 && b1 === 0x49 && b2 === 0x46 && b3 === 0x38) return true;
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) return true;
  if (b0 === 0x7f && b1 === 0x45 && b2 === 0x4c && b3 === 0x46) return true;
  if (b0 === 0x1f && b1 === 0x8b) return true;

  let controlCount = 0;
  const sampleLen = Math.min(input.length, 4096);
  for (let i = 0; i < sampleLen; i += 1) {
    const byte = input[i];
    if (byte === undefined) break;
    if (byte === 0x00) {
      return true;
    }
    if ((byte >= 0x01 && byte <= 0x08) || byte === 0x0b || (byte >= 0x0e && byte <= 0x1f)) {
      controlCount += 1;
    }
  }

  if (controlCount / sampleLen > 0.05) {
    return true;
  }

  return decodeUtf8Bytes(input) === null;
}

/**
 * Convert a string or byte input safely to UTF-8 text, returning null on binary payloads.
 */
export function readTextPayload(input: string | Uint8Array): string | null {
  if (isBinaryPayload(input)) {
    return null;
  }
  if (typeof input === 'string') {
    return input;
  }
  return decodeUtf8Bytes(input);
}
