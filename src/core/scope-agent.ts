import type { ScopeVerdict, SupportedLanguage } from '@/shared/schemas';
import { extractPoints } from './extract';
import { flagVagueTerms, labelPoints, type CandidatePoint } from './label';
import { maskPersonalData } from './mask';
import { checkScopeChange, computeChangeOrderAmount } from './scope';
import {
  evaluateScopePolicy,
  formatConfidenceWithThreshold,
  type ScopePolicyInput,
  type ScopePolicyResult,
  type ScopeRiskLevel,
} from './scope-policy';
import { segment } from './segment';
import { verifyQuotes, type VerifiedClaim } from './verify';

/**
 * F31: runScopeAgent & replayScopeRun.
 * Governing spec: Round 3 Stage 2 (I-2), BP §13.1, Fig 5, Fig 10.
 *
 * Pure TypeScript core module: zero DOM, zero network, zero storage.
 * Steps execute strictly in order:
 *   "intake" -> "extraction" -> "verifier" -> "risk" -> "pricing"
 *
 * Enforces:
 * - Per-step explicit tool allowlist (zero outbound/client-send tools exist).
 * - Hard budget of 6 total tool calls; the 7th call is refused with stopReason="budget_exhausted".
 * - Pricing computed strictly in code (hours * hourlyRate + extraRoundFee).
 * - Deterministic SHA-256 hex trace input hashes (or injectable sync hash).
 * - Deterministic replayScopeRun(storedRun).
 */

export const SCOPE_AGENT_STEPS = ['intake', 'extraction', 'verifier', 'risk', 'pricing'] as const;
export type ScopeAgentStep = (typeof SCOPE_AGENT_STEPS)[number];

export const SCOPE_AGENT_MAX_TOOL_CALLS = 6;

/**
 * Explicit per-step tool allowlist.
 * ZERO outbound/client-send tools exist in any step.
 */
export const STEP_TOOL_ALLOWLIST: Readonly<Record<ScopeAgentStep, readonly string[]>> = {
  intake: ['mask_pii', 'segment_text'],
  extraction: ['extract_points', 'label_points', 'check_scope_change'],
  verifier: ['verify_quotes', 'flag_vague_terms'],
  risk: ['classify_risk', 'evaluate_policy'],
  pricing: ['compute_change_order_amount'],
};

export type ScopeTraceStatus = 'ok' | 'refused' | 'stopped';
export type ScopeStopReason = 'tool_refused' | 'budget_exhausted';

export interface ScopeTraceRecord {
  step: ScopeAgentStep;
  toolName: string;
  inputHash: string;
  output: unknown;
  status: ScopeTraceStatus;
  toolCallsUsed: number;
  durationMs: number;
}

export interface ScopePricingSummary {
  hours: number;
  hourlyRate: number;
  includeExtraRound: boolean;
  extraRoundFee: number;
  baseAmount: number;
  totalAmount: number;
  formula: string;
}

export interface ScopeAgentRun {
  runId: string;
  stepsExecuted: ScopeAgentStep[];
  trace: ScopeTraceRecord[];
  verdict: ScopeVerdict;
  risk: ScopeRiskLevel;
  droppedConfirmedCount: number;
  amount: number;
  pricing: ScopePricingSummary | null;
  policyInput: ScopePolicyInput;
  policyDecision: ScopePolicyResult;
  toolCallsUsed: number;
  toolRefused: boolean;
  budgetExhausted: boolean;
  stopped: boolean;
  stopReason: ScopeStopReason | null;
  confidence?: number;
  confidenceThreshold?: number;
  confidenceDisplay?: string;
}

export interface ScopeReplayResult {
  verdict: ScopeVerdict;
  amount: number;
  policyDecision: ScopePolicyResult;
  identical: boolean;
}

export interface ScopeAgentInput {
  runId?: string;
  message: string;
  snapshotClaims: readonly VerifiedClaim[];
  language?: SupportedLanguage;
  hours: number;
  hourlyRate: number;
  includeExtraRound?: boolean;
  extraRoundFee?: number;
  autoDraftLimit: number;
  candidateClaims?: readonly CandidatePoint[];
  confidence?: number;
  confidenceThreshold?: number;
}

