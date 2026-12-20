import type { ClaimLabel } from '@/shared/schemas';

/* TODO(ui-brief): awaiting user instructions (AGENTS.md §2.9) */

export interface LabelBadgeProps {
  label: ClaimLabel;
  id?: string;
}

const LABEL_SEMANTIC_DESCRIPTION: Record<ClaimLabel, string> = {
  Confirmed: 'Confirmed with verified quote',
  Unclear: 'Unclear — needs client clarification',
  Missing: 'Missing — not stated in request',
};

/**
 * Neutral accessible badge for Confirmed / Unclear / Missing claim labels.
 * Governing spec: BP §9, §20.1; AGENTS.md §2.9, §2.10.
 * Never conveys label status by colour alone: renders explicit label text and ARIA metadata.
 */
export function LabelBadge({ label, id }: LabelBadgeProps) {
  return (
    <strong
      id={id}
      role="note"
      data-claim-label={label}
      aria-label={LABEL_SEMANTIC_DESCRIPTION[label]}
    >
      {label}
    </strong>
  );
}
