import LZString from 'lz-string';
import { z } from 'zod';

/**
 * Client answer link & reply code codec (no login, no server storage).
 * Governing spec: BP §7 (F19, F20), §13.2, §13.3; Fig 7.
 */

export const MAX_CLIENT_QUESTIONS = 20;
export const WHATSAPP_SAFE_PART_LENGTH = 900;
export const COMPACT_SUMMARY_MAX_CHARS = 140;
export const COMPACT_SCOPE_MAX_ITEMS = 6;
export const COMPACT_SCOPE_ITEM_MAX_CHARS = 60;
export const COMPACT_TIMELINE_MAX_CHARS = 60;
export const COMPACT_PAYMENT_MAX_CHARS = 80;
export const COMPACT_DOUBT_PHRASE_MAX_CHARS = 80;
export const COMPACT_DOUBT_REASON_MAX_CHARS = 70;

export const CLIENT_LINK_PRIVACY_WARNING =
  'Questions and answers live inside the URL after #. Anyone with the link can read them, and the link cannot expire without a server. Do not include phone numbers or account numbers.';

export const ClientQuestionItemSchema = z.object({
  id: z.string().min(1).max(64),
  text: z.string().min(1).max(500),
  slot: z.string().max(40).optional(),
  doubtPhrase: z.string().max(500).optional(),
  doubtReason: z.string().max(500).optional(),
  options: z.array(z.string().min(1).max(160)).max(8).optional(),
});
export type ClientQuestionItem = z.infer<typeof ClientQuestionItemSchema>;

export const ClientLinkPayloadSchema = z.object({
  v: z.literal(1),
  projectId: z.string().min(1).max(128),
  projectTitle: z.string().max(120).optional(),
  formId: z.string().min(1).max(128).optional(),
  revision: z.number().int().positive().optional(),
  clientName: z.string().max(120).optional(),
  freelancerName: z.string().max(120).optional(),
  companyName: z.string().max(120).optional(),
  projectSummary: z.string().max(1_000).optional(),
  confirmedScope: z.array(z.string().min(1).max(300)).max(30).optional(),
  timeline: z.string().max(200).optional(),
  paymentNotes: z.string().max(300).optional(),
  createdAtIso: z.string().max(64).optional(),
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
  formId: z.string().min(1).max(128).optional(),
  revision: z.number().int().positive().optional(),
  clientName: z.string().max(120).optional(),
  clientEmail: z.string().max(200).optional(),
  answers: z.array(ClientAnswerItemSchema).min(1).max(MAX_CLIENT_QUESTIONS),
});
export type ClientReplyPayload = z.infer<typeof ClientReplyPayloadSchema>;

export type DecodeResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface EncodeClientLinkParams {
  baseUrl: string;
  projectId: string;
  projectTitle?: string;
  formId?: string;
  revision?: number;
  clientName?: string;
  freelancerName?: string;
  companyName?: string;
  projectSummary?: string;
  confirmedScope?: string[];
  timeline?: string;
  paymentNotes?: string;
  createdAtIso?: string;
  questions: Array<{
    id: string;
    text: string;
    slot?: string;
    doubtPhrase?: string;
    doubtReason?: string;
    options?: string[];
  }>;
}

export interface FormSubmissionRecord {
  formId: string;
  revision: number;
  submittedAtIso: string;
  replyCode?: string;
}

const SINGLE_PREFIX = 'BR1:';
const PART_REGEX = /^\[(\d+)\/(\d+)\]BR1P:([A-Za-z0-9+\-$_]+)$/;
const INLINE_PARTS_REGEX = /\[(\d+)\/(\d+)\]BR1P:([A-Za-z0-9+\-$_]+)/g;
const SUBMISSION_STORAGE_PREFIX = 'briefora:client-form-submitted:';

