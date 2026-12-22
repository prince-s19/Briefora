import { useLayoutEffect, type ReactNode, type RefObject } from 'react';
import { motion } from 'framer-motion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

/**
 * Shared spring transition tuned for crisp monochrome tactile interactions.
 * Honors `<MotionConfig reducedMotion="user">` at the LandingScreen root.
 */
export const EDITORIAL_SPRING = {
  type: 'spring' as const,
  stiffness: 440,
  damping: 34,
  mass: 0.72,
};

/**
 * Subtle ease curve matching GSAP `power4.out` for Framer Motion transitions.
 */
export const EDITORIAL_EASE = [0.16, 1, 0.3, 1] as const;

const MotionHStack = motion.create(HStack);

/**
 * GSAP + ScrollTrigger editorial choreography hook.
 * Strictly guards all animations with `gsap.matchMedia()` for
 * `(prefers-reduced-motion: no-preference)` and reverts both
 * `matchMedia` and `gsap.context()` cleanly on unmount.
 */
export function useEditorialScrollChoreography(rootRef: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') {
      return;
    }

    const mm = gsap.matchMedia();

    mm.add('(prefers-reduced-motion: no-preference)', () => {
      const ctx = gsap.context(() => {
        // 1. Hero snappy entrance (starts nearly visible so LCP is instant, never blank).
        const heroTl = gsap.timeline({
          defaults: {
            ease: 'power3.out',
            clearProps: 'transform,opacity',
          },
        });

        heroTl
          .from('[data-gsap="hero-eyebrow"]', {
            y: 8,
            opacity: 0.65,
            duration: 0.32,
          })
          .from(
            '[data-gsap="hero-brand"]',
            {
              y: 10,
              opacity: 0.75,
              duration: 0.38,
            },
            '-=0.22',
          )
          .from(
            '[data-gsap="hero-line"]',
            {
              y: 14,
              opacity: 0.8,
              duration: 0.45,
            },
            '-=0.26',
          )
          .from(
            '[data-gsap="hero-copy"]',
            {
              y: 10,
              opacity: 0.8,
              duration: 0.38,
            },
            '-=0.28',
          )
          .from(
            '[data-gsap="hero-cta"]',
            {
              y: 10,
              scale: 0.98,
              opacity: 0.85,
              duration: 0.38,
            },
            '-=0.24',
          )
          .from(
            '[data-gsap="hero-meta"]',
            {
              y: 8,
              opacity: 0.75,
              duration: 0.32,
              stagger: 0.04,
            },
            '-=0.2',
          );

        // 2. Scrubbed top reading progress hairline linked to page scroll.
        const progressBar = root.querySelector('[data-gsap="progress-bar"]');
        if (progressBar) {
          gsap.fromTo(
            progressBar,
            { scaleX: 0 },
            {
              scaleX: 1,
              ease: 'none',
              transformOrigin: 'left center',
              scrollTrigger: {
                trigger: root,
                start: 'top top',
                end: 'bottom bottom',
                scrub: 0.2,
              },
            },
          );
        }

        // 3. Scroll-linked workflow hairline fill + step choreography.
        const workflowBand = root.querySelector('[data-gsap="workflow-band"]');
        if (workflowBand) {
          const workflowTrack = workflowBand.querySelector('[data-gsap="workflow-track"]');
          if (workflowTrack) {
            gsap.fromTo(
              workflowTrack,
              { scaleX: 0 },
              {
                scaleX: 1,
                ease: 'none',
                transformOrigin: 'left center',
                scrollTrigger: {
                  trigger: workflowBand,
                  start: 'top 78%',
                  end: 'bottom 60%',
                  scrub: 0.35,
                },
              },
            );
          }

          gsap.from(workflowBand.querySelectorAll('[data-gsap="workflow-step"]'), {
            y: 16,
            opacity: 0.15,
            duration: 0.48,
            stagger: 0.07,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: workflowBand,
              start: 'top 90%',
              once: true,
            },
          });
        }

        // 4. Alternating editorial pillar rows + hairline rules.
        gsap.utils.toArray<HTMLElement>('[data-gsap="pillar-row"]').forEach((row) => {
          const rule = row.querySelector('[data-gsap="pillar-rule"]');
          const copyCol = row.querySelector('[data-gsap="pillar-copy"]');
          const visualCol = row.querySelector('[data-gsap="pillar-visual"]');

          if (rule) {
            gsap.fromTo(
              rule,
              { scaleX: 0 },
              {
                scaleX: 1,
                duration: 0.8,
                ease: 'expo.out',
                transformOrigin: 'left center',
                scrollTrigger: {
                  trigger: row,
                  start: 'top 88%',
                  once: true,
                },
              },
            );
          }

          const targets = [copyCol, visualCol].filter(Boolean);
          if (targets.length > 0) {
            gsap.from(targets, {
              y: 28,
              opacity: 0,
              duration: 0.75,
              stagger: 0.1,
              ease: 'power3.out',
              clearProps: 'transform,opacity',
              scrollTrigger: {
                trigger: row,
                start: 'top 84%',
                once: true,
              },
            });
          }
        });

        // 5. Principles hairline list reveal.
        const principlesBand = root.querySelector('[data-gsap="principles-band"]');
        if (principlesBand) {
          gsap.from(principlesBand.querySelectorAll('[data-gsap="principle-row"]'), {
            y: 16,
            opacity: 0,
            duration: 0.6,
            stagger: 0.08,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: principlesBand,
              start: 'top 84%',
              once: true,
            },
          });
        }

        // 6. Final inverted monochrome CTA band reveal.
        const ctaBand = root.querySelector('[data-gsap="cta-band"]');
        if (ctaBand) {
          gsap.from(ctaBand, {
            y: 24,
            opacity: 0,
            duration: 0.75,
            ease: 'expo.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: ctaBand,
              start: 'top 88%',
              once: true,
            },
          });
        }
      }, root);

      return () => {
        ctx.revert();
      };
    });

    return () => {
      mm.revert();
    };
  }, [rootRef]);
}

