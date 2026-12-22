import { motion } from 'framer-motion';

export interface GlowStartButtonProps {
  label?: string;
  onClick: () => void;
  isLoading?: boolean;
  size?: 'lg' | 'xl';
  className?: string;
}

/**
 * Large Framer-style "glow moving button" rebuilt natively in React + Framer Motion + CSS.
 * Recreates the continuous orbiting rim glow & expanding hover halo of
 * https://framer.com/m/button-NWXPHb.js@1LDB2ljrpGaPaQ7LFfWY using GPU-composited
 * transforms only (zero CSP violations, zero lag, honors prefers-reduced-motion).
 * Colors match Briefora's electric cobalt-indigo-cyan accent palette.
 */
export function GlowStartButton({
  label = 'Get Started',
  onClick,
  isLoading = false,
  size = 'xl',
  className = '',
}: GlowStartButtonProps) {
  const paddingClass =
    size === 'xl'
      ? 'px-10 py-5 text-xl sm:px-12 sm:py-5 sm:text-2xl'
      : 'px-8 py-4 text-lg sm:px-10 sm:py-4 sm:text-xl';

  return (
    <motion.div
      className={`group relative inline-flex items-center justify-center rounded-full ${className}`}
      whileHover={isLoading ? undefined : { scale: 1.03, y: -2 }}
      whileTap={isLoading ? undefined : { scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.7 }}
    >
      {/* Outer diffused orbiting halo (expands softly on hover) */}
      <span
        aria-hidden="true"
        className="briefora-glow-halo pointer-events-none absolute -inset-2 rounded-full opacity-55 blur-xl transition-opacity duration-300 group-hover:opacity-95 motion-reduce:hidden"
      />

      {/* Crisp orbiting border beam track */}
      <button
        type="button"
        disabled={isLoading}
        onClick={onClick}
        aria-busy={isLoading || undefined}
        className="relative inline-flex cursor-pointer items-center justify-center overflow-hidden rounded-full p-[2.5px] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1A56FF]/40 disabled:cursor-wait disabled:opacity-80"
      >
        {/* Rotating conic-gradient glow rim */}
        <span
          aria-hidden="true"
          className="briefora-glow-rim pointer-events-none absolute inset-[-120%] motion-reduce:animate-none"
        />

        {/* Solid inner pill core */}
        <span
          className={`briefora-glow-core relative z-10 inline-flex items-center justify-center gap-3 rounded-full font-semibold tracking-tight ${paddingClass}`}
        >
          {isLoading ? (
            <span
              aria-hidden="true"
              className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent"
            />
          ) : null}
          <span>{isLoading ? 'Opening workspace…' : label}</span>
          {!isLoading ? (
            <svg
              aria-hidden="true"
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="transition-transform duration-200 group-hover:translate-x-1"
            >
              <path d="M5 12h14" />
              <path d="m13 5 7 7-7 7" />
            </svg>
          ) : null}
        </span>
      </button>
    </motion.div>
  );
}