export interface ScopeToolCallSpec {
  toolName: string;
  input?: unknown;
}

export interface ScopeAgentOptions {
  /**
   * Optional per-step sequence of tool calls overriding the default 1 call per step.
   * Used to verify allowlist enforcement (B2) and the hard 6-call budget (B3).
   */
  stepToolPlan?: Partial<Record<ScopeAgentStep, readonly (string | ScopeToolCallSpec)[]>>;
  /**
   * Optional synchronous hash function for trace inputHash.
   * Defaults to built-in pure TypeScript SHA-256 hex digest.
   */
  hashInput?: (serializedInput: string) => string;
  /**
   * Optional monotonic clock in milliseconds for trace durationMs.
   */
  now?: () => number;
}

const DEFAULT_STEP_TOOLS: Readonly<Record<ScopeAgentStep, readonly string[]>> = {
  intake: ['mask_pii'],
  extraction: ['check_scope_change'],
  verifier: ['verify_quotes'],
  risk: ['classify_risk'],
  pricing: ['compute_change_order_amount'],
};

// Pure TypeScript FIPS 180-4 SHA-256 (zero DOM, zero Node crypto, zero network)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8ToBytes(str: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        const cp = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        bytes.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f),
        );
        i += 1;
      } else {
        bytes.push(0xef, 0xbf, 0xbd);
      }
    } else if (code >= 0xd800 && code <= 0xdfff) {
      bytes.push(0xef, 0xbf, 0xbd);
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function sha256HexSync(input: string): string {
  const msg = utf8ToBytes(input);
  const bitLen = msg.length * 8;
  const padLen = (64 - ((msg.length + 9) % 64)) % 64;
  const padded = new Uint8Array(msg.length + 1 + padLen + 8);
  padded.set(msg);
  padded[msg.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(padded.length - 8, highBits, false);
  view.setUint32(padded.length - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const wi15 = w[i - 15] ?? 0;
      const wi2 = w[i - 2] ?? 0;
      const wi16 = w[i - 16] ?? 0;
      const wi7 = w[i - 7] ?? 0;
      const s0 = rotr(wi15, 7) ^ rotr(wi15, 18) ^ (wi15 >>> 3);
      const s1 = rotr(wi2, 17) ^ rotr(wi2, 19) ^ (wi2 >>> 10);
      w[i] = (wi16 + s0 + wi7 + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + (SHA256_K[i] ?? 0) + (w[i] ?? 0)) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, '0')).join('');
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

function isToolAllowedForStep(step: ScopeAgentStep, toolName: string): boolean {
  return STEP_TOOL_ALLOWLIST[step].includes(toolName);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isScopeVerdict(value: unknown): value is ScopeVerdict {
  return value === 'in_scope' || value === 'ambiguous' || value === 'out_of_scope';
}

function isScopeRiskLevel(value: unknown): value is ScopeRiskLevel {
  return value === 'low' || value === 'medium' || value === 'high';
}

function defaultNowMs(): number {
  if (
    typeof globalThis.performance !== 'undefined' &&
    typeof globalThis.performance.now === 'function'
  ) {
    return globalThis.performance.now();
  }
  return Date.now();
}

function normalizeCallSpec(spec: string | ScopeToolCallSpec): ScopeToolCallSpec {
  return typeof spec === 'string' ? { toolName: spec } : spec;
}

function classifyDeterministicRisk(params: {
  verdict: ScopeVerdict;
  droppedConfirmedCount: number;
  vagueTermCount: number;
}): ScopeRiskLevel {
  if (params.droppedConfirmedCount > 0) {
    return 'high';
  }
  if (
    params.verdict === 'out_of_scope' ||
    params.verdict === 'ambiguous' ||
    params.vagueTermCount > 0
  ) {
    return 'medium';
  }
  return 'low';
}

/**
 * F31: Executes the deterministic 5-step scope agent pipeline:
 *   intake -> extraction -> verifier -> risk -> pricing
 * with explicit per-step tool allowlist, hard 6-call budget, SHA-256 trace records,
 * strictly code-computed pricing, and F32 policy evaluation.
 */
export function runScopeAgent(
  input: ScopeAgentInput,
  options: ScopeAgentOptions = {},
): ScopeAgentRun {
  const language: SupportedLanguage = input.language ?? 'en';
  const hashFn = options.hashInput ?? sha256HexSync;
  const nowFn = options.now ?? defaultNowMs;
  const includeExtraRound = input.includeExtraRound ?? false;
  const extraRoundFee = input.extraRoundFee ?? 0;
  const runId =
    input.runId ??
    `run_${sha256HexSync(canonicalJson({ message: input.message, hours: input.hours, hourlyRate: input.hourlyRate })).slice(0, 12)}`;

  const trace: ScopeTraceRecord[] = [];
  const stepsExecuted: ScopeAgentStep[] = [];

  let toolCallsUsed = 0;
  let toolRefused = false;
  let budgetExhausted = false;
  let stopReason: ScopeStopReason | null = null;

  // Working state carried deterministically between steps
  let maskedText = '';
  let segments = segment(input.message, language);
  let extractedCandidates: CandidatePoint[] = [];
  let verdict: ScopeVerdict = 'ambiguous';
  let scopeQuote = '';
  let scopeReason = 'Extraction step did not complete.';
  let droppedConfirmedCount = 0;
  let downgradedConfirmedCount = 0;
  let vagueTermCount = 0;
  let risk: ScopeRiskLevel = 'low';
  let pricing: ScopePricingSummary | null = null;
  let amount = 0;

  const executeSingleTool = (
    step: ScopeAgentStep,
    toolName: string,
    toolInput: unknown,
    computeOutput: () => unknown,
  ): boolean => {
    const startMs = nowFn();
    const inputHash = hashFn(canonicalJson({ step, toolName, input: toolInput }));

    // 1. Check explicit per-step allowlist first (never permit unknown/outbound tools).
    if (!isToolAllowedForStep(step, toolName)) {
      toolRefused = true;
      stopReason = 'tool_refused';
      trace.push({
        step,
        toolName,
        inputHash,
        output: {
          refused: true,
          reason: `Tool "${toolName}" is not permitted in step "${step}".`,
          stopReason: 'tool_refused',
        },
        status: 'refused',
        toolCallsUsed,
        durationMs: Math.max(0, nowFn() - startMs),
      });
      return false;
    }

    // 2. Enforce hard budget of 6 total tool calls; 7th call is refused.
    if (toolCallsUsed >= SCOPE_AGENT_MAX_TOOL_CALLS) {
      budgetExhausted = true;
      stopReason = 'budget_exhausted';
      trace.push({
        step,
        toolName,
        inputHash,
        output: {
          refused: true,
          reason: `Tool call budget exhausted (limit ${String(SCOPE_AGENT_MAX_TOOL_CALLS)}).`,
          stopReason: 'budget_exhausted',
        },
        status: 'refused',
        toolCallsUsed,
        durationMs: Math.max(0, nowFn() - startMs),
      });
      return false;
    }

    toolCallsUsed += 1;
    const output = computeOutput();
    trace.push({
      step,
      toolName,
      inputHash,
      output,
      status: 'ok',
      toolCallsUsed,
      durationMs: Math.max(0, nowFn() - startMs),
    });
    return true;
  };

  const runToolForStep = (step: ScopeAgentStep, spec: ScopeToolCallSpec): boolean => {
    const { toolName } = spec;

    if (step === 'intake') {
      const payload = spec.input ?? { message: input.message, language };
      return executeSingleTool(step, toolName, payload, () => {
        if (toolName === 'mask_pii') {
          const masked = maskPersonalData(input.message);
          maskedText = masked.maskedText;
          return { maskedText: masked.maskedText, replacementCount: masked.entries.length };
        }
        // segment_text
        segments = segment(input.message, language);
        return { segmentCount: segments.length, language };
      });
    }

    if (step === 'extraction') {
      const payload = spec.input ?? {
        maskedText: maskedText || input.message,
        snapshotCount: input.snapshotClaims.length,
        language,
      };
      return executeSingleTool(step, toolName, payload, () => {
        if (toolName === 'extract_points') {
          extractedCandidates = extractPoints(segments, language);
          return { pointCount: extractedCandidates.length, points: extractedCandidates };
        }
        if (toolName === 'label_points') {
          const basePoints =
            extractedCandidates.length > 0
              ? extractedCandidates
              : extractPoints(segments, language);
          const labeled = labelPoints(basePoints, input.message, {
            language,
            includeMissingSlots: false,
          });
          extractedCandidates = labeled;
          return { labeledCount: labeled.length, points: labeled };
        }
        // check_scope_change
        const res = checkScopeChange(input.message, input.snapshotClaims, language);
        verdict = res.verdict;
        scopeQuote = res.quote;
        scopeReason = res.reason;
        return { verdict: res.verdict, quote: res.quote, reason: res.reason };
      });
    }

    if (step === 'verifier') {
      const claimsToVerify: readonly CandidatePoint[] =
        input.candidateClaims ??
        (extractedCandidates.length > 0 ? extractedCandidates : extractPoints(segments, language));
      const payload = spec.input ?? { claimCount: claimsToVerify.length, language };
      return executeSingleTool(step, toolName, payload, () => {
        if (toolName === 'flag_vague_terms') {
          const flags = flagVagueTerms(input.message, language);
          vagueTermCount = flags.length;
          return { vagueTermCount: flags.length, flags };
        }
        // verify_quotes
        const verified = verifyQuotes(claimsToVerify, input.message, { language });
        droppedConfirmedCount = verified.log.filter(
          (entry) => entry.originalLabel === 'Confirmed' && entry.action === 'dropped',
        ).length;
        downgradedConfirmedCount = verified.log.filter(
          (entry) => entry.originalLabel === 'Confirmed' && entry.action === 'downgraded',
        ).length;
        const flags = flagVagueTerms(input.message, language);
        vagueTermCount = flags.length;
        return {
          verifiedCount: verified.claims.length,
          droppedConfirmedCount,
          downgradedConfirmedCount,
          vagueTermCount,
          log: verified.log,
        };
      });
    }

    if (step === 'risk') {
      const payload = spec.input ?? {
        verdict,
        droppedConfirmedCount,
        downgradedConfirmedCount,
        vagueTermCount,
      };
      return executeSingleTool(step, toolName, payload, () => {
        if (toolName === 'evaluate_policy') {
          const preview = evaluateScopePolicy({
            toolRefused,
            budgetExhausted,
            risk,
            droppedConfirmedCount,
            amount,
            autoDraftLimit: input.autoDraftLimit,
          });
          return { risk, previewDecision: preview };
        }
        // classify_risk
        risk = classifyDeterministicRisk({
          verdict,
          droppedConfirmedCount,
          vagueTermCount,
        });
        return {
          risk,
          verdict,
          droppedConfirmedCount,
          downgradedConfirmedCount,
          vagueTermCount,
          scopeQuote,
          scopeReason,
        };
      });
    }

    // pricing step: strictly deterministic code formula; model never sets any amount.
    const payload = spec.input ?? {
      hours: input.hours,
      hourlyRate: input.hourlyRate,
      includeExtraRound,
      extraRoundFee,
    };
    return executeSingleTool(step, toolName, payload, () => {
      const computed = computeChangeOrderAmount({
        hours: input.hours,
        hourlyRate: input.hourlyRate,
        includeExtraRound,
        extraRoundFee,
      });
      pricing = {
        hours: computed.hours,
        hourlyRate: computed.hourlyRate,
        includeExtraRound,
        extraRoundFee: computed.extraRoundFee,
        baseAmount: computed.baseAmount,
        totalAmount: computed.totalAmount,
        formula: computed.formula,
      };
      amount = computed.totalAmount;
      return pricing;
    });
  };

  for (const step of SCOPE_AGENT_STEPS) {
    stepsExecuted.push(step);
    const plannedSpecs = (options.stepToolPlan?.[step] ?? DEFAULT_STEP_TOOLS[step]).map(
      normalizeCallSpec,
    );

    let stepFailed = false;
    for (const spec of plannedSpecs) {
      const ok = runToolForStep(step, spec);
      if (!ok) {
        stepFailed = true;
        break;
      }
    }

    if (stepFailed) {
      break;
    }
  }

  const stopped = trace.some((entry) => entry.status === 'refused');

  const policyInput: ScopePolicyInput = {
    toolRefused,
    budgetExhausted,
    risk,
    droppedConfirmedCount,
    amount,
    autoDraftLimit: input.autoDraftLimit,
  };
  const policyDecision = evaluateScopePolicy(policyInput);

  const hasConfidence = input.confidence !== undefined && input.confidenceThreshold !== undefined;

  return {
    runId,
    stepsExecuted,
    trace,
    verdict,
    risk,
    droppedConfirmedCount,
    amount,
    pricing,
    policyInput,
    policyDecision,
    toolCallsUsed,
    toolRefused,
    budgetExhausted,
    stopped,
    stopReason,
    ...(hasConfidence
      ? {
          confidence: input.confidence,
          confidenceThreshold: input.confidenceThreshold,
          confidenceDisplay: formatConfidenceWithThreshold(
            input.confidence as number,
            input.confidenceThreshold as number,
          ),
        }
      : {}),
  };
}

/**
 * F31: Deterministically replays a stored ScopeAgentRun from its recorded trace outputs only
 * (zero network, zero model calls, zero clocks) and checks exact match against the stored run.
 */
export function replayScopeRun(storedRun: ScopeAgentRun): ScopeReplayResult {
  let verdict: ScopeVerdict = 'ambiguous';
  let droppedConfirmedCount = 0;
  let risk: ScopeRiskLevel = 'low';
  let amount = 0;
  let toolRefused = false;
  let budgetExhausted = false;

  for (const record of storedRun.trace) {
    if (record.status === 'refused') {
      const reason =
        isRecord(record.output) && typeof record.output.stopReason === 'string'
          ? record.output.stopReason
          : 'tool_refused';
      if (reason === 'budget_exhausted') {
        budgetExhausted = true;
      } else {
        toolRefused = true;
      }
      continue;
    }

    if (record.status !== 'ok') {
      continue;
    }

    if (
      record.step === 'extraction' &&
      isRecord(record.output) &&
      isScopeVerdict(record.output.verdict)
    ) {
      verdict = record.output.verdict;
    }

    if (
      record.step === 'verifier' &&
      isRecord(record.output) &&
      typeof record.output.droppedConfirmedCount === 'number'
    ) {
      droppedConfirmedCount = record.output.droppedConfirmedCount;
    }

    if (record.step === 'risk' && isRecord(record.output) && isScopeRiskLevel(record.output.risk)) {
      risk = record.output.risk;
    }

    if (record.step === 'pricing' && isRecord(record.output)) {
      const hours = record.output.hours;
      const hourlyRate = record.output.hourlyRate;
      const includeExtraRound =
        typeof record.output.includeExtraRound === 'boolean'
          ? record.output.includeExtraRound
          : false;
      const extraRoundFee =
        typeof record.output.extraRoundFee === 'number' ? record.output.extraRoundFee : 0;
      if (typeof hours === 'number' && typeof hourlyRate === 'number') {
        amount = computeChangeOrderAmount({
          hours,
          hourlyRate,
          includeExtraRound,
          extraRoundFee,
        }).totalAmount;
      }
    }
  }

  const policyDecision = evaluateScopePolicy({
    toolRefused,
    budgetExhausted,
    risk,
    droppedConfirmedCount,
    amount,
    autoDraftLimit: storedRun.policyInput.autoDraftLimit,
  });

  const identical =
    verdict === storedRun.verdict &&
    amount === storedRun.amount &&
    policyDecision.decision === storedRun.policyDecision.decision &&
    policyDecision.rule === storedRun.policyDecision.rule &&
    policyDecision.reason === storedRun.policyDecision.reason;

  return {
    verdict,
    amount,
    policyDecision,
    identical,
  };
}
