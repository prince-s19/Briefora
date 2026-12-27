import { IDBKeyRange, indexedDB } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import {
  replayScopeRun,
  runScopeAgent,
  SCOPE_AGENT_MAX_TOOL_CALLS,
  SCOPE_AGENT_STEPS,
  STEP_TOOL_ALLOWLIST,
} from '@/core/scope-agent';
import {
  CONFIDENCE_UNCALIBRATED_NOTE,
  evaluateScopePolicy,
  formatConfidenceWithThreshold,
  type ScopePolicyDecision,
  type ScopePolicyInput,
  type ScopePolicyRuleNumber,
} from '@/core/scope-policy';
import type { VerifiedClaim } from '@/core/verify';
import { decryptJson } from '@/infra/crypto';
import {
  BrieforaScopeTracesDexieDB,
  createDexieEncryptedScopeTraceStore,
  createInMemoryEncryptedScopeTraceStore,
  deleteProjectTraces,
  evaluatePolicyDecision,
  executeAndStoreScopeAgentRun,
  formatConfidenceDisplay,
  loadAndReplayScopeAgentRun,
} from '@/services/scope-agent';
import policyCases from '../policy/cases.json';

interface PolicyCaseRow {
  id: string;
  description: string;
  input: ScopePolicyInput;
  expectedDecision: ScopePolicyDecision;
  expectedRule: ScopePolicyRuleNumber;
}

const SAMPLE_SNAPSHOT: readonly VerifiedClaim[] = [
  {
    point: 'Home page and contact form',
    label: 'Confirmed',
    quote: 'Build a home page and contact form',
    slot: 'pages',
    reason: 'Explicitly requested in initial brief',
    match_type: 'exact',
    span_start: 0,
    span_end: 35,
  },
];

const OUT_OF_SCOPE_MESSAGE = 'Can we also add a payment gateway and loyalty points dashboard?';
const IN_SCOPE_MESSAGE = 'Update the home page contact form wording.';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

