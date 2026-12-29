import type { FreelancerTermsSnapshot } from './brief-status';
import { maskPersonalData } from './mask';

/**
 * Pure export-enhancement helpers for Briefora documents (PDF, DOCX, Markdown, WhatsApp).
 * Governing spec: BP §6 (principles 1, 5, 6), §9.1, §10, §13, §14.1, §18; Fig 5, Fig 10.
 *
 * Zero DOM, zero network, zero storage imports. Pure TypeScript only.
 */

export type ExportAudienceMode = 'client_safe' | 'internal_audit';

export type BilingualSecondLanguage = 'none' | 'ta' | 'hi';

export type ExportSignatureMode = 'none' | 'typed' | 'drawn';

export const SIGNATURE_PNG_DATA_URL_PREFIX = 'data:image/png;base64,';
export const MAX_SIGNATURE_IMAGE_BYTES = 150 * 1024;

export type ExportReadiness = 'not_ready' | 'partly_ready' | 'ready_to_quote';

export type ExportChecklistStatus =
  'confirmed' | 'unclear' | 'missing' | 'Confirmed' | 'Unclear' | 'Missing';

export interface ExportChecklistInputItem {
  label: string;
  status: ExportChecklistStatus;
  quote?: string;
  slot?: string;
  reason?: string;
}

export interface ProvenanceEntry {
  point: string;
  quote: string;
  spanStart?: number | null;
  spanEnd?: number | null;
  channel?: string;
  sender?: string;
  timestamp?: string;
}

export interface ScopeHealthCounts {
  confirmed: number;
  unclear: number;
  missing: number;
  readiness: ExportReadiness;
}

export interface CoBrandingConfig {
  studioName: string;
  logoDataUrl?: string;
  enabled: boolean;
}

export interface ExportDroppedClaim {
  point: string;
  originalLabel?: string;
  reason: string;
  quote?: string;
}

export interface ExportConfidenceEntry {
  point: string;
  score: number;
  threshold?: number;
  note?: string;
}

export interface ExportPaymentMilestone {
  label: string;
  trigger?: string;
  amount?: number;
  currency?: string;
}

export interface ExportDocumentOptions {
  audienceMode: ExportAudienceMode;
  includeProvenance: boolean;
  includeSignOff: boolean;
  includeRisksBox: boolean;
  includeQr: boolean;
  proposalMode: boolean;
  bilingualLang: BilingualSecondLanguage;
  snapshotVersion?: number;
  approvalStatus?: string;
  clientLinkUrl?: string;
  auditChainHead?: string;
  exclusions?: string[];
  revisionLimit?: string;
  validityNote?: string;
  paymentMilestones?: ExportPaymentMilestone[];
  quoteAmount?: number;
  currency?: string;
  coBranding?: CoBrandingConfig;
  droppedClaims?: ExportDroppedClaim[];
  confidenceEntries?: ExportConfidenceEntry[];
  preFlightMaskPii?: boolean;
  provenanceEntries?: ProvenanceEntry[];
  freelancerName?: string;
  clientOrCompanyName?: string;
  signatureMode?: ExportSignatureMode;
  typedSignature?: string;
  signatureImageDataUrl?: string;
  includeVerifiedSeal?: boolean;
  generatedAtIso?: string;
  freelancerTerms?: FreelancerTermsSnapshot;
}

export const DEFAULT_EXPORT_DOCUMENT_OPTIONS: ExportDocumentOptions = {
  audienceMode: 'client_safe',
  includeProvenance: false,
  includeSignOff: false,
  includeRisksBox: true,
  includeQr: false,
  proposalMode: false,
  bilingualLang: 'none',
};

export const OUT_OF_SCOPE_DISPOSITION = 'Out of Scope / Not Included Unless Confirmed' as const;

export interface UnresolvedRiskItem {
  label: string;
  status: 'unclear' | 'missing';
  quote?: string;
  slot?: string;
  reason?: string;
  disposition: typeof OUT_OF_SCOPE_DISPOSITION;
}

