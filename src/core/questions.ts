import type { ClaimLabel, SupportedLanguage, TemplateSlot } from '@/shared/schemas';
import { ALL_TEMPLATE_SLOTS, flagVagueTerms } from './label';
import type { VerifiedClaim } from './verify';

/**
 * F12 (buildChecklist, rankQuestions) & F24 (quoteReadiness).
 * Governing spec: BP §7 (F12, F24), §13.2, Appendix A.
 *
 * Pure TypeScript. Questions affecting price or date always rank first.
 */

export interface ChecklistItem {
  id: string;
  slot?: TemplateSlot;
  label: string;
  status: ClaimLabel;
  affectsPriceOrDate: boolean;
  quote?: string;
  reason: string;
}

export interface RankedQuestion {
  id: string;
  slot?: TemplateSlot;
  question: string;
  affectsPriceOrDate: boolean;
  priority: number;
  sourceLabel: 'Unclear' | 'Missing';
  sourceQuote?: string;
}

export type QuoteReadiness = 'not_ready' | 'partly_ready' | 'ready_to_quote';

export interface QuoteReadinessResult {
  status: QuoteReadiness;
  confirmedCriticalCount: number;
  totalCriticalCount: number;
  missingCriticalSlots: TemplateSlot[];
  unclearCriticalSlots: TemplateSlot[];
  summary: string;
}

const PRICE_OR_DATE_SLOTS = new Set<TemplateSlot>([
  'deadline',
  'pages',
  'features',
  'currency',
  'hosting',
  'domain',
  'payment_trigger',
  'revisions',
]);

const CRITICAL_QUOTE_SLOTS: readonly TemplateSlot[] = [
  'pages',
  'features',
  'deadline',
  'currency',
  'payment_trigger',
  'revisions',
];

const SLOT_ORDER: Record<TemplateSlot, number> = {
  deadline: 1,
  pages: 2,
  features: 3,
  currency: 4,
  hosting: 5,
  domain: 6,
  payment_trigger: 7,
  revisions: 8,
  content_owner: 9,
  sign_off: 10,
};

const SLOT_TITLES: Record<TemplateSlot, string> = {
  pages: 'Pages & screen list',
  features: 'Features & compatibility',
  content_owner: 'Content & assets owner',
  deadline: 'Launch deadline',
  revisions: 'Revision rounds',
  sign_off: 'Final sign-off',
  hosting: 'Hosting arrangement',
  domain: 'Domain ownership',
  currency: 'Budget & currency',
  payment_trigger: 'Payment schedule & trigger',
};

type LocalizedSlotQuestions = Record<TemplateSlot, string>;

const QUESTIONS_EN: LocalizedSlotQuestions = {
  deadline: 'What exact calendar date is the launch target?',
  pages: 'Which specific pages or screens do you need?',
  features: 'Which exact features and device targets are required?',
  currency: 'Which currency is the budget in, and what is the total budget?',
  hosting: 'Who provides and pays for hosting?',
  domain: 'Do you already own the domain name, or should it be included?',
  payment_trigger: 'What payment split and milestone triggers work for you?',
  revisions: 'How many rounds of revisions are included?',
  content_owner: 'Who writes and supplies the text, logo, and images, and by what date?',
  sign_off: 'Who has final sign-off authority on each milestone?',
};

const QUESTIONS_TA: LocalizedSlotQuestions = {
  deadline: 'இணையதளத்தை வெளியிட வேண்டிய சரியான காலண்டர் தேதி என்ன?',
  pages: 'எந்தெந்த பக்கங்கள் (pages) தேவை என்பதைக் குறிப்பிட முடியுமா?',
  features: 'என்னென்ன வசதிகள் (features) மற்றும் சாதன ஆதரவு தேவை?',
  currency: 'பட்ஜெட் எந்த நாணயத்தில் (INR / USD) உள்ளது?',
  hosting: 'ஹோஸ்டிங் யார் ஏற்பாடு செய்வது?',
  domain: 'டொமைன் பெயர் ஏற்கனவே உள்ளதா அல்லது புதிதாக வாங்க வேண்டுமா?',
  payment_trigger: 'கட்டண முறை (முன்பணம் மற்றும் மீதித் தொகை) எப்படி இருக்க வேண்டும்?',
  revisions: 'எத்தனை சுற்று திருத்தங்கள் (revisions) சேர்க்கப்பட வேண்டும்?',
  content_owner: 'உள்ளடக்கம், லோகோ மற்றும் படங்களை யார், எப்போது வழங்குவார்கள்?',
  sign_off: 'இறுதி ஒப்புதல் (sign-off) அளிப்பவர் யார்?',
};

