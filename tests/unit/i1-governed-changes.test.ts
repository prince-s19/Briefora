import { indexedDB as fakeIndexedDB, IDBKeyRange as fakeIDBKeyRange } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appendNextAuditEntry,
  canonicalizeJson,
  exportAuditChainBundle,
  GENESIS_HASH,
  hashTextSha256,
  verifyApprovedTextHash,
  verifyAuditChain,
  verifyExportedAuditChainOffline,
  type AuditChainEntry,
} from '@/core/audit-chain';
import {
  checkApprovedChangeOrderIntegrity,
  computeGovernedChangeAmount,
  createDraftChangeOrder,
  isTransitionAllowed,
  SINGLE_DEVICE_LIMITATION_NOTE,
  transitionChangeOrder,
  type ChangeOrderState,
} from '@/core/change-order-fsm';
import {
  createDexieGovernedRepository,
  createGovernedChangesService,
  createInMemoryGovernedRepository,
  GovernedProjectKeyMissingError,
  type GovernedChangeRepository,
} from '@/services/governed-changes';

function makeDexieRepo() {
  const dbName = `briefora-i1-test-${String(Date.now())}-${Math.random().toString(36).slice(2)}`;
  return createDexieGovernedRepository({
    dbName,
    dexieOptions: {
      indexedDB: fakeIndexedDB,
      IDBKeyRange: fakeIDBKeyRange,
    },
  });
}