function cleanOptionalString(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function cleanOptionalOptions(options: string[] | undefined): string[] | undefined {
  if (!options) return undefined;
  const cleaned = options
    .map((o) => o.trim())
    .filter((o) => o.length > 0)
    .slice(0, 8);
  return cleaned.length > 0 ? cleaned : undefined;
}

/**
 * Pure helper that derives sensible clickable quick-reply options for any clarification
 * question so clients always have fast choices alongside the free-text response box.
 */
function extractRelativeDateCue(doubtPhrase?: string): string | null {
  if (!doubtPhrase) return null;
  const match = doubtPhrase.match(
    /\b((?:before|by|around|after|for|on)\s+(?:diwali|christmas|new year|eid|pongal|holi|next week|next month|month end|[a-z]+day))\b/i,
  );
  return match?.[1] ? match[1].trim() : null;
}

export function deriveQuestionOptions(
  questionText: string,
  slot?: string,
  doubtPhrase?: string,
): string[] {
  const normalizedSlot = slot?.trim().toLowerCase();

  if (normalizedSlot === 'sign_off') {
    return [
      'Me (I will approve directly)',
      'Someone else (my manager / founder)',
      'A team will review together',
      "I'm not sure yet",
    ];
  }

  if (normalizedSlot === 'hosting') {
    return [
      'I already have hosting',
      'Need you to set up hosting',
      'Free tier / static hosting is fine',
      "I'm not sure yet",
    ];
  }

  if (normalizedSlot === 'domain') {
    return [
      'I already own the domain',
      'I need to buy a new domain',
      'Please help me pick & connect one',
      "I'm not sure yet",
    ];
  }

  if (normalizedSlot === 'deadline') {
    const cue = extractRelativeDateCue(doubtPhrase);
    const cueLabel = cue ? `${cue.charAt(0).toUpperCase()}${cue.slice(1)} (exact date?)` : null;
    return [
      ...(cueLabel ? [cueLabel] : []),
      'Within 2 weeks',
      'Within 1 month',
      'Flexible timeline',
      "I'm not sure yet",
    ];
  }

  if (normalizedSlot === 'currency') {
    return [
      'INR (₹) — Under ₹15,000',
      'INR (₹) — ₹15,000 – ₹40,000',
      'USD ($) — Please quote',
      "I'm not sure yet",
    ];
  }

  if (normalizedSlot === 'payment_trigger') {
    return [
      '50% upfront, 50% on delivery',
      '40% upfront, 30% midpoint, 30% launch',
      'Milestone-based payments',
      "I'm not sure yet",
    ];
  }

  if (normalizedSlot === 'revisions') {
    return [
      '1 round of revisions',
      '2 rounds of revisions',
      '3 rounds of revisions',
      "I'm not sure yet",
    ];
  }

  if (normalizedSlot === 'content_owner') {
    return [
      'I will provide all text & images',
      'I have a logo; need help with copy/images',
      'Please handle content & stock images',
      "I'm not sure yet",
    ];
  }

  if (normalizedSlot === 'pages') {
    return ['1 page (landing page)', '3–5 pages', '6–10 pages', "I'm not sure yet"];
  }

  if (normalizedSlot === 'features') {
    return [
      'Contact form / WhatsApp button',
      'Online payments / checkout',
      'User login / admin dashboard',
      "I'm not sure yet",
    ];
  }

  const lower = questionText.toLowerCase();

  if (/\b(what kind|what type|which type)\b.*\b(website|site|app|store|platform)\b/.test(lower)) {
    return [
      'Business / informational website',
      'Portfolio or landing page',
      'Online store (e-commerce)',
      'Custom web app / portal',
    ];
  }

  if (
    /\b(deadline|launch|timeline|due date|calendar date|target date|deliver|when)\b/.test(lower)
  ) {
    return ['Within 2 weeks', 'Within 1 month', 'Within 2–3 months', 'Flexible timeline'];
  }

  if (/\b(budget|price|cost|fee|rate|currency|inr|usd|rupee|dollar|quote|₹|\$)\b/.test(lower)) {
    return ['Under ₹15,000', '₹15,000 – ₹40,000', '₹40,000 – ₹1,00,000', 'Flexible / please quote'];
  }

  if (/\b(payment|advance|deposit|milestone|invoice|split|installment)\b/.test(lower)) {
    return [
      '50% upfront, 50% on delivery',
      '40% upfront, 30% midpoint, 30% launch',
      'Milestone-based payments',
      'Let us discuss terms',
    ];
  }

  if (/\b(page|pages|screen|screens|section|sections)\b/.test(lower)) {
    return ['1 page (landing page)', '3–5 pages', '6–10 pages', 'More than 10 pages'];
  }

  if (/\b(revision|revisions|change round|rounds|feedback|edits)\b/.test(lower)) {
    return [
      '1 round of revisions',
      '2 rounds of revisions',
      '3 rounds of revisions',
      'Open to your standard',
    ];
  }

  if (
    /\b(content|copy|text|photo|photos|image|images|logo|brand asset|who will provide)\b/.test(
      lower,
    )
  ) {
    return [
      'I will provide all text & images',
      'I have a logo; need help with copy/images',
      'Please handle content & stock images',
      'We will prepare it together',
    ];
  }

  if (/\b(host|hosting|server|deploy|cloud|vercel|aws|cpanel)\b/.test(lower)) {
    return [
      'I already have hosting',
      'Please recommend & set up hosting',
      'Free tier / static hosting is fine',
      'Not sure yet',
    ];
  }

  if (/\b(domain|url|dns|godaddy|namecheap)\b/.test(lower)) {
    return [
      'I already own the domain',
      'I need to buy a new domain',
      'Please help me pick & connect one',
      'Not sure yet',
    ];
  }

  if (
    /\b(sign[- ]?off|approve|approval|final say|decision maker|stakeholder|review)\b/.test(lower)
  ) {
    return [
      'I will approve directly',
      'My manager / founder approves',
      'Team review needed',
      'Will confirm later',
    ];
  }

  if (
    /\b(feature|features|functionality|login|auth|booking|cart|payment gateway|admin|cms|blog|chat)\b/.test(
      lower,
    )
  ) {
    return [
      'Contact form / WhatsApp button',
      'Online payments / checkout',
      'User login / admin dashboard',
      'Booking or scheduling',
    ];
  }

  if (/\b(language|languages|multilingual|translation|tamil|hindi|english)\b/.test(lower)) {
    return ['English only', 'English + Tamil', 'English + Hindi', 'Multiple languages'];
  }

  if (/^\s*(is|are|do|does|did|will|would|can|could|should|has|have)\b/.test(lower)) {
    return ['Yes', 'No', 'Partially / need to discuss'];
  }

  return [
    'Please use your standard recommendation',
    'I will share details shortly',
    'Let us confirm on a quick call',
    'Not sure yet',
  ];
}

const ClientQuestionTupleV2Schema = z
  .tuple([z.string().min(1).max(64), z.string().min(1).max(500)])
  .rest(z.union([z.string().max(500), z.array(z.string().min(1).max(160)).max(8)]));

const ClientLinkV2WireSchema = z.object({
  v: z.literal(2),
  p: z.string().min(1).max(128),
  t: z.string().max(120).optional(),
  f: z.string().min(1).max(128).optional(),
  r: z.number().int().positive().optional(),
  c: z.string().max(120).optional(),
  u: z.string().max(120).optional(),
  o: z.string().max(120).optional(),
  s: z.string().max(COMPACT_SUMMARY_MAX_CHARS).optional(),
  sc: z
    .array(z.string().min(1).max(COMPACT_SCOPE_ITEM_MAX_CHARS))
    .max(COMPACT_SCOPE_MAX_ITEMS)
    .optional(),
  tl: z.string().max(COMPACT_TIMELINE_MAX_CHARS).optional(),
  pm: z.string().max(COMPACT_PAYMENT_MAX_CHARS).optional(),
  ts: z.number().int().nonnegative().optional(),
  q: z.array(ClientQuestionTupleV2Schema).min(1).max(MAX_CLIENT_QUESTIONS),
});
type ClientLinkV2Wire = z.infer<typeof ClientLinkV2WireSchema>;

function truncateCompact(value: string | undefined, maxChars: number): string | undefined {
  if (value === undefined) return undefined;
  const normalized = value.trim().replace(/\s+/g, ' ');
  if (normalized.length === 0) return undefined;
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Generates a short 8-character base36 form ID for compact `#q=` URLs.
 */
export function generateCompactFormId(): string {
  const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz';
  const length = 8;
  let out = '';

  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const bytes = new Uint8Array(length);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      out += alphabet[(bytes[i] ?? 0) % alphabet.length] ?? '0';
    }
    return out;
  }

  for (let i = 0; i < length; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)] ?? '0';
  }
  return out;
}

