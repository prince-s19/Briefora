import { motion } from 'framer-motion';

/**
 * Chunky rounded geometric display wordmark inspired by the Astryx design-system
 * aesthetic (vivid cobalt blue gradient with rounded thick stroke expansion).
 * Uses bundled Outfit bold + pure SVG paint-order stroke fill for zero layout shift
 * and crisp rendering at every screen size.
 */
export function BrieforaWordmark({ className = '' }: { className?: string }) {
  return (
    <motion.div
      data-gsap="hero-wordmark"
      className={`inline-flex items-center justify-center select-none ${className}`}
      whileHover={{ scale: 1.02 }}
      transition={{ type: 'spring', stiffness: 320, damping: 24 }}
    >
      <svg
        role="img"
        aria-label="Briefora"
        viewBox="0 0 920 190"
        className="h-auto w-[min(92vw,760px)] overflow-visible"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient
            id="briefora-mark-grad"
            x1="0"
            y1="20"
            x2="920"
            y2="170"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="var(--briefora-mark-start, #1A56FF)" />
            <stop offset="55%" stopColor="var(--briefora-mark-mid, #2563EB)" />
            <stop offset="100%" stopColor="var(--briefora-mark-end, #4F46E5)" />
          </linearGradient>
        </defs>

        <text
          x="460"
          y="148"
          textAnchor="middle"
          fill="url(#briefora-mark-grad)"
          stroke="url(#briefora-mark-grad)"
          strokeWidth="12"
          strokeLinejoin="round"
          strokeLinecap="round"
          paintOrder="stroke fill"
          style={{
            fontFamily: "'Outfit', 'Figtree', system-ui, sans-serif",
            fontSize: '160px',
            fontWeight: 700,
            letterSpacing: '-0.025em',
          }}
        >
          briefora
        </text>
      </svg>
    </motion.div>
  );
}