export interface WhatsAppBriefInput {
  projectTitle: string;
  clientLabel?: string;
  scopeConfirmed: readonly string[];
  paymentConfirmed?: readonly string[];
  timeline?: string;
  questions: readonly { question: string; impactsPriceOrDate?: boolean }[];
  readiness?: ExportReadiness;
}

export interface ExportPreFlightPiiResult {
  hasPii: boolean;
  totalMatches: number;
  counts: Record<string, number>;
  maskedTexts: string[];
}

export interface OfflineAuditQrPayloadInput {
  projectLabel: string;
  chainHead: string;
  state?: string;
  amount?: number | string;
}

export interface ProposalSummaryInput {
  scopeConfirmed: readonly string[];
  unresolvedItems: readonly string[];
  paymentConfirmed: readonly string[];
  totalConfirmedAmount?: number;
  currency?: string;
  validityNote?: string;
}

export interface ProposalSummary {
  fixedScope: string[];
  optionalAddOns: string[];
  paymentTerms: string[];
  pricingStatus: 'confirmed' | 'to_be_confirmed';
  confirmedAmount?: number;
  currency?: string;
  totalLabel: string;
  validityNote: string;
}

export interface BilingualLabelPair {
  en: string;
  secondary?: string;
  combined: string;
}

export interface BilingualSectionLabels {
  briefTitle: BilingualLabelPair;
  proposalTitle: BilingualLabelPair;
  confirmedScope: BilingualLabelPair;
  payment: BilingualLabelPair;
  timeline: BilingualLabelPair;
  clientResponsibilities: BilingualLabelPair;
  styleNotes: BilingualLabelPair;
  otherTerms: BilingualLabelPair;
  checklist: BilingualLabelPair;
  questions: BilingualLabelPair;
  unresolvedRisks: BilingualLabelPair;
  provenance: BilingualLabelPair;
  signOff: BilingualLabelPair;
  statusConfirmed: BilingualLabelPair;
  statusUnclear: BilingualLabelPair;
  statusMissing: BilingualLabelPair;
  toBeConfirmed: BilingualLabelPair;
  outOfScopeDisposition: BilingualLabelPair;
  readiness: BilingualLabelPair;
  changes: BilingualLabelPair;
  clientLink: BilingualLabelPair;
}

function normalizeStatus(status: ExportChecklistStatus): 'confirmed' | 'unclear' | 'missing' {
  const lower = status.toLowerCase();
  if (lower === 'confirmed') return 'confirmed';
  if (lower === 'unclear') return 'unclear';
  return 'missing';
}

function cleanNonEmptyStrings(items: readonly string[]): string[] {
  return items.map((s) => s.trim()).filter((s) => s.length > 0);
}

/**
 * #4: Compute monochrome scope-health summary counts from a checklist and readiness state.
 */
export function computeScopeHealthCounts(
  checklist: readonly ExportChecklistInputItem[],
  readiness: ExportReadiness,
): ScopeHealthCounts {
  let confirmed = 0;
  let unclear = 0;
  let missing = 0;

  for (const item of checklist) {
    const normalized = normalizeStatus(item.status);
    if (normalized === 'confirmed') {
      confirmed += 1;
    } else if (normalized === 'unclear') {
      unclear += 1;
    } else {
      missing += 1;
    }
  }

  return { confirmed, unclear, missing, readiness };
}

/**
 * #5: Extract explicit Missing and Unclear items for the
 * "Out of Scope / Not Included Unless Confirmed" table.
 */
export function extractUnresolvedRisks(
  checklist: readonly ExportChecklistInputItem[],
): UnresolvedRiskItem[] {
  const risks: UnresolvedRiskItem[] = [];

  for (const item of checklist) {
    const normalized = normalizeStatus(item.status);
    if (normalized === 'confirmed') {
      continue;
    }
    risks.push({
      label: item.label.trim(),
      status: normalized,
      ...(item.quote !== undefined && item.quote.trim().length > 0
        ? { quote: item.quote.trim() }
        : {}),
      ...(item.slot !== undefined ? { slot: item.slot } : {}),
      ...(item.reason !== undefined && item.reason.trim().length > 0
        ? { reason: item.reason.trim() }
        : {}),
      disposition: OUT_OF_SCOPE_DISPOSITION,
    });
  }

  return risks;
}