function encodeQuestionTupleV2(q: ClientQuestionItem): [string, string, ...(string | string[])[]] {
  const slot = cleanOptionalString(q.slot) ?? '';
  const doubtPhrase = truncateCompact(q.doubtPhrase, COMPACT_DOUBT_PHRASE_MAX_CHARS) ?? '';
  const doubtReason = truncateCompact(q.doubtReason, COMPACT_DOUBT_REASON_MAX_CHARS) ?? '';
  const cleanedOptions = cleanOptionalOptions(q.options);
  const defaultOptions = deriveQuestionOptions(q.text);
  const customOptions =
    cleanedOptions && !arraysEqual(cleanedOptions, defaultOptions) ? cleanedOptions : undefined;

  const extras: Array<string | string[]> = [slot, doubtPhrase, doubtReason];
  if (customOptions) {
    extras.push(customOptions);
  }
  while (extras.length > 0 && extras[extras.length - 1] === '') {
    extras.pop();
  }
  return [q.id, q.text, ...extras];
}

function toV2Wire(payload: ClientLinkPayload): ClientLinkV2Wire {
  const summary = truncateCompact(payload.projectSummary, COMPACT_SUMMARY_MAX_CHARS);
  const scope = payload.confirmedScope
    ?.map((item) => truncateCompact(item, COMPACT_SCOPE_ITEM_MAX_CHARS))
    .filter((item): item is string => item !== undefined)
    .slice(0, COMPACT_SCOPE_MAX_ITEMS);
  const timeline = truncateCompact(payload.timeline, COMPACT_TIMELINE_MAX_CHARS);
  const paymentNotes = truncateCompact(payload.paymentNotes, COMPACT_PAYMENT_MAX_CHARS);
  const parsedTs =
    payload.createdAtIso !== undefined ? Date.parse(payload.createdAtIso) : Number.NaN;
  const tsSeconds =
    Number.isFinite(parsedTs) && parsedTs >= 0 ? Math.floor(parsedTs / 1000) : undefined;

  return {
    v: 2,
    p: payload.projectId,
    ...(payload.projectTitle !== undefined ? { t: payload.projectTitle } : {}),
    ...(payload.formId !== undefined ? { f: payload.formId } : {}),
    ...(payload.revision !== undefined && payload.revision > 1 ? { r: payload.revision } : {}),
    ...(payload.clientName !== undefined ? { c: payload.clientName } : {}),
    ...(payload.freelancerName !== undefined ? { u: payload.freelancerName } : {}),
    ...(payload.companyName !== undefined ? { o: payload.companyName } : {}),
    ...(summary !== undefined ? { s: summary } : {}),
    ...(scope && scope.length > 0 ? { sc: scope } : {}),
    ...(timeline !== undefined ? { tl: timeline } : {}),
    ...(paymentNotes !== undefined ? { pm: paymentNotes } : {}),
    ...(tsSeconds !== undefined ? { ts: tsSeconds } : {}),
    q: payload.questions.map(encodeQuestionTupleV2),
  };
}

