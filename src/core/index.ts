/**
 * Briefora Pure Core Engine (BP §14.1, Fig 10).
 * Zero DOM, zero network, zero storage. Pure TypeScript only.
 */

export * from './mask';
export * from './segment';
export * from './label';
export * from './extract';
export * from './verify';
export * from './brief';
export * from './brief-status';
export * from './intake/request-guard';
export * from './questions';
export * from './scope';

// Round 3 Stage 2 pure modules (F28–F35) — explicit named re-exports (Fig 10)
export {
  GENESIS_HASH,
  AUDIT_BUNDLE_VERSION,
  canonicalizeJson,
  hashTextSha256,
  computeAuditEntryHash,
  appendNextAuditEntry,
  appendAuditEntry,
  verifyAuditChain,
  verifyApprovedTextHash,
  exportAuditChainBundle,
  verifyExportedAuditChainOffline,
  type AuditChainEntry,
  type AppendAuditEntryInput,
  type AuditChainVerificationResult,
  type ApprovedTextHashVerificationResult,
  type AuditChainExportBundle,
} from './audit-chain';
export {
  SINGLE_DEVICE_LIMITATION_NOTE,
  ACTION_TARGET_STATE,
  ALLOWED_TRANSITIONS,
  computeGovernedChangeAmount,
  isTransitionAllowed,
  createDraftChangeOrder,
  transitionChangeOrder,
  checkApprovedChangeOrderIntegrity,
  type ChangeOrderState,
  type ChangeOrderActionType,
  type ChangeOrderApprover,
  type GovernedChangeOrder,
  type CreateDraftChangeOrderInput,
  type ChangeOrderAction,
  type ChangeOrderRefusalCode,
  type ChangeOrderRefusalRecord,
  type ChangeOrderTransitionResult,
} from './change-order-fsm';
export {
  CONFIDENCE_UNCALIBRATED_NOTE,
  evaluateScopePolicy,
  formatConfidenceWithThreshold,
  type ScopeRiskLevel,
  type ScopePolicyDecision,
  type ScopePolicyRuleNumber,
  type ScopePolicyInput,
  type ScopePolicyResult,
} from './scope-policy';
export {
  SCOPE_AGENT_STEPS,
  SCOPE_AGENT_MAX_TOOL_CALLS,
  STEP_TOOL_ALLOWLIST,
  runScopeAgent,
  replayScopeRun,
  type ScopeAgentStep,
  type ScopeTraceStatus,
  type ScopeStopReason,
  type ScopeTraceRecord,
  type ScopePricingSummary,
  type ScopeAgentRun,
  type ScopeReplayResult,
  type ScopeAgentInput,
  type ScopeToolCallSpec,
  type ScopeAgentOptions,
} from './scope-agent';
export {
  maskIntakeMessage,
  maskIntakeMessages,
  decodeUtf8Bytes,
  isBinaryPayload,
  readTextPayload,
  type IntakeChannel,
  type NormalizedIntakeMessage,
  type IntakeErrorCode,
  type IntakeParseError,
  type IntakeParseResult,
} from './intake/types';
export { parseSlackExport, type ParseSlackExportOptions } from './intake/slack';
export { parseEml, parseMbox, parseIntakeInput, type ParseEmlOptions } from './intake/email';
export {
  TicketPackStateSchema,
  TicketPackApproverSchema,
  TicketPackSourceRefSchema,
  TicketPackV1Schema,
  JIRA_CSV_HEADERS,
  validateTicketPackV1,
  buildTicketExportPack,
  formatTicketPackJiraCsv,
  type TicketPackState,
  type TicketPackApprover,
  type TicketPackSourceRef,
  type TicketPackV1,
  type TicketPackValidationResult,
  type BuildTicketExportPackInput,
  type JiraCsvOptions,
} from './ticket-export';

import type { SupportedLanguage } from '@/shared/schemas';
import { composeBrief, type BriefDocument } from './brief';
import { extractPoints } from './extract';
import { labelPoints } from './label';
import { maskPersonalData, type MaskResult } from './mask';
import {
  buildChecklist,
  quoteReadiness,
  rankQuestions,
  type ChecklistItem,
  type QuoteReadinessResult,
  type RankedQuestion,
} from './questions';
import { segment, type Segment } from './segment';
import { verifyQuotes, type VerifyResult } from './verify';

export interface RuleAnalysisResult {
  mask: MaskResult;
  segments: Segment[];
  verification: VerifyResult;
  brief: BriefDocument;
  checklist: ChecklistItem[];
  questions: RankedQuestion[];
  readiness: QuoteReadinessResult;
}

/**
 * Convenience pure end-to-end offline analysis pipeline (Fig 2 rule-only path).
 * Masks PII, segments original text, extracts candidate points, labels them,
 * verifies quotes against original text, and builds brief, checklist, questions,
 * and readiness score.
 */
export function runRuleAnalysis(
  originalText: string,
  options: { projectName?: string; language?: SupportedLanguage } = {},
): RuleAnalysisResult {
  const language = options.language ?? 'en';
  const mask = maskPersonalData(originalText);
  const segments = segment(originalText, language);
  const candidates = extractPoints(segments, language);
  const labeled = labelPoints(candidates, originalText, { language, includeMissingSlots: true });
  const verification = verifyQuotes(labeled, originalText, { language });
  const brief = composeBrief({
    ...(options.projectName !== undefined ? { projectName: options.projectName } : {}),
    claims: verification.claims,
  });
  const checklist = buildChecklist(verification.claims);
  const questions = rankQuestions(verification.claims, language);
  const readiness = quoteReadiness(checklist);

  return {
    mask,
    segments,
    verification,
    brief,
    checklist,
    questions,
    readiness,
  };
}