describe('I-2: Scope agent, tool allowlist, budget, policy decision, and replay (F31, F32)', () => {
  it('B1: executes all 5 steps in exact order with 1 trace record per step including inputHash, output, status, toolCallsUsed, durationMs', () => {
    let clock = 10;
    const now = () => {
      const current = clock;
      clock += 2;
      return current;
    };

    const run = runScopeAgent(
      {
        runId: 'run-b1',
        message: IN_SCOPE_MESSAGE,
        snapshotClaims: SAMPLE_SNAPSHOT,
        language: 'en',
        hours: 4,
        hourlyRate: 1000,
        includeExtraRound: false,
        extraRoundFee: 500,
        autoDraftLimit: 5000,
        confidence: 0.72,
        confidenceThreshold: 0.5,
      },
      { now },
    );

    expect(run.stepsExecuted).toEqual([...SCOPE_AGENT_STEPS]);
    expect(run.trace).toHaveLength(5);
    expect(run.stopped).toBe(false);
    expect(run.stopReason).toBeNull();
    expect(run.toolCallsUsed).toBe(5);
    expect(run.amount).toBe(4000);
    expect(run.pricing?.totalAmount).toBe(4000);
    expect(run.confidenceDisplay).toBe(
      `Confidence 0.72 (threshold 0.50) — ${CONFIDENCE_UNCALIBRATED_NOTE}`,
    );

    run.trace.forEach((entry, index) => {
      expect(entry.step).toBe(SCOPE_AGENT_STEPS[index]);
      expect(STEP_TOOL_ALLOWLIST[entry.step]).toContain(entry.toolName);
      expect(entry.inputHash).toMatch(SHA256_HEX_RE);
      expect(entry.output).toBeDefined();
      expect(entry.status).toBe('ok');
      expect(entry.toolCallsUsed).toBe(index + 1);
      expect(typeof entry.durationMs).toBe('number');
      expect(entry.durationMs).toBeGreaterThanOrEqual(0);
    });
  });

  it('B1: supports injectable synchronous hash function for trace inputHash', () => {
    const run = runScopeAgent(
      {
        message: IN_SCOPE_MESSAGE,
        snapshotClaims: SAMPLE_SNAPSHOT,
        hours: 2,
        hourlyRate: 500,
        autoDraftLimit: 2000,
      },
      {
        hashInput: (serialized) => `sync:${String(serialized.length)}`,
      },
    );

    expect(run.trace).toHaveLength(5);
    for (const entry of run.trace) {
      expect(entry.inputHash).toMatch(/^sync:\d+$/);
    }
  });

  it('B2: refuses out-of-allowlist tool (including outbound client-send tools), logs status="refused", and stops immediately at that step', () => {
    // Confirm zero outbound/client-send tools exist in any allowlist
    const allAllowedTools = Object.values(STEP_TOOL_ALLOWLIST).flat();
    for (const tool of allAllowedTools) {
      expect(tool).not.toMatch(/send|email|whatsapp|slack|post|fetch|http|webhook/i);
    }

    const run = runScopeAgent(
      {
        runId: 'run-b2',
        message: OUT_OF_SCOPE_MESSAGE,
        snapshotClaims: SAMPLE_SNAPSHOT,
        hours: 5,
        hourlyRate: 1000,
        autoDraftLimit: 10_000,
      },
      {
        stepToolPlan: {
          extraction: ['send_client_email'],
        },
      },
    );

    expect(run.stepsExecuted).toEqual(['intake', 'extraction']);
    expect(run.trace).toHaveLength(2);
    expect(run.trace[0]?.status).toBe('ok');
    expect(run.trace[1]?.step).toBe('extraction');
    expect(run.trace[1]?.toolName).toBe('send_client_email');
    expect(run.trace[1]?.status).toBe('refused');
    expect(run.trace[1]?.toolCallsUsed).toBe(1);
    expect(run.stopped).toBe(true);
    expect(run.toolRefused).toBe(true);
    expect(run.budgetExhausted).toBe(false);
    expect(run.stopReason).toBe('tool_refused');
    expect(run.pricing).toBeNull();
    expect(run.amount).toBe(0);
    expect(run.policyDecision.decision).toBe('stop');
    expect(run.policyDecision.rule).toBe(1);
  });

  it('B2: refuses a real core tool invoked in the wrong step (per-step allowlist)', () => {
    const run = runScopeAgent(
      {
        message: IN_SCOPE_MESSAGE,
        snapshotClaims: SAMPLE_SNAPSHOT,
        hours: 2,
        hourlyRate: 500,
        autoDraftLimit: 5000,
      },
      {
        stepToolPlan: {
          intake: ['compute_change_order_amount'],
        },
      },
    );

    expect(run.stepsExecuted).toEqual(['intake']);
    expect(run.trace).toHaveLength(1);
    expect(run.trace[0]?.status).toBe('refused');
    expect(run.stopReason).toBe('tool_refused');
    expect(run.toolCallsUsed).toBe(0);
    expect(run.policyDecision).toMatchObject({ decision: 'stop', rule: 1 });
  });

  it('B3: enforces hard budget of 6 total tool calls; refuses 7th call with stopReason="budget_exhausted"', () => {
    expect(SCOPE_AGENT_MAX_TOOL_CALLS).toBe(6);

    const run = runScopeAgent(
      {
        runId: 'run-b3',
        message: IN_SCOPE_MESSAGE,
        snapshotClaims: SAMPLE_SNAPSHOT,
        hours: 3,
        hourlyRate: 1000,
        autoDraftLimit: 10_000,
      },
      {
        stepToolPlan: {
          intake: ['mask_pii', 'segment_text'], // calls 1, 2
          extraction: ['extract_points', 'label_points', 'check_scope_change'], // calls 3, 4, 5
          verifier: ['flag_vague_terms', 'verify_quotes'], // call 6 ok, call 7 REFUSED
        },
      },
    );

    expect(run.toolCallsUsed).toBe(6);
    expect(run.stepsExecuted).toEqual(['intake', 'extraction', 'verifier']);
    expect(run.trace).toHaveLength(7);
    expect(run.trace.slice(0, 6).every((t) => t.status === 'ok')).toBe(true);
    expect(run.trace[6]?.step).toBe('verifier');
    expect(run.trace[6]?.toolName).toBe('verify_quotes');
    expect(run.trace[6]?.status).toBe('refused');
    expect(run.trace[6]?.toolCallsUsed).toBe(6);
    expect(run.stopped).toBe(true);
    expect(run.budgetExhausted).toBe(true);
    expect(run.toolRefused).toBe(false);
    expect(run.stopReason).toBe('budget_exhausted');
    expect(run.pricing).toBeNull();
    expect(run.amount).toBe(0);
    expect(run.policyDecision.decision).toBe('stop');
    expect(run.policyDecision.rule).toBe(1);
  });

  it('B4: evaluates ALL 30 policy cases from tests/policy/cases.json accurately', () => {
    const cases = policyCases as PolicyCaseRow[];
    expect(cases).toHaveLength(30);

    for (const testCase of cases) {
      const actual = evaluateScopePolicy(testCase.input);
      expect(actual.decision, `${testCase.id}: ${testCase.description}`).toBe(
        testCase.expectedDecision,
      );
      expect(actual.rule, `${testCase.id}: ${testCase.description}`).toBe(testCase.expectedRule);
      expect(actual.reason.length).toBeGreaterThan(0);

      // Service wrapper matches core exactly
      expect(evaluatePolicyDecision(testCase.input)).toEqual(actual);
    }
  });

  it('B5: replayScopeRun matches verdict, amount, and policyDecision identically and flags tampering', () => {
    const run = runScopeAgent({
      runId: 'run-b5',
      message: OUT_OF_SCOPE_MESSAGE,
      snapshotClaims: SAMPLE_SNAPSHOT,
      hours: 6,
      hourlyRate: 1500,
      includeExtraRound: true,
      extraRoundFee: 1000,
      autoDraftLimit: 5000,
    });

    const expectedAmount = 6 * 1500 + 1000;
    expect(run.amount).toBe(expectedAmount);
    expect(run.verdict).toBe('out_of_scope');

    const replay = replayScopeRun(run);
    expect(replay.identical).toBe(true);
    expect(replay.verdict).toBe(run.verdict);
    expect(replay.amount).toBe(expectedAmount);
    expect(replay.policyDecision).toEqual(run.policyDecision);

    // Tampered stored amount must be detected by replay
    const tampered = { ...run, amount: expectedAmount + 1 };
    const tamperedReplay = replayScopeRun(tampered);
    expect(tamperedReplay.identical).toBe(false);
    expect(tamperedReplay.amount).toBe(expectedAmount);
  });

  it('B5: replayScopeRun accurately replays stopped runs (tool refusal and budget exhausted)', () => {
    const refusedRun = runScopeAgent(
      {
        message: IN_SCOPE_MESSAGE,
        snapshotClaims: SAMPLE_SNAPSHOT,
        hours: 2,
        hourlyRate: 500,
        autoDraftLimit: 5000,
      },
      { stepToolPlan: { risk: ['post_to_slack'] } },
    );
    expect(replayScopeRun(refusedRun)).toMatchObject({
      identical: true,
      amount: 0,
      policyDecision: { decision: 'stop', rule: 1 },
    });

    const budgetRun = runScopeAgent(
      {
        message: IN_SCOPE_MESSAGE,
        snapshotClaims: SAMPLE_SNAPSHOT,
        hours: 2,
        hourlyRate: 500,
        autoDraftLimit: 5000,
      },
      {
        stepToolPlan: {
          intake: ['mask_pii', 'segment_text'],
          extraction: ['extract_points', 'label_points', 'check_scope_change'],
          verifier: ['flag_vague_terms', 'verify_quotes'],
        },
      },
    );
    expect(replayScopeRun(budgetRun)).toMatchObject({
      identical: true,
      amount: 0,
      policyDecision: { decision: 'stop', rule: 1 },
    });
  });

  it('B6: makes zero outbound network requests during runScopeAgent, replayScopeRun, and evaluateScopePolicy', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('Unexpected outbound network request!');
    });

    try {
      const run = runScopeAgent({
        message: 'Also add WhatsApp notifications to my client at https://client.example.com',
        snapshotClaims: SAMPLE_SNAPSHOT,
        hours: 4,
        hourlyRate: 800,
        autoDraftLimit: 4000,
      });
      const replay = replayScopeRun(run);
      const policy = evaluateScopePolicy(run.policyInput);

      expect(replay.identical).toBe(true);
      expect(policy.decision).toBe(run.policyDecision.decision);
      expect(fetchSpy).toHaveBeenCalledTimes(0);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('escalates to manager (Rule 2) when verifier drops a Confirmed claim with a fabricated quote', () => {
    const run = runScopeAgent({
      runId: 'run-dropped',
      message: IN_SCOPE_MESSAGE,
      snapshotClaims: SAMPLE_SNAPSHOT,
      candidateClaims: [
        {
          point: 'Client approved rush fee',
          label: 'Confirmed',
          quote: 'I agree to pay double for overnight delivery',
          reason: 'Fabricated quote for test',
        },
      ],
      hours: 1,
      hourlyRate: 500,
      autoDraftLimit: 5000,
    });

    expect(run.droppedConfirmedCount).toBe(1);
    expect(run.risk).toBe('high');
    expect(run.policyDecision.decision).toBe('escalate_manager');
    expect(run.policyDecision.rule).toBe(2);
    expect(replayScopeRun(run).identical).toBe(true);
  });

  it('computes pricing strictly in code and ignores any untrusted amount field on input objects', () => {
    const forgedInput = {
      message: IN_SCOPE_MESSAGE,
      snapshotClaims: SAMPLE_SNAPSHOT,
      hours: 3,
      hourlyRate: 1200,
      includeExtraRound: true,
      extraRoundFee: 400,
      autoDraftLimit: 10_000,
      // Attempt to inject a bogus price via untrusted extra field
      amount: 1,
    };

    const run = runScopeAgent(forgedInput);
    expect(run.amount).toBe(3 * 1200 + 400);
    expect(run.pricing?.baseAmount).toBe(3600);
    expect(run.pricing?.extraRoundFee).toBe(400);
    expect(run.pricing?.totalAmount).toBe(4000);
  });

  it('formats confidence with active threshold and mandatory WP-6 note', () => {
    const expected =
      'Confidence 0.65 (threshold 0.50) — uncalibrated until WP-6 dual human labelling';
    expect(formatConfidenceWithThreshold(0.65, 0.5)).toBe(expected);
    expect(formatConfidenceDisplay(0.65, 0.5)).toBe(expected);
  });

  it('service wrapper persists encrypted trace rows (zero plain text) and replays identically', async () => {
    const port = createInMemoryEncryptedScopeTraceStore();
    const secretMarker = 'UNIQUE_CLIENT_SCOPE_SECRET_98421';

    const storedRun = await executeAndStoreScopeAgentRun(port, 'proj-enc-1', {
      runId: 'run-enc-1',
      message: `Can we also add ${secretMarker} to the dashboard?`,
      snapshotClaims: SAMPLE_SNAPSHOT,
      hours: 2,
      hourlyRate: 900,
      autoDraftLimit: 5000,
    });

    const rawRow = await port.getEncryptedTrace('proj-enc-1', 'run-enc-1');
    expect(rawRow).not.toBeNull();
    expect(JSON.stringify(rawRow)).not.toContain(secretMarker);

    const loaded = await loadAndReplayScopeAgentRun(port, 'proj-enc-1', 'run-enc-1');
    expect(loaded).not.toBeNull();
    expect(loaded?.run.runId).toBe(storedRun.runId);
    expect(loaded?.replay.identical).toBe(true);
    expect(loaded?.replay.amount).toBe(1800);
  });

  it('Dexie encrypted trace store persists across instances, stores zero plain text in raw fake-indexeddb, and crypto-shreds on delete', async () => {
    const dbName = `briefora-scope-traces-test-${String(Date.now())}-${String(Math.random())}`;
    const dexieOptions = { indexedDB, IDBKeyRange };
    const secretMarker = 'DEXIE_TRACE_PLAINTEXT_SECRET_44719';
    const projectId = 'proj-dexie-1';
    const otherProjectId = 'proj-dexie-2';

    const storeA = createDexieEncryptedScopeTraceStore(dbName, dexieOptions);
    let savedPayloadCiphertext = '';
    try {
      const savedRun = await executeAndStoreScopeAgentRun(storeA, projectId, {
        runId: 'run-dexie-1',
        message: `Also add ${secretMarker} to invoice exports.`,
        snapshotClaims: SAMPLE_SNAPSHOT,
        hours: 3,
        hourlyRate: 1100,
        autoDraftLimit: 5000,
      });

      // Keep another project isolated in the same DB
      await executeAndStoreScopeAgentRun(storeA, otherProjectId, {
        runId: 'run-dexie-1',
        message: 'Update the home page contact form wording.',
        snapshotClaims: SAMPLE_SNAPSHOT,
        hours: 1,
        hourlyRate: 500,
        autoDraftLimit: 5000,
      });

      expect(await storeA.hasProjectKey(projectId)).toBe(true);
      const savedRow = await storeA.getEncryptedTrace(projectId, 'run-dexie-1');
      expect(savedRow).not.toBeNull();
      savedPayloadCiphertext = savedRow?.payload.ciphertext ?? '';
      expect(savedPayloadCiphertext.length).toBeGreaterThan(0);

      // Verify raw IndexedDB dump contains ZERO plain-text message/trace content
      const rawDb = new BrieforaScopeTracesDexieDB(dbName, dexieOptions);
      try {
        const rawTraces = await rawDb.traces.toArray();
        const rawKeys = await rawDb.keyring.toArray();
        expect(rawTraces).toHaveLength(2);
        expect(rawKeys).toHaveLength(2);
        expect(JSON.stringify(rawTraces)).not.toContain(secretMarker);
        expect(JSON.stringify(rawTraces)).not.toContain('invoice exports');
        for (const keyRow of rawKeys) {
          expect(keyRow.key.extractable).toBe(false);
        }
        // Check 96-bit (12-byte) IVs
        for (const traceRow of rawTraces) {
          expect(Buffer.from(traceRow.payload.iv, 'base64').byteLength).toBe(12);
        }
      } finally {
        rawDb.close();
      }

      // Close instance A and reopen as instance B to verify persistence across reloads
      storeA.close();

      const storeB = createDexieEncryptedScopeTraceStore(dbName, dexieOptions);
      try {
        const reloaded = await loadAndReplayScopeAgentRun(storeB, projectId, 'run-dexie-1');
        expect(reloaded).not.toBeNull();
        expect(reloaded?.run.runId).toBe(savedRun.runId);
        expect(reloaded?.replay.identical).toBe(true);
        expect(reloaded?.replay.amount).toBe(3300);

        const isolatedOther = await loadAndReplayScopeAgentRun(
          storeB,
          otherProjectId,
          'run-dexie-1',
        );
        expect(isolatedOther?.replay.amount).toBe(500);
        const savedSnapshotPayload = await storeB.getEncryptedTrace(projectId, 'run-dexie-1');
        storeB.close();

        // Crypto-shred projectId via standalone helper (deletes key first, then rows)
        await deleteProjectTraces(projectId, { dbName, dexieOptions });

        const storeC = createDexieEncryptedScopeTraceStore(dbName, dexieOptions);
        try {
          expect(await storeC.hasProjectKey(projectId)).toBe(false);
          expect(await storeC.getEncryptedTrace(projectId, 'run-dexie-1')).toBeNull();
          expect(await storeC.listEncryptedTraces(projectId)).toHaveLength(0);

          // A fresh key generated for the same projectId must NOT decrypt the old ciphertext
          if (savedSnapshotPayload) {
            const replacementKey = await storeC.getProjectKey(projectId);
            await expect(
              decryptJson(replacementKey, savedSnapshotPayload.payload),
            ).rejects.toThrow();
          }

          // Other project remains intact and readable
          expect(await storeC.hasProjectKey(otherProjectId)).toBe(true);
          const stillThere = await loadAndReplayScopeAgentRun(
            storeC,
            otherProjectId,
            'run-dexie-1',
          );
          expect(stillThere?.replay.identical).toBe(true);
          expect(stillThere?.replay.amount).toBe(500);
        } finally {
          storeC.close();
        }
      } finally {
        storeB.close();
      }
    } finally {
      storeA.close();
      const cleanupDb = new BrieforaScopeTracesDexieDB(dbName, dexieOptions);
      await cleanupDb.delete();
    }
  });
});
