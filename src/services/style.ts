import type { StyleProfile, UiLanguage } from '@/shared/schemas';
import type { BrieforaStore, DeviceStyleProfileRow, EditSignals } from '@/infra/store';

/**
 * Device-wide prompt personalisation & edit-signal tracking.
 * Governing spec: BP §7 (F22), §12, §12.1, §12.2, §12.3; Fig 8, Fig 10.
 * StyleProfile is device-wide and NEVER linked to any project_id.
 * Profile changes after >= 5 same-direction edits are PROPOSED to the user, never applied silently.
 */

export const EDIT_SIGNAL_THRESHOLD = 5;

export type StyleProposalDirection = 'shorter' | 'longer' | 'more_formal' | 'more_friendly';

export interface StyleUpdateProposal {
  direction: StyleProposalDirection;
  field: 'reply_length' | 'tone';
  currentValue: string;
  suggestedValue: 'short' | 'detailed' | 'formal' | 'friendly';
  count: number;
  reason: string;
}

export interface StyleSettingsPatch {
  tone?: StyleProfile['tone'];
  reply_length?: StyleProfile['reply_length'];
  rounding?: StyleProfile['rounding'];
  language?: UiLanguage;
  revision_text?: string;
}

const FORMAL_MARKERS = /\b(dear|sincerely|regards|kindly|please confirm|hereby|pursuant)\b/i;
const FRIENDLY_MARKERS = /\b(hi|hey|thanks|thank you|cheers|happy to|sounds good)\b|!/i;

function detectEditDirections(draftText: string, finalText: string): StyleProposalDirection[] {
  const directions: StyleProposalDirection[] = [];
  const draftLen = Math.max(1, draftText.trim().length);
  const finalLen = finalText.trim().length;

  if (finalLen <= draftLen * 0.8) {
    directions.push('shorter');
  } else if (finalLen >= draftLen * 1.25) {
    directions.push('longer');
  }

  const draftFormal = FORMAL_MARKERS.test(draftText);
  const finalFormal = FORMAL_MARKERS.test(finalText);
  const draftFriendly = FRIENDLY_MARKERS.test(draftText);
  const finalFriendly = FRIENDLY_MARKERS.test(finalText);

  if (finalFormal && !draftFormal) {
    directions.push('more_formal');
  } else if (finalFriendly && !draftFriendly) {
    directions.push('more_friendly');
  }

  return directions;
}

function buildProposalIfReady(profile: DeviceStyleProfileRow): StyleUpdateProposal | null {
  const s = profile.edit_signals;

  if (s.shorter >= EDIT_SIGNAL_THRESHOLD && profile.reply_length !== 'short') {
    return {
      direction: 'shorter',
      field: 'reply_length',
      currentValue: profile.reply_length,
      suggestedValue: 'short',
      count: s.shorter,
      reason: `You shortened ${String(s.shorter)} drafts. Switch default reply length to "short"?`,
    };
  }

  if (s.longer >= EDIT_SIGNAL_THRESHOLD && profile.reply_length !== 'detailed') {
    return {
      direction: 'longer',
      field: 'reply_length',
      currentValue: profile.reply_length,
      suggestedValue: 'detailed',
      count: s.longer,
      reason: `You expanded ${String(s.longer)} drafts. Switch default reply length to "detailed"?`,
    };
  }

  if (s.more_formal >= EDIT_SIGNAL_THRESHOLD && profile.tone !== 'formal') {
    return {
      direction: 'more_formal',
      field: 'tone',
      currentValue: profile.tone,
      suggestedValue: 'formal',
      count: s.more_formal,
      reason: `You made ${String(s.more_formal)} drafts more formal. Switch default tone to "formal"?`,
    };
  }

  if (s.more_friendly >= EDIT_SIGNAL_THRESHOLD && profile.tone !== 'friendly') {
    return {
      direction: 'more_friendly',
      field: 'tone',
      currentValue: profile.tone,
      suggestedValue: 'friendly',
      count: s.more_friendly,
      reason: `You made ${String(s.more_friendly)} drafts friendlier. Switch default tone to "friendly"?`,
    };
  }

  return null;
}

