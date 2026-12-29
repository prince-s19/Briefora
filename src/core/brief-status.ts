import type { ClaimLabel, TemplateSlot } from '@/shared/schemas';

/**
 * Single source of truth for Briefora checklist fields, counts, and readiness (FX-01, FX-02, FX-03).
 * Pure TypeScript only — zero DOM, network, or storage imports.
 */

export type BriefFieldId =
  | 'pages'
  | 'features'
  | 'deadline'
  | 'budget_amount'
  | 'budget_currency'
  | 'payment_advance'
  | 'payment_balance'
  | 'content_owner'
  | 'hosting'
  | 'domain'
  | 'revisions'
  | 'sign_off';

export type BriefFieldSource =
  'quote' | 'client_form' | 'user_edit' | 'freelancer_confirmed' | 'not_mentioned';

export interface BriefStatusField {
  id: BriefFieldId;
  slot: TemplateSlot;
  label: string;
  status: ClaimLabel;
  value?: string;
  quote?: string;
  reason: string;
  source: BriefFieldSource;
  affectsPriceOrDate: boolean;
}

export interface BriefStatusCounts {
  confirmed: number;
  unclear: number;
  missing: number;
  total: number;
}

export type BriefStatusReadiness = 'ready_to_quote' | 'partly_ready' | 'not_ready';

export interface BriefStatusResult {
  fields: BriefStatusField[];
  counts: BriefStatusCounts;
  readiness: BriefStatusReadiness;
  readinessPercent: number;
}

export interface FreelancerTermsSnapshot {
  currency: string;
  hourlyRate: number;
  includedRevisions: number;
  extraRoundFee?: number;
  source: 'default' | 'user';
}

export interface BriefStatusClaimInput {
  point: string;
  label: ClaimLabel;
  quote: string;
  reason?: string;
  slot?: TemplateSlot;
  match_type?: 'exact' | 'fuzzy' | 'none';
}

interface FieldDefinition {
  id: BriefFieldId;
  slot: TemplateSlot;
  label: string;
  affectsPriceOrDate: boolean;
}

export const CANONICAL_BRIEF_FIELDS: readonly FieldDefinition[] = [
  { id: 'pages', slot: 'pages', label: 'Pages & screen list', affectsPriceOrDate: true },
  {
    id: 'features',
    slot: 'features',
    label: 'Devices & features',
    affectsPriceOrDate: true,
  },
  { id: 'deadline', slot: 'deadline', label: 'Launch deadline', affectsPriceOrDate: true },
  { id: 'budget_amount', slot: 'currency', label: 'Budget amount', affectsPriceOrDate: true },
  { id: 'budget_currency', slot: 'currency', label: 'Budget currency', affectsPriceOrDate: true },
  {
    id: 'payment_advance',
    slot: 'payment_trigger',
    label: 'Advance / deposit',
    affectsPriceOrDate: true,
  },
  {
    id: 'payment_balance',
    slot: 'payment_trigger',
    label: 'Final balance / milestones',
    affectsPriceOrDate: true,
  },
  {
    id: 'content_owner',
    slot: 'content_owner',
    label: 'Content & assets owner',
    affectsPriceOrDate: false,
  },
  { id: 'hosting', slot: 'hosting', label: 'Hosting arrangement', affectsPriceOrDate: true },
  { id: 'domain', slot: 'domain', label: 'Domain ownership', affectsPriceOrDate: true },
  { id: 'revisions', slot: 'revisions', label: 'Revision rounds', affectsPriceOrDate: true },
  { id: 'sign_off', slot: 'sign_off', label: 'Final sign-off', affectsPriceOrDate: false },
];

const EXPLICIT_CURRENCY_RE =
  /(?:\b(?:inr|rs\.?|rupees?|usd|dollars?|eur|euros?|gbp|pounds?|aed|sgd|aud|cad)\b|[₹$€£])/i;
const BUDGET_AMOUNT_RE =
  /(?:\b\d+(?:[.,]\d+)?\s*(?:k|lakh|lakhs|cr|crore|thousand|million)\b|\b\d{3,}\b)/i;
const ADVANCE_CUED_RE =
  /\b(?:advance|deposit|upfront|kickoff|half\s+now|50%\s*now|first\s+installment|token|booking)\b/i;