function fromV2Wire(wire: ClientLinkV2Wire): ClientLinkPayload {
  const questions: ClientQuestionItem[] = wire.q.map((tuple) => {
    const id = tuple[0];
    const text = tuple[1];
    const slotRaw = typeof tuple[2] === 'string' ? tuple[2] : undefined;
    const doubtPhraseRaw = typeof tuple[3] === 'string' ? tuple[3] : undefined;
    const doubtReasonRaw = typeof tuple[4] === 'string' ? tuple[4] : undefined;
    const optionsRaw = Array.isArray(tuple[5]) ? tuple[5] : undefined;

    const slot = cleanOptionalString(slotRaw);
    const doubtPhrase = cleanOptionalString(doubtPhraseRaw);
    const doubtReason = cleanOptionalString(doubtReasonRaw);
    const options = cleanOptionalOptions(optionsRaw);

    return {
      id,
      text,
      ...(slot !== undefined ? { slot } : {}),
      ...(doubtPhrase !== undefined ? { doubtPhrase } : {}),
      ...(doubtReason !== undefined ? { doubtReason } : {}),
      ...(options !== undefined ? { options } : {}),
    };
  });

  const revision = wire.r ?? (wire.f !== undefined ? 1 : undefined);
  const createdAtIso = wire.ts !== undefined ? new Date(wire.ts * 1000).toISOString() : undefined;

  return ClientLinkPayloadSchema.parse({
    v: 1,
    projectId: wire.p,
    ...(wire.t !== undefined ? { projectTitle: wire.t } : {}),
    ...(wire.f !== undefined ? { formId: wire.f } : {}),
    ...(revision !== undefined ? { revision } : {}),
    ...(wire.c !== undefined ? { clientName: wire.c } : {}),
    ...(wire.u !== undefined ? { freelancerName: wire.u } : {}),
    ...(wire.o !== undefined ? { companyName: wire.o } : {}),
    ...(wire.s !== undefined ? { projectSummary: wire.s } : {}),
    ...(wire.sc !== undefined ? { confirmedScope: wire.sc } : {}),
    ...(wire.tl !== undefined ? { timeline: wire.tl } : {}),
    ...(wire.pm !== undefined ? { paymentNotes: wire.pm } : {}),
    ...(createdAtIso !== undefined ? { createdAtIso } : {}),
    questions,
  });
}