export interface EyebrowTagProps {
  children: ReactNode;
  color?: 'secondary' | 'inherit';
  dataGsap?: string;
}

/**
 * GSAP.com-inspired curly-brace monospace eyebrow framing `{ Label }`.
 * Keeps strict monochrome contrast and works cleanly on both default and inverted surfaces.
 */
export function EyebrowTag({ children, color = 'secondary', dataGsap }: EyebrowTagProps) {
  const toneClass =
    color === 'inherit'
      ? 'font-mono text-xs tracking-widest uppercase text-on-accent opacity-80'
      : 'font-mono text-xs tracking-widest uppercase text-secondary';

  return (
    <HStack gap={1.5} vAlign="center" wrap="wrap" data-gsap={dataGsap} className="select-none">
      <Text type="code" color={color} className={toneClass}>
        {'{'}
      </Text>
      <Text type="code" color={color} className={toneClass}>
        {children}
      </Text>
      <Text type="code" color={color} className={toneClass}>
        {'}'}
      </Text>
    </HStack>
  );
}

export interface TactileActionProps {
  children: ReactNode;
  className?: string;
}

/**
 * Tactile spring hover/press wrapper for primary landing CTAs.
 * Respects `prefers-reduced-motion` via root `<MotionConfig reducedMotion="user">`.
 */
export function TactileAction({ children, className }: TactileActionProps) {
  return (
    <MotionHStack
      className={className}
      vAlign="center"
      whileHover={{ y: -1, scale: 1.015 }}
      whileTap={{ scale: 0.98 }}
      transition={EDITORIAL_SPRING}
    >
      {children}
    </MotionHStack>
  );
}

/**
 * Razor-thin monochrome scroll reading progress bar scrubbed by GSAP ScrollTrigger.
 */
export function ScrollProgressHairline() {
  return (
    <HStack
      aria-hidden="true"
      width="100%"
      className="sticky top-0 z-20 h-0.5 bg-border overflow-x-clip motion-reduce:hidden"
    >
      <HStack
        data-gsap="progress-bar"
        width="100%"
        className="h-full bg-accent-bg origin-left scale-x-0 will-change-transform"
      />
    </HStack>
  );
}
