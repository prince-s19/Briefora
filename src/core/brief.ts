import type { ClaimLabel, TemplateSlot } from '@/shared/schemas';
import { ALL_TEMPLATE_SLOTS } from './label';
import type { VerifiedClaim } from './verify';

/**
 * F11: composeBrief
 * Governing spec: BP §7 (F11), §9.1, Appendix A, Fig 5.
 *
 * Uses Confirmed claims ONLY (with verified quotes). Every confirmed line
 * carries its source quote(s); unfilled slots explicitly show "To be confirmed".
 */

export const TO_BE_CONFIRMED = 'To be confirmed';

export interface BriefSourceRef {
  quote: string;
  span_start: number | null;
  span_end: number | null;
}

export interface BriefSlotSummary {
  slot: TemplateSlot;
  status: ClaimLabel;
  content: string;
  sources: BriefSourceRef[];
}

export interface BriefSection {
  field: string;
  content: string;
  confirmed: boolean;
  sources: BriefSourceRef[];
}

export interface BriefDocument {
  project: string;
  sections: BriefSection[];
  slots: Record<TemplateSlot, BriefSlotSummary>;
  confirmedClaimsCount: number;
  markdown: string;
}

export interface ComposeBriefInput {
  projectName?: string;
  claims: readonly VerifiedClaim[];
}

const SLOT_LABELS: Record<TemplateSlot, string> = {
  pages: 'Pages',
  features: 'Features & compatibility',
  content_owner: 'Content owner',
  deadline: 'Deadline',
  revisions: 'Revision rounds',
  sign_off: 'Sign-off',
  hosting: 'Hosting',
  domain: 'Domain',
  currency: 'Currency & budget',
  payment_trigger: 'Payment trigger',
};

function isConfirmedVerified(claim: VerifiedClaim): boolean {
  return (
    claim.label === 'Confirmed' && claim.match_type !== 'none' && claim.quote.trim().length > 0
  );
}

function toSourceRef(claim: VerifiedClaim): BriefSourceRef {
  return {
    quote: claim.quote,
    span_start: claim.span_start,
    span_end: claim.span_end,
  };
}

function normalizeClaimKey(text: string): string {
  return text
    .replace(/^[\s•\-*–—·▪]+/, '')
    .replace(/\s+/g, ' ')
    .replace(/[.!?;:,]+$/g, '')
    .trim()
    .toLowerCase();
}

function dedupeClaimsByText(claims: readonly VerifiedClaim[]): VerifiedClaim[] {
  const seenPoints = new Set<string>();
  const seenQuotes = new Set<string>();
  const out: VerifiedClaim[] = [];
  for (const c of claims) {
    const pointKey = normalizeClaimKey(c.point);
    const quoteKey = normalizeClaimKey(c.quote);
    if (seenPoints.has(pointKey) || (quoteKey.length >= 12 && seenQuotes.has(quoteKey))) {
      continue;
    }
    seenPoints.add(pointKey);
    if (quoteKey.length >= 12) {
      seenQuotes.add(quoteKey);
    }
    out.push(c);
  }
  return out;
}

function joinPoints(claims: readonly VerifiedClaim[]): string {
  return dedupeClaimsByText(claims)
    .map((c) => c.point)
    .join('. ');
}

function dedupeSources(claims: readonly VerifiedClaim[]): BriefSourceRef[] {
  const seen = new Set<string>();
  const refs: BriefSourceRef[] = [];
  for (const c of claims) {
    if (!seen.has(c.quote)) {
      seen.add(c.quote);
      refs.push(toSourceRef(c));
    }
  }
  return refs;
}

/**
 * F11: Compose a structured brief using Confirmed claims only.
 * Unconfirmed or missing slots explicitly render as "To be confirmed".
 */