const QUESTIONS_HI: LocalizedSlotQuestions = {
  deadline: 'लॉन्च की सटीक कैलेंडर तारीख क्या है?',
  pages: 'आपको कौन-कौन से पेज या स्क्रीन चाहिए?',
  features: 'कौन-कौन से फीचर्स और डिवाइस सपोर्ट जरूरी हैं?',
  currency: 'बजट किस करेंसी (INR / USD) में है?',
  hosting: 'होस्टिंग कौन उपलब्ध कराएगा और उसका खर्च किसका होगा?',
  domain: 'क्या डोमेन नाम पहले से है या नया लेना होगा?',
  payment_trigger: 'भुगतान के चरण (एडवांस और बाकी राशि) क्या रहेंगे?',
  revisions: 'कितने राउंड के बदलाव (revisions) शामिल रहेंगे?',
  content_owner: 'टेक्स्ट, लोगो और फोटो कौन देगा और किस तारीख तक?',
  sign_off: 'अंतिम मंजूरी (sign-off) कौन देगा?',
};

function getLocalizedSlotQuestion(slot: TemplateSlot, language: SupportedLanguage): string {
  if (language === 'ta') return QUESTIONS_TA[slot];
  if (language === 'hi') return QUESTIONS_HI[slot];
  return QUESTIONS_EN[slot];
}

/**
 * F12: Build a deliverables and scope checklist covering all 10 template slots plus extra claims.
 */
export function buildChecklist(claims: readonly VerifiedClaim[]): ChecklistItem[] {
  const items: ChecklistItem[] = [];

  for (const slot of ALL_TEMPLATE_SLOTS) {
    const slotClaims = claims.filter((c) => c.slot === slot);
    const confirmed = slotClaims.find((c) => c.label === 'Confirmed');
    const unclear = slotClaims.find((c) => c.label === 'Unclear');
    const chosen = confirmed ?? unclear ?? slotClaims[0];

    if (chosen !== undefined) {
      items.push({
        id: `slot-${slot}`,
        slot,
        label: `${SLOT_TITLES[slot]}: ${chosen.point}`,
        status: chosen.label,
        affectsPriceOrDate: PRICE_OR_DATE_SLOTS.has(slot),
        ...(chosen.quote.length > 0 ? { quote: chosen.quote } : {}),
        reason: chosen.reason,
      });
    } else {
      items.push({
        id: `slot-${slot}`,
        slot,
        label: SLOT_TITLES[slot],
        status: 'Missing',
        affectsPriceOrDate: PRICE_OR_DATE_SLOTS.has(slot),
        reason: `No confirmed or unclear claim covers ${slot}`,
      });
    }
  }

  // Include non-slot claims (e.g. style unclear or extra deliverables)
  let extraIndex = 0;
  for (const claim of claims) {
    if (claim.slot !== undefined) continue;
    extraIndex += 1;
    items.push({
      id: `extra-${String(extraIndex)}`,
      label: claim.point,
      status: claim.label,
      affectsPriceOrDate: false,
      ...(claim.quote.length > 0 ? { quote: claim.quote } : {}),
      reason: claim.reason,
    });
  }

  return items;
}

/**
 * F12: Generate and rank client clarification questions.
 * Questions affecting price or date ALWAYS come first. Capped at `maxQuestions` (<= 20 per BP §13.2).
 */
