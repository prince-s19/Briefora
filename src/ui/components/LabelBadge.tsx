import { Icon, type IconColor } from '@astryxdesign/core/Icon';
import { Token, type TokenColor } from '@astryxdesign/core/Token';
import type { ClaimLabel } from '@/shared/schemas';

export interface LabelBadgeProps {
  label: ClaimLabel;
  id?: string;
}

interface LabelPresentation {
  icon: 'check' | 'warning' | 'error';
  iconColor: IconColor;
  tokenColor: TokenColor;
  description: string;
}

const LABEL_PRESENTATION: Record<ClaimLabel, LabelPresentation> = {
  Confirmed: {
    icon: 'check',
    iconColor: 'green',
    tokenColor: 'green',
    description: 'Confirmed with verified quote',
  },
  Unclear: {
    icon: 'warning',
    iconColor: 'warning',
    tokenColor: 'yellow',
    description: 'Unclear — needs client clarification',
  },
  Missing: {
    icon: 'error',
    iconColor: 'error',
    tokenColor: 'red',
    description: 'Missing — not stated in request',
  },
};

/**
 * Accessible status chip for Confirmed / Unclear / Missing claim labels.
 * Governing spec: BP §9, §20.1, §20.2; docs/ui-brief.md §5; AGENTS.md §2.10.
 * Never conveys label status by colour alone: pairs semantic icon, explicit label text,
 * tint colour, and ARIA description. Uses Token (Badge is reserved for counts only).
 */
export function LabelBadge({ label, id }: LabelBadgeProps) {
  const presentation = LABEL_PRESENTATION[label];

  return (
    <Token
      id={id}
      role="note"
      data-claim-label={label}
      aria-label={presentation.description}
      color={presentation.tokenColor}
      size="sm"
      icon={<Icon icon={presentation.icon} color={presentation.iconColor} size="xsm" />}
      label={label}
    />
  );
}