interface WhatsAppCopyStrings {
  intro: string;
  confirmedHeading: string;
  needFromYouHeading: string;
  nextStepHeading: string;
  timelinePrefix: string;
  paymentPrefix: string;
  toBeConfirmed: string;
  noQuestions: string;
  nextStepWithLink: string;
  nextStepNoLink: string;
  truncatedSuffix: string;
}

// Note: TA and HI strings align with src/i18n/{ta,hi}.json labels where present.
// needs-native-review: intro/next-step wording for ta and hi requires native speaker review.
const WHATSAPP_STRINGS: Record<'en' | 'ta' | 'hi', WhatsAppCopyStrings> = {
  en: {
    intro: 'Hi, here is the verified summary for',
    confirmedHeading: '*Confirmed*',
    needFromYouHeading: '*Need from you*',
    nextStepHeading: '*Next step*',
    timelinePrefix: 'Timeline:',
    paymentPrefix: 'Payment:',
    toBeConfirmed: 'To be confirmed',
    noQuestions: 'No open questions right now.',
    nextStepWithLink: 'Please review and reply using this link:',
    nextStepNoLink: 'Please reply to confirm these points before we lock the scope.',
    truncatedSuffix: '... (shortened for WhatsApp)',
  },
  ta: {
    intro: 'வணக்கம், உறுதிசெய்யப்பட்ட சுருக்கம்:', // needs-native-review
    confirmedHeading: '*Confirmed / உறுதிசெய்யப்பட்டது*', // needs-native-review
    needFromYouHeading: '*Need from you / உங்களிடம் தேவை*', // needs-native-review
    nextStepHeading: '*Next step / அடுத்த படி*', // needs-native-review
    timelinePrefix: 'காலக்கெடு:', // needs-native-review
    paymentPrefix: 'கட்டணம்:', // needs-native-review
    toBeConfirmed: 'உறுதிப்படுத்தப்பட வேண்டும்',
    noQuestions: 'தற்போது திறந்த கேள்விகள் இல்லை.', // needs-native-review
    nextStepWithLink: 'இந்த இணைப்பில் உங்கள் பதிலை அனுப்பவும்:', // needs-native-review
    nextStepNoLink: 'வரம்பை உறுதி செய்ய இந்தப் புள்ளிகளுக்குப் பதிலளிக்கவும்.', // needs-native-review
    truncatedSuffix: '... (WhatsApp-க்காக சுருக்கப்பட்டது)', // needs-native-review
  },
  hi: {
    intro: 'नमस्ते, पुष्ट ब्रीफ़ सारांश:', // needs-native-review
    confirmedHeading: '*Confirmed / पुष्ट*', // needs-native-review
    needFromYouHeading: '*Need from you / आपसे जानकारी चाहिए*', // needs-native-review
    nextStepHeading: '*Next step / अगला कदम*', // needs-native-review
    timelinePrefix: 'समयसीमा:', // needs-native-review
    paymentPrefix: 'भुगतान:', // needs-native-review
    toBeConfirmed: 'पुष्टि की जानी बाकी',
    noQuestions: 'अभी कोई खुला प्रश्न नहीं है।', // needs-native-review
    nextStepWithLink: 'कृपया इस लिंक से अपने उत्तर भेजें:', // needs-native-review
    nextStepNoLink: 'कृपया स्कोप लॉक करने से पहले इन बिंदुओं की पुष्टि करें।', // needs-native-review
    truncatedSuffix: '... (WhatsApp के लिए छोटा किया गया)', // needs-native-review
  },
};

function truncateCleanly(text: string, maxChars: number, suffix: string): string {
  if (maxChars <= 0) return '';
  if (text.length <= maxChars) return text;

  const fullSuffix = `\n${suffix}`;
  if (maxChars <= suffix.length) {
    return text.slice(0, maxChars);
  }
  if (maxChars <= fullSuffix.length) {
    return text.slice(0, maxChars - suffix.length) + suffix;
  }

  const budget = maxChars - fullSuffix.length;
  const candidate = text.slice(0, budget);
  const lastNewline = candidate.lastIndexOf('\n');
  const lastSpace = candidate.lastIndexOf(' ');

  let cutAt = budget;
  if (lastNewline >= Math.floor(budget * 0.6)) {
    cutAt = lastNewline;
  } else if (lastSpace >= Math.floor(budget * 0.6)) {
    cutAt = lastSpace;
  }

  const trimmed = candidate.slice(0, cutAt).trimEnd();
  return `${trimmed}${fullSuffix}`;
}