const BALANCE_CUED_RE =
  /\b(?:balance|remaining|final\s+(?:payment|half|50%|installment)|on\s+(?:completion|delivery|launch)|after\s+launch|milestone|split)\b/i;

function isVerifiedQuoteClaim(claim: BriefStatusClaimInput): boolean {
  return claim.quote.trim().length > 0 && claim.match_type !== 'none';
}

function pickBestClaim(
  claims: readonly BriefStatusClaimInput[],
  slot: TemplateSlot,
): BriefStatusClaimInput | undefined {
  const matching = claims.filter((c) => c.slot === slot);
  if (matching.length === 0) return undefined;
  return (
    matching.find((c) => c.label === 'Confirmed' && isVerifiedQuoteClaim(c)) ??
    matching.find((c) => c.label === 'Unclear') ??
    matching[0]
  );
}

function resolveBudgetSubfield(
  fieldId: 'budget_amount' | 'budget_currency',
  claims: readonly BriefStatusClaimInput[],
): {
  status: ClaimLabel;
  value?: string;
  quote?: string;
  reason: string;
  source: BriefFieldSource;
} {
  const currencyClaims = claims.filter((c) => c.slot === 'currency');
  const verifiedQuotes = currencyClaims.filter(isVerifiedQuoteClaim);

  if (fieldId === 'budget_amount') {
    const amountClaim = verifiedQuotes.find((c) => BUDGET_AMOUNT_RE.test(`${c.quote} ${c.point}`));
    if (amountClaim) {
      const hasExplicitCurrency = EXPLICIT_CURRENCY_RE.test(
        `${amountClaim.quote} ${amountClaim.point}`,
      );
      const cleanValue = /^currency unclear for\b/i.test(amountClaim.point)
        ? `Budget amount: ${amountClaim.quote}${hasExplicitCurrency ? '' : ' (currency to be confirmed)'}`
        : amountClaim.point;
      return {
        status: 'Confirmed',
        value: cleanValue,
        quote: amountClaim.quote,
        reason: amountClaim.reason ?? 'Budget amount stated with verified quote.',
        source: 'quote',
      };
    }
    const unclear = currencyClaims.find((c) => c.label === 'Unclear');
    if (unclear) {
      return {
        status: 'Unclear',
        ...(unclear.quote ? { quote: unclear.quote } : {}),
        reason: unclear.reason ?? 'Budget needs exact amount confirmation.',
        source: unclear.quote ? 'quote' : 'not_mentioned',
      };
    }
    return {
      status: 'Missing',
      reason: 'No budget amount mentioned in request.',
      source: 'not_mentioned',
    };
  }

  // budget_currency: only Confirmed when explicit currency token/symbol appears in verified quote
  const explicitCurrencyClaim = verifiedQuotes.find((c) =>
    EXPLICIT_CURRENCY_RE.test(`${c.quote} ${c.point}`),
  );
  if (explicitCurrencyClaim) {
    return {
      status: 'Confirmed',
      value: explicitCurrencyClaim.point,
      quote: explicitCurrencyClaim.quote,
      reason: explicitCurrencyClaim.reason ?? 'Currency explicitly stated in quote.',
      source: 'quote',
    };
  }

  return {
    status: 'Missing',
    reason: 'Currency was not stated by the client.',
    source: 'not_mentioned',
  };
}

