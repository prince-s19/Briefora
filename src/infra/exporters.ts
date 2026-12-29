import type { ChangeOrderState } from '@/core/change-order-fsm';
import {
  DEFAULT_EXPORT_DOCUMENT_OPTIONS,
  computeScopeHealthCounts,
  deriveProposalSummary,
  extractUnresolvedRisks,
  getBilingualSectionLabels,
  resolveEffectiveBilingualLang,
  type ExportDocumentOptions,
  type ProvenanceEntry,
} from '@/core/export-enhancements';
import { maskPersonalData } from '@/core/mask';
import type { TemplateSlot } from '@/shared/schemas';
import type { AuditEventType } from './store';

/**
 * Document exporters for briefs (Markdown, plain text, lazy DOCX/PDF), evidence packs (PDF/Markdown),
 * and governed change orders (PDF).
 * Governing spec: BP §7 (F13, F14, F21), §13.1, §18, §19, §21, Appendix A; Round 3 Stage 2 (F28); Fig 10.
 */

export type { ExportDocumentOptions, ProvenanceEntry };

export interface ComposedBriefDocument {
  projectTitle: string;
  clientLabel: string;
  scopeConfirmed: string[];
  paymentConfirmed: string[];
  timeline: string;
  clientResponsibilities: string[];
  styleNotes: string;
  otherNotes: string[];
  checklist: Array<{ label: string; status: 'confirmed' | 'unclear' | 'missing'; quote?: string }>;
  questions: Array<{
    question: string;
    impactsPriceOrDate: boolean;
    slot?: TemplateSlot;
    sourceLabel?: 'Unclear' | 'Missing';
    sourceQuote?: string;
  }>;
  readiness: 'not_ready' | 'partly_ready' | 'ready_to_quote';
}

export interface EvidencePackEvent {
  id: string;
  timestampIso: string;
  createdAt: number;
  type: AuditEventType;
  quote?: string;
  rateUsed?: number;
  amount?: number;
  summary: string;
}

export interface EvidencePackDocument {
  projectId: string;
  projectName: string;
  clientLabel: string;
  currency: string;
  hourlyRate: number;
  generatedAtIso: string;
  dateRange: { fromIso?: string; toIso?: string };
  totals: {
    acceptedChangeOrderAmount: number;
    unpaidUnplannedHours: number;
    paidUnplannedHours: number;
    totalUnplannedHours: number;
  };
  events: EvidencePackEvent[];
}

export interface ChangeOrderApproverEntry {
  readonly name: string;
  readonly role?: string;
  readonly approvedAt: string;
}

/**
 * Change order export payload (structurally compatible with `GovernedChangeOrder`).
 */
export interface ChangeOrderDocument {
  id: string;
  projectId: string;
  projectName?: string;
  clientLabel?: string;
  state: ChangeOrderState;
  text: string;
  hours: number;
  hourlyRate: number;
  extraRoundFee: number;
  amount: number;
  approvalLimit: number;
  currency: string;
  limitationNote?: string;
  submitter?: string;
  submittedAt?: string;
  approvers: readonly ChangeOrderApproverEntry[];
  approvedAt?: string;
  approvedTextHash?: string;
  returnNote?: string;
  sentAt?: string;
  sentChannelNote?: string;
  clientReplyEvidence?: string;
  resolvedAt?: string;
  withdrawnAt?: string;
  withdrawReason?: string;
  createdAt: string;
  updatedAt: string;
  auditChainHead?: string;
  snapshotVersion?: number;
}

export type DocxExportAdapter = (
  brief: ComposedBriefDocument,
  options?: Partial<ExportDocumentOptions>,
) => Promise<Uint8Array>;
export type DocxEvidenceExportAdapter = (
  pack: EvidencePackDocument,
  options?: Partial<ExportDocumentOptions>,
) => Promise<Uint8Array>;
export type PdfBriefExportAdapter = (
  brief: ComposedBriefDocument,
  options?: Partial<ExportDocumentOptions>,
) => Promise<Uint8Array>;
export type PdfEvidenceExportAdapter = (
  pack: EvidencePackDocument,
  options?: Partial<ExportDocumentOptions>,
) => Promise<Uint8Array>;
export type PdfChangeOrderExportAdapter = (
  order: ChangeOrderDocument,
  options?: Partial<ExportDocumentOptions>,
) => Promise<Uint8Array>;