/**
 * #8: Build a ready-to-paste WhatsApp brief message with bold
 * *Confirmed* / *Need from you* / *Next step* sections in EN, TA, or HI.
 * Never translates client text. Truncates cleanly at or below `maxChars`.
 */
export function buildWhatsAppBriefTemplate(
  brief: WhatsAppBriefInput,
  lang: 'en' | 'ta' | 'hi' = 'en',
  clientLinkUrl?: string,
  maxChars = 3500,
): string {
  if (maxChars <= 0) {
    return '';
  }

  const copy = WHATSAPP_STRINGS[lang];
  const rawTitle = brief.projectTitle.trim();
  const title =
    rawTitle.length > 0 && !/^(?:general chats|unsaved chat)$/i.test(rawTitle)
      ? rawTitle
      : 'Project brief';
  const rawClient = brief.clientLabel?.trim() ?? '';
  const clientSuffix =
    rawClient.length > 0 && !/^independent$/i.test(rawClient) ? ` (${rawClient})` : '';

  const confirmedLines: string[] = [];
  const scopeItems = cleanNonEmptyStrings(brief.scopeConfirmed);
  if (scopeItems.length > 0) {
    for (const item of scopeItems) {
      confirmedLines.push(`- ${item}`);
    }
  } else {
    confirmedLines.push(`- ${copy.toBeConfirmed}`);
  }

  const paymentItems =
    brief.paymentConfirmed !== undefined ? cleanNonEmptyStrings(brief.paymentConfirmed) : [];
  if (paymentItems.length > 0) {
    confirmedLines.push(`- ${copy.paymentPrefix} ${paymentItems.join('; ')}`);
  }

  if (brief.timeline !== undefined && brief.timeline.trim().length > 0) {
    confirmedLines.push(`- ${copy.timelinePrefix} ${brief.timeline.trim()}`);
  }

  const questionLines: string[] = [];
  const nonEmptyQuestions = brief.questions.filter((q) => q.question.trim().length > 0);
  if (nonEmptyQuestions.length > 0) {
    nonEmptyQuestions.forEach((q, idx) => {
      const cleanQ = q.question.replace(/\s*\(affects price or date\)/gi, '').trim();
      questionLines.push(`${String(idx + 1)}. ${cleanQ}`);
    });
  } else {
    questionLines.push(`- ${copy.noQuestions}`);
  }

  const trimmedLink = clientLinkUrl?.trim() ?? '';
  const nextStepLine =
    trimmedLink.length > 0 ? `${copy.nextStepWithLink} ${trimmedLink}` : copy.nextStepNoLink;

  const message = [
    `${copy.intro} *${title}*${clientSuffix}`,
    '',
    copy.confirmedHeading,
    ...confirmedLines,
    '',
    copy.needFromYouHeading,
    ...questionLines,
    '',
    copy.nextStepHeading,
    nextStepLine,
  ].join('\n');

  return truncateCleanly(message, maxChars, copy.truncatedSuffix);
}

/**
 * #11: Run on-device pre-flight PII scan and masking across export text fields
 * using the existing `maskPersonalData` engine (F04).
 */
export function runExportPreFlightPiiCheck(texts: readonly string[]): ExportPreFlightPiiResult {
  const counts: Record<string, number> = {
    email: 0,
    phone: 0,
    bank_account: 0,
    id: 0,
  };
  let totalMatches = 0;
  const maskedTexts: string[] = [];

  for (const text of texts) {
    const result = maskPersonalData(text);
    maskedTexts.push(result.maskedText);
    for (const entry of result.entries) {
      counts[entry.category] = (counts[entry.category] ?? 0) + 1;
      totalMatches += 1;
    }
  }

  return {
    hasPii: totalMatches > 0,
    totalMatches,
    counts,
    maskedTexts,
  };
}

