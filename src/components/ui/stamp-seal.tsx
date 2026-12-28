import * as React from 'react';
import { cn } from '@/lib/utils';

export interface StampSealProps extends React.HTMLAttributes<HTMLDivElement> {
  text?: string;
  subtext?: string;
  footer?: string;
  tone?: 'accent' | 'primary' | 'destructive';
  rotate?: number;
  className?: string;
}

const HOLOGRAPHIC_SEAL_SRC = '/assets/brand/briefora_holographic_seal.png';
const HOLOGRAPHIC_SEAL_WIDTH = 1267;
const HOLOGRAPHIC_SEAL_HEIGHT = 1136;

export function StampSeal({
  text = 'VERIFIED',
  subtext = 'BRIEF',
  footer = 'BRIEFORA',
  rotate = -8,
  className,
  ...props
}: StampSealProps) {
  const label = [subtext, text, footer].filter(Boolean).join(' · ');

  return (
    <div
      style={{ transform: `rotate(${String(rotate)}deg)` }}
      className={cn(
        'relative inline-flex size-24 select-none items-center justify-center transition-transform hover:scale-105',
        className,
      )}
      {...props}
    >
      <img
        src={HOLOGRAPHIC_SEAL_SRC}
        width={HOLOGRAPHIC_SEAL_WIDTH}
        height={HOLOGRAPHIC_SEAL_HEIGHT}
        alt={label}
        draggable={false}
        className="h-auto w-full object-contain"
      />
    </div>
  );
}

export default StampSeal;
