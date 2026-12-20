import LZString from 'lz-string';
import { z } from 'zod';

/**
 * Client answer link & reply code codec (no login, no server storage).
 * Governing spec: BP §7 (F19, F20), §13.2, §13.3; Fig 7.
 */

export const MAX_CLIENT_QUESTIONS = 20;
export const WHATSAPP_SAFE_PART_LENGTH = 900;

export const CLIENT_LINK_PRIVACY_WARNING =
  'Questions and answers live inside the URL after #. Anyone with the link can read them, and the link cannot expire without a server. Do not include phone numbers or account numbers.';

export const ClientQuestionItemSchema = z.object({
  id: z.string().min(1).max(64),
  text: z.string().min(1).max(500),
  slot: z.string().max(40).optional(),
});
export type ClientQuestionItem = z.infer<typeof ClientQuestionItemSchema>;

export const ClientLinkPayloadSchema = z.object({
  v: z.literal(1),
  projectId: z.string().min(1).max(128),
  projectTitle: z.string().max(120).optional(),
  questions: z.array(ClientQuestionItemSchema).min(1).max(MAX_CLIENT_QUESTIONS),
});
export type ClientLinkPayload = z.infer<typeof ClientLinkPayloadSchema>;

export const ClientAnswerItemSchema = z.object({
  questionId: z.string().min(1).max(64),
  question: z.string().min(1).max(500),
  answer: z.string().min(1).max(2_000),
  slot: z.string().max(40).optional(),
});
export type ClientAnswerItem = z.infer<typeof ClientAnswerItemSchema>;

export const ClientReplyPayloadSchema = z.object({
  v: z.literal(1),
  projectId: z.string().min(1).max(128),
  answeredAt: z.number().int().nonnegative(),
  answers: z.array(ClientAnswerItemSchema).min(1).max(MAX_CLIENT_QUESTIONS),
});
export type ClientReplyPayload = z.infer<typeof ClientReplyPayloadSchema>;

export type DecodeResult<T> = { ok: true; data: T } | { ok: false; error: string };

const SINGLE_PREFIX = 'BR1:';
const PART_REGEX = /^\[(\d+)\/(\d+)\]BR1P:([A-Za-z0-9+\-$_]+)$/;
const INLINE_PARTS_REGEX = /\[(\d+)\/(\d+)\]BR1P:([A-Za-z0-9+\-$_]+)/g;

/**
 * Encodes up to 20 client questions into a URL `#q=...` fragment using lz-string (BP §13.2, Fig 7).
 */
export function encodeClientLink(params: {
  baseUrl: string;
  projectId: string;
  projectTitle?: string;
  questions: Array<{ id: string; text: string; slot?: string }>;
}): { url: string; fragment: string; privacyWarning: string } {
  if (params.questions.length === 0) {
    throw new Error('At least one question is required to create a client link.');
  }
  if (params.questions.length > MAX_CLIENT_QUESTIONS) {
    throw new Error(
      `Client link supports at most ${String(MAX_CLIENT_QUESTIONS)} questions (received ${String(params.questions.length)}).`,
    );
  }

  const payload: ClientLinkPayload = ClientLinkPayloadSchema.parse({
    v: 1,
    projectId: params.projectId,
    ...(params.projectTitle !== undefined ? { projectTitle: params.projectTitle } : {}),
    questions: params.questions.map((q) => ({
      id: q.id,
      text: q.text,
      ...(q.slot !== undefined ? { slot: q.slot } : {}),
    })),
  });

  const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(payload));
  const fragment = `#q=${compressed}`;
  const cleanBase = params.baseUrl.split('#')[0] ?? params.baseUrl;

  return {
    url: `${cleanBase}${fragment}`,
    fragment,
    privacyWarning: CLIENT_LINK_PRIVACY_WARNING,
  };
}

/**
 * Decodes and validates client questions from a URL or `#q=...` fragment.
 */
export function decodeClientLink(urlOrHash: string): DecodeResult<ClientLinkPayload> {
  const trimmed = urlOrHash.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Client link is empty.' };
  }

  const hashIndex = trimmed.indexOf('#');
  const rawHash = hashIndex >= 0 ? trimmed.slice(hashIndex + 1) : trimmed;
  const compressed = rawHash.startsWith('q=') ? rawHash.slice(2) : rawHash;

  if (compressed.length === 0) {
    return { ok: false, error: 'Client link has no encoded questions after #.' };
  }

  try {
    const decompressed: string | null = LZString.decompressFromEncodedURIComponent(compressed);
    if (!decompressed) {
      return { ok: false, error: 'Client link could not be decompressed.' };
    }
    const parsedJson: unknown = JSON.parse(decompressed);
    const validated = ClientLinkPayloadSchema.safeParse(parsedJson);
    if (!validated.success) {
      return { ok: false, error: 'Client link payload failed validation.' };
    }
    return { ok: true, data: validated.data };
  } catch {
    return { ok: false, error: 'Client link contains invalid or corrupted data.' };
  }
}

/**
 * Encodes client answers into a compact reply code, splitting into numbered parts
 * if the encoded text exceeds `maxPartLength` (BP §13.2).
 */