function sanitizeQrField(value: string, maxLength: number): string {
  const collapsed = value.replace(/\s+/g, ' ').trim();
  const masked = maskPersonalData(collapsed).maskedText;
  return masked.length > maxLength ? masked.slice(0, maxLength) : masked;
}

/**
 * #2: Build a compact offline audit-chain QR JSON payload containing zero PII.
 * Masks any accidental PII in labels/strings before serialization.
 */
export function buildOfflineAuditQrPayload(input: OfflineAuditQrPayloadInput): string {
  const payload: Record<string, string | number> = {
    v: 1,
    kind: 'briefora-audit',
    project: sanitizeQrField(input.projectLabel, 60),
    head: sanitizeQrField(input.chainHead, 128),
  };

  if (input.state !== undefined && input.state.trim().length > 0) {
    payload.state = sanitizeQrField(input.state, 32);
  }

  if (typeof input.amount === 'number' && Number.isFinite(input.amount)) {
    payload.amount = input.amount;
  } else if (typeof input.amount === 'string' && input.amount.trim().length > 0) {
    payload.amount = sanitizeQrField(input.amount, 32);
  }

  return JSON.stringify(payload);
}

const DEFAULT_VALIDITY_NOTE =
  'Subject to client confirmation of all unresolved items before work begins.';

/**
 * #7: Derive a deterministic Proposal / Quotation summary.
 * Never invents prices, rates, or validity dates.
 */
export function deriveProposalSummary(input: ProposalSummaryInput): ProposalSummary {
  const fixedScope = cleanNonEmptyStrings(input.scopeConfirmed);
  const optionalAddOns = cleanNonEmptyStrings(input.unresolvedItems);
  const paymentTerms = cleanNonEmptyStrings(input.paymentConfirmed);
  const trimmedCurrency = input.currency?.trim();
  const validityNote =
    input.validityNote !== undefined && input.validityNote.trim().length > 0
      ? input.validityNote.trim()
      : DEFAULT_VALIDITY_NOTE;

  const hasConfirmedAmount =
    input.totalConfirmedAmount !== undefined &&
    Number.isFinite(input.totalConfirmedAmount) &&
    input.totalConfirmedAmount >= 0;

  if (hasConfirmedAmount) {
    const amount = input.totalConfirmedAmount as number;
    const totalLabel =
      trimmedCurrency !== undefined && trimmedCurrency.length > 0
        ? `${trimmedCurrency} ${String(amount)}`
        : String(amount);
    return {
      fixedScope,
      optionalAddOns,
      paymentTerms,
      pricingStatus: 'confirmed',
      confirmedAmount: amount,
      ...(trimmedCurrency !== undefined && trimmedCurrency.length > 0
        ? { currency: trimmedCurrency }
        : {}),
      totalLabel,
      validityNote,
    };
  }

  return {
    fixedScope,
    optionalAddOns,
    paymentTerms,
    pricingStatus: 'to_be_confirmed',
    ...(trimmedCurrency !== undefined && trimmedCurrency.length > 0
      ? { currency: trimmedCurrency }
      : {}),
    totalLabel: 'To be confirmed',
    validityNote,
  };
}

// Aligned with src/i18n/{ta,hi}.json conventions for labels/nav terms.
// needs-native-review: additional section headings marked below need native speaker review.
const SECONDARY_SECTION_LABELS: Record<
  'ta' | 'hi',
  Record<keyof BilingualSectionLabels, string>