export interface DocumentExporterHooks {
  loadDocxBriefExporter?: () => Promise<DocxExportAdapter>;
  loadDocxEvidenceExporter?: () => Promise<DocxEvidenceExportAdapter>;
  loadPdfBriefExporter?: () => Promise<PdfBriefExportAdapter>;
  loadPdfEvidenceExporter?: () => Promise<PdfEvidenceExportAdapter>;
  loadPdfChangeOrderExporter?: () => Promise<PdfChangeOrderExportAdapter>;
}

export class ExporterNotAvailableError extends Error {
  constructor(format: 'docx' | 'pdf') {
    super(
      `Lazy ${format.toUpperCase()} exporter module is not registered yet (BP §19 lazy-load hook).`,
    );
    this.name = 'ExporterNotAvailableError';
  }
}

let registeredExporters: DocumentExporterHooks = {};

/**
 * Registers lazy-load factories for heavy DOCX/PDF exporter libraries (`docx`, `pdf-lib`, `qrcode`).
 */
export function registerDocumentExporters(hooks: DocumentExporterHooks): void {
  registeredExporters = { ...registeredExporters, ...hooks };
}

/**
 * Merges caller-supplied partial export options over defaults.
 */
export function normalizeExportOptions(
  options?: Partial<ExportDocumentOptions>,
): ExportDocumentOptions {
  return {
    ...DEFAULT_EXPORT_DOCUMENT_OPTIONS,
    ...options,
  };
}

function maskText(value: string, enabled: boolean): string {
  return enabled ? maskPersonalData(value).maskedText : value;
}

function maskOptionalText(value: string | undefined, enabled: boolean): string | undefined {
  if (value === undefined) return undefined;
  return maskText(value, enabled);
}

/**
 * #11: Applies on-device PII masking across all user-supplied fields of a brief.
 */
export function applyPreFlightMaskToBrief(
  brief: ComposedBriefDocument,
  enabled: boolean,
): ComposedBriefDocument {
  if (!enabled) return brief;
  return {
    ...brief,
    projectTitle: maskText(brief.projectTitle, true),
    clientLabel: maskText(brief.clientLabel, true),
    scopeConfirmed: brief.scopeConfirmed.map((s) => maskText(s, true)),
    paymentConfirmed: brief.paymentConfirmed.map((s) => maskText(s, true)),
    timeline: maskText(brief.timeline, true),
    clientResponsibilities: brief.clientResponsibilities.map((s) => maskText(s, true)),
    styleNotes: maskText(brief.styleNotes, true),
    otherNotes: brief.otherNotes.map((s) => maskText(s, true)),
    checklist: brief.checklist.map((item) => ({
      ...item,
      label: maskText(item.label, true),
      ...(item.quote !== undefined ? { quote: maskText(item.quote, true) } : {}),
    })),
    questions: brief.questions.map((q) => ({
      ...q,
      question: maskText(q.question, true),
    })),
  };
}

/**
 * #11: Applies on-device PII masking across all user-supplied fields of an evidence pack.
 */
export function applyPreFlightMaskToEvidencePack(
  pack: EvidencePackDocument,
  enabled: boolean,
): EvidencePackDocument {
  if (!enabled) return pack;
  return {
    ...pack,
    projectName: maskText(pack.projectName, true),
    clientLabel: maskText(pack.clientLabel, true),
    events: pack.events.map((ev) => ({
      ...ev,
      summary: maskText(ev.summary, true),
      ...(ev.quote !== undefined ? { quote: maskText(ev.quote, true) } : {}),
    })),
  };
}

/**
 * #11: Applies on-device PII masking across all user-supplied fields of a change order.
 */
