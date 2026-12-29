import {
  buildChecklist,
  composeBrief,
  extractPoints,
  labelPoints,
  maskPersonalData,
  quoteReadiness,
  rankQuestions,
  segment,
  TO_BE_CONFIRMED,
  verifyQuotes,
  type ChecklistItem,
  type VerifiedClaim,
} from '@/core';
import type {
  ClaimLabel,
  ExtractedPoint,
  MatchType,
  SupportedLanguage,
  TemplateSlot,
} from '@/shared/schemas';
import { callReviewAi, type AiClientOptions, type AiFallbackStatus } from '@/infra/ai-client';
import { requestConfidenceScore, type ConfidenceClientOptions } from '@/infra/confidence-client';
import type { ComposedBriefDocument } from '@/infra/exporters';
import { parseRequestInput, type BinaryFileLike, type DocumentParserHooks } from '@/infra/parsers';
import type {
  BrieforaStore,
  DecryptedClaim,
  DecryptedProject,
  DecryptedRequest,
  DecryptedSnapshot,
  RequestSourceType,
  SnapshotClaimEntry,
} from '@/infra/store';
import { retrieveProjectMemory } from './project';
import { getPromptStyleProfile } from './style';

/**
 * Request analysis orchestration (import -> mask -> segment -> AI/rules -> Quote-or-Drop -> confidence gate -> brief).
 * Governing spec: BP §7 (F03-F12, F24), §9, §9.1, §11; Fig 2, Fig 3, Fig 4, Fig 5, Fig 10.
 */

export interface TextSegment {
  text: string;
  start: number;
  end: number;
  language?: SupportedLanguage;
}

export interface VerifiedCoreClaim {
  point: string;
  label: ClaimLabel;
  quote: string;
  reason: string;
  slot?: TemplateSlot;
  span_start: number;
  span_end: number;
  match_type: MatchType;
}

export interface VerifierDropLogEntry {
  point: string;
  originalLabel: ClaimLabel;
  resultingLabel: ClaimLabel | 'Dropped';
  reason: string;
  quote: string;
}

/**
 * Integration contract for the pure TypeScript core engine (`src/core/`).
 * Wired to `src/core/` by default while allowing port overrides for isolated unit tests.
 */
export interface AnalysisCorePort {
  maskPersonalData(text: string): { maskedText: string };
  segment(text: string, defaultLanguage?: SupportedLanguage): TextSegment[];
  extractPoints(
    sentences: TextSegment[],
    language: SupportedLanguage,
    aiEnabled: boolean,
  ): ExtractedPoint[];
  labelPoints(
    points: ExtractedPoint[],
    language: SupportedLanguage,
    originalText?: string,
  ): ExtractedPoint[];
  verifyQuotes(
    claims: ExtractedPoint[],
    originalText: string,
    language?: SupportedLanguage,
  ): { verified: VerifiedCoreClaim[]; dropLog: VerifierDropLogEntry[] };
  composeBrief(
    claims: VerifiedCoreClaim[],
    projectFields: { projectTitle: string; clientLabel: string },
  ): ComposedBriefDocument;
  buildChecklistAndQuestions(
    claims: VerifiedCoreClaim[],
    language?: SupportedLanguage,
  ): {
    checklist: ComposedBriefDocument['checklist'];
    questions: ComposedBriefDocument['questions'];
  };
  assessQuoteReadiness(
    checklist: ComposedBriefDocument['checklist'],
  ): ComposedBriefDocument['readiness'];
}

export type ConfidenceGateDecision = 'auto_apply' | 'quick_check' | 'manual_decision' | 'unscored';

export interface ConfidenceGateOutcome {
  decision: ConfidenceGateDecision;
  autoApply: boolean;
  needsQuickCheck: boolean;
  requiresFreelancerDecision: boolean;
}

export interface GatedClaim extends DecryptedClaim {
  gate: ConfidenceGateDecision;
}

export interface AnalyzeRequestParams {
  projectId: string;
  input: string | BinaryFileLike;
  sourceType?: RequestSourceType;
  freelancerNames?: string[];
  clientNames?: string[];
  aiEnabled?: boolean;
  scoreConfidence?: boolean;
  confirmNoActionableDetails?: boolean;
  core?: AnalysisCorePort;
  aiOptions?: AiClientOptions;
  confidenceOptions?: ConfidenceClientOptions;
  parserHooks?: DocumentParserHooks;
}