> = {
  ta: {
    briefTitle: 'திட்டச் சுருக்கம்', // needs-native-review
    proposalTitle: 'முன்மொழிவு / கட்டணச் சுருக்கம்', // needs-native-review
    confirmedScope: 'உறுதிசெய்யப்பட்ட வரம்பு', // needs-native-review
    payment: 'உறுதிசெய்யப்பட்ட கட்டணம்', // needs-native-review
    timeline: 'காலக்கெடு', // needs-native-review
    clientResponsibilities: 'வாடிக்கையாளர் பொறுப்புகள்', // needs-native-review
    styleNotes: 'பாணி குறிப்புகள்', // needs-native-review
    otherTerms: 'மற்ற விதிமுறைகள்', // needs-native-review
    checklist: 'வழங்க வேண்டிய பட்டியல்', // needs-native-review
    questions: 'வாடிக்கையாளருக்கான கேள்விகள்', // needs-native-review
    unresolvedRisks: 'தீர்க்கப்படாதவை / சேர்க்கப்படாதவை', // needs-native-review
    provenance: 'மேற்கோள் ஆதாரப் பிற்சேர்க்கை', // needs-native-review
    signOff: 'வாடிக்கையாளர் ஒப்புதல்', // needs-native-review
    statusConfirmed: 'உறுதிசெய்யப்பட்டது', // from src/i18n/ta.json labels.Confirmed
    statusUnclear: 'தெளிவற்றது', // from src/i18n/ta.json labels.Unclear
    statusMissing: 'விடுபட்டது', // from src/i18n/ta.json labels.Missing
    toBeConfirmed: 'உறுதிப்படுத்தப்பட வேண்டும்', // from src/i18n/ta.json labels.toBeConfirmed
    outOfScopeDisposition: 'உறுதிசெய்யப்படாதவரை வரம்பிற்கு வெளியே', // needs-native-review
    readiness: 'கட்டண மதிப்பீட்டுத் தயார்நிலை', // needs-native-review
    changes: 'மாற்றங்கள்', // from src/i18n/ta.json nav.changes
    clientLink: 'வாடிக்கையாளர் இணைப்பு', // from src/i18n/ta.json nav.clientLink
  },
  hi: {
    briefTitle: 'प्रोजेक्ट ब्रीफ़', // needs-native-review
    proposalTitle: 'प्रस्ताव / कोटेशन सारांश', // needs-native-review
    confirmedScope: 'पुष्ट स्कोप', // needs-native-review
    payment: 'पुष्ट भुगतान', // needs-native-review
    timeline: 'समयसीमा', // needs-native-review
    clientResponsibilities: 'क्लाइंट की ज़िम्मेदारियाँ', // needs-native-review
    styleNotes: 'स्टाइल नोट्स', // needs-native-review
    otherTerms: 'अन्य शर्तें', // needs-native-review
    checklist: 'डिलीवरेबल्स चेकलिस्ट', // needs-native-review
    questions: 'क्लाइंट के लिए प्रश्न', // needs-native-review
    unresolvedRisks: 'असुलझे जोखिम / शामिल नहीं', // needs-native-review
    provenance: 'उद्धरण स्रोत परिशिष्ट', // needs-native-review
    signOff: 'क्लाइंट पुष्टि व हस्ताक्षर', // needs-native-review
    statusConfirmed: 'पुष्ट', // from src/i18n/hi.json labels.Confirmed
    statusUnclear: 'अस्पष्ट', // from src/i18n/hi.json labels.Unclear
    statusMissing: 'अनुपलब्ध', // from src/i18n/hi.json labels.Missing
    toBeConfirmed: 'पुष्टि की जानी बाकी', // from src/i18n/hi.json labels.toBeConfirmed
    outOfScopeDisposition: 'पुष्टि न होने तक स्कोप से बाहर', // needs-native-review
    readiness: 'कोट तैयारी स्थिति', // needs-native-review
    changes: 'बदलाव', // from src/i18n/hi.json nav.changes
    clientLink: 'क्लाइंट लिंक', // from src/i18n/hi.json nav.clientLink
  },
};