export function applyPreFlightMaskToChangeOrder(
  order: ChangeOrderDocument,
  enabled: boolean,
): ChangeOrderDocument {
  if (!enabled) return order;
  return {
    ...order,
    ...(order.projectName !== undefined ? { projectName: maskText(order.projectName, true) } : {}),
    ...(order.clientLabel !== undefined ? { clientLabel: maskText(order.clientLabel, true) } : {}),
    text: maskText(order.text, true),
    ...(order.submitter !== undefined ? { submitter: maskText(order.submitter, true) } : {}),
    approvers: order.approvers.map((a) => ({
      ...a,
      name: maskText(a.name, true),
      ...(a.role !== undefined ? { role: maskText(a.role, true) } : {}),
    })),
    ...(order.returnNote !== undefined ? { returnNote: maskText(order.returnNote, true) } : {}),
    ...(order.sentChannelNote !== undefined
      ? { sentChannelNote: maskText(order.sentChannelNote, true) }
      : {}),
    ...(order.clientReplyEvidence !== undefined
      ? { clientReplyEvidence: maskText(order.clientReplyEvidence, true) }
      : {}),
    ...(order.withdrawReason !== undefined
      ? { withdrawReason: maskText(order.withdrawReason, true) }
      : {}),
  };
}

/**
 * #11: Applies on-device PII masking to user-supplied metadata fields in `ExportDocumentOptions`.
 * Preserves technical fields (`clientLinkUrl`, `auditChainHead`, `coBranding.logoDataUrl`).
 */
export function applyPreFlightMaskToOptions(
  options: ExportDocumentOptions,
  enabled: boolean,
): ExportDocumentOptions {
  if (!enabled) return options;
  return {
    ...options,
    ...(options.exclusions !== undefined
      ? { exclusions: options.exclusions.map((s) => maskText(s, true)) }
      : {}),
    ...(options.revisionLimit !== undefined
      ? { revisionLimit: maskText(options.revisionLimit, true) }
      : {}),
    ...(options.validityNote !== undefined
      ? { validityNote: maskText(options.validityNote, true) }
      : {}),
    ...(options.paymentMilestones !== undefined
      ? {
          paymentMilestones: options.paymentMilestones.map((m) => ({
            ...m,
            label: maskText(m.label, true),
            ...(m.trigger !== undefined ? { trigger: maskText(m.trigger, true) } : {}),
          })),
        }
      : {}),
    ...(options.provenanceEntries !== undefined
      ? {
          provenanceEntries: options.provenanceEntries.map((entry) => ({
            ...entry,
            point: maskText(entry.point, true),
            quote: maskText(entry.quote, true),
            ...(entry.sender !== undefined ? { sender: maskOptionalText(entry.sender, true) } : {}),
            ...(entry.channel !== undefined
              ? { channel: maskOptionalText(entry.channel, true) }
              : {}),
          })),
        }
      : {}),
    ...(options.droppedClaims !== undefined
      ? {
          droppedClaims: options.droppedClaims.map((d) => ({
            ...d,
            point: maskText(d.point, true),
            reason: maskText(d.reason, true),
            ...(d.quote !== undefined ? { quote: maskText(d.quote, true) } : {}),
          })),
        }
      : {}),
    ...(options.confidenceEntries !== undefined
      ? {
          confidenceEntries: options.confidenceEntries.map((c) => ({
            ...c,
            point: maskText(c.point, true),
            ...(c.note !== undefined ? { note: maskText(c.note, true) } : {}),
          })),
        }
      : {}),
  };
}

/**
 * Resolves provenance rows from explicit options or confirmed checklist entries carrying quotes.
 */
export function resolveProvenanceEntries(
  brief: ComposedBriefDocument,
  options: ExportDocumentOptions,
): ProvenanceEntry[] {
  if (options.provenanceEntries && options.provenanceEntries.length > 0) {
    return options.provenanceEntries;
  }
  const fallback: ProvenanceEntry[] = [];
  for (const item of brief.checklist) {
    if (item.status === 'confirmed' && item.quote && item.quote.trim().length > 0) {
      fallback.push({
        point: item.label,
        quote: item.quote,
      });
    }
  }
  return fallback;
}