export function rankQuestions(
  claims: readonly VerifiedClaim[],
  language: SupportedLanguage = 'en',
  maxQuestions = 20,
): RankedQuestion[] {
  const cap = Math.max(1, Math.min(20, maxQuestions));
  const raw: Array<Omit<RankedQuestion, 'priority'> & { sortRank: number }> = [];
  const coveredTopics = new Set<string>();

  // 1. Questions from Unclear claims
  for (const claim of claims) {
    if (claim.label !== 'Unclear') continue;
    const topicKey = claim.slot ?? claim.point.toLowerCase();
    if (coveredTopics.has(topicKey)) continue;
    coveredTopics.add(topicKey);

    const vague = claim.quote.length > 0 ? flagVagueTerms(claim.quote, language) : [];
    const firstVague = vague[0];
    const affectsPriceOrDate =
      (claim.slot !== undefined && PRICE_OR_DATE_SLOTS.has(claim.slot)) ||
      firstVague?.slot === 'deadline';

    let question: string;
    if (claim.slot !== undefined) {
      question = getLocalizedSlotQuestion(claim.slot, language);
    } else if (firstVague !== undefined) {
      question = firstVague.question;
    } else {
      question = `Could you clarify "${claim.point}" with specific details?`;
    }

    const sortRank =
      claim.slot !== undefined ? SLOT_ORDER[claim.slot] : affectsPriceOrDate ? 5 : 20;

    raw.push({
      id: `q-${topicKey}`,
      ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
      question,
      affectsPriceOrDate,
      sourceLabel: 'Unclear',
      ...(claim.quote.length > 0 ? { sourceQuote: claim.quote } : {}),
      sortRank,
    });
  }

  // 2. Follow-up question if pages slot was Confirmed with "at least"
  const atLeastPages = claims.find(
    (c) => c.slot === 'pages' && c.label === 'Confirmed' && /\bat\s+least\b/i.test(c.quote),
  );
  if (atLeastPages !== undefined && !coveredTopics.has('pages')) {
    coveredTopics.add('pages');
    raw.push({
      id: 'q-pages-beyond-minimum',
      slot: 'pages',
      question:
        language === 'ta'
          ? 'குறிப்பிட்ட பக்கங்களுக்கு மேல் வேறு என்ன பக்கங்கள் தேவை?'
          : language === 'hi'
            ? 'बताए गए पेजों के अलावा और कौन से पेज चाहिए?'
            : 'Which pages beyond the stated minimum do you need?',
      affectsPriceOrDate: true,
      sourceLabel: 'Unclear',
      sourceQuote: atLeastPages.quote,
      sortRank: SLOT_ORDER.pages,
    });
  }

  // 3. Questions for Missing template slots
  for (const slot of ALL_TEMPLATE_SLOTS) {
    const hasConfirmed = claims.some((c) => c.slot === slot && c.label === 'Confirmed');
    if (hasConfirmed || coveredTopics.has(slot)) continue;
    coveredTopics.add(slot);

    raw.push({
      id: `q-missing-${slot}`,
      slot,
      question: getLocalizedSlotQuestion(slot, language),
      affectsPriceOrDate: PRICE_OR_DATE_SLOTS.has(slot),
      sourceLabel: 'Missing',
      sortRank: SLOT_ORDER[slot],
    });
  }

  // Sort strictly: price/date questions first, then by slot rank, then Unclear before Missing
  raw.sort((a, b) => {
    if (a.affectsPriceOrDate !== b.affectsPriceOrDate) {
      return a.affectsPriceOrDate ? -1 : 1;
    }
    if (a.sortRank !== b.sortRank) {
      return a.sortRank - b.sortRank;
    }
    if (a.sourceLabel !== b.sourceLabel) {
      return a.sourceLabel === 'Unclear' ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });

  return raw.slice(0, cap).map((item, idx) => ({
    id: item.id,
    ...(item.slot !== undefined ? { slot: item.slot } : {}),
    question: item.question,
    affectsPriceOrDate: item.affectsPriceOrDate,
    priority: idx + 1,
    sourceLabel: item.sourceLabel,
    ...(item.sourceQuote !== undefined ? { sourceQuote: item.sourceQuote } : {}),
  }));
}

/**
 * F24: Compute rule-based quote readiness from the checklist.
 * Shows exactly which critical items are missing or unclear.
 */
export function quoteReadiness(checklist: readonly ChecklistItem[]): QuoteReadinessResult {
  const missingCriticalSlots: TemplateSlot[] = [];
  const unclearCriticalSlots: TemplateSlot[] = [];
  let confirmedCriticalCount = 0;

  for (const slot of CRITICAL_QUOTE_SLOTS) {
    const item = checklist.find((c) => c.slot === slot);
    if (item === undefined || item.status === 'Missing') {
      missingCriticalSlots.push(slot);
    } else if (item.status === 'Unclear') {
      unclearCriticalSlots.push(slot);
    } else {
      confirmedCriticalCount += 1;
    }
  }

  const totalCriticalCount = CRITICAL_QUOTE_SLOTS.length;
  let status: QuoteReadiness;
  if (missingCriticalSlots.length === 0 && unclearCriticalSlots.length === 0) {
    status = 'ready_to_quote';
  } else if (confirmedCriticalCount < 2) {
    status = 'not_ready';
  } else {
    status = 'partly_ready';
  }

  const issues: string[] = [];
  if (missingCriticalSlots.length > 0) {
    issues.push(`Missing: ${missingCriticalSlots.join(', ')}`);
  }
  if (unclearCriticalSlots.length > 0) {
    issues.push(`Unclear: ${unclearCriticalSlots.join(', ')}`);
  }

  const summary =
    status === 'ready_to_quote'
      ? 'All critical scope, deadline, currency, payment, and revision items are confirmed.'
      : `Quote readiness is ${status.replace('_', ' ')} (${String(confirmedCriticalCount)}/${String(totalCriticalCount)} critical slots confirmed). ${issues.join('; ')}`;

  return {
    status,
    confirmedCriticalCount,
    totalCriticalCount,
    missingCriticalSlots,
    unclearCriticalSlots,
    summary,
  };
}
