import type { SupportedLanguage } from '@/shared/schemas';
import {
  flagVagueTerms,
  hasExplicitCalendarDate,
  hasExplicitCurrency,
  hasHedgedCue,
  hasUndefinedReference,
  type CandidatePoint,
} from './label';
import type { Segment } from './segment';

/**
 * F06: extractPoints (rule-only extraction engine).
 * Governing spec: BP §7 (F06), §9, §10, Appendix A, Fig 2.
 *
 * Works completely offline without AI, DOM, network, or storage.
 * Produces candidate points with exact substrings from each segment so the
 * Quote-or-Drop verifier can validate every claim against the original text.
 */

const PAGES_RE =
  /(?:\b\d+\s*pages?\b|\b(?:home\s*page|homepage|contact\s*page|about\s*page|landing\s*page|menu\s*page|gallery\s*page|services?\s*page|pricing\s*page|blog\s*page|checkout\s*page|faq\s*page|portfolio\s*page|pages?)\b|\b(?:pakkam|pakkangal|home\s*pakkam|contact\s*pakkam)\b|முகப்பு(?:\s*பக்கம்)?|தொடர்பு\s*பக்கம்|பக்கங்கள்|होम\s*पेज|होमपेज|कॉन्टैक्ट\s*पेज|संपर्क\s*पेज)/i;

const FEATURES_RE =
  /(?:\b(?:works?\s+on\s+phones?|mobile\s*(?:friendly|responsive)?|responsive|contact\s*form|enquiry\s*form|booking(?:\s*form)?|appointment|whatsapp(?:\s*button|\s*integration)?|payment\s*gateway|razorpay|stripe|upi|login|signup|admin\s*panel|dashboard|cms|seo|search|filter|cart|checkout|ecommerce|e-commerce|blog|gallery|notifications?|chat)\b|\b(?:phone-?la|mobile-?la|phone\s+(?:par|pe)|mobile\s+(?:par|pe))\b|மொபைலில்|போனில்|படிவம்|मोबाइल|फ़ोन|फोन)/i;

const CONTENT_OWNER_RE =
  /(?:\b(?:logo|copy|content|text|photos?|images?|pictures?|videos?|assets?|write-?up)\b|உள்ளடக்கம்|லோகோ|कंटेंट|लोगो)/i;

const CONTENT_OWNER_PARTY_RE =
  /(?:\b(?:i\s+will\s+(?:send|provide|share|give|write)|we\s+(?:will|'ll)\s+(?:send|provide|share|give|write)|client\s+(?:provides?|sends?|supplies?)|you\s+(?:write|create|provide)|already\s+ready|content\s+is\s+ready)\b)/i;

const PAYMENT_TRIGGER_RE =
  /(?:\b(?:half\s+now|50%\s*(?:now|advance|upfront)|half\s+advance|advance|upfront|deposit|on\s+delivery|at\s+launch|on\s+launch|on\s+final\s+handover|milestone|split\s+payment|two\s+payments?|installments?|paathi\s*ippo|paathi|munpanam|aadha\s*abhi|adha\s*abhi|aadha\s*advance|shuru\s*mein)\b|முன்பணம்|பாதி\s*பணம்|அட்வான்ஸ்|एडवांस|अग्रिम|आधा\s*अभी)/i;

const EXPLICIT_MONEY_AMOUNT_RE =
  /(?:(?:₹|\$|€|£|\b(?:inr|rs\.?|usd|eur|gbp))\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:k|lakh|lakhs|cr))?|\b\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lakhs|cr|rooba|roobai|rubai|rupaiye|rupaye|rupya|rupees?|dollars?|euros?|pounds?|ரூபாய்|ரூ|रुपये|रुपए)\b|\b(?:budget|cost|fee|quote|total(?:\s+project)?\s+fee|advance|deposit|milestone|payment)(?:\s+(?:is|of|amount))?\s*[:=-]?\s*\d[\d,]*(?:\.\d+)?)/i;

const REVISIONS_RE =
  /(?:\b\d+\s*(?:revisions?|rounds?\s+of\s+(?:changes?|revisions?|edits?)|changes?|edits?)\b|\b(?:revisions?|revision\s*rounds?|unlimited\s+revisions?)\b|திருத்தங்கள்|रिवीजन|संशोधन)/i;

const SIGN_OFF_RE =
  /(?:\b(?:sign[- ]?off|final\s+approval|approves?|approved\s+by|decision\s+maker)\b|ஒப்புதல்|मंजूरी)/i;