/**
 * Formats a verified brief as clean Markdown (F14), supporting optional #1-#12 enhancements.
 */
export function exportBriefToMarkdown(
  brief: ComposedBriefDocument,
  options?: Partial<ExportDocumentOptions>,
): string {
  const opts = normalizeExportOptions(options);
  const safeBrief = applyPreFlightMaskToBrief(brief, Boolean(opts.preFlightMaskPii));
  const safeOpts = applyPreFlightMaskToOptions(opts, Boolean(opts.preFlightMaskPii));
  const hasEnhancedOptions = options !== undefined;
  const userTexts: Array<string | undefined> = [
    safeBrief.projectTitle,
    safeBrief.clientLabel,
    ...safeBrief.scopeConfirmed,
    ...safeBrief.paymentConfirmed,
    safeBrief.timeline,
    ...safeBrief.clientResponsibilities,
    safeBrief.styleNotes,
    ...safeBrief.otherNotes,
    ...safeBrief.checklist.map((c) => `${c.label} ${c.quote ?? ''}`),
    ...safeBrief.questions.map((q) => q.question),
    ...(safeOpts.provenanceEntries ?? []).map((p) => `${p.point} ${p.quote}`),
    ...(safeOpts.exclusions ?? []),
    safeOpts.revisionLimit,
    safeOpts.validityNote,
    ...(safeOpts.paymentMilestones ?? []).map((m) => `${m.label} ${m.trigger ?? ''}`),
    ...(safeOpts.droppedClaims ?? []).map((d) => `${d.point} ${d.reason} ${d.quote ?? ''}`),
    ...(safeOpts.confidenceEntries ?? []).map((c) => `${c.point} ${c.note ?? ''}`),
    safeOpts.freelancerName,
    safeOpts.clientOrCompanyName,
  ];
  const effectiveBilingualLang = resolveEffectiveBilingualLang(safeOpts.bilingualLang, userTexts);
  const labels = getBilingualSectionLabels(effectiveBilingualLang);
  const health = computeScopeHealthCounts(safeBrief.checklist, safeBrief.readiness);
  const risks = extractUnresolvedRisks(safeBrief.checklist);
  const titleLabel = safeOpts.proposalMode
    ? labels.proposalTitle.combined
    : labels.briefTitle.combined;
  const coBrandStudio =
    safeOpts.coBranding?.enabled && safeOpts.coBranding.studioName.trim().length > 0
      ? safeOpts.coBranding.studioName.trim()
      : undefined;

  const lines: string[] = [];
  if (coBrandStudio) {
    lines.push(`*${coBrandStudio} · Verified with Briefora*`, '');
  }
  lines.push(`# ${titleLabel}: ${safeBrief.projectTitle}`, '');
  lines.push(`- **Client:** ${safeBrief.clientLabel}`);
  lines.push(`- **${labels.readiness.combined}:** ${safeBrief.readiness}`);
  if (safeOpts.snapshotVersion !== undefined) {
    lines.push(`- **Snapshot:** v${String(safeOpts.snapshotVersion)}`);
  }
  if (hasEnhancedOptions) {
    lines.push(
      `- **Scope health:** Confirmed: ${String(health.confirmed)} | Unclear: ${String(health.unclear)} | Missing: ${String(health.missing)} | Readiness: ${safeBrief.readiness.replace(/_/g, ' ')}`,
    );
  }
  lines.push('');

  if (safeOpts.proposalMode) {
    const proposal = deriveProposalSummary({
      scopeConfirmed: safeBrief.scopeConfirmed,
      unresolvedItems: risks.map((r) => r.label),
      paymentConfirmed: safeBrief.paymentConfirmed,
      ...(safeOpts.quoteAmount !== undefined ? { totalConfirmedAmount: safeOpts.quoteAmount } : {}),
      ...(safeOpts.currency !== undefined ? { currency: safeOpts.currency } : {}),
      ...(safeOpts.validityNote !== undefined ? { validityNote: safeOpts.validityNote } : {}),
    });
    lines.push(
      `## Fixed ${labels.confirmedScope.combined}`,
      ...(proposal.fixedScope.length > 0
        ? proposal.fixedScope.map((item) => `- ${item}`)
        : [`- ${labels.toBeConfirmed.combined}`]),
      '',
      '## Optional Add-Ons (Unconfirmed Items)',
      ...(proposal.optionalAddOns.length > 0
        ? proposal.optionalAddOns.map((item) => `- ${item}`)
        : ['- None']),
      '',
      `## ${labels.payment.combined}`,
      ...(safeOpts.paymentMilestones && safeOpts.paymentMilestones.length > 0
        ? safeOpts.paymentMilestones.map((m) => {
            const extra: string[] = [];
            if (m.trigger) extra.push(m.trigger);
            if (m.amount !== undefined) {
              const cur = m.currency ?? safeOpts.currency ?? '';
              extra.push(cur ? `${cur} ${String(m.amount)}` : String(m.amount));
            }
            return extra.length > 0 ? `- ${m.label} (${extra.join(' · ')})` : `- ${m.label}`;
          })
        : proposal.paymentTerms.length > 0
          ? proposal.paymentTerms.map((item) => `- ${item}`)
          : [`- ${labels.toBeConfirmed.combined}`]),
      '',
      `- **Total:** ${proposal.totalLabel}`,
      `- **Validity:** ${proposal.validityNote}`,
      '',
    );
  } else {
    lines.push(
      `## ${labels.confirmedScope.combined}`,
      ...(safeBrief.scopeConfirmed.length > 0
        ? safeBrief.scopeConfirmed.map((item) => `- ${item}`)
        : [`- ${labels.toBeConfirmed.combined}`]),
      '',
      `## ${labels.payment.combined}`,
      ...(safeBrief.paymentConfirmed.length > 0
        ? safeBrief.paymentConfirmed.map((item) => `- ${item}`)
        : [`- ${labels.toBeConfirmed.combined}`]),
      '',
      `## ${labels.timeline.combined}`,
      safeBrief.timeline || labels.toBeConfirmed.combined,
      '',
      `## ${labels.clientResponsibilities.combined}`,
      ...(safeBrief.clientResponsibilities.length > 0
        ? safeBrief.clientResponsibilities.map((item) => `- ${item}`)
        : [`- ${labels.toBeConfirmed.combined}`]),
      '',
      `## ${labels.styleNotes.combined}`,
      safeBrief.styleNotes || labels.toBeConfirmed.combined,
      '',
      `## ${labels.otherTerms.combined}`,
      ...(safeBrief.otherNotes.length > 0
        ? safeBrief.otherNotes.map((item) => `- ${item}`)
        : [`- ${labels.toBeConfirmed.combined}`]),
      '',
    );
  }

  lines.push(
    `## ${labels.questions.combined}`,
    ...(safeBrief.questions.length > 0
      ? safeBrief.questions.map(
          (q, idx) =>
            `${String(idx + 1)}. ${q.question}${q.impactsPriceOrDate ? ' *(affects price/date)*' : ''}`,
        )
      : ['None']),
  );

  if (hasEnhancedOptions && safeOpts.includeRisksBox) {
    lines.push('', `## ${labels.unresolvedRisks.combined}`);
    if (risks.length === 0) {
      lines.push('- No unresolved Missing or Unclear items.');
    } else {
      lines.push('| Item | Status | Disposition |', '| --- | --- | --- |');
      for (const risk of risks) {
        const statusLabel =
          risk.status === 'unclear' ? labels.statusUnclear.combined : labels.statusMissing.combined;
        lines.push(`| ${risk.label} | ${statusLabel} | ${labels.outOfScopeDisposition.combined} |`);
      }
    }
  }

  if (safeOpts.includeSignOff) {
    lines.push(
      '',
      `## ${labels.signOff.combined}`,
      `- **Approved Scope Version:** ${safeOpts.snapshotVersion !== undefined ? `v${String(safeOpts.snapshotVersion)}` : 'Draft'}`,
      `- **Revision Limit:** ${safeOpts.revisionLimit ?? 'As confirmed above'}`,
      ...(safeOpts.exclusions && safeOpts.exclusions.length > 0
        ? [`- **Exclusions:** ${safeOpts.exclusions.join('; ')}`]
        : []),
      '- **Client Name:** __________________________',
      '- **Signature:** __________________________',
      '- **Date:** __________________________',
      ...(safeOpts.clientLinkUrl
        ? [`- **${labels.clientLink.combined}:** ${safeOpts.clientLinkUrl}`]
        : []),
    );
  }

  if (safeOpts.audienceMode === 'internal_audit') {
    const dropped = safeOpts.droppedClaims ?? [];
    const conf = safeOpts.confidenceEntries ?? [];
    if (dropped.length > 0 || conf.length > 0) {
      lines.push('', '## Internal Audit Details');
      if (dropped.length > 0) {
        lines.push('### Dropped / Downgraded Claims');
        for (const d of dropped) {
          lines.push(
            `- ${d.point} (reason: ${d.reason}${d.originalLabel ? `, was ${d.originalLabel}` : ''}${d.quote ? `, quote: "${d.quote}"` : ''})`,
          );
        }
      }
      if (conf.length > 0) {
        lines.push('### Confidence Scores (uncalibrated until WP-6)');
        for (const c of conf) {
          lines.push(
            `- ${c.point}: ${c.score.toFixed(2)}${c.note ? ` (${c.note})` : ' (uncalibrated until WP-6)'}`,
          );
        }
      }
    }
  }

  if (safeOpts.includeProvenance) {
    const entries = resolveProvenanceEntries(safeBrief, safeOpts);
    lines.push('', `## ${labels.provenance.combined}`);
    if (entries.length === 0) {
      lines.push('- No confirmed quote-provenance entries recorded.');
    } else {
      for (const entry of entries) {
        const meta: string[] = [];
        if (entry.spanStart != null && entry.spanEnd != null) {
          meta.push(`chars ${String(entry.spanStart)}-${String(entry.spanEnd)}`);
        }
        if (entry.channel) meta.push(`channel: ${entry.channel}`);
        if (entry.sender) meta.push(`sender: ${entry.sender}`);
        if (entry.timestamp) meta.push(`at: ${entry.timestamp}`);
        lines.push(
          `- **${entry.point}** — "${entry.quote}"${meta.length > 0 ? ` (${meta.join(' · ')})` : ''}`,
        );
      }
    }
  }

  if (safeOpts.freelancerTerms) {
    const terms = safeOpts.freelancerTerms;
    lines.push(
      '',
      '## Your terms (not from client)',
      `- Source: ${terms.source === 'user' ? 'Your configured settings' : 'Your default settings'}`,
      `- Billing currency & rate: ${terms.currency} ${String(terms.hourlyRate)}/hr`,
      `- Revision policy: ${String(terms.includedRevisions)} included revision rounds${terms.extraRoundFee !== undefined ? ` (extra round fee: ${terms.currency} ${String(terms.extraRoundFee)})` : ''}`,
    );
  }

  return lines.join('\n');
}

