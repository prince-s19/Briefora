import { motion } from 'framer-motion';

export interface GlossyButtonProps {
  label?: string;
  onClick: () => void;
  isLoading?: boolean;
  size?: 'md' | 'lg' | 'xl';
  className?: string;
}

/**
 * Monochrome Framer-style Glossy Button rebuilt natively in React + Framer Motion.
 * Faithful recreation of https://framer.com/m/Glossy-Button-OFSsNo.js@5ph0kdQJDjBBERq9Kx0L
 * (layered top specular inset highlights flipping to bottom highlight + outer drop
 * shadow on hover, crisp scale on press, zero gradients, zero neon, reduced-motion safe).
 */
export function GlossyButton({
  label = 'Get Started',
  onClick,
  isLoading = false,
  size = 'xl',
  className = '',
}: GlossyButtonProps) {
  const sizeClass =
    size === 'xl'
      ? 'min-w-[260px] px-14 py-6 text-[22px] sm:min-w-[310px] sm:px-16 sm:py-7 sm:text-[26px] leading-none tracking-[-0.025em]'
      : size === 'lg'
        ? 'min-w-[210px] px-10 py-4 text-[18px] sm:px-12 sm:py-5 sm:text-[20px] leading-none tracking-[-0.02em]'
        : 'px-6 py-3 text-[15px] leading-none tracking-[-0.02em]';

  return (
    <motion.button
      type="button"
      disabled={isLoading}
      onClick={onClick}
      aria-busy={isLoading || undefined}
      initial={false}
      whileHover={isLoading ? undefined : 'hover'}
      whileTap={isLoading ? undefined : 'pressed'}
      variants={{
        hover: { scale: 1.02, y: -1 },
        pressed: { scale: 0.98 },
      }}
      transition={{ type: 'spring', bounce: 0, duration: 0.42 }}
      className={`briefora-glossy-btn group relative inline-flex cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-75 ${sizeClass} ${className}`}
    >
      {/* Layer 1: Base Stroke / outer shadow */}
      <span aria-hidden="true" className="briefora-glossy-base-stroke" />
      {/* Layer 2: Base fill with soft inner sheen */}
      <span aria-hidden="true" className="briefora-glossy-base" />
      {/* Layer 3: Main Stroke (top specular flipping to bottom on hover) */}
      <span aria-hidden="true" className="briefora-glossy-main-stroke" />
      {/* Layer 4: Main glossy surface */}
      <span aria-hidden="true" className="briefora-glossy-main" />

      <span className="briefora-glossy-label relative z-10 inline-flex items-center justify-center gap-3 font-semibold select-none">
        {isLoading ? (
          <span
            aria-hidden="true"
            className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent"
          />
        ) : null}
        <span>{isLoading ? 'Opening workspace…' : label}</span>
      </span>
    </motion.button>
  );
}
