import type { SupportedLanguage } from '@/shared/schemas';
import {
  flagVagueTerms,
  hasExplicitCalendarDate,
  hasExplicitCurrency,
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

const BUDGET_AMOUNT_RE =
  /(?:(?:budget|cost|price|fee|quote|amount|total)?\s*(?:is|of|:)?\s*(?:₹|\$|€|£|inr|rs\.?|usd|eur|gbp)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lakhs|cr|rooba|roobai|rubai|rupaiye|rupaye|rupees?|dollars?|euros?|pounds?|ரூபாய்|रुपये|रुपए)?|\b\d+(?:\.\d+)?\s*k\b)/i;

const BUDGET_TRIGGER_WORD_RE =
  /(?:\bbudget\b|\b\d+(?:\.\d+)?\s*k\b|\b(?:rs\.?|inr|usd|eur|gbp|rupees?|dollars?|rooba|rupaiye)\b|₹|\$|€|£|ரூபாய்|रुपये|रुपए)/i;

const PAYMENT_TRIGGER_RE =
  /(?:\b(?:half\s+now|50%\s*(?:now|advance|upfront)|half\s+advance|advance|upfront|on\s+delivery|at\s+launch|on\s+launch|milestone|split\s+payment|two\s+payments?|installments?|paathi\s*ippo|paathi|munpanam|aadha\s*abhi|adha\s*abhi|aadha\s*advance|shuru\s*mein)\b|முன்பணம்|பாதி\s*பணம்|அட்வான்ஸ்|एडवांस|अग्रिम|आधा\s*अभी)/i;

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

const BUSINESS_FOR_RE = /\bfor\s+(?:my|our|the|a)\s+[a-z0-9][a-z0-9\s-]{1,35}/i;

function firstNonEmpty(text: string): string {
  return text.trim();
}

function findBudgetQuote(sentence: string): string {
  const budgetPhrase = sentence.match(
    /(?:budget(?:\s+is)?\s+(?:₹|\$|€|£|inr|rs\.?|usd|eur|gbp)?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lakhs|cr|rooba|roobai|rubai|rupaiye|rupaye|rupees?|dollars?|euros?)?|(?:₹|\$|€|£|inr|rs\.?|usd|eur|gbp)\s*\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lakhs|cr)?|\b\d[\d,]*(?:\.\d+)?\s*(?:k|rooba|roobai|rubai|rupaiye|rupaye|rupees?|dollars?)\b)/i,
  );
  if (budgetPhrase?.[0]) {
    return budgetPhrase[0].trim();
  }
  return sentence.trim();
}

function cleanPointText(raw: string): string {
  return raw.replace(/[.!?;]+$/g, '').trim();
}

function deduplicatePoints(points: CandidatePoint[]): CandidatePoint[] {
  const seen = new Set<string>();
  const out: CandidatePoint[] = [];
  for (const p of points) {
    const key = `${p.slot ?? 'none'}::${p.point.toLowerCase()}::${p.quote.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(p);
    }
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

  for (const seg of segments) {
    const text = firstNonEmpty(seg.text);
    if (text.length === 0) continue;

    const lang = seg.language === 'en' ? defaultLanguage : seg.language;
    const vagueFlags = flagVagueTerms(text, lang);
    let matchedAnyRule = false;

    // 1. Deliverable noun (e.g. "website") and business purpose (e.g. "for my bakery")
    const deliverableMatch = text.match(DELIVERABLE_NOUN_RE);
    const businessMatch = text.match(BUSINESS_FOR_RE);
    if (deliverableMatch?.[0]) {
      matchedAnyRule = true;
      const deliverableQuote = deliverableMatch[0];
      points.push({
        point: `Deliverable: ${deliverableQuote}`,
        label: 'Confirmed',
        quote: deliverableQuote,
        reason: 'Deliverable stated explicitly',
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
      const hasAtLeast = /\bat\s+least\b/i.test(text);
      points.push({
        point: cleanPointText(text),
        label: hasVague ? 'Unclear' : 'Confirmed',
        quote: text,
        slot: 'pages',
        reason: hasVague
          ? 'Pages mentioned with vague wording'
          : hasAtLeast
            ? 'Explicit pages named; "at least" means more pages may be needed'
            : 'Explicit pages stated',
      });
    }

    // 4. Features slot
    if (FEATURES_RE.test(text)) {
      matchedAnyRule = true;
      const hasVague = vagueFlags.some((f) => f.kind === 'vague_word');
      points.push({
        point: cleanPointText(text),
        label: hasVague ? 'Unclear' : 'Confirmed',
        quote: text,
        slot: 'features',
        reason: hasVague
          ? 'Feature mentioned with vague wording'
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

    // 7. Currency / budget slot
    if (BUDGET_TRIGGER_WORD_RE.test(text) && BUDGET_AMOUNT_RE.test(text)) {
      matchedAnyRule = true;
      const budgetQuote = findBudgetQuote(text);
      const explicitCurrency = hasExplicitCurrency(budgetQuote) || hasExplicitCurrency(text);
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
      points.push({
        point: cleanPointText(text),
        label: vagueFlags.length > 0 ? 'Unclear' : 'Confirmed',
        quote: text,
        reason:
          vagueFlags.length > 0
            ? 'Contains vague or relative wording'
            : 'Client statement extracted from request',
      });
    }
  }

  return deduplicatePoints(points);
}