/**
 * Formats a verified brief as clean WhatsApp/clipboard-friendly plain text (F13).
 */
export function exportBriefToPlainText(
  brief: ComposedBriefDocument,
  options?: Partial<ExportDocumentOptions>,
): string {
  const opts = normalizeExportOptions(options);
  const safeBrief = applyPreFlightMaskToBrief(brief, Boolean(opts.preFlightMaskPii));
  const safeOpts = applyPreFlightMaskToOptions(opts, Boolean(opts.preFlightMaskPii));
  const coBrandStudio =
    safeOpts.coBranding?.enabled && safeOpts.coBranding.studioName.trim().length > 0
      ? safeOpts.coBranding.studioName.trim()
      : undefined;
  const parts: string[] = [
    ...(coBrandStudio ? [`${coBrandStudio} · Verified with Briefora`, ''] : []),
    `PROJECT BRIEF: ${safeBrief.projectTitle} (${safeBrief.clientLabel})`,
    '',
    'CONFIRMED SCOPE:',
    ...(safeBrief.scopeConfirmed.length > 0
      ? safeBrief.scopeConfirmed.map((item) => `- ${item}`)
      : ['- To be confirmed']),
    '',
    'BUDGET & PAYMENT TERMS:',
    ...(safeBrief.paymentConfirmed.length > 0
      ? safeBrief.paymentConfirmed.map((item) => `- ${item}`)
      : ['- To be confirmed']),
    '',
    `TIMELINE: ${safeBrief.timeline || 'To be confirmed'}`,
    '',
    'QUESTIONS FOR CLIENT:',
    ...(safeBrief.questions.length > 0
      ? safeBrief.questions.map((q, idx) => `${String(idx + 1)}. ${q.question}`)
      : ['None']),
  ];
  if (safeOpts.freelancerTerms) {
    const terms = safeOpts.freelancerTerms;
    parts.push(
      '',
      'YOUR TERMS (NOT FROM CLIENT):',
      `- Billing currency & rate: ${terms.currency} ${String(terms.hourlyRate)}/hr (${terms.source})`,
      `- Revision policy: ${String(terms.includedRevisions)} included revision rounds`,
    );
  }
  return parts.join('\n');
}

