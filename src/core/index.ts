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
export * from './questions';
export * from './scope';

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