/**
 * Encodes up to 20 client questions and optional prefilled context into a compact v2 `#q=...`
 * fragment using lz-string (BP §13.2, Fig 7). Default quick-reply options are omitted so
 * clients derive them locally; v1 links remain 100% readable by `decodeClientLink()`.
 */
export function encodeClientLink(params: EncodeClientLinkParams): {
  url: string;
  fragment: string;
  privacyWarning: string;
  payload: ClientLinkPayload;
} {
  if (params.questions.length === 0) {
    throw new Error('At least one question is required to create a client link.');
  }
  if (params.questions.length > MAX_CLIENT_QUESTIONS) {
    throw new Error(
      `Client link supports at most ${String(MAX_CLIENT_QUESTIONS)} questions (received ${String(params.questions.length)}).`,
    );
  }

  const projectTitle = cleanOptionalString(params.projectTitle);
  const formId = cleanOptionalString(params.formId);
  const clientName = cleanOptionalString(params.clientName);
  const freelancerName = cleanOptionalString(params.freelancerName);
  const companyName = cleanOptionalString(params.companyName);
  const projectSummary = truncateCompact(params.projectSummary, COMPACT_SUMMARY_MAX_CHARS);
  const timeline = truncateCompact(params.timeline, COMPACT_TIMELINE_MAX_CHARS);
  const paymentNotes = truncateCompact(params.paymentNotes, COMPACT_PAYMENT_MAX_CHARS);
  const createdAtIso = cleanOptionalString(params.createdAtIso);
  const confirmedScope = params.confirmedScope
    ?.map((s) => truncateCompact(s, COMPACT_SCOPE_ITEM_MAX_CHARS))
    .filter((s): s is string => s !== undefined)
    .slice(0, COMPACT_SCOPE_MAX_ITEMS);

  const normalizedPayload: ClientLinkPayload = ClientLinkPayloadSchema.parse({
    v: 1,
    projectId: params.projectId,
    ...(projectTitle !== undefined ? { projectTitle } : {}),
    ...(formId !== undefined ? { formId } : {}),
    ...(params.revision !== undefined ? { revision: params.revision } : {}),
    ...(clientName !== undefined ? { clientName } : {}),
    ...(freelancerName !== undefined ? { freelancerName } : {}),
    ...(companyName !== undefined ? { companyName } : {}),
    ...(projectSummary !== undefined ? { projectSummary } : {}),
    ...(confirmedScope && confirmedScope.length > 0 ? { confirmedScope } : {}),
    ...(timeline !== undefined ? { timeline } : {}),
    ...(paymentNotes !== undefined ? { paymentNotes } : {}),
    ...(createdAtIso !== undefined ? { createdAtIso } : {}),
    questions: params.questions.map((q) => {
      const slot = cleanOptionalString(q.slot);
      const doubtPhrase = truncateCompact(q.doubtPhrase, COMPACT_DOUBT_PHRASE_MAX_CHARS);
      const doubtReason = truncateCompact(q.doubtReason, COMPACT_DOUBT_REASON_MAX_CHARS);
      const cleanedOptions = cleanOptionalOptions(q.options);
      const defaultOptions = deriveQuestionOptions(q.text);
      const options =
        cleanedOptions && !arraysEqual(cleanedOptions, defaultOptions) ? cleanedOptions : undefined;
      return {
        id: q.id,
        text: q.text,
        ...(slot !== undefined ? { slot } : {}),
        ...(doubtPhrase !== undefined ? { doubtPhrase } : {}),
        ...(doubtReason !== undefined ? { doubtReason } : {}),
        ...(options !== undefined ? { options } : {}),
      };
    }),
  });

  const wirePayload = toV2Wire(normalizedPayload);
  const compressed = LZString.compressToEncodedURIComponent(JSON.stringify(wirePayload));
  const fragment = `#q=${compressed}`;
  const cleanBase = params.baseUrl.split('#')[0] ?? params.baseUrl;

  return {
    url: `${cleanBase}${fragment}`,
    fragment,
    privacyWarning: CLIENT_LINK_PRIVACY_WARNING,
    payload: normalizedPayload,
  };
}