/**
 * Exports a brief to DOCX using the lazy-loaded DOCX exporter hook (F14).
 */
export async function exportBriefToDocx(
  brief: ComposedBriefDocument,
  hooks?: DocumentExporterHooks,
  options?: Partial<ExportDocumentOptions>,
): Promise<Uint8Array> {
  const active = hooks ?? registeredExporters;
  if (!active.loadDocxBriefExporter) {
    throw new ExporterNotAvailableError('docx');
  }
  const exporter = await active.loadDocxBriefExporter();
  return exporter(brief, options);
}

/**
 * Exports a brief to PDF using the lazy-loaded PDF exporter hook (F14).
 */
export async function exportBriefToPdf(
  brief: ComposedBriefDocument,
  hooks?: DocumentExporterHooks,
  options?: Partial<ExportDocumentOptions>,
): Promise<Uint8Array> {
  const active = hooks ?? registeredExporters;
  if (!active.loadPdfBriefExporter) {
    throw new ExporterNotAvailableError('pdf');
  }
  const exporter = await active.loadPdfBriefExporter();
  return exporter(brief, options);
}

/**
 * Formats an Evidence Pack as Markdown (and fallback representation when PDF renderer is lazy-loaded) (F21).
 */
export function formatEvidencePackMarkdown(
  pack: EvidencePackDocument,
  options?: Partial<ExportDocumentOptions>,
): string {
  const opts = normalizeExportOptions(options);
  const safePack = applyPreFlightMaskToEvidencePack(pack, Boolean(opts.preFlightMaskPii));
  const safeOpts = applyPreFlightMaskToOptions(opts, Boolean(opts.preFlightMaskPii));
  const isInternalAudit = safeOpts.audienceMode === 'internal_audit' || options === undefined;
  const coBrandStudio =
    safeOpts.coBranding?.enabled && safeOpts.coBranding.studioName.trim().length > 0
      ? safeOpts.coBranding.studioName.trim()
      : undefined;

  const lines: string[] = [
    ...(coBrandStudio ? [`*${coBrandStudio} · Verified with Briefora*`, ''] : []),
    `# Evidence Pack: ${safePack.projectName}`,
    '',
    `- **Client:** ${safePack.clientLabel}`,
    ...(isInternalAudit
      ? [`- **Hourly rate:** ${safePack.currency} ${String(safePack.hourlyRate)}`]
      : []),
    `- **Generated:** ${safePack.generatedAtIso}`,
    ...(safeOpts.auditChainHead ? [`- **Audit chain head:** \`${safeOpts.auditChainHead}\``] : []),
    ...(safePack.dateRange.fromIso || safePack.dateRange.toIso
      ? [
          `- **Date range:** ${safePack.dateRange.fromIso ?? 'start'} to ${safePack.dateRange.toIso ?? 'now'}`,
        ]
      : []),
    '',
    '## Totals',
    `- **Accepted change orders:** ${safePack.currency} ${String(safePack.totals.acceptedChangeOrderAmount)}`,
    `- **Unpaid unplanned hours:** ${String(safePack.totals.unpaidUnplannedHours)}`,
    `- **Paid unplanned hours:** ${String(safePack.totals.paidUnplannedHours)}`,
    `- **Total unplanned hours:** ${String(safePack.totals.totalUnplannedHours)}`,
    '',
    '## Scope & Change Events',
  ];

  if (safePack.events.length === 0) {
    lines.push('- No events recorded in this date range.');
  } else {
    for (const ev of safePack.events) {
      const details: string[] = [`[${ev.timestampIso}]`, `**${ev.type}**`, ev.summary];
      if (ev.quote) {
        details.push(`Quote: "${ev.quote}"`);
      }
      if (isInternalAudit && ev.rateUsed !== undefined) {
        details.push(`Rate: ${safePack.currency} ${String(ev.rateUsed)}/hr`);
      }
      if (ev.amount !== undefined) {
        details.push(`Amount: ${safePack.currency} ${String(ev.amount)}`);
      }
      lines.push(`- ${details.join(' | ')}`);
    }
  }

  if (safeOpts.freelancerTerms) {
    const terms = safeOpts.freelancerTerms;
    lines.push(
      '',
      '## Your terms (not from client)',
      `- Source: ${terms.source === 'user' ? 'Your configured settings' : 'Your default settings'}`,
      `- Billing currency & rate: ${terms.currency} ${String(terms.hourlyRate)}/hr`,
      `- Revision policy: ${String(terms.includedRevisions)} included revision rounds${terms.extraRoundFee !== undefined ? ` (extra round fee: ${terms.currency} ${String(terms.extraRoundFee)})` : ''}`,
    );
  }

  return lines.join('\n');
}