export function composeBrief(input: ComposeBriefInput): BriefDocument {
  const confirmedClaims = input.claims.filter(isConfirmedVerified);

  const slots = {} as Record<TemplateSlot, BriefSlotSummary>;
  for (const slot of ALL_TEMPLATE_SLOTS) {
    const slotConfirmed = confirmedClaims.filter((c) => c.slot === slot);
    if (slotConfirmed.length > 0) {
      slots[slot] = {
        slot,
        status: 'Confirmed',
        content: joinPoints(slotConfirmed),
        sources: dedupeSources(slotConfirmed),
      };
    } else {
      const hasUnclear = input.claims.some((c) => c.slot === slot && c.label === 'Unclear');
      slots[slot] = {
        slot,
        status: hasUnclear ? 'Unclear' : 'Missing',
        content: TO_BE_CONFIRMED,
        sources: [],
      };
    }
  }

  // General deliverable/purpose claims (no slot)
  const generalConfirmed = confirmedClaims.filter((c) => c.slot === undefined);
  const projectText =
    input.projectName?.trim() ||
    (generalConfirmed.length > 0 ? joinPoints(generalConfirmed) : TO_BE_CONFIRMED);

  // Scope (pages + features, deduplicated across slots)
  const scopeClaims = dedupeClaimsByText(
    confirmedClaims.filter((c) => c.slot === 'pages' || c.slot === 'features'),
  );
  const scopeContent = scopeClaims.length > 0 ? joinPoints(scopeClaims) : TO_BE_CONFIRMED;

  // Payment (payment_trigger + currency)
  const paymentClaims = confirmedClaims.filter(
    (c) => c.slot === 'payment_trigger' || c.slot === 'currency',
  );
  let paymentContent = TO_BE_CONFIRMED;
  if (paymentClaims.length > 0) {
    const parts = [joinPoints(paymentClaims)];
    if (slots.currency.status !== 'Confirmed') {
      parts.push(`Currency: ${TO_BE_CONFIRMED}`);
    }
    if (slots.payment_trigger.status !== 'Confirmed') {
      parts.push(`Payment trigger: ${TO_BE_CONFIRMED}`);
    }
    paymentContent = parts.join('. ');
  }

  // Timeline (deadline)
  const deadlineConfirmed = confirmedClaims.filter((c) => c.slot === 'deadline');
  const timelineContent =
    deadlineConfirmed.length > 0 ? joinPoints(deadlineConfirmed) : TO_BE_CONFIRMED;

  // Client responsibilities (content_owner)
  const contentConfirmed = confirmedClaims.filter((c) => c.slot === 'content_owner');
  const clientRespContent =
    contentConfirmed.length > 0 ? joinPoints(contentConfirmed) : TO_BE_CONFIRMED;

  // Technical & governance (revisions, hosting, domain, sign_off)
  const governanceSlots: TemplateSlot[] = ['revisions', 'hosting', 'domain', 'sign_off'];
  const governanceConfirmed = confirmedClaims.filter(
    (c) => c.slot !== undefined && governanceSlots.includes(c.slot),
  );
  const unconfirmedGovernance = governanceSlots.filter((s) => slots[s].status !== 'Confirmed');
  const governanceParts: string[] = [];
  if (governanceConfirmed.length > 0) {
    governanceParts.push(joinPoints(governanceConfirmed));
  }
  if (unconfirmedGovernance.length > 0) {
    governanceParts.push(
      `${unconfirmedGovernance.map((s) => SLOT_LABELS[s]).join(', ')}: ${TO_BE_CONFIRMED}`,
    );
  }

  const sections: BriefSection[] = [
    {
      field: 'Project',
      content: projectText,
      confirmed: generalConfirmed.length > 0 || Boolean(input.projectName?.trim()),
      sources: dedupeSources(generalConfirmed),
    },
    {
      field: 'Scope (confirmed)',
      content: scopeContent,
      confirmed: scopeClaims.length > 0,
      sources: dedupeSources(scopeClaims),
    },
    {
      field: 'Payment (confirmed)',
      content: paymentContent,
      confirmed: paymentClaims.length > 0,
      sources: dedupeSources(paymentClaims),
    },
    {
      field: 'Timeline',
      content: timelineContent,
      confirmed: deadlineConfirmed.length > 0,
      sources: dedupeSources(deadlineConfirmed),
    },
    {
      field: 'Client responsibilities',
      content: clientRespContent,
      confirmed: contentConfirmed.length > 0,
      sources: dedupeSources(contentConfirmed),
    },
    {
      field: 'Other terms',
      content: governanceParts.join('. '),
      confirmed: governanceConfirmed.length > 0 && unconfirmedGovernance.length === 0,
      sources: dedupeSources(governanceConfirmed),
    },
  ];

  const mdLines: string[] = ['# Project Brief', ''];
  for (const sec of sections) {
    const quotesSuffix =
      sec.sources.length > 0
        ? ` _(Source: ${sec.sources.map((s) => `"${s.quote}"`).join('; ')})_`
        : '';
    mdLines.push(`- **${sec.field}:** ${sec.content}${quotesSuffix}`);
  }

  return {
    project: projectText,
    sections,
    slots,
    confirmedClaimsCount: confirmedClaims.length,
    markdown: mdLines.join('\n'),
  };
}
