/**
 * F32: evaluateScopePolicy & formatConfidenceWithThreshold.
 * Governing spec: Round 3 Stage 2 (I-2), AGENTS.md §2.3 & §4.3.
 *
 * Pure deterministic decision table with zero DOM, network, or storage access.
 * Rules are evaluated in EXACT priority order:
 *   1. toolRefused || budgetExhausted -> stop
 *   2. risk === "high" || droppedConfirmedCount > 0 -> escalate_manager
 *   3. risk === "medium" || amount > autoDraftLimit -> approval_queue
 *   4. risk === "low" && droppedConfirmedCount === 0 && amount <= autoDraftLimit -> auto_draft
 */

export type ScopeRiskLevel = 'low' | 'medium' | 'high';

export type ScopePolicyDecision = 'stop' | 'escalate_manager' | 'approval_queue' | 'auto_draft';

export type ScopePolicyRuleNumber = 1 | 2 | 3 | 4;

export interface ScopePolicyInput {
  toolRefused: boolean;
  budgetExhausted: boolean;
  risk: ScopeRiskLevel;
  droppedConfirmedCount: number;
  amount: number;
  autoDraftLimit: number;
}

export interface ScopePolicyResult {
  decision: ScopePolicyDecision;
  rule: ScopePolicyRuleNumber;
  reason: string;
}

export const CONFIDENCE_UNCALIBRATED_NOTE = 'uncalibrated until WP-6 dual human labelling';

function assertFiniteNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite non-negative number`);
  }
}

function assertUnitInterval(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${name} must be a finite number between 0 and 1`);
  }
}

/**
 * F32: Pure deterministic policy decision table checked in exact priority order (rules 1 to 4).
 */
export function evaluateScopePolicy(input: ScopePolicyInput): ScopePolicyResult {
  const { toolRefused, budgetExhausted, risk, droppedConfirmedCount, amount, autoDraftLimit } =
    input;

  assertFiniteNonNegative(droppedConfirmedCount, 'droppedConfirmedCount');
  assertFiniteNonNegative(amount, 'amount');
  assertFiniteNonNegative(autoDraftLimit, 'autoDraftLimit');

  // Rule 1: tool refused or budget exhausted -> stop
  if (toolRefused || budgetExhausted) {
    const causes: string[] = [];
    if (toolRefused) {
      causes.push('tool call refused');
    }
    if (budgetExhausted) {
      causes.push('tool call budget exhausted');
    }
    return {
      decision: 'stop',
      rule: 1,
      reason: `Stopped by policy rule 1: ${causes.join(' and ')}.`,
    };
  }

  // Rule 2: risk high or any Confirmed claim dropped by verifier -> escalate_manager
  if (risk === 'high' || droppedConfirmedCount > 0) {
    const causes: string[] = [];
    if (risk === 'high') {
      causes.push('risk level is high');
    }
    if (droppedConfirmedCount > 0) {
      causes.push(`${String(droppedConfirmedCount)} Confirmed claim(s) dropped by verifier`);
    }
    return {
      decision: 'escalate_manager',
      rule: 2,
      reason: `Escalated to manager by policy rule 2: ${causes.join(' and ')}.`,
    };
  }

  // Rule 3: risk medium or amount > autoDraftLimit -> approval_queue
  if (risk === 'medium' || amount > autoDraftLimit) {
    const causes: string[] = [];
    if (risk === 'medium') {
      causes.push('risk level is medium');
    }
    if (amount > autoDraftLimit) {
      causes.push(`amount (${String(amount)}) exceeds autoDraftLimit (${String(autoDraftLimit)})`);
    }
    return {
      decision: 'approval_queue',
      rule: 3,
      reason: `Queued for approval by policy rule 3: ${causes.join(' and ')}.`,
    };
  }

  // Rule 4: risk low && droppedConfirmedCount === 0 && amount <= autoDraftLimit -> auto_draft
  return {
    decision: 'auto_draft',
    rule: 4,
    reason: `Eligible for auto-draft by policy rule 4: risk is low, 0 Confirmed claims dropped, and amount (${String(amount)}) is within autoDraftLimit (${String(autoDraftLimit)}).`,
  };
}

/**
 * Formats a confidence score alongside the active threshold and mandatory calibration note.
 */
export function formatConfidenceWithThreshold(score: number, threshold: number): string {
  assertUnitInterval(score, 'score');
  assertUnitInterval(threshold, 'threshold');

  return `Confidence ${score.toFixed(2)} (threshold ${threshold.toFixed(2)}) — ${CONFIDENCE_UNCALIBRATED_NOTE}`;
}