/**
 * Exports an Evidence Pack to PDF via the lazy-loaded PDF adapter (F21).
 */
export async function exportEvidencePackToPdf(
  pack: EvidencePackDocument,
  hooks?: DocumentExporterHooks,
  options?: Partial<ExportDocumentOptions>,
): Promise<Uint8Array> {
  const active = hooks ?? registeredExporters;
  if (!active.loadPdfEvidenceExporter) {
    throw new ExporterNotAvailableError('pdf');
  }
  const exporter = await active.loadPdfEvidenceExporter();
  return exporter(pack, options);
}

/**
 * Exports an Evidence Pack to DOCX via the lazy-loaded DOCX adapter (F21).
 */
export async function exportEvidencePackToDocx(
  pack: EvidencePackDocument,
  hooks?: DocumentExporterHooks,
  options?: Partial<ExportDocumentOptions>,
): Promise<Uint8Array> {
  const active = hooks ?? registeredExporters;
  if (!active.loadDocxEvidenceExporter) {
    throw new ExporterNotAvailableError('docx');
  }
  const exporter = await active.loadDocxEvidenceExporter();
  return exporter(pack, options);
}

/**
 * Exports a governed Change Order to PDF via the lazy-loaded PDF adapter (F28).
 */
export async function exportChangeOrderToPdf(
  order: ChangeOrderDocument,
  options?: Partial<ExportDocumentOptions>,
  hooks?: DocumentExporterHooks,
): Promise<Uint8Array> {
  const active = hooks ?? registeredExporters;
  if (!active.loadPdfChangeOrderExporter) {
    throw new ExporterNotAvailableError('pdf');
  }
  const exporter = await active.loadPdfChangeOrderExporter();
  return exporter(order, options);
}
