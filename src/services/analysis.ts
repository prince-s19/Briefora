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
 * Allows seamless plug-in of `core-engine` exports once branches are integrated.
 */
export interface AnalysisCorePort {
  maskPersonalData(text: string): { maskedText: string };
  segment(text: string): TextSegment[];
  extractPoints(
    sentences: TextSegment[],
    language: SupportedLanguage,
    aiEnabled: boolean,
  ): ExtractedPoint[];
  labelPoints(points: ExtractedPoint[], language: SupportedLanguage): ExtractedPoint[];
  verifyQuotes(
    claims: ExtractedPoint[],
    originalText: string,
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

const VAGUE_WORDS_PATTERN = /\b(modern|simple|quick|quickly|nice|asap|soon|next week|clean)\b/i;

/**
 * Minimal safe fallback adapter enforcing F04 basic masking, F05 offsets, and F08 Quote-or-Drop
 * when the full `src/core` module port is not explicitly injected.
 */
export function createDefaultAnalysisCorePort(): AnalysisCorePort {
  return {
    maskPersonalData(text: string) {
      const maskedText = text
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL]')
        .replace(/(?:\+?\d[\d\s-]{7,}\d)/g, '[PHONE]')
        .replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[ID]');
      return { maskedText };
    },

    segment(text: string): TextSegment[] {
      const segments: TextSegment[] = [];
      const regex = /[^.!?\n]+[.!?]?/g;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(text)) !== null) {
        const raw = match[0];
        const trimmed = raw.trim();
        if (trimmed.length === 0) {
          continue;
        }
        const leadingWs = raw.indexOf(trimmed);
        const start = match.index + leadingWs;
        const end = start + trimmed.length;
        segments.push({ text: trimmed, start, end });
      }
      return segments;
    },

    extractPoints(sentences): ExtractedPoint[] {
      return sentences.map((s) => ({
        point: s.text,
        label: VAGUE_WORDS_PATTERN.test(s.text) ? 'Unclear' : 'Confirmed',
        quote: s.text,
        reason: VAGUE_WORDS_PATTERN.test(s.text)
          ? 'Contains vague or relative wording'
          : 'Explicit statement in request',
      }));
    },

    labelPoints(points): ExtractedPoint[] {
      return points.map((p) => {
        if (p.label === 'Confirmed' && VAGUE_WORDS_PATTERN.test(p.quote || p.point)) {
          return {
            ...p,
            label: 'Unclear',
            reason: 'Downgraded: contains vague or relative wording',
          };
        }
        return p;
      });
    },

    verifyQuotes(claims, originalText) {
      const verified: VerifiedCoreClaim[] = [];
      const dropLog: VerifierDropLogEntry[] = [];
      const lowerOriginal = originalText.toLowerCase();

      for (const claim of claims) {
        const quote = claim.quote.trim();
        if (quote.length === 0) {
          if (claim.label === 'Missing') {
            verified.push({
              point: claim.point,
              label: 'Missing',
              quote: '',
              reason: claim.reason,
              ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
              span_start: -1,
              span_end: -1,
              match_type: 'none',
            });
          } else {
            dropLog.push({
              point: claim.point,
              originalLabel: claim.label,
              resultingLabel: 'Unclear',
              reason: 'no quote',
              quote: '',
            });
            verified.push({
              point: claim.point,
              label: 'Unclear',
              quote: '',
              reason: 'no quote',
              ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
              span_start: -1,
              span_end: -1,
              match_type: 'none',
            });
          }
          continue;
        }

        let idx = originalText.indexOf(quote);
        if (idx === -1) {
          idx = lowerOriginal.indexOf(quote.toLowerCase());
        }

        if (idx === -1) {
          dropLog.push({
            point: claim.point,
            originalLabel: claim.label,
            resultingLabel: 'Dropped',
            reason: 'Quote not found in original text',
            quote,
          });
          continue;
        }

        const matchedSpan = originalText.slice(idx, idx + quote.length);
        let finalLabel: ClaimLabel = claim.label;
        let finalReason = claim.reason;

        if (finalLabel === 'Confirmed' && VAGUE_WORDS_PATTERN.test(matchedSpan)) {
          finalLabel = 'Unclear';
          finalReason = 'Downgraded: vague word or relative date in quote';
          dropLog.push({
            point: claim.point,
            originalLabel: 'Confirmed',
            resultingLabel: 'Unclear',
            reason: finalReason,
            quote: matchedSpan,
          });
        }

        verified.push({
          point: claim.point,
          label: finalLabel,
          quote: matchedSpan,
          reason: finalReason,
          ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
          span_start: idx,
          span_end: idx + matchedSpan.length,
          match_type: 'exact',
        });
      }

      return { verified, dropLog };
    },