export interface AnalyzeRequestResult {
  requestId: string;
  snapshot: DecryptedSnapshot;
  maskedText: string;
  originalText: string;
  aiUsed: boolean;
  aiNotice: string | null;
  aiFallbackStatus?: AiFallbackStatus;
  claims: GatedClaim[];
  dropLog: VerifierDropLogEntry[];
  brief: ComposedBriefDocument;
}

export class NoActionableDetailsError extends Error {
  constructor() {
    super('No actionable details were found in the request.');
    this.name = 'NoActionableDetailsError';
  }
}

const PROMPT_CACHE_VERSION = 'review-v1-temp0';
const aiCandidateCache = new Map<string, ExtractedPoint[]>();

async function computeAnalysisCacheKey(
  maskedText: string,
  language: SupportedLanguage,
): Promise<string> {
  const normalized = maskedText.replace(/\s+/g, ' ').trim().toLowerCase();
  const input = `${PROMPT_CACHE_VERSION}|${language}|${normalized}`;
  if (typeof globalThis.crypto.subtle !== 'undefined') {
    const bytes = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return input;
}

function generateId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `id_${String(Date.now())}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * F10: applyConfidenceGate — Enforces BP §11.1 thresholds:
 * - >= 0.80: auto_apply (applied, still verified)
 * - 0.50..0.79: quick_check (one-tap accept/change)
 * - < 0.50: manual_decision (freelancer must decide; NOT written into brief until decided)
 * - null: unscored (when confidence service is offline/unconfigured)
 */
export function applyConfidenceGate(score: number | null): ConfidenceGateOutcome {
  if (score === null) {
    return {
      decision: 'unscored',
      autoApply: true,
      needsQuickCheck: false,
      requiresFreelancerDecision: false,
    };
  }
  if (score >= 0.8) {
    return {
      decision: 'auto_apply',
      autoApply: true,
      needsQuickCheck: false,
      requiresFreelancerDecision: false,
    };
  }
  if (score >= 0.5) {
    return {
      decision: 'quick_check',
      autoApply: true,
      needsQuickCheck: true,
      requiresFreelancerDecision: false,
    };
  }
  return {
    decision: 'manual_decision',
    autoApply: false,
    needsQuickCheck: false,
    requiresFreelancerDecision: true,
  };
}

const MAX_OUTBOUND_MEMORY_CHARS = 500;
const MAX_OUTBOUND_CONFIDENCE_POINT_CHARS = 1_000;

const SLOT_TITLE_ENTRIES: readonly [TemplateSlot, string][] = [
  ['pages', 'Pages & screen list'],
  ['features', 'Features & compatibility'],
  ['content_owner', 'Content & assets owner'],
  ['deadline', 'Launch deadline'],
  ['revisions', 'Revision rounds'],
  ['sign_off', 'Final sign-off'],
  ['hosting', 'Hosting arrangement'],
  ['domain', 'Domain ownership'],
  ['currency', 'Budget & currency'],
  ['payment_trigger', 'Payment schedule & trigger'],
];

function inferSlotFromChecklistLabel(label: string): TemplateSlot | undefined {
  for (const [slot, title] of SLOT_TITLE_ENTRIES) {
    if (label === title || label.startsWith(`${title}: `)) {
      return slot;
    }
  }
  return undefined;
}

function toCoreVerifiedClaims(claims: readonly VerifiedCoreClaim[]): VerifiedClaim[] {
  return claims.map((c) => ({
    point: c.point,
    label: c.label,
    quote: c.quote,
    ...(c.slot !== undefined ? { slot: c.slot } : {}),
    reason: c.reason,
    match_type: c.match_type,
    span_start: c.span_start >= 0 ? c.span_start : null,
    span_end: c.span_end >= 0 ? c.span_end : null,
  }));
}

function mapCoreChecklist(
  coreChecklist: readonly ChecklistItem[],
): ComposedBriefDocument['checklist'] {
  return coreChecklist.map((item) => ({
    label: item.label,
    status: item.status.toLowerCase() as 'confirmed' | 'unclear' | 'missing',
    ...(item.quote !== undefined ? { quote: item.quote } : {}),
  }));
}

function mapCoreQuestions(
  coreQuestions: ReturnType<typeof rankQuestions>,
): ComposedBriefDocument['questions'] {
  return coreQuestions.map((q) => ({
    question: q.question,
    impactsPriceOrDate: q.affectsPriceOrDate,
    ...(q.slot !== undefined ? { slot: q.slot } : {}),
    sourceLabel: q.sourceLabel,
    ...(q.sourceQuote !== undefined ? { sourceQuote: q.sourceQuote } : {}),
  }));
}

function maskOutboundMemoryItems(
  items: readonly string[],
  maskFn: (text: string) => { maskedText: string },
): string[] {
  return items.map((item) => {
    const masked = maskFn(item).maskedText;
    if (masked.length <= MAX_OUTBOUND_MEMORY_CHARS) {
      return masked;
    }
    return `${masked.slice(0, MAX_OUTBOUND_MEMORY_CHARS - 3)}...`;
  });
}

/**
 * Default core engine adapter backed by `src/core/` (F04–F09, F11–F12, F24).
 */
export function createDefaultAnalysisCorePort(): AnalysisCorePort {
  return {
    maskPersonalData(text: string) {
      return maskPersonalData(text);
    },

    segment(text: string, defaultLanguage: SupportedLanguage = 'en'): TextSegment[] {
      return segment(text, defaultLanguage);
    },

    extractPoints(sentences, language): ExtractedPoint[] {
      const coreSegments = sentences.map((s, idx) => ({
        index: idx + 1,
        text: s.text,
        start: s.start,
        end: s.end,
        language: s.language ?? language,
      }));
      return extractPoints(coreSegments, language);
    },

    labelPoints(points, language, originalText = ''): ExtractedPoint[] {
      return labelPoints(points, originalText, { language, includeMissingSlots: true });
    },

    verifyQuotes(claims, originalText, language) {
      const result = verifyQuotes(claims, originalText, {
        ...(language !== undefined ? { language } : {}),
      });

      const verified: VerifiedCoreClaim[] = result.claims.map((c) => ({
        point: c.point,
        label: c.label,
        quote: c.quote,
        reason: c.reason,
        ...(c.slot !== undefined ? { slot: c.slot } : {}),
        span_start: c.span_start ?? -1,
        span_end: c.span_end ?? -1,
        match_type: c.match_type,
      }));

      const dropLog: VerifierDropLogEntry[] = result.log
        .filter((entry) => entry.action !== 'kept')
        .map((entry) => ({
          point: entry.point,
          originalLabel: entry.originalLabel,
          resultingLabel: entry.finalLabel,
          reason: entry.reason,
          quote: entry.quote,
        }));

      return { verified, dropLog };
    },

    composeBrief(claims, projectFields): ComposedBriefDocument {
      const coreClaims = toCoreVerifiedClaims(claims);
      const doc = composeBrief({
        ...(projectFields.projectTitle.trim().length > 0
          ? { projectName: projectFields.projectTitle }
          : {}),
        claims: coreClaims,
      });

      const confirmedOnly = coreClaims.filter(
        (c) => c.label === 'Confirmed' && c.match_type !== 'none' && c.quote.trim().length > 0,
      );
      const formatWithQuote = (c: VerifiedClaim) => `${c.point} ("${c.quote}")`;

      const scopeConfirmed = confirmedOnly
        .filter((c) => c.slot === 'pages' || c.slot === 'features')
        .map(formatWithQuote);
      const paymentConfirmed = confirmedOnly
        .filter((c) => c.slot === 'payment_trigger' || c.slot === 'currency')
        .map(formatWithQuote);
      const clientResponsibilities = confirmedOnly
        .filter((c) => c.slot === 'content_owner')
        .map(formatWithQuote);
      const otherNotes = confirmedOnly
        .filter(
          (c) =>
            c.slot === 'revisions' ||
            c.slot === 'hosting' ||
            c.slot === 'domain' ||
            c.slot === 'sign_off',
        )
        .map(formatWithQuote);

      const timelineSection = doc.sections.find((s) => s.field === 'Timeline');
      const timeline =
        timelineSection && timelineSection.confirmed && timelineSection.sources.length > 0
          ? `${timelineSection.content} (${timelineSection.sources.map((s) => `"${s.quote}"`).join('; ')})`
          : TO_BE_CONFIRMED;

      const coreChecklist = buildChecklist(coreClaims);
      const checklist = mapCoreChecklist(coreChecklist);
      const questions = mapCoreQuestions(rankQuestions(coreClaims));
      const readiness = quoteReadiness(coreChecklist).status;

      return {
        projectTitle: projectFields.projectTitle,
        clientLabel: projectFields.clientLabel,
        scopeConfirmed,
        paymentConfirmed,
        timeline,
        clientResponsibilities,
        styleNotes: TO_BE_CONFIRMED,
        otherNotes,
        checklist,
        questions,
        readiness,
      };
    },

    buildChecklistAndQuestions(claims, language = 'en') {
      const coreClaims = toCoreVerifiedClaims(claims);
      const checklist = mapCoreChecklist(buildChecklist(coreClaims));
      const questions = mapCoreQuestions(rankQuestions(coreClaims, language));
      return { checklist, questions };
    },

    assessQuoteReadiness(checklist) {
      const coreChecklist: ChecklistItem[] = checklist.map((item, idx) => {
        const slot = inferSlotFromChecklistLabel(item.label);
        const status: ClaimLabel =
          item.status === 'confirmed'
            ? 'Confirmed'
            : item.status === 'unclear'
              ? 'Unclear'
              : 'Missing';
        return {
          id: slot ? `slot-${slot}` : `item-${String(idx + 1)}`,
          ...(slot !== undefined ? { slot } : {}),
          label: item.label,
          status,
          affectsPriceOrDate: false,
          ...(item.quote !== undefined ? { quote: item.quote } : {}),
          reason: '',
        };
      });
      return quoteReadiness(coreChecklist).status;
    },
  };
}

/**
 * F03–F12, F24: analyzeRequest — Executes the full end-to-end request analysis pipeline for a project.
 * Masks PII before any AI/confidence call, runs Quote-or-Drop verification, gates by confidence score,
 * encrypts and persists Request, Claims, AuditEvents, and initial Snapshot.
 */
export async function analyzeRequest(
  store: BrieforaStore,
  params: AnalyzeRequestParams,
): Promise<AnalyzeRequestResult> {
  const project = await store.getProject(params.projectId);
  if (!project) {
    throw new Error(`Project "${params.projectId}" not found.`);
  }

  const core = params.core ?? createDefaultAnalysisCorePort();

  // F03: Parse input (paste, WhatsApp .txt, PDF, DOCX)
  const imported = await parseRequestInput(params.input, {
    ...(params.sourceType !== undefined ? { sourceType: params.sourceType } : {}),
    ...(params.freelancerNames !== undefined ? { freelancerNames: params.freelancerNames } : {}),
    ...(params.clientNames !== undefined ? { clientNames: params.clientNames } : {}),
    ...(params.parserHooks !== undefined ? { hooks: params.parserHooks } : {}),
  });

  const originalText = imported.plainText;

  // F04: Mask phone numbers, emails, and IDs on device BEFORE any AI call
  const { maskedText } = core.maskPersonalData(originalText);

  // F05: Segment text with exact offsets
  const segments = core.segment(originalText, project.language);

  const aiEnabled = params.aiEnabled ?? true;
  let aiUsed = false;
  let aiNotice: string | null = null;
  let aiFallbackStatus: AiFallbackStatus | undefined;
  let candidatePoints: ExtractedPoint[] = [];

  if (aiEnabled) {
    const cacheKey = await computeAnalysisCacheKey(maskedText, project.language);
    const cachedPoints = aiCandidateCache.get(cacheKey);
    if (cachedPoints) {
      aiUsed = true;
      candidatePoints = cachedPoints.map((p) => ({ ...p }));
    } else {
      const [styleProfile, projectMemory] = await Promise.all([
        getPromptStyleProfile(store),
        retrieveProjectMemory(store, project.id, maskedText, 5),
      ]);
      // Fig 1 / AGENTS.md §4.1: mask all outbound project memory before leaving the browser
      const maskedMemory = maskOutboundMemoryItems(projectMemory, (t) => core.maskPersonalData(t));

      const aiRes = await callReviewAi(
        {
          maskedText,
          language: project.language,
          styleProfile,
          ...(maskedMemory.length > 0 ? { projectMemory: maskedMemory } : {}),
        },
        params.aiOptions,
      );

      if (aiRes.ok) {
        aiUsed = true;
        candidatePoints = aiRes.output.points;
        aiCandidateCache.set(
          cacheKey,
          candidatePoints.map((p) => ({ ...p })),
        );
      } else {
        aiFallbackStatus = aiRes.status;
        aiNotice = aiRes.message;
        candidatePoints = core.labelPoints(
          core.extractPoints(segments, project.language, false),
          project.language,
          originalText,
        );
      }
    }
  } else {
    aiNotice = 'AI disabled by user; running in rule-only mode.';
    candidatePoints = core.labelPoints(
      core.extractPoints(segments, project.language, false),
      project.language,
      originalText,
    );
  }

  // F08: Quote-or-Drop verification on device (against original text)
  const { verified, dropLog } = core.verifyQuotes(candidatePoints, originalText, project.language);
  const hasActionableDetails = verified.some(
    (claim) => claim.label !== 'Missing' && claim.quote.trim().length > 0,
  );
  if (!hasActionableDetails && params.confirmNoActionableDetails !== true) {
    throw new NoActionableDetailsError();
  }

  // F10: Confidence scoring & gating (BP §11.1)
  const shouldScore = aiEnabled && (params.scoreConfidence ?? true);
  const requestId = generateId();

  const gatedClaims: GatedClaim[] = [];
  for (const vc of verified) {
    let score: number | null = null;
    // Skip Laya/confidence calls for Missing slots or empty quotes (saves tokens and avoids
    // sending unquoted gaps into the manual < 0.50 review gate).
    const canScoreConfidence = shouldScore && vc.label !== 'Missing' && vc.quote.trim().length > 0;
    if (canScoreConfidence) {
      const maskedPoint = core
        .maskPersonalData(vc.point)
        .maskedText.slice(0, MAX_OUTBOUND_CONFIDENCE_POINT_CHARS);
      const confRes = await requestConfidenceScore(
        {
          point: maskedPoint,
          label: vc.label,
          maskedQuote: core.maskPersonalData(vc.quote).maskedText,
          maskedText,
        },
        params.confidenceOptions,
      );
      score = confRes.ok ? confRes.score : null;
    }

    const gateOutcome = applyConfidenceGate(score);
    gatedClaims.push({
      id: generateId(),
      request_id: requestId,
      project_id: project.id,
      point: vc.point,
      label: vc.label,
      reason: vc.reason,
      quote: vc.quote,
      span_start: vc.span_start,
      span_end: vc.span_end,
      match_type: vc.match_type,
      confidence: score,
      ...(vc.slot !== undefined ? { slot: vc.slot } : {}),
      created_at: Date.now(),
      gate: gateOutcome.decision,
    });
  }

  // Persist encrypted request & claims
  await store.saveRequest({
    id: requestId,
    project_id: project.id,
    source_type: imported.sourceType,
    masked_text: maskedText,
    original_text: originalText,
  });

  await store.saveClaims(gatedClaims);

  // Log verifier drops & downgrades (BP §9.1, F15)
  for (const entry of dropLog) {
    await store.saveAuditEvent({
      id: generateId(),
      project_id: project.id,
      type: entry.resultingLabel === 'Dropped' ? 'claim_dropped' : 'claim_downgraded',
      detail: {
        point: entry.point,
        original_label: entry.originalLabel,
        resulting_label: entry.resultingLabel,
        reason: entry.reason,
        quote: entry.quote,
      },
    });
  }

  // Exclude <0.50 confidence claims from brief & initial snapshot until freelancer decides (BP §11.1)
  const briefEligibleClaims: VerifiedCoreClaim[] = gatedClaims
    .filter((c) => c.gate !== 'manual_decision')
    .map((c) => ({
      point: c.point,
      label: c.label,
      quote: c.quote,
      reason: c.reason,
      ...(c.slot !== undefined ? { slot: c.slot } : {}),
      span_start: c.span_start,
      span_end: c.span_end,
      match_type: c.match_type,
    }));

  const existingSnapshots = await store.listSnapshots(project.id);
  const nextVersion =
    existingSnapshots.length === 0
      ? 1
      : (existingSnapshots[existingSnapshots.length - 1]?.version ?? 0) + 1;

  const snapshotClaims: SnapshotClaimEntry[] = gatedClaims
    .filter((c) => c.gate !== 'manual_decision')
    .map((c) => ({
      id: c.id,
      point: c.point,
      label: c.label,
      quote: c.quote,
      reason: c.reason,
      ...(c.slot !== undefined ? { slot: c.slot } : {}),
      match_type: c.match_type,
      confidence: c.confidence,
    }));

  const snapshot = await store.saveSnapshot({
    id: generateId(),
    project_id: project.id,
    version: nextVersion,
    source: 'initial',
    claims: snapshotClaims,
  });

  await store.saveAuditEvent({
    id: generateId(),
    project_id: project.id,
    type: 'snapshot_created',
    detail: {
      snapshot_id: snapshot.id,
      version: snapshot.version,
      claim_count: snapshot.claims.length,
    },
  });

  // F11, F12, F24: Compose brief, checklist, ranked questions, and quote readiness
  const brief = core.composeBrief(briefEligibleClaims, {
    projectTitle: project.name,
    clientLabel: project.client_label,
  });
  const { checklist, questions } = core.buildChecklistAndQuestions(
    briefEligibleClaims,
    project.language,
  );
  const readiness = core.assessQuoteReadiness(checklist);

  return {
    requestId,
    snapshot,
    maskedText,
    originalText,
    aiUsed,
    aiNotice,
    ...(aiFallbackStatus !== undefined ? { aiFallbackStatus } : {}),
    claims: gatedClaims,
    dropLog,
    brief: {
      ...brief,
      checklist,
      questions,
      readiness,
    },
  };
}

/**
 * Rebuilds a full `AnalyzeRequestResult` from decrypted per-project IndexedDB records so
 * Project Home, Chat History, Review, and Brief stay 100% isolated per project across reloads
 * and project switches (BP §15.1, §15.2; Fig 8, Fig 9).
 */
export function reconstructAnalysisResult(
  project: DecryptedProject,
  request: DecryptedRequest,
  claims: readonly DecryptedClaim[],
  snapshot: DecryptedSnapshot | null,
  core: AnalysisCorePort = createDefaultAnalysisCorePort(),
): AnalyzeRequestResult {
  const gatedClaims: GatedClaim[] = claims.map((claim) => ({
    ...claim,
    gate: applyConfidenceGate(claim.confidence).decision,
  }));

  const briefEligibleClaims: VerifiedCoreClaim[] = gatedClaims
    .filter((claim) => claim.gate !== 'manual_decision')
    .map((claim) => ({
      point: claim.point,
      label: claim.label,
      quote: claim.quote,
      reason: claim.reason,
      ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
      span_start: claim.span_start,
      span_end: claim.span_end,
      match_type: claim.match_type,
    }));

  const brief = core.composeBrief(briefEligibleClaims, {
    projectTitle: project.name,
    clientLabel: project.client_label,
  });
  const { checklist, questions } = core.buildChecklistAndQuestions(
    briefEligibleClaims,
    project.language,
  );
  const readiness = core.assessQuoteReadiness(checklist);

  const fallbackSnapshot: DecryptedSnapshot = snapshot ?? {
    id: `snap_${request.id}`,
    project_id: project.id,
    version: 1,
    source: 'initial',
    claims: gatedClaims.map((claim) => ({
      id: claim.id,
      point: claim.point,
      label: claim.label,
      quote: claim.quote,
      reason: claim.reason,
      ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
      match_type: claim.match_type,
      confidence: claim.confidence,
    })),
    created_at: request.created_at,
  };

  return {
    requestId: request.id,
    snapshot: fallbackSnapshot,
    maskedText: request.masked_text,
    originalText: request.original_text ?? request.masked_text,
    aiUsed: false,
    aiNotice: 'Restored from saved encrypted project history.',
    claims: gatedClaims,
    dropLog: [],
    brief: {
      ...brief,
      checklist,
      questions,
      readiness,
    },
  };
}