const HOSTING_RE =
  /(?:\b(?:hosting|host\s+on|vercel|netlify|aws|hostinger|godaddy|cpanel|shared\s+server|cloud\s+server|server)\b|ஹோஸ்டிங்|சர்வர்|होस्टिंग|सर्वर)/i;

const DOMAIN_RE =
  /(?:\b(?:domain(?:\s*name)?)\b|\b[a-z0-9-]+\.(?:com|in|org|net|co\.in|io)\b|டொமைன்|डोमेन)/i;

const DEADLINE_CUE_RE =
  /(?:\b(?:launch|deliver|delivery|deadline|by|before|after|complete|finish|go\s+live|live|ready)\b|\b(?:seekiram|seekram|sikiram|adutha\s+va?aram|adutha\s+masam|jaldi|agle\s+hafte|agla\s+hafta)\b|சீக்கிரம்|அடுத்த\s+வாரம்|जल्दी|अगले\s+हफ्ते)/i;

const DELIVERABLE_NOUN_RE =
  /\b(website|web\s*app|landing\s*page|mobile\s*app|app|store|online\s*store|e-?commerce|portal|redesign|portfolio|dashboard)\b/i;

// Only emit standalone "Deliverable: ..." claims for concrete multi-word or distinct deliverables,
// never bare generic nouns like "website", "Store", "site", "app", or "page" inside headings/titles.
const SPECIFIC_DELIVERABLE_RE =
  /\b(?:(?:online|e-?commerce|responsive|custom|business|portfolio|static|dynamic|booking|multi-?page|one-?page|single-?page)\s+(?:website|web\s*app|store|portal|platform|dashboard|site)|web\s*app(?:lication)?|landing\s*page|mobile\s*app|e-?commerce(?:\s+(?:store|site|website|platform))?|client\s*portal|admin\s*(?:panel|dashboard)|(?:website|site)\s+redesign|redesign)\b/i;

const BUSINESS_FOR_RE = /\bfor\s+(?:my|our|the|a)\s+[a-z0-9][a-z0-9\s-]{1,35}/i;

const BARE_GREETING_RE =
  /^(?:(?:hey|hi|hello|hiya|yo|good\s+(?:morning|afternoon|evening)|namaste|vanakkam|thanks|thank\s+you|thx|cheers|regards)\b[\s,!.]*)+$/i;

const DOCUMENT_HEADER_LINE_RE =
  /^(?:(?:client\s+)?project\s+brief|proposal|statement\s+of\s+work|scope\s+document|requirements?\s+(?:brief|document|summary)|follow-?up\s+message|scope\s+change\s+reference|meeting\s+notes|document\s+summary)(?:\s*(?:[-–—:|(]|$))/i;

const NUMBERED_SECTION_HEADING_RE =
  /^\d{1,2}[.)]\s+(?:what\s+we\s+need|style,\s*timing|brand\s+notes|open\s+items|contact\s*(?:&|and)\s*escalation|overview|background|references?|notes|summary|about\s+(?:us|the\s+client)|timeline\s*(?:&|and)\s*budget)(?:\s*[^.]{0,40})?$/i;

const METADATA_LABEL_PREFIX_RE =
  /^(?:prepared\s+by|phone|ph|mob|mobile|whatsapp|wa|tel|cell|email|e-?mail|gst(?:\s*(?:no\.?|number|ref(?:erence)?))?|gstin|pan(?:\s*(?:no\.?|number|card))?|bank\s*(?:ref(?:erence)?|account|a\/c|acc)|account\s*(?:no\.?|number)?|date|from|to|subject|cc|bcc|sent|primary\s+contact|secondary\s+contact|secondary\s+store\s+manager|contact|address|location|author|version|doc(?:ument)?\s*(?:id|ref))\s*(?:\([^)]*\))?\s*:/i;

const STANDALONE_CONTACT_ENTRY_RE =
  /^[A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*){0,3}\s*\([^)]*(?:\+?\d[\d\s()-]{6,}|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})[^)]*\)[.,;]?$/;

function firstNonEmpty(text: string): string {
  return text.trim();
}

function normalizeForDedup(text: string): string {
  return text
    .replace(/^[\s•\-*–—·▪]+/, '')
    .replace(/\s+/g, ' ')
    .replace(/[.!?;:,]+$/g, '')
    .trim()
    .toLowerCase();
}

function isAllCapsHeader(text: string): boolean {
  const letters = text.match(/[A-Za-z]/g) ?? [];
  if (letters.length < 4) return false;
  if (/[a-z]/.test(text)) return false;
  if (EXPLICIT_MONEY_AMOUNT_RE.test(text)) return false;
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  return wordCount >= 2 && text.length <= 90;
}