    composeBrief(claims, projectFields): ComposedBriefDocument {
      const confirmed = claims.filter((c) => c.label === 'Confirmed');
      const scopeConfirmed = confirmed.map((c) => `${c.point} ("${c.quote}")`);
      const checklist: ComposedBriefDocument['checklist'] = claims.map((c) => ({
        label: c.point,
        status:
          c.label === 'Confirmed' ? 'confirmed' : c.label === 'Unclear' ? 'unclear' : 'missing',
        ...(c.quote ? { quote: c.quote } : {}),
      }));
      const questions = claims
        .filter((c) => c.label !== 'Confirmed')
        .map((c) => ({
          question: `Please clarify: ${c.point}`,
          impactsPriceOrDate: c.slot === 'deadline' || c.slot === 'pages' || c.slot === 'currency',
        }));

      const missingCount = checklist.filter((item) => item.status === 'missing').length;
      const unclearCount = checklist.filter((item) => item.status === 'unclear').length;
      const readiness: ComposedBriefDocument['readiness'] =
        confirmed.length === 0 || missingCount >= 3
          ? 'not_ready'
          : unclearCount > 0 || missingCount > 0
            ? 'partly_ready'
            : 'ready_to_quote';

      return {
        projectTitle: projectFields.projectTitle,
        clientLabel: projectFields.clientLabel,
        scopeConfirmed,
        paymentConfirmed: [],
        timeline: 'To be confirmed',
        clientResponsibilities: [],
        styleNotes: 'To be confirmed',
        otherNotes: [],
        checklist,
        questions,
        readiness,
      };
    },

    buildChecklistAndQuestions(claims) {
      const checklist: ComposedBriefDocument['checklist'] = claims.map((c) => ({
        label: c.point,
        status:
          c.label === 'Confirmed' ? 'confirmed' : c.label === 'Unclear' ? 'unclear' : 'missing',
        ...(c.quote ? { quote: c.quote } : {}),
      }));
      const questions = claims
        .filter((c) => c.label !== 'Confirmed')
        .map((c) => ({
          question: `Please clarify: ${c.point}`,
          impactsPriceOrDate: c.slot === 'deadline' || c.slot === 'pages' || c.slot === 'currency',
        }))
        .sort((a, b) => Number(b.impactsPriceOrDate) - Number(a.impactsPriceOrDate));
      return { checklist, questions };
    },

    assessQuoteReadiness(checklist) {
      const confirmed = checklist.filter((i) => i.status === 'confirmed').length;
      const missing = checklist.filter((i) => i.status === 'missing').length;
      const unclear = checklist.filter((i) => i.status === 'unclear').length;
      if (confirmed === 0 || missing >= 3) {
        return 'not_ready';
      }
      if (missing > 0 || unclear > 0) {
        return 'partly_ready';
      }
      return 'ready_to_quote';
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
  const segments = core.segment(originalText);

  const aiEnabled = params.aiEnabled ?? true;
  let aiUsed = false;
  let aiNotice: string | null = null;
  let aiFallbackStatus: AiFallbackStatus | undefined;
  let candidatePoints: ExtractedPoint[] = [];

  if (aiEnabled) {
    const [styleProfile, projectMemory] = await Promise.all([
      getPromptStyleProfile(store),
      retrieveProjectMemory(store, project.id, maskedText, 5),
    ]);

    const aiRes = await callReviewAi(
      {
        maskedText,
        language: project.language,
        styleProfile,
        ...(projectMemory.length > 0 ? { projectMemory } : {}),
      },
      params.aiOptions,
    );

    if (aiRes.ok) {
      aiUsed = true;
      candidatePoints = aiRes.output.points;
    } else {
      aiFallbackStatus = aiRes.status;
      aiNotice = aiRes.message;
      candidatePoints = core.labelPoints(
        core.extractPoints(segments, project.language, false),
        project.language,
      );
    }
  } else {
    aiNotice = 'AI disabled by user; running in rule-only mode.';
    candidatePoints = core.labelPoints(
      core.extractPoints(segments, project.language, false),
      project.language,
    );
  }

  // F08: Quote-or-Drop verification on device (against original text)
  const { verified, dropLog } = core.verifyQuotes(candidatePoints, originalText);

  // F10: Confidence scoring & gating (BP §11.1)
  const shouldScore = aiEnabled && (params.scoreConfidence ?? true);
  const requestId = generateId();

  const gatedClaims: GatedClaim[] = [];
  for (const vc of verified) {
    let score: number | null = null;
    if (shouldScore) {
      const confRes = await requestConfidenceScore(
        {
          point: vc.point,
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