describe('I-1 Governed change orders & tamper-evident audit chain (F28–F30)', () => {
  const openRepos: GovernedChangeRepository[] = [];

  afterEach(() => {
    vi.restoreAllMocks();
    while (openRepos.length > 0) {
      openRepos.pop()?.close();
    }
  });

  it('exposes the required single-device limitation note and computes amounts strictly in code', () => {
    expect(SINGLE_DEVICE_LIMITATION_NOTE).toBe(
      'Single-device approvers are named locally and are not identity-verified.',
    );
    expect(computeGovernedChangeAmount(10, 1500)).toBe(15000);
    expect(computeGovernedChangeAmount(10, 1500, 2500)).toBe(17500);
    expect(() => computeGovernedChangeAmount(-1, 100)).toThrow();
    expect(() => computeGovernedChangeAmount(1, Number.NaN)).toThrow();
  });

  it('canonicalizes JSON deterministically regardless of key order', () => {
    const a = canonicalizeJson({ z: 1, a: { d: 4, c: [3, 2, 1] }, omitted: undefined });
    const b = canonicalizeJson({ a: { c: [3, 2, 1], d: 4 }, z: 1 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":{"c":[3,2,1],"d":4},"z":1}');
  });

  it('enforces the exact allowed FSM transition matrix', () => {
    const states: ChangeOrderState[] = [
      'draft',
      'pending_approval',
      'approved',
      'sent_to_client',
      'accepted',
      'rejected',
      'withdrawn',
    ];
    const allowedPairs = new Set([
      'draft->pending_approval',
      'draft->withdrawn',
      'pending_approval->approved',
      'pending_approval->draft',
      'approved->sent_to_client',
      'sent_to_client->accepted',
      'sent_to_client->rejected',
    ]);
    for (const from of states) {
      for (const to of states) {
        expect(isTransitionAllowed(from, to)).toBe(allowedPairs.has(`${from}->${to}`));
      }
    }
  });

  it('A1: refuses draft -> approved, leaves state unchanged, and logs refusal to the audit chain', async () => {
    const repo = makeDexieRepo();
    openRepos.push(repo);
    const service = createGovernedChangesService(repo);

    const { changeOrder: draft } = await service.createDraft({
      id: 'co-a1',
      projectId: 'proj-a1',
      text: 'Add multilingual checkout screen for Rs 20,000.',
      hours: 10,
      hourlyRate: 2000,
      approvalLimit: 10000,
      currency: 'INR',
      createdAt: '2026-12-25T10:00:00.000Z',
      actor: 'Priya',
      eventId: 'evt-1',
    });

    expect(draft.state).toBe('draft');
    expect(draft.limitationNote).toBe(SINGLE_DEVICE_LIMITATION_NOTE);

    const { result, auditEntry } = await service.transition('proj-a1', 'co-a1', {
      type: 'approve',
      eventId: 'evt-2',
      actor: 'Karthik',
      approvers: [
        { name: 'Karthik', role: 'Lead', approvedAt: '2026-12-25T10:05:00.000Z' },
        { name: 'Meera', role: 'Ops', approvedAt: '2026-12-25T10:05:00.000Z' },
      ],
      timestamp: '2026-12-25T10:05:00.000Z',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe('illegal_transition');
      expect(result.changeOrder.state).toBe('draft');
      expect(result.refusalRecord.fromState).toBe('draft');
      expect(result.refusalRecord.attemptedTargetState).toBe('approved');
    }

    const stored = await service.getChangeOrder('proj-a1', 'co-a1');
    expect(stored?.state).toBe('draft');
    expect(stored?.approvedTextHash).toBeUndefined();

    expect(auditEntry.eventType).toBe('change_order_transition_refused');
    expect(auditEntry.sequence).toBe(2);

    const chainCheck = await service.verifyAuditChain('proj-a1');
    expect(chainCheck).toEqual({
      ok: true,
      length: 2,
      headHash: auditEntry.entryHash,
    });
  });

  it('A2: prevents self-approval and single-approver sign-off when amount > approvalLimit', async () => {
    const draft = createDraftChangeOrder({
      id: 'co-a2',
      projectId: 'proj-a2',
      text: 'Build custom inventory sync module.',
      hours: 20,
      hourlyRate: 1500,
      extraRoundFee: 500,
      approvalLimit: 25000,
      currency: 'INR',
      createdAt: '2026-12-25T10:00:00.000Z',
    });
    expect(draft.amount).toBe(30500);

    const submitted = await transitionChangeOrder(draft, {
      type: 'submit',
      eventId: 'evt-sub',
      actor: 'Ananya',
      timestamp: '2026-12-25T10:01:00.000Z',
    });
    expect(submitted.ok).toBe(true);
    if (!submitted.ok) {
      return;
    }
    const pending = submitted.changeOrder;

    // Case 1: Submitter attempts to approve directly (even with another approver named)
    const selfActor = await transitionChangeOrder(pending, {
      type: 'approve',
      eventId: 'evt-self-1',
      actor: 'ananya ',
      approvers: [
        { name: 'Vikram', approvedAt: '2026-12-25T10:02:00.000Z' },
        { name: 'Sonia', approvedAt: '2026-12-25T10:02:00.000Z' },
      ],
      timestamp: '2026-12-25T10:02:00.000Z',
    });
    expect(selfActor.ok).toBe(false);
    if (!selfActor.ok) {
      expect(selfActor.code).toBe('self_approval_forbidden');
      expect(selfActor.changeOrder.state).toBe('pending_approval');
    }

    // Case 2: Submitter listed inside approvers array
    const selfInList = await transitionChangeOrder(pending, {
      type: 'approve',
      eventId: 'evt-self-2',
      actor: 'Vikram',
      approvers: [
        { name: 'Vikram', approvedAt: '2026-12-25T10:02:00.000Z' },
        { name: 'Ananya', approvedAt: '2026-12-25T10:02:00.000Z' },
      ],
      timestamp: '2026-12-25T10:02:00.000Z',
    });
    expect(selfInList.ok).toBe(false);
    if (!selfInList.ok) {
      expect(selfInList.code).toBe('self_approval_forbidden');
    }

    // Case 3: Only 1 approver when amount > approvalLimit
    const oneApprover = await transitionChangeOrder(pending, {
      type: 'approve',
      eventId: 'evt-one',
      actor: 'Vikram',
      approvers: [{ name: 'Vikram', approvedAt: '2026-12-25T10:03:00.000Z' }],
      timestamp: '2026-12-25T10:03:00.000Z',
    });
    expect(oneApprover.ok).toBe(false);
    if (!oneApprover.ok) {
      expect(oneApprover.code).toBe('insufficient_approvers');
    }

    // Case 4: Duplicate approver names differing only by case/whitespace count as 1
    const duplicateApprover = await transitionChangeOrder(pending, {
      type: 'approve',
      eventId: 'evt-dup',
      actor: 'Vikram',
      approvers: [
        { name: 'Vikram', approvedAt: '2026-12-25T10:03:00.000Z' },
        { name: ' vikram ', approvedAt: '2026-12-25T10:03:00.000Z' },
      ],
      timestamp: '2026-12-25T10:03:00.000Z',
    });
    expect(duplicateApprover.ok).toBe(false);
    if (!duplicateApprover.ok) {
      expect(duplicateApprover.code).toBe('insufficient_approvers');
    }

    // Case 5: 2 distinct named approvers different from submitter succeeds and freezes text hash
    const approved = await transitionChangeOrder(pending, {
      type: 'approve',
      eventId: 'evt-ok',
      actor: 'Vikram',
      approvers: [
        { name: 'Vikram', role: 'Engineering', approvedAt: '2026-12-25T10:04:00.000Z' },
        { name: 'Sonia', role: 'Finance', approvedAt: '2026-12-25T10:04:00.000Z' },
      ],
      timestamp: '2026-12-25T10:04:00.000Z',
    });
    expect(approved.ok).toBe(true);
    if (approved.ok) {
      expect(approved.changeOrder.state).toBe('approved');
      expect(approved.changeOrder.approvers).toHaveLength(2);
      expect(approved.changeOrder.approvedTextHash).toBe(await hashTextSha256(draft.text));
    }

    // Below or equal to limit still forbids self-approval, and allows 1 distinct non-submitter approver
    const withinLimitDraft = createDraftChangeOrder({
      id: 'co-a2-small',
      projectId: 'proj-a2',
      text: 'Minor footer link update.',
      hours: 2,
      hourlyRate: 1000,
      approvalLimit: 2000,
      currency: 'INR',
      createdAt: '2026-12-25T11:00:00.000Z',
    });
    const smallPending = await transitionChangeOrder(withinLimitDraft, {
      type: 'submit',
      eventId: 'evt-s1',
      actor: 'Ananya',
      timestamp: '2026-12-25T11:01:00.000Z',
    });
    expect(smallPending.ok).toBe(true);
    if (smallPending.ok) {
      const smallSelf = await transitionChangeOrder(smallPending.changeOrder, {
        type: 'approve',
        eventId: 'evt-s2',
        actor: 'Ananya',
        approvers: [{ name: 'Ananya', approvedAt: '2026-12-25T11:02:00.000Z' }],
        timestamp: '2026-12-25T11:02:00.000Z',
      });
      expect(smallSelf.ok).toBe(false);
      if (!smallSelf.ok) {
        expect(smallSelf.code).toBe('self_approval_forbidden');
      }

      const smallOk = await transitionChangeOrder(smallPending.changeOrder, {
        type: 'approve',
        eventId: 'evt-s3',
        actor: 'Vikram',
        approvers: [{ name: 'Vikram', approvedAt: '2026-12-25T11:03:00.000Z' }],
        timestamp: '2026-12-25T11:03:00.000Z',
      });
      expect(smallOk.ok).toBe(true);
    }
  });

  it('supports full governed lifecycle (return with note, mark_sent without auto-send, accept/reject with client evidence, withdraw)', async () => {
    const repo = createInMemoryGovernedRepository();
    openRepos.push(repo);
    const service = createGovernedChangesService(repo);

    await service.createDraft({
      id: 'co-life',
      projectId: 'proj-life',
      text: 'Add Razorpay subscription webhook.',
      hours: 4,
      hourlyRate: 2000,
      approvalLimit: 10000,
      currency: 'INR',
      createdAt: '2026-12-25T09:00:00.000Z',
      actor: 'Dev',
      eventId: 'e-1',
    });

    // Submit -> return without note refused -> return with note allowed
    const sub1 = await service.transition('proj-life', 'co-life', {
      type: 'submit',
      eventId: 'e-2',
      actor: 'Dev',
      timestamp: '2026-12-25T09:01:00.000Z',
    });
    expect(sub1.result.ok).toBe(true);

    const badReturn = await service.transition('proj-life', 'co-life', {
      type: 'return',
      eventId: 'e-3',
      actor: 'Lead',
      note: '   ',
      timestamp: '2026-12-25T09:02:00.000Z',
    });
    expect(badReturn.result.ok).toBe(false);
    if (!badReturn.result.ok) {
      expect(badReturn.result.code).toBe('missing_return_note');
    }

    const goodReturn = await service.transition('proj-life', 'co-life', {
      type: 'return',
      eventId: 'e-4',
      actor: 'Lead',
      note: 'Clarify webhook retry window.',
      timestamp: '2026-12-25T09:03:00.000Z',
    });
    expect(goodReturn.result.ok).toBe(true);
    expect((await service.getChangeOrder('proj-life', 'co-life'))?.state).toBe('draft');

    // Re-submit -> approve -> mark_sent -> accept requires client reply evidence
    await service.transition('proj-life', 'co-life', {
      type: 'submit',
      eventId: 'e-5',
      actor: 'Dev',
      timestamp: '2026-12-25T09:04:00.000Z',
    });
    await service.transition('proj-life', 'co-life', {
      type: 'approve',
      eventId: 'e-6',
      actor: 'Lead',
      approvers: [{ name: 'Lead', approvedAt: '2026-12-25T09:05:00.000Z' }],
      timestamp: '2026-12-25T09:05:00.000Z',
    });
    const sent = await service.transition('proj-life', 'co-life', {
      type: 'mark_sent',
      eventId: 'e-7',
      actor: 'Dev',
      channelNote: 'Sent manually via WhatsApp',
      timestamp: '2026-12-25T09:06:00.000Z',
    });
    expect(sent.result.ok).toBe(true);
    expect(sent.auditEntry.payload.autoSentByApp).toBe(false);

    const badAccept = await service.transition('proj-life', 'co-life', {
      type: 'accept',
      eventId: 'e-8',
      actor: 'Dev',
      clientReplyEvidence: '',
      timestamp: '2026-12-25T09:07:00.000Z',
    });
    expect(badAccept.result.ok).toBe(false);
    if (!badAccept.result.ok) {
      expect(badAccept.result.code).toBe('missing_client_reply_evidence');
    }

    const goodAccept = await service.transition('proj-life', 'co-life', {
      type: 'accept',
      eventId: 'e-9',
      actor: 'Dev',
      clientReplyEvidence: 'WhatsApp msg #42: "Approved, please proceed."',
      timestamp: '2026-12-25T09:08:00.000Z',
    });
    expect(goodAccept.result.ok).toBe(true);
    expect((await service.getChangeOrder('proj-life', 'co-life'))?.state).toBe('accepted');

    // Draft -> withdrawn
    await service.createDraft({
      id: 'co-withdraw',
      projectId: 'proj-life',
      text: 'Optional dark mode pack.',
      hours: 3,
      hourlyRate: 2000,
      approvalLimit: 10000,
      currency: 'INR',
      createdAt: '2026-12-25T09:10:00.000Z',
      actor: 'Dev',
      eventId: 'e-10',
    });
    const withdrawn = await service.transition('proj-life', 'co-withdraw', {
      type: 'withdraw',
      eventId: 'e-11',
      actor: 'Dev',
      reason: 'Client deferred feature.',
      timestamp: '2026-12-25T09:11:00.000Z',
    });
    expect(withdrawn.result.ok).toBe(true);
    expect((await service.getChangeOrder('proj-life', 'co-withdraw'))?.state).toBe('withdrawn');

    // Withdrawn is terminal
    const afterWithdraw = await service.transition('proj-life', 'co-withdraw', {
      type: 'submit',
      eventId: 'e-12',
      actor: 'Dev',
      timestamp: '2026-12-25T09:12:00.000Z',
    });
    expect(afterWithdraw.result.ok).toBe(false);
    expect((await service.verifyAuditChain('proj-life')).ok).toBe(true);
  });

  it('A3: verifies 1,000 chained entries intact and reports brokenSequence 500 when 1 byte is flipped in entry 500', async () => {
    const chain: AuditChainEntry[] = [];
    let prev: AuditChainEntry | null = null;
    for (let i = 1; i <= 1000; i += 1) {
      const entry = await appendNextAuditEntry(prev, {
        id: `evt-${String(i)}`,
        projectId: 'proj-1000',
        changeOrderId: 'co-bulk',
        eventType: 'audit_checkpoint',
        actor: 'system',
        timestamp: `2026-12-25T12:${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`,
        payload: { index: i, note: `entry-payload-${String(i).padStart(4, '0')}` },
      });
      chain.push(entry);
      prev = entry;
    }

    expect(chain).toHaveLength(1000);
    expect(chain[0]?.prevHash).toBe(GENESIS_HASH);

    const intact = await verifyAuditChain(chain);
    expect(intact).toEqual({
      ok: true,
      length: 1000,
      headHash: chain[999]?.entryHash,
    });

    // Flip 1 character (1 byte in UTF-8) in entry 500 payload (index 499)
    const tamperedPayloadChain = chain.map((entry, idx) =>
      idx === 499 ? { ...entry, payload: { ...entry.payload, note: 'entry-payload-050X' } } : entry,
    );
    const tamperedPayloadResult = await verifyAuditChain(tamperedPayloadChain);
    expect(tamperedPayloadResult.ok).toBe(false);
    if (!tamperedPayloadResult.ok) {
      expect(tamperedPayloadResult.brokenSequence).toBe(500);
    }

    // Flip 1 hex nibble in entry 500's stored entryHash (index 499)
    const entry500 = chain[499];
    if (!entry500) {
      throw new Error('Expected entry 500 to exist');
    }
    const flippedChar = entry500.entryHash[0] === '0' ? '1' : '0';
    const tamperedHashChain = chain.map((entry, idx) =>
      idx === 499 ? { ...entry, entryHash: `${flippedChar}${entry.entryHash.slice(1)}` } : entry,
    );
    const tamperedHashResult = await verifyAuditChain(tamperedHashChain);
    expect(tamperedHashResult.ok).toBe(false);
    if (!tamperedHashResult.ok) {
      expect(tamperedHashResult.brokenSequence).toBe(500);
    }
  }, 15_000);

  it('A4: detects any edit to approved change-order text via frozen SHA-256 hash', async () => {
    const originalText = 'Deliver booking calendar with GST invoice export for Rs 12,000.';
    const draft = createDraftChangeOrder({
      id: 'co-a4',
      projectId: 'proj-a4',
      text: originalText,
      hours: 6,
      hourlyRate: 2000,
      approvalLimit: 15000,
      currency: 'INR',
      createdAt: '2026-12-25T10:00:00.000Z',
    });

    const submitted = await transitionChangeOrder(draft, {
      type: 'submit',
      eventId: 'e-sub',
      actor: 'Neha',
      timestamp: '2026-12-25T10:01:00.000Z',
    });
    expect(submitted.ok).toBe(true);
    if (!submitted.ok) {
      return;
    }

    const approved = await transitionChangeOrder(submitted.changeOrder, {
      type: 'approve',
      eventId: 'e-app',
      actor: 'Rohan',
      approvers: [{ name: 'Rohan', approvedAt: '2026-12-25T10:02:00.000Z' }],
      timestamp: '2026-12-25T10:02:00.000Z',
    });
    expect(approved.ok).toBe(true);
    if (!approved.ok) {
      return;
    }

    const intactCheck = await checkApprovedChangeOrderIntegrity(approved.changeOrder);
    expect(intactCheck.ok).toBe(true);

    // Tamper 1 digit in approved text
    const editedOrder = {
      ...approved.changeOrder,
      text: 'Deliver booking calendar with GST invoice export for Rs 12,500.',
    };
    const editedCheck = await checkApprovedChangeOrderIntegrity(editedOrder);
    expect(editedCheck.ok).toBe(false);
    if (!editedCheck.ok) {
      expect(editedCheck.reason).toMatch(/mismatch/i);
    }

    // Even trailing whitespace must trigger mismatch
    const whitespaceCheck = await verifyApprovedTextHash(
      `${originalText} `,
      approved.changeOrder.approvedTextHash ?? '',
    );
    expect(whitespaceCheck.ok).toBe(false);
  });

  it('A5: exports a bundle that verifies completely offline on a second context with zero network calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('Network call attempted during offline audit verification!');
    });

    const repo1 = makeDexieRepo();
    openRepos.push(repo1);
    const service1 = createGovernedChangesService(repo1);

    await service1.createDraft({
      id: 'co-a5',
      projectId: 'proj-a5',
      text: 'Migrate blog CMS and redirects.',
      hours: 5,
      hourlyRate: 1800,
      approvalLimit: 10000,
      currency: 'INR',
      createdAt: '2026-12-25T13:00:00.000Z',
      actor: 'Arjun',
      eventId: 'e-1',
    });
    await service1.transition('proj-a5', 'co-a5', {
      type: 'submit',
      eventId: 'e-2',
      actor: 'Arjun',
      timestamp: '2026-12-25T13:01:00.000Z',
    });
    await service1.transition('proj-a5', 'co-a5', {
      type: 'approve',
      eventId: 'e-3',
      actor: 'Divya',
      approvers: [{ name: 'Divya', approvedAt: '2026-12-25T13:02:00.000Z' }],
      timestamp: '2026-12-25T13:02:00.000Z',
    });

    const bundle = await service1.exportAuditBundle('proj-a5', '2026-12-25T13:05:00.000Z');
    const serialized = JSON.stringify(bundle);

    // Second independent context (pure offline verifier, no shared DB/repo/keys)
    const verified = await verifyExportedAuditChainOffline(serialized);
    expect(verified).toEqual({
      ok: true,
      length: 3,
      headHash: bundle.headHash,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(0);

    // Tampered bundle rejected offline
    const parsed = JSON.parse(serialized) as typeof bundle;
    const tampered = {
      ...parsed,
      entries: parsed.entries.map((e, i) => (i === 1 ? { ...e, actor: 'Mallory' } : e)),
    };
    const rejected = await verifyExportedAuditChainOffline(JSON.stringify(tampered));
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.brokenSequence).toBe(2);
    }

    // Export helper refuses to export a corrupted chain
    await expect(exportAuditChainBundle('proj-a5', tampered.entries)).rejects.toThrow(
      /broken audit chain/i,
    );
    expect(fetchSpy).toHaveBeenCalledTimes(0);
  });

  it('A6: raw fake-indexeddb dump contains ZERO plain-text change-order content, uses fresh 96-bit IVs, and crypto-shreds on delete', async () => {
    const repo = makeDexieRepo();
    openRepos.push(repo);
    const service = createGovernedChangesService(repo);

    const secretText = 'CONFIDENTIAL_MIGRATION_SPEC_9842_ALPHA';
    const secretSubmitter = 'SUBMITTER_SOPHIA_7731';
    const secretApprover = 'APPROVER_RAGHAV_8842';
    const secretEvidence = 'CLIENT_REPLY_TOKEN_5519_APPROVED';
    const secretReturnNote = 'RETURN_NOTE_SECRET_3320';

    await service.createDraft({
      id: 'co-a6',
      projectId: 'proj-a6',
      text: secretText,
      hours: 8,
      hourlyRate: 2500,
      approvalLimit: 25000,
      currency: 'INR',
      createdAt: '2026-12-25T14:00:00.000Z',
      actor: secretSubmitter,
      eventId: 'evt-1',
    });

    await service.transition('proj-a6', 'co-a6', {
      type: 'submit',
      eventId: 'evt-2',
      actor: secretSubmitter,
      timestamp: '2026-12-25T14:01:00.000Z',
    });
    await service.transition('proj-a6', 'co-a6', {
      type: 'return',
      eventId: 'evt-3',
      actor: secretApprover,
      note: secretReturnNote,
      timestamp: '2026-12-25T14:02:00.000Z',
    });
    await service.transition('proj-a6', 'co-a6', {
      type: 'submit',
      eventId: 'evt-4',
      actor: secretSubmitter,
      timestamp: '2026-12-25T14:03:00.000Z',
    });
    await service.transition('proj-a6', 'co-a6', {
      type: 'approve',
      eventId: 'evt-5',
      actor: secretApprover,
      approvers: [{ name: secretApprover, approvedAt: '2026-12-25T14:04:00.000Z' }],
      timestamp: '2026-12-25T14:04:00.000Z',
    });
    await service.transition('proj-a6', 'co-a6', {
      type: 'mark_sent',
      eventId: 'evt-6',
      actor: secretSubmitter,
      channelNote: 'CHANNEL_SECRET_1102',
      timestamp: '2026-12-25T14:05:00.000Z',
    });
    await service.transition('proj-a6', 'co-a6', {
      type: 'accept',
      eventId: 'evt-7',
      actor: secretSubmitter,
      clientReplyEvidence: secretEvidence,
      timestamp: '2026-12-25T14:06:00.000Z',
    });

    const rawOrders = await repo.db.governedChangeOrders.toArray();
    const rawAudit = await repo.db.auditChain.toArray();
    const rawKey = await repo.db.keyring.get('proj-a6');

    expect(rawKey).toBeDefined();
    expect(rawKey?.key.extractable).toBe(false);
    expect(rawOrders).toHaveLength(1);
    expect(rawAudit).toHaveLength(7);

    const dump = JSON.stringify({ rawOrders, rawAudit });
    for (const secret of [
      secretText,
      secretSubmitter,
      secretApprover,
      secretEvidence,
      secretReturnNote,
      'CHANNEL_SECRET_1102',
      'Single-device approvers',
    ]) {
      expect(dump).not.toContain(secret);
    }

    // Verify every encrypted audit row has a unique 96-bit (12-byte) random IV
    const ivs = rawAudit.map((row) => row.entry_enc.iv);
    expect(new Set(ivs).size).toBe(rawAudit.length);
    for (const iv of ivs) {
      expect(Buffer.from(iv, 'base64').byteLength).toBe(12);
    }
    expect(Buffer.from(rawOrders[0]?.data_enc.iv ?? '', 'base64').byteLength).toBe(12);

    // Back up ciphertext before crypto-shredding
    const backedUpOrderRow = rawOrders[0];
    if (!backedUpOrderRow) {
      throw new Error('Expected raw order row');
    }

    await service.deleteProjectData('proj-a6');
    expect(await repo.hasProjectKey('proj-a6')).toBe(false);
    expect(await repo.db.governedChangeOrders.where('project_id').equals('proj-a6').count()).toBe(
      0,
    );
    expect(await repo.db.auditChain.where('project_id').equals('proj-a6').count()).toBe(0);

    // Re-inserting backed-up ciphertext without the shredded key is unreadable
    await repo.db.governedChangeOrders.put(backedUpOrderRow);
    await expect(service.getChangeOrder('proj-a6', 'co-a6')).rejects.toThrow(
      GovernedProjectKeyMissingError,
    );
  });
});