function isMetadataOrHeaderLine(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) return true;
  if (BARE_GREETING_RE.test(trimmed)) return true;
  if (DOCUMENT_HEADER_LINE_RE.test(trimmed)) return true;
  if (NUMBERED_SECTION_HEADING_RE.test(trimmed)) return true;
  if (METADATA_LABEL_PREFIX_RE.test(trimmed)) return true;
  if (STANDALONE_CONTACT_ENTRY_RE.test(trimmed)) return true;

  // Pipe-delimited metadata row where every segment is a contact/metadata label:value pair
  if (trimmed.includes('|')) {
    const parts = trimmed
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2 && parts.some((p) => METADATA_LABEL_PREFIX_RE.test(p))) {
      return true;
    }
  }

  // Trailing-colon sub-label without body text (e.g. "Secondary Store Manager:")
  if (trimmed.endsWith(':') && trimmed.length <= 60 && !/\d/.test(trimmed)) {
    return true;
  }

  if (isAllCapsHeader(trimmed)) {
    return true;
  }

  return false;
}

function findBudgetQuote(sentence: string): string {
  const budgetPhrase = sentence.match(
    /(?:budget(?:\s+(?:is|of))?\s*[:=-]?\s*(?:₹|\$|€|£|inr|rs\.?|usd|eur|gbp)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lakhs|cr|rooba|roobai|rubai|rupaiye|rupaye|rupees?|dollars?|euros?|pounds?)?|(?:₹|\$|€|£|inr|rs\.?|usd|eur|gbp)\s*\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lakhs|cr)?|\b\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lakhs|cr|rooba|roobai|rubai|rupaiye|rupaye|rupees?|dollars?|euros?|pounds?|ரூபாய்|ரூ|रुपये|रुपए)\b)/i,
  );
  if (budgetPhrase?.[0]) {
    return budgetPhrase[0].trim();
  }
  return sentence.trim();
}

function cleanPointText(raw: string): string {
  return raw
    .replace(/^[\s•\-*–—·▪]+/, '')
    .replace(/[.!?;]+$/g, '')
    .trim();
}

function deduplicatePoints(points: CandidatePoint[]): CandidatePoint[] {
  const seenPointKeys = new Set<string>();
  const seenQuoteKeys = new Set<string>();
  const out: CandidatePoint[] = [];
  for (const p of points) {
    // Collapse pages/features into a shared bucket so the exact same sentence
    // is never emitted twice in Confirmed Scope (Chat, Brief, and #q= Client Form).
    const slotKey = p.slot === 'pages' || p.slot === 'features' ? 'scope' : (p.slot ?? 'none');
    const pointKey = `${slotKey}::${normalizeForDedup(p.point)}`;
    const normQuote = normalizeForDedup(p.quote);
    const quoteKey = `${slotKey}::${normQuote}`;
    if (seenPointKeys.has(pointKey) || (normQuote.length >= 12 && seenQuoteKeys.has(quoteKey))) {
      continue;
    }
    seenPointKeys.add(pointKey);
    if (normQuote.length >= 12) {
      seenQuoteKeys.add(quoteKey);
    }
    out.push(p);
  }
  return out;
}

/**
 * F06: Extract candidate points from segmented sentences using pure deterministic rules.
 */