/**
 * F22: getStyleProfile — Returns the device-wide StyleProfile (without any project linkage).
 */
export async function getStyleProfile(store: BrieforaStore): Promise<DeviceStyleProfileRow> {
  return store.getStyleProfile();
}

/**
 * F22: getPromptStyleProfile — Strips edit_signals to match shared StyleProfileSchema for AI prompts.
 */
export async function getPromptStyleProfile(store: BrieforaStore): Promise<StyleProfile> {
  const row = await store.getStyleProfile();
  return {
    tone: row.tone,
    reply_length: row.reply_length,
    rounding: row.rounding,
    language: row.language,
    revision_text: row.revision_text,
    updated_at: row.updated_at,
  };
}

/**
 * F22: updateStyleProfile — Applies explicit user settings changes to the device-wide StyleProfile.
 */
export async function updateStyleProfile(
  store: BrieforaStore,
  patch: StyleSettingsPatch,
): Promise<DeviceStyleProfileRow> {
  const current = await store.getStyleProfile();
  return store.saveStyleProfile({
    ...current,
    ...(patch.tone !== undefined ? { tone: patch.tone } : {}),
    ...(patch.reply_length !== undefined ? { reply_length: patch.reply_length } : {}),
    ...(patch.rounding !== undefined ? { rounding: patch.rounding } : {}),
    ...(patch.language !== undefined ? { language: patch.language } : {}),
    ...(patch.revision_text !== undefined
      ? { revision_text: patch.revision_text.slice(0, 500) }
      : {}),
    updated_at: Date.now(),
  });
}

/**
 * F22: recordDraftEditSignal — Compares a generated draft with the freelancer's final edit.
 * Updates edit_signals counters and proposes a StyleProfile update once >= 5 same-direction edits accumulate.
 * Never changes tone or reply_length silently (BP §12.3).
 */
export async function recordDraftEditSignal(
  store: BrieforaStore,
  draftText: string,
  finalText: string,
): Promise<{ profile: DeviceStyleProfileRow; proposal: StyleUpdateProposal | null }> {
  const current = await store.getStyleProfile();
  if (draftText.trim() === finalText.trim()) {
    return { profile: current, proposal: buildProposalIfReady(current) };
  }

  const directions = detectEditDirections(draftText, finalText);
  const nextSignals: EditSignals = {
    ...current.edit_signals,
    total_edits: current.edit_signals.total_edits + 1,
  };

  for (const dir of directions) {
    nextSignals[dir] += 1;
  }

  const updated = await store.saveStyleProfile({
    ...current,
    edit_signals: nextSignals,
    updated_at: Date.now(),
  });

  return {
    profile: updated,
    proposal: buildProposalIfReady(updated),
  };
}

/**
 * F22: respondToStyleProposal — Applies or rejects a proposed StyleProfile update per user decision.
 */
export async function respondToStyleProposal(
  store: BrieforaStore,
  proposal: StyleUpdateProposal,
  accept: boolean,
): Promise<DeviceStyleProfileRow> {
  const current = await store.getStyleProfile();
  const nextSignals: EditSignals = {
    ...current.edit_signals,
    [proposal.direction]: 0,
  };

  if (!accept) {
    return store.saveStyleProfile({
      ...current,
      edit_signals: nextSignals,
      updated_at: Date.now(),
    });
  }

  const nextProfile: DeviceStyleProfileRow = {
    ...current,
    ...(proposal.field === 'reply_length' &&
    (proposal.suggestedValue === 'short' || proposal.suggestedValue === 'detailed')
      ? { reply_length: proposal.suggestedValue }
      : {}),
    ...(proposal.field === 'tone' &&
    (proposal.suggestedValue === 'formal' || proposal.suggestedValue === 'friendly')
      ? { tone: proposal.suggestedValue }
      : {}),
    edit_signals: nextSignals,
    updated_at: Date.now(),
  };

  return store.saveStyleProfile(nextProfile);
}