const ENGLISH_SECTION_LABELS: Record<keyof BilingualSectionLabels, string> = {
  briefTitle: 'Project Brief',
  proposalTitle: 'Proposal / Quotation Summary',
  confirmedScope: 'Confirmed Scope',
  payment: 'Budget & Payment Terms',
  timeline: 'Timeline',
  clientResponsibilities: 'Client Responsibilities',
  styleNotes: 'Style',
  otherTerms: 'Other (Revisions, Hosting, Domain, Sign-off)',
  checklist: 'Deliverables Checklist',
  questions: 'Questions for Client',
  unresolvedRisks: 'Unresolved Risks / Not Included',
  provenance: 'Quote-Provenance Appendix',
  signOff: 'Client Confirmation & Sign-Off',
  statusConfirmed: 'Confirmed',
  statusUnclear: 'Unclear',
  statusMissing: 'Missing',
  toBeConfirmed: 'To be confirmed',
  outOfScopeDisposition: OUT_OF_SCOPE_DISPOSITION,
  readiness: 'Quote readiness',
  changes: 'Changes',
  clientLink: 'Client link',
};

/**
 * #9: Return English document section headers optionally paired with Tamil or Hindi headers.
 * Never translates client text. Tamil/Hindi headings not already in `src/i18n/{ta,hi}.json`
 * are marked `needs-native-review`.
 */
export function getBilingualSectionLabels(
  secondLang: BilingualSecondLanguage,
): BilingualSectionLabels {
  const result = {} as BilingualSectionLabels;
  const keys = Object.keys(ENGLISH_SECTION_LABELS) as Array<keyof BilingualSectionLabels>;
  const secondaryMap = secondLang === 'none' ? undefined : SECONDARY_SECTION_LABELS[secondLang];

  for (const key of keys) {
    const en = ENGLISH_SECTION_LABELS[key];
    const secondary = secondaryMap?.[key];
    result[key] =
      secondary !== undefined
        ? { en, secondary, combined: `${en} / ${secondary}` }
        : { en, combined: en };
  }

  return result;
}

const TAMIL_SCRIPT_RE = /[\u0B80-\u0BFF]/;
const DEVANAGARI_SCRIPT_RE = /[\u0900-\u097F]/;

/**
 * Detect whether user-authored report text contains Tamil (U+0B80–U+0BFF)
 * or Devanagari/Hindi (U+0900–U+097F) script per BP §10.
 */
export function detectIndicScripts(texts: ReadonlyArray<string | undefined>): {
  hasTamil: boolean;
  hasHindi: boolean;
} {
  let hasTamil = false;
  let hasHindi = false;

  for (const text of texts) {
    if (!text) continue;
    if (!hasTamil && TAMIL_SCRIPT_RE.test(text)) {
      hasTamil = true;
    }
    if (!hasHindi && DEVANAGARI_SCRIPT_RE.test(text)) {
      hasHindi = true;
    }
    if (hasTamil && hasHindi) {
      break;
    }
  }

  return { hasTamil, hasHindi };
}

/**
 * Gate bilingual report headings so Tamil or Hindi ONLY appears when the
 * user's actual content contains that script; otherwise returns `'none'`
 * (English only). Never alters or strips verbatim user quotes.
 */
export function resolveEffectiveBilingualLang(
  requestedLang: BilingualSecondLanguage,
  texts: ReadonlyArray<string | undefined>,
): BilingualSecondLanguage {
  if (requestedLang === 'none') {
    return 'none';
  }
  const { hasTamil, hasHindi } = detectIndicScripts(texts);
  if (requestedLang === 'ta') {
    return hasTamil ? 'ta' : 'none';
  }
  return hasHindi ? 'hi' : 'none';
}

const BASE64_SIGNATURE_RE = /^[A-Za-z0-9+/]*={0,2}$/;

function computeBase64DecodedByteLength(base64: string): number {
  let padding = 0;
  if (base64.endsWith('==')) {
    padding = 2;
  } else if (base64.endsWith('=')) {
    padding = 1;
  }
  return Math.floor((base64.length * 3) / 4) - padding;
}

/**
 * Validate a drawn e-signature PNG data URL (prefix `data:image/png;base64,`,
 * valid base64 payload, non-empty, <= 150 KB decoded).
 */