/**
 * Decodes and validates both compact v2 and legacy v1 client links from a URL or `#q=...` fragment.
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
    if (
      typeof parsedJson === 'object' &&
      parsedJson !== null &&
      'v' in parsedJson &&
      parsedJson.v === 2
    ) {
      const validatedV2 = ClientLinkV2WireSchema.safeParse(parsedJson);
      if (!validatedV2.success) {
        return { ok: false, error: 'Client link payload failed validation.' };
      }
      return { ok: true, data: fromV2Wire(validatedV2.data) };
    }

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

function getSubmissionStorageKey(formId: string, revision: number): string {
  return `${SUBMISSION_STORAGE_PREFIX}${encodeURIComponent(formId)}:v${String(revision)}`;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
      return null;
    }
    const storage = globalThis.localStorage;
    return typeof storage.getItem === 'function' && typeof storage.setItem === 'function'
      ? storage
      : null;
  } catch {
    return null;
  }
}

const FormSubmissionRecordSchema = z.object({
  formId: z.string().min(1),
  revision: z.number().int().positive(),
  submittedAtIso: z.string().min(1),
  replyCode: z.string().optional(),
});

/**
 * Reads the local one-time submission marker for `(formId, revision)`.
 * Safely returns `null` in SSR/Node or when storage is blocked.
 */
export function getFormSubmissionRecord(formId: string, revision = 1): FormSubmissionRecord | null {
  const storage = getSafeLocalStorage();
  if (!storage || formId.trim().length === 0) {
    return null;
  }

  try {
    const raw = storage.getItem(getSubmissionStorageKey(formId, revision));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const validated = FormSubmissionRecordSchema.safeParse(parsed);
    if (!validated.success) return null;
    return validated.data;
  } catch {
    return null;
  }
}

/**
 * Returns `true` if `(formId, revision)` has already been submitted on this browser.
 * Safely returns `false` in SSR/Node or when storage is unavailable.
 */
export function hasFormBeenSubmitted(formId: string, revision = 1): boolean {
  return getFormSubmissionRecord(formId, revision) !== null;
}

/**
 * Marks `(formId, revision)` as submitted in localStorage.
 * Safely returns the record in SSR/Node without throwing.
 */
export function markFormSubmitted(
  formId: string,
  revision = 1,
  submittedAtIso: string = new Date().toISOString(),
  replyCode?: string,
): FormSubmissionRecord {
  const record: FormSubmissionRecord = {
    formId,
    revision,
    submittedAtIso,
    ...(replyCode !== undefined ? { replyCode } : {}),
  };

  const storage = getSafeLocalStorage();
  if (!storage || formId.trim().length === 0) {
    return record;
  }

  try {
    storage.setItem(getSubmissionStorageKey(formId, revision), JSON.stringify(record));
  } catch {
    // Ignore storage quota / private-mode restrictions cleanly.
  }

  return record;
}
