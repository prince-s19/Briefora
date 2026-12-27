import {
  hashTextSha256,
  verifyApprovedTextHash,
  type AppendAuditEntryInput,
  type ApprovedTextHashVerificationResult,
} from './audit-chain';

/**
 * Governed change-order finite state machine (F28).
 * Governing spec: Briefora Round 3 Stage 2 (I-1: F28); BP §13.1 (code-computed amounts); Fig 10 (pure core).
 *
 * Allowed transitions ONLY:
 *   draft -> pending_approval (submit)
 *   pending_approval -> approved (approve)
 *   pending_approval -> draft (return with note)
 *   approved -> sent_to_client (mark sent; app never sends automatically)
 *   sent_to_client -> accepted | rejected (client reply evidence required)
 *   draft -> withdrawn (withdraw)
 */

export const SINGLE_DEVICE_LIMITATION_NOTE =
  'Single-device approvers are named locally and are not identity-verified.';

export type ChangeOrderState =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'sent_to_client'
  | 'accepted'
  | 'rejected'
  | 'withdrawn';

export type ChangeOrderActionType =
  'submit' | 'approve' | 'return' | 'mark_sent' | 'accept' | 'reject' | 'withdraw';

export interface ChangeOrderApprover {
  readonly name: string;
  readonly role?: string;
  readonly approvedAt: string;
}