export function extractPoints(
  segments: readonly Segment[],
  defaultLanguage: SupportedLanguage = 'en',
): CandidatePoint[] {
  const points: CandidatePoint[] = [];
  const seenSegments = new Set<string>();

  for (const seg of segments) {
    const text = firstNonEmpty(seg.text);
    if (text.length === 0) continue;

    // Deduplicate exact and normalized-duplicate lines (e.g., repeated PDF headers/bullets)
    const segKey = normalizeForDedup(text);
    if (segKey.length === 0 || seenSegments.has(segKey)) continue;
    seenSegments.add(segKey);

    // Skip pure document headers, section titles, greetings, and contact-metadata lines
    if (isMetadataOrHeaderLine(text)) continue;

    const lang = seg.language === 'en' ? defaultLanguage : seg.language;
    const vagueFlags = flagVagueTerms(text, lang);
    let matchedAnyRule = false;

    // 1. Specific multi-word deliverable phrase and business purpose (e.g. "for my bakery")
    const deliverableMatch = text.match(SPECIFIC_DELIVERABLE_RE);
    const businessMatch = text.match(BUSINESS_FOR_RE);
    if (deliverableMatch?.[0]) {
      matchedAnyRule = true;
      const deliverableQuote = deliverableMatch[0].trim();
      const deliverableVague = flagVagueTerms(deliverableQuote, lang);
      points.push({
        point: `Deliverable: ${deliverableQuote}`,
        label: deliverableVague.length > 0 ? 'Unclear' : 'Confirmed',
        quote: deliverableQuote,
        reason:
          deliverableVague.length > 0
            ? `Deliverable contains vague wording (${deliverableVague.map((f) => f.matchedText).join(', ')})`
            : 'Deliverable stated explicitly',
      });
    }
    if (businessMatch?.[0]) {
      matchedAnyRule = true;
      const businessQuote = businessMatch[0].trim();
      const bizVague = flagVagueTerms(businessQuote, lang);
      points.push({
        point: `Purpose: ${businessQuote}`,
        label: bizVague.length > 0 ? 'Unclear' : 'Confirmed',
        quote: businessQuote,
        reason:
          bizVague.length > 0
            ? `Purpose contains vague wording (${bizVague.map((f) => f.matchedText).join(', ')})`
            : 'Client business and purpose stated',
      });
    }

    // 2. Style / vague adjectives (e.g. "Need a modern website")
    for (const flag of vagueFlags) {
      if (flag.slot === 'deadline') continue;
      matchedAnyRule = true;
      // Extract focused phrase around the vague word if it's style-related
      const escapedFlag = flag.matchedText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const styleQuoteMatch = text.match(
        new RegExp(`(?:need\\s+a\\s+)?${escapedFlag}(?:\\s+website|\\s+design|\\s+look)?`, 'i'),
      );
      const quote = styleQuoteMatch?.[0]?.trim() ?? flag.matchedText;
      points.push({
        point: `Style/scope unclear: ${flag.matchedText}`,
        label: 'Unclear',
        quote,
        reason: `Vague term "${flag.matchedText}" requires concrete specification or references`,
      });
    }

    // 3. Pages slot
    if (PAGES_RE.test(text)) {
      matchedAnyRule = true;
      const hasVague = vagueFlags.some((f) => f.kind === 'vague_word');
      const isHedged = hasHedgedCue(text);
      const hasAtLeast = /\bat\s+least\b/i.test(text);
      points.push({
        point: cleanPointText(text),
        label: hasVague || isHedged ? 'Unclear' : 'Confirmed',
        quote: text,
        slot: 'pages',
        reason: hasVague
          ? 'Pages mentioned with vague wording'
          : isHedged
            ? 'Pages mentioned with hedged/tentative wording; confirmation needed'
            : hasAtLeast
              ? 'Explicit pages named; "at least" means more pages may be needed'
              : 'Explicit pages stated',
      });
    }

    // 4. Features slot
    if (FEATURES_RE.test(text)) {
      matchedAnyRule = true;
      const hasVague = vagueFlags.some((f) => f.kind === 'vague_word');
      const isHedged = hasHedgedCue(text);
      points.push({
        point: cleanPointText(text),
        label: hasVague || isHedged ? 'Unclear' : 'Confirmed',
        quote: text,
        slot: 'features',
        reason: hasVague
          ? 'Feature mentioned with vague wording'
          : isHedged
            ? 'Feature mentioned with hedged/tentative wording; confirmation needed'
            : 'Explicit functional or compatibility requirement stated',
      });
    }

    // 5. Content owner slot
    if (CONTENT_OWNER_RE.test(text)) {
      matchedAnyRule = true;
      const unclearRef = hasUndefinedReference(text) || vagueFlags.length > 0;
      const explicitOwner = CONTENT_OWNER_PARTY_RE.test(text) && !unclearRef;
      points.push({
        point: cleanPointText(text),
        label: explicitOwner ? 'Confirmed' : 'Unclear',
        quote: text,
        slot: 'content_owner',
        reason: explicitOwner
          ? 'Content responsibility stated'
          : 'Content/asset timing or responsible party is unclear',
      });
    }

    // 6. Payment trigger slot
    if (PAYMENT_TRIGGER_RE.test(text)) {
      matchedAnyRule = true;
      const hasVague = vagueFlags.length > 0;
      points.push({
        point: cleanPointText(text),
        label: hasVague ? 'Unclear' : 'Confirmed',
        quote: text,
        slot: 'payment_trigger',
        reason: hasVague
          ? 'Payment trigger contains vague wording'
          : 'Payment trigger stated; confirm exact start/milestone condition',
      });
    }

    // 7. Currency / budget slot (require an explicit monetary amount, never bare item counts)
    if (EXPLICIT_MONEY_AMOUNT_RE.test(text)) {
      matchedAnyRule = true;
      const budgetQuote = findBudgetQuote(text);
      const explicitCurrency = hasExplicitCurrency(budgetQuote);
      points.push({
        point: explicitCurrency
          ? `Budget and currency: ${budgetQuote}`
          : `Currency unclear for ${budgetQuote}`,
        label: explicitCurrency ? 'Confirmed' : 'Unclear',
        quote: budgetQuote,
        slot: 'currency',
        reason: explicitCurrency
          ? 'Budget amount and currency stated'
          : 'Budget amount stated without currency',
      });
    }

    // 8. Deadline slot
    const dateFlags = vagueFlags.filter((f) => f.slot === 'deadline');
    const explicitDate = hasExplicitCalendarDate(text);
    if (explicitDate || dateFlags.length > 0 || DEADLINE_CUE_RE.test(text)) {
      if (explicitDate) {
        matchedAnyRule = true;
        points.push({
          point: cleanPointText(text),
          label: 'Confirmed',
          quote: text,
          slot: 'deadline',
          reason: 'Explicit calendar date stated',
        });
      } else if (dateFlags.length > 0) {
        matchedAnyRule = true;
        const firstDateFlag = dateFlags[0];
        // Keep focused quote for single vague adverb like "quickly" on deliverable sentence
        const isQuicklyOnDeliverable =
          dateFlags.length === 1 &&
          firstDateFlag !== undefined &&
          firstDateFlag.matchedText.toLowerCase() === 'quickly' &&
          DELIVERABLE_NOUN_RE.test(text);
        points.push({
          point: isQuicklyOnDeliverable
            ? `Timeline: ${firstDateFlag.matchedText}`
            : cleanPointText(text),
          label: 'Unclear',
          quote: isQuicklyOnDeliverable ? firstDateFlag.matchedText : text,
          slot: 'deadline',
          reason: `Relative or vague timing (${dateFlags.map((f) => f.matchedText).join(', ')}); exact calendar date needed`,
        });
      }
    }

    // 9. Revisions slot
    if (REVISIONS_RE.test(text)) {
      matchedAnyRule = true;
      const isUnlimited = /\bunlimited\b/i.test(text);
      const hasCount = /\b\d+\b/.test(text);
      points.push({
        point: cleanPointText(text),
        label: !isUnlimited && hasCount && vagueFlags.length === 0 ? 'Confirmed' : 'Unclear',
        quote: text,
        slot: 'revisions',
        reason:
          !isUnlimited && hasCount && vagueFlags.length === 0
            ? 'Number of revision rounds stated'
            : 'Revision policy needs a specific round count',
      });
    }

    // 10. Sign-off slot
    if (SIGN_OFF_RE.test(text)) {
      matchedAnyRule = true;
      const hasVague = vagueFlags.length > 0 || hasUndefinedReference(text);
      points.push({
        point: cleanPointText(text),
        label: hasVague ? 'Unclear' : 'Confirmed',
        quote: text,
        slot: 'sign_off',
        reason: hasVague ? 'Sign-off party is unclear' : 'Sign-off authority stated',
      });
    }

    // 11. Hosting slot
    if (HOSTING_RE.test(text)) {
      matchedAnyRule = true;
      const hasVague = vagueFlags.length > 0;
      points.push({
        point: cleanPointText(text),
        label: hasVague ? 'Unclear' : 'Confirmed',
        quote: text,
        slot: 'hosting',
        reason: hasVague ? 'Hosting requirement is vague' : 'Hosting detail stated',
      });
    }

    // 12. Domain slot
    if (DOMAIN_RE.test(text)) {
      matchedAnyRule = true;
      const hasVague = vagueFlags.length > 0;
      points.push({
        point: cleanPointText(text),
        label: hasVague ? 'Unclear' : 'Confirmed',
        quote: text,
        slot: 'domain',
        reason: hasVague ? 'Domain ownership is vague' : 'Domain requirement stated',
      });
    }

    // Fallback: if sentence had vague terms only (already captured above) or unmatched actionable text
    if (!matchedAnyRule && text.length >= 4) {
      const isHedged = hasHedgedCue(text);
      points.push({
        point: cleanPointText(text),
        label: vagueFlags.length > 0 || isHedged ? 'Unclear' : 'Confirmed',
        quote: text,
        reason:
          vagueFlags.length > 0
            ? 'Contains vague or relative wording'
            : isHedged
              ? 'Contains hedged or tentative wording; confirmation needed'
              : 'Client statement extracted from request',
      });
    }
  }

  return deduplicatePoints(points);
}