export function encodeReplyCode(
  payloadInput: ClientReplyPayload,
  options?: { maxPartLength?: number },
): { parts: string[]; totalParts: number; fullCode: string } {
  const payload = ClientReplyPayloadSchema.parse(payloadInput);
  const maxPartLength = options?.maxPartLength ?? WHATSAPP_SAFE_PART_LENGTH;
  if (maxPartLength < 40) {
    throw new Error('maxPartLength must be at least 40 characters.');
  }

  const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(payload));
  const fullCode = `${SINGLE_PREFIX}${compressed}`;

  if (fullCode.length <= maxPartLength) {
    return {
      parts: [fullCode],
      totalParts: 1,
      fullCode,
    };
  }

  // Reserve space for the longest header `[NN/NN]BR1P:` (estimate conservatively, then verify).
  let estimatedParts = Math.ceil(compressed.length / Math.max(1, maxPartLength - 16));
  for (let pass = 0; pass < 3; pass += 1) {
    const maxHeaderLen = `[${String(estimatedParts)}/${String(estimatedParts)}]BR1P:`.length;
    const chunkSize = Math.max(10, maxPartLength - maxHeaderLen);
    estimatedParts = Math.ceil(compressed.length / chunkSize);
  }

  const finalHeaderLen = `[${String(estimatedParts)}/${String(estimatedParts)}]BR1P:`.length;
  const chunkSize = Math.max(10, maxPartLength - finalHeaderLen);
  const chunks: string[] = [];
  for (let i = 0; i < compressed.length; i += chunkSize) {
    chunks.push(compressed.slice(i, i + chunkSize));
  }

  const totalParts = chunks.length;
  const parts = chunks.map(
    (chunk, idx) => `[${String(idx + 1)}/${String(totalParts)}]BR1P:${chunk}`,
  );
  return {
    parts,
    totalParts,
    fullCode,
  };
}

/**
 * Decodes and validates a single or multi-part client reply code (BP §7 F20, §13.2).
 */
export function decodeReplyCode(input: string | string[]): DecodeResult<ClientReplyPayload> {
  const rawParts: string[] = Array.isArray(input)
    ? input.map((p) => p.trim()).filter((p) => p.length > 0)
    : [];

  let compressed = '';

  if (!Array.isArray(input)) {
    const trimmed = input.trim();
    if (trimmed.length === 0) {
      return { ok: false, error: 'Reply code is empty.' };
    }

    if (trimmed.startsWith(SINGLE_PREFIX) && !trimmed.includes('BR1P:')) {
      compressed = trimmed.slice(SINGLE_PREFIX.length).trim();
    } else {
      const matches = Array.from(trimmed.matchAll(INLINE_PARTS_REGEX));
      if (matches.length === 0) {
        return {
          ok: false,
          error: 'Reply code format is invalid. Expected BR1: or [part/total]BR1P: format.',
        };
      }
      for (const m of matches) {
        rawParts.push(m[0]);
      }
    }
  }

  if (rawParts.length > 0) {
    if (rawParts.length === 1 && rawParts[0]?.startsWith(SINGLE_PREFIX)) {
      compressed = rawParts[0].slice(SINGLE_PREFIX.length).trim();
    } else {
      const collected = new Map<number, string>();
      let expectedTotal: number | null = null;

      for (const part of rawParts) {
        const match = PART_REGEX.exec(part);
        if (!match) {
          return { ok: false, error: 'One or more reply code parts are malformed.' };
        }
        const index = Number(match[1]);
        const total = Number(match[2]);
        const chunk = match[3] ?? '';

        if (
          !Number.isInteger(index) ||
          !Number.isInteger(total) ||
          total < 1 ||
          index < 1 ||
          index > total
        ) {
          return { ok: false, error: 'Reply code part numbering is out of range.' };
        }
        if (expectedTotal !== null && expectedTotal !== total) {
          return { ok: false, error: 'Reply code parts have mismatched total part counts.' };
        }
        expectedTotal = total;

        const existing = collected.get(index);
        if (existing !== undefined && existing !== chunk) {
          return {
            ok: false,
            error: `Conflicting content found for reply code part ${String(index)}/${String(total)}.`,
          };
        }
        collected.set(index, chunk);
      }

      if (expectedTotal === null || collected.size !== expectedTotal) {
        const missing: number[] = [];
        if (expectedTotal !== null) {
          for (let i = 1; i <= expectedTotal; i += 1) {
            if (!collected.has(i)) {
              missing.push(i);
            }
          }
        }
        return {
          ok: false,
          error:
            missing.length > 0
              ? `Reply code is incomplete. Missing part(s): ${missing.join(', ')}.`
              : 'Reply code is incomplete.',
        };
      }

      const ordered: string[] = [];
      for (let i = 1; i <= expectedTotal; i += 1) {
        ordered.push(collected.get(i) ?? '');
      }
      compressed = ordered.join('');
    }
  }

  if (compressed.length === 0) {
    return { ok: false, error: 'Reply code contains no payload.' };
  }

  try {
    const decompressed: string | null = LZString.decompressFromEncodedURIComponent(compressed);
    if (!decompressed) {
      return {
        ok: false,
        error: 'Reply code could not be decoded. Please check that the full code was pasted.',
      };
    }
    const parsedJson: unknown = JSON.parse(decompressed);
    const validated = ClientReplyPayloadSchema.safeParse(parsedJson);
    if (!validated.success) {
      return { ok: false, error: 'Reply code data is invalid or missing required answer fields.' };
    }
    return { ok: true, data: validated.data };
  } catch {
    return { ok: false, error: 'Reply code is corrupted or not valid Briefora reply data.' };
  }
}