export interface GovernedChangeOrder {
  readonly id: string;
  readonly projectId: string;
  readonly state: ChangeOrderState;
  readonly text: string;
  readonly hours: number;
  readonly hourlyRate: number;
  readonly extraRoundFee: number;
  readonly amount: number;
  readonly approvalLimit: number;
  readonly currency: string;
  readonly limitationNote: typeof SINGLE_DEVICE_LIMITATION_NOTE;
  readonly submitter?: string;
  readonly submittedAt?: string;
  readonly approvers: readonly ChangeOrderApprover[];
  readonly approvedAt?: string;
  readonly approvedTextHash?: string;
  readonly returnNote?: string;
  readonly sentAt?: string;
  readonly sentChannelNote?: string;
  readonly clientReplyEvidence?: string;
  readonly resolvedAt?: string;
  readonly withdrawnAt?: string;
  readonly withdrawReason?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateDraftChangeOrderInput {
  readonly id: string;
  readonly projectId: string;
  readonly text: string;
  readonly hours: number;
  readonly hourlyRate: number;
  readonly extraRoundFee?: number;
  readonly approvalLimit: number;
  readonly currency: string;
  readonly createdAt: string;
}

export type ChangeOrderAction =
  | {
      readonly type: 'submit';
      readonly eventId: string;
      readonly actor: string;
      readonly timestamp: string;
    }
  | {
      readonly type: 'approve';
      readonly eventId: string;
      readonly actor: string;
      readonly approvers: readonly ChangeOrderApprover[];
      readonly timestamp: string;
    }
  | {
      readonly type: 'return';
      readonly eventId: string;
      readonly actor: string;
      readonly note: string;
      readonly timestamp: string;
    }
  | {
      readonly type: 'mark_sent';
      readonly eventId: string;
      readonly actor: string;
      readonly channelNote?: string;
      readonly timestamp: string;
    }
  | {
      readonly type: 'accept';
      readonly eventId: string;
      readonly actor: string;
      readonly clientReplyEvidence: string;
      readonly timestamp: string;
    }
  | {
      readonly type: 'reject';
      readonly eventId: string;
      readonly actor: string;
      readonly clientReplyEvidence: string;
      readonly timestamp: string;
    }
  | {
      readonly type: 'withdraw';
      readonly eventId: string;
      readonly actor: string;
      readonly reason?: string;
      readonly timestamp: string;
    };

export type ChangeOrderRefusalCode =
  | 'illegal_transition'
  | 'self_approval_forbidden'
  | 'insufficient_approvers'
  | 'missing_actor'
  | 'missing_return_note'
  | 'missing_client_reply_evidence'
  | 'empty_change_order_text';

export interface ChangeOrderRefusalRecord {
  readonly changeOrderId: string;
  readonly fromState: ChangeOrderState;
  readonly attemptedAction: ChangeOrderActionType;
  readonly attemptedTargetState: ChangeOrderState;
  readonly actor: string;
  readonly code: ChangeOrderRefusalCode;
  readonly reason: string;
  readonly timestamp: string;
}

export type ChangeOrderTransitionResult =
  | {
      readonly ok: true;
      readonly fromState: ChangeOrderState;
      readonly toState: ChangeOrderState;
      readonly changeOrder: GovernedChangeOrder;
      readonly auditInput: AppendAuditEntryInput;
    }
  | {
      readonly ok: false;
      readonly code: ChangeOrderRefusalCode;
      readonly reason: string;
      readonly changeOrder: GovernedChangeOrder;
      readonly refusalRecord: ChangeOrderRefusalRecord;
      readonly auditInput: AppendAuditEntryInput;
    };

export const ACTION_TARGET_STATE: Readonly<Record<ChangeOrderActionType, ChangeOrderState>> = {
  submit: 'pending_approval',
  approve: 'approved',
  return: 'draft',
  mark_sent: 'sent_to_client',
  accept: 'accepted',
  reject: 'rejected',
  withdraw: 'withdrawn',
};

export const ALLOWED_TRANSITIONS: Readonly<Record<ChangeOrderState, readonly ChangeOrderState[]>> =
  {
    draft: ['pending_approval', 'withdrawn'],
    pending_approval: ['approved', 'draft'],
    approved: ['sent_to_client'],
    sent_to_client: ['accepted', 'rejected'],
    accepted: [],
    rejected: [],
    withdrawn: [],
  };

const ALLOWED_ACTION_FROM_STATE: Readonly<
  Record<ChangeOrderActionType, readonly ChangeOrderState[]>
> = {
  submit: ['draft'],
  approve: ['pending_approval'],
  return: ['pending_approval'],
  mark_sent: ['approved'],
  accept: ['sent_to_client'],
  reject: ['sent_to_client'],
  withdraw: ['draft'],
};

function normalizeActorName(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Deterministic amount formula (BP §13.1): hours * hourlyRate + extraRoundFee.
 */
export function computeGovernedChangeAmount(
  hours: number,
  hourlyRate: number,
  extraRoundFee = 0,
): number {
  if (!Number.isFinite(hours) || hours < 0) {
    throw new Error('hours must be a finite non-negative number.');
  }
  if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
    throw new Error('hourlyRate must be a finite non-negative number.');
  }
  if (!Number.isFinite(extraRoundFee) || extraRoundFee < 0) {
    throw new Error('extraRoundFee must be a finite non-negative number.');
  }
  return hours * hourlyRate + extraRoundFee;
}

/**
 * Checks whether a state-to-state transition is permitted by the FSM.
 */
export function isTransitionAllowed(from: ChangeOrderState, to: ChangeOrderState): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/**
 * Creates a new draft GovernedChangeOrder with code-computed amount and limitation note.
 */
export function createDraftChangeOrder(input: CreateDraftChangeOrderInput): GovernedChangeOrder {
  if (input.id.trim().length === 0) {
    throw new Error('Change order id must be non-empty.');
  }
  if (input.projectId.trim().length === 0) {
    throw new Error('Change order projectId must be non-empty.');
  }
  if (input.text.trim().length === 0) {
    throw new Error('Change order text must be non-empty.');
  }
  if (!Number.isFinite(input.approvalLimit) || input.approvalLimit < 0) {
    throw new Error('approvalLimit must be a finite non-negative number.');
  }
  const extraRoundFee = input.extraRoundFee ?? 0;
  const amount = computeGovernedChangeAmount(input.hours, input.hourlyRate, extraRoundFee);
  return {
    id: input.id,
    projectId: input.projectId,
    state: 'draft',
    text: input.text,
    hours: input.hours,
    hourlyRate: input.hourlyRate,
    extraRoundFee,
    amount,
    approvalLimit: input.approvalLimit,
    currency: input.currency,
    limitationNote: SINGLE_DEVICE_LIMITATION_NOTE,
    approvers: [],
    createdAt: input.createdAt,
    updatedAt: input.createdAt,
  };
}

function buildRefusal(
  order: GovernedChangeOrder,
  action: ChangeOrderAction,
  code: ChangeOrderRefusalCode,
  reason: string,
): ChangeOrderTransitionResult {
  const attemptedTargetState = ACTION_TARGET_STATE[action.type];
  const refusalRecord: ChangeOrderRefusalRecord = {
    changeOrderId: order.id,
    fromState: order.state,
    attemptedAction: action.type,
    attemptedTargetState,
    actor: action.actor,
    code,
    reason,
    timestamp: action.timestamp,
  };
  const auditInput: AppendAuditEntryInput = {
    id: action.eventId,
    projectId: order.projectId,
    changeOrderId: order.id,
    eventType: 'change_order_transition_refused',
    actor: action.actor.trim().length > 0 ? action.actor.trim() : 'unknown',
    timestamp: action.timestamp,
    payload: {
      changeOrderId: order.id,
      fromState: order.state,
      attemptedAction: action.type,
      attemptedTargetState,
      code,
      reason,
      limitationNote: SINGLE_DEVICE_LIMITATION_NOTE,
    },
  };
  return {
    ok: false,
    code,
    reason,
    changeOrder: order,
    refusalRecord,
    auditInput,
  };
}

function buildAllowedAuditInput(
  order: GovernedChangeOrder,
  action: ChangeOrderAction,
  fromState: ChangeOrderState,
  toState: ChangeOrderState,
  extraPayload: Record<string, unknown>,
): AppendAuditEntryInput {
  return {
    id: action.eventId,
    projectId: order.projectId,
    changeOrderId: order.id,
    eventType: `change_order_${action.type}`,
    actor: action.actor.trim(),
    timestamp: action.timestamp,
    payload: {
      changeOrderId: order.id,
      fromState,
      toState,
      amount: order.amount,
      approvalLimit: order.approvalLimit,
      limitationNote: SINGLE_DEVICE_LIMITATION_NOTE,
      ...extraPayload,
    },
  };
}

/**
 * F28: Pure FSM transition engine. Never mutates the input `order`.
 * Illegal transitions return `{ ok: false, refusalRecord, auditInput, changeOrder: order }`.
 */
export async function transitionChangeOrder(
  order: GovernedChangeOrder,
  action: ChangeOrderAction,
): Promise<ChangeOrderTransitionResult> {
  const targetState = ACTION_TARGET_STATE[action.type];
  const actorTrimmed = action.actor.trim();

  if (actorTrimmed.length === 0) {
    return buildRefusal(
      order,
      action,
      'missing_actor',
      'A named actor is required for every transition.',
    );
  }

  if (!ALLOWED_ACTION_FROM_STATE[action.type].includes(order.state)) {
    return buildRefusal(
      order,
      action,
      'illegal_transition',
      `Illegal transition: "${order.state}" -> "${targetState}" via action "${action.type}" is not permitted.`,
    );
  }

  switch (action.type) {
    case 'submit': {
      if (order.text.trim().length === 0) {
        return buildRefusal(
          order,
          action,
          'empty_change_order_text',
          'Cannot submit a change order with empty text.',
        );
      }
      const next: GovernedChangeOrder = {
        ...order,
        state: 'pending_approval',
        submitter: actorTrimmed,
        submittedAt: action.timestamp,
        updatedAt: action.timestamp,
      };
      return {
        ok: true,
        fromState: order.state,
        toState: 'pending_approval',
        changeOrder: next,
        auditInput: buildAllowedAuditInput(next, action, order.state, 'pending_approval', {
          submitter: actorTrimmed,
        }),
      };
    }

    case 'approve': {
      const submitterNorm = order.submitter ? normalizeActorName(order.submitter) : '';
      const validApprovers: ChangeOrderApprover[] = [];
      const seenNames = new Set<string>();

      if (submitterNorm.length > 0 && normalizeActorName(actorTrimmed) === submitterNorm) {
        return buildRefusal(
          order,
          action,
          'self_approval_forbidden',
          'Submitter cannot approve their own change order.',
        );
      }

      for (const approver of action.approvers) {
        const trimmedName = approver.name.trim();
        if (trimmedName.length === 0) {
          continue;
        }
        const normalized = normalizeActorName(trimmedName);
        if (submitterNorm.length > 0 && normalized === submitterNorm) {
          return buildRefusal(
            order,
            action,
            'self_approval_forbidden',
            `Submitter "${order.submitter ?? trimmedName}" cannot approve their own change order.`,
          );
        }
        if (seenNames.has(normalized)) {
          continue;
        }
        seenNames.add(normalized);
        validApprovers.push({
          name: trimmedName,
          ...(approver.role !== undefined ? { role: approver.role.trim() } : {}),
          approvedAt: approver.approvedAt,
        });
      }

      const requiredApprovers = order.amount > order.approvalLimit ? 2 : 1;
      if (validApprovers.length < requiredApprovers) {
        const aboveLimitNote =
          requiredApprovers === 2
            ? `Amount ${String(order.amount)} exceeds approvalLimit ${String(order.approvalLimit)} and requires 2 distinct named approvers different from the submitter.`
            : 'At least 1 named approver different from the submitter is required.';
        return buildRefusal(order, action, 'insufficient_approvers', aboveLimitNote);
      }

      const approvedTextHash = await hashTextSha256(order.text);
      const next: GovernedChangeOrder = {
        ...order,
        state: 'approved',
        approvers: validApprovers,
        approvedAt: action.timestamp,
        approvedTextHash,
        updatedAt: action.timestamp,
      };
      return {
        ok: true,
        fromState: order.state,
        toState: 'approved',
        changeOrder: next,
        auditInput: buildAllowedAuditInput(next, action, order.state, 'approved', {
          approvers: validApprovers,
          approvedTextHash,
          requiredApprovers,
        }),
      };
    }

    case 'return': {
      const note = action.note.trim();
      if (note.length === 0) {
        return buildRefusal(
          order,
          action,
          'missing_return_note',
          'Returning a change order to draft requires a non-empty note.',
        );
      }
      const next: GovernedChangeOrder = {
        ...order,
        state: 'draft',
        returnNote: note,
        approvers: [],
        updatedAt: action.timestamp,
      };
      return {
        ok: true,
        fromState: order.state,
        toState: 'draft',
        changeOrder: next,
        auditInput: buildAllowedAuditInput(next, action, order.state, 'draft', {
          returnNote: note,
        }),
      };
    }

    case 'mark_sent': {
      const next: GovernedChangeOrder = {
        ...order,
        state: 'sent_to_client',
        sentAt: action.timestamp,
        ...(action.channelNote !== undefined ? { sentChannelNote: action.channelNote.trim() } : {}),
        updatedAt: action.timestamp,
      };
      return {
        ok: true,
        fromState: order.state,
        toState: 'sent_to_client',
        changeOrder: next,
        auditInput: buildAllowedAuditInput(next, action, order.state, 'sent_to_client', {
          autoSentByApp: false,
          ...(action.channelNote !== undefined ? { channelNote: action.channelNote.trim() } : {}),
        }),
      };
    }

    case 'accept':
    case 'reject': {
      const evidence = action.clientReplyEvidence.trim();
      if (evidence.length === 0) {
        return buildRefusal(
          order,
          action,
          'missing_client_reply_evidence',
          `Marking a change order "${targetState}" requires non-empty client reply evidence.`,
        );
      }
      const next: GovernedChangeOrder = {
        ...order,
        state: targetState,
        clientReplyEvidence: evidence,
        resolvedAt: action.timestamp,
        updatedAt: action.timestamp,
      };
      return {
        ok: true,
        fromState: order.state,
        toState: targetState,
        changeOrder: next,
        auditInput: buildAllowedAuditInput(next, action, order.state, targetState, {
          clientReplyEvidence: evidence,
        }),
      };
    }

    case 'withdraw': {
      const next: GovernedChangeOrder = {
        ...order,
        state: 'withdrawn',
        withdrawnAt: action.timestamp,
        ...(action.reason !== undefined ? { withdrawReason: action.reason.trim() } : {}),
        updatedAt: action.timestamp,
      };
      return {
        ok: true,
        fromState: order.state,
        toState: 'withdrawn',
        changeOrder: next,
        auditInput: buildAllowedAuditInput(next, action, order.state, 'withdrawn', {
          ...(action.reason !== undefined ? { reason: action.reason.trim() } : {}),
        }),
      };
    }
  }
}

/**
 * Checks the SHA-256 integrity of an approved change order's frozen text.
 */
export async function checkApprovedChangeOrderIntegrity(
  order: GovernedChangeOrder,
): Promise<ApprovedTextHashVerificationResult> {
  if (order.approvedTextHash === undefined) {
    throw new Error(`Change order "${order.id}" does not have a frozen approvedTextHash.`);
  }
  return verifyApprovedTextHash(order.text, order.approvedTextHash);
}