export function isValidSignatureDataUrl(url: string | undefined): url is string {
  if (url === undefined || !url.startsWith(SIGNATURE_PNG_DATA_URL_PREFIX)) {
    return false;
  }

  const base64Body = url.slice(SIGNATURE_PNG_DATA_URL_PREFIX.length);
  if (
    base64Body.length === 0 ||
    base64Body.length % 4 !== 0 ||
    !BASE64_SIGNATURE_RE.test(base64Body)
  ) {
    return false;
  }

  const byteSize = computeBase64DecodedByteLength(base64Body);
  return byteSize > 0 && byteSize <= MAX_SIGNATURE_IMAGE_BYTES;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/**
 * Format a timestamp in the user's local timezone as e.g. `"28 Dec 2026, 09:50 AM"`.
 * Pass `timeZone: 'utc'` only when deterministic UTC output is explicitly needed.
 * Never returns `"Invalid Date"`. Returns `"Date unavailable"` for invalid inputs.
 */
export function formatReportDateTime(
  isoOrDate?: string | number | Date,
  timeZone: 'local' | 'utc' = 'local',
): string {
  const date = isoOrDate === undefined ? new Date() : new Date(isoOrDate);
  const time = date.getTime();
  if (!Number.isFinite(time)) {
    return 'Date unavailable';
  }

  const useUtc = timeZone === 'utc';
  const day = String(useUtc ? date.getUTCDate() : date.getDate()).padStart(2, '0');
  const month = SHORT_MONTHS[useUtc ? date.getUTCMonth() : date.getMonth()] ?? 'Jan';
  const year = String(useUtc ? date.getUTCFullYear() : date.getFullYear());

  const hours24 = useUtc ? date.getUTCHours() : date.getHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const hourStr = String(hours12).padStart(2, '0');
  const minuteStr = String(useUtc ? date.getUTCMinutes() : date.getMinutes()).padStart(2, '0');

  return `${day} ${month} ${year}, ${hourStr}:${minuteStr} ${period}`;
}

/**
 * Convert an internal readiness code into plain, client-friendly English.
 */
export function humanizeReadiness(readiness: ExportReadiness): string {
  switch (readiness) {
    case 'ready_to_quote':
      return 'Ready to Quote';
    case 'partly_ready':
      return 'Partly Ready to Quote';
    case 'not_ready':
      return 'Needs More Info Before Quoting';
  }
}

function titleCaseCode(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter((word) => word.length > 0)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

const HUMAN_EVENT_TYPE_MAP: Record<string, string> = {
  project_created: 'Project Created',
  snapshot_created: 'Scope Snapshot Saved',
  claim_dropped: 'Unverified Claim Removed',
  claim_downgraded: 'Claim Downgraded to Unclear',
  scope_checked: 'Scope Check Completed',
  change_order_drafted: 'Change Order Drafted',
  change_accepted: 'Change Order Accepted',
  change_rejected: 'Change Order Rejected',
  client_link_created: 'Client Answer Link Created',
  client_reply_applied: 'Client Reply Applied',
  unplanned_work_logged: 'Unplanned Work Logged',
  chat_copied_to_project: 'Chat Request Added to Project',
};

/**
 * Convert an audit event code into a plain-English label (zero snake_case jargon).
 */
export function humanizeEventType(type: string): string {
  const key = type
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (key.length === 0) {
    return 'Activity Recorded';
  }
  return HUMAN_EVENT_TYPE_MAP[key] ?? titleCaseCode(type);
}

const HUMAN_APPROVAL_STATUS_MAP: Record<string, string> = {
  draft: 'Draft',
  pending_approval: 'Pending Approval',
  approved: 'Approved',
  sent_to_client: 'Sent to Client',
  accepted: 'Accepted',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

/**
 * Convert a change-order or approval status code into plain-English display text.
 */
export function humanizeApprovalStatus(status?: string): string {
  if (status === undefined || status.trim().length === 0) {
    return 'Draft';
  }
  const key = status
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return HUMAN_APPROVAL_STATUS_MAP[key] ?? titleCaseCode(status);
}

/**
 * Format a hash or audit-chain fingerprint as `"a3f8c2...91b4e0"` (first 6 + last 6 chars).
 */
export function shortHashFingerprint(hash?: string): string {
  if (hash === undefined) {
    return '';
  }
  const trimmed = hash.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.length <= 12) {
    return trimmed;
  }
  return `${trimmed.slice(0, 6)}...${trimmed.slice(-6)}`;
}