function resolvePaymentSubfield(
  fieldId: 'payment_advance' | 'payment_balance',
  claims: readonly BriefStatusClaimInput[],
): {
  status: ClaimLabel;
  value?: string;
  quote?: string;
  reason: string;
  source: BriefFieldSource;
} {
  const paymentClaims = claims.filter((c) => c.slot === 'payment_trigger' || c.slot === 'currency');
  const verifiedQuotes = paymentClaims.filter(isVerifiedQuoteClaim);

  if (fieldId === 'payment_advance') {
    const advanceClaim = verifiedQuotes.find((c) => ADVANCE_CUED_RE.test(`${c.quote} ${c.point}`));
    if (advanceClaim) {
      return {
        status: 'Confirmed',
        value: advanceClaim.point,
        quote: advanceClaim.quote,
        reason: advanceClaim.reason ?? 'Advance payment term stated with verified quote.',
        source: 'quote',
      };
    }
    const triggerUnclear = claims.find(
      (c) => c.slot === 'payment_trigger' && c.label === 'Unclear',
    );
    if (triggerUnclear) {
      return {
        status: 'Unclear',
        ...(triggerUnclear.quote ? { quote: triggerUnclear.quote } : {}),
        reason: triggerUnclear.reason ?? 'Advance payment terms need detail.',
        source: triggerUnclear.quote ? 'quote' : 'not_mentioned',
      };
    }
    return {
      status: 'Missing',
      reason: 'No advance payment terms mentioned.',
      source: 'not_mentioned',
    };
  }

  const balanceClaim = verifiedQuotes.find((c) => BALANCE_CUED_RE.test(`${c.quote} ${c.point}`));
  if (balanceClaim) {
    return {
      status: 'Confirmed',
      value: balanceClaim.point,
      quote: balanceClaim.quote,
      reason: balanceClaim.reason ?? 'Balance payment milestone stated with verified quote.',
      source: 'quote',
    };
  }
  return {
    status: 'Missing',
    reason: 'Final balance payment timing was not stated.',
    source: 'not_mentioned',
  };
}

/**
 * Computes the canonical checklist fields, exact counts, and readiness percentage
 * from verified claims. Every screen and export should read from this single selector.
 */
export function getBriefStatus(claims: readonly BriefStatusClaimInput[]): BriefStatusResult {
  const fields: BriefStatusField[] = CANONICAL_BRIEF_FIELDS.map((def) => {
    if (def.id === 'budget_amount' || def.id === 'budget_currency') {
      const resolved = resolveBudgetSubfield(def.id, claims);
      return {
        id: def.id,
        slot: def.slot,
        label: def.label,
        status: resolved.status,
        ...(resolved.value !== undefined ? { value: resolved.value } : {}),
        ...(resolved.quote !== undefined ? { quote: resolved.quote } : {}),
        reason: resolved.reason,
        source: resolved.source,
        affectsPriceOrDate: def.affectsPriceOrDate,
      };
    }

    if (def.id === 'payment_advance' || def.id === 'payment_balance') {
      const resolved = resolvePaymentSubfield(def.id, claims);
      return {
        id: def.id,
        slot: def.slot,
        label: def.label,
        status: resolved.status,
        ...(resolved.value !== undefined ? { value: resolved.value } : {}),
        ...(resolved.quote !== undefined ? { quote: resolved.quote } : {}),
        reason: resolved.reason,
        source: resolved.source,
        affectsPriceOrDate: def.affectsPriceOrDate,
      };
    }

    const best = pickBestClaim(claims, def.slot);
    if (!best) {
      return {
        id: def.id,
        slot: def.slot,
        label: def.label,
        status: 'Missing',
        reason: `No ${def.label.toLowerCase()} mentioned in request.`,
        source: 'not_mentioned',
        affectsPriceOrDate: def.affectsPriceOrDate,
      };
    }

    const hasVerifiedQuote = isVerifiedQuoteClaim(best);
    const effectiveStatus: ClaimLabel =
      best.label === 'Confirmed' && !hasVerifiedQuote ? 'Unclear' : best.label;

    return {
      id: def.id,
      slot: def.slot,
      label: def.label,
      status: effectiveStatus,
      ...(effectiveStatus === 'Confirmed' ? { value: best.point } : {}),
      ...(hasVerifiedQuote ? { quote: best.quote } : {}),
      reason: best.reason ?? `${def.label} ${effectiveStatus.toLowerCase()}.`,
      source: hasVerifiedQuote ? 'quote' : 'not_mentioned',
      affectsPriceOrDate: def.affectsPriceOrDate,
    };
  });

  let confirmed = 0;
  let unclear = 0;
  let missing = 0;
  for (const field of fields) {
    if (field.status === 'Confirmed') confirmed += 1;
    else if (field.status === 'Unclear') unclear += 1;
    else missing += 1;
  }

  const total = fields.length;
  const readinessPercent = total > 0 ? Math.round((confirmed / total) * 100) : 0;
  const readiness: BriefStatusReadiness =
    unclear === 0 && missing === 0
      ? 'ready_to_quote'
      : confirmed > 0
        ? 'partly_ready'
        : 'not_ready';

  return {
    fields,
    counts: {
      confirmed,
      unclear,
      missing,
      total,
    },
    readiness,
    readinessPercent,
  };
}
