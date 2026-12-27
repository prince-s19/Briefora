import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

export type ActionFeedbackKind = 'download' | 'copy' | 'link';

export interface ActionFeedbackState {
  id: number;
  kind: ActionFeedbackKind;
  title: string;
  subtitle?: string;
}

export interface ActionFeedbackPopupProps {
  feedback: ActionFeedbackState | null;
  onDismiss: () => void;
  durationMs?: number;
}

function detectDocumentTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') {
    return 'light';
  }
  const attr =
    document.documentElement.getAttribute('data-theme') ??
    document.documentElement.getAttribute('data-color-scheme');
  if (attr === 'dark') {
    return 'dark';
  }
  if (attr === 'light') {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Theme-aware animated checkmark popup for download, copy, and share confirmations.
 * Designed for mobile (390px+), tablet (768px+), and desktop (1280px+) with
 * reduced-motion support and auto-dismiss.
 */
export function ActionFeedbackPopup({
  feedback,
  onDismiss,
  durationMs = 2200,
}: ActionFeedbackPopupProps) {
  const reduceMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(detectDocumentTheme);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }
    const sync = () => {
      setTheme(detectDocumentTheme());
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-color-scheme', 'class'],
    });
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', sync);
    return () => {
      observer.disconnect();
      mq.removeEventListener('change', sync);
    };
  }, []);

  useEffect(() => {
    if (!feedback) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      onDismiss();
    }, durationMs);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [feedback, durationMs, onDismiss]);

  if (!mounted || typeof document === 'undefined') {
    return null;
  }

  const isDark = theme === 'dark';

  return createPortal(
    <AnimatePresence>
      {feedback ? (
        <motion.div
          key="action-feedback-backdrop"
          className="pointer-events-none fixed inset-0 z-[220] flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.18 }}
          aria-live="polite"
          role="status"
        >
          {/* Soft veil so the tick popup pops cleanly on desktop, tablet & mobile */}
          <motion.div
            className="pointer-events-auto fixed inset-0"
            style={{
              backgroundColor: isDark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.22)',
              backdropFilter: 'blur(3px)',
              WebkitBackdropFilter: 'blur(3px)',
            }}
            onClick={onDismiss}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.18 }}
            aria-hidden="true"
          />

          {/* Centered responsive card */}
          <motion.div
            key={feedback.id}
            role="button"
            tabIndex={0}
            aria-label={`${feedback.title}. Tap or press Escape to close.`}
            onClick={onDismiss}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onDismiss();
              }
            }}
            className="pointer-events-auto relative flex w-full max-w-[310px] cursor-pointer flex-col items-center gap-3 overflow-hidden rounded-2xl border px-6 py-6 text-center sm:max-w-[340px] sm:px-7 sm:py-7"
            style={{
              backgroundColor: isDark ? '#111216' : '#ffffff',
              borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.08)',
              color: isDark ? '#fafafa' : '#09090b',
              boxShadow: isDark
                ? '0 24px 64px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.06)'
                : '0 24px 60px rgba(15, 23, 42, 0.16), 0 4px 16px rgba(15, 23, 42, 0.06)',
            }}
            initial={reduceMotion ? false : { opacity: 0, scale: 0.86, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 8 }}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 420, damping: 28, mass: 0.7 }
            }
          >
            {/* Animated green checkmark badge */}
            <motion.div
              className="flex h-14 w-14 items-center justify-center rounded-full sm:h-16 sm:w-16"
              style={{
                backgroundColor: isDark ? 'rgba(22, 163, 74, 0.18)' : '#ecfdf5',
                boxShadow: isDark
                  ? '0 0 0 6px rgba(22, 163, 74, 0.08)'
                  : '0 0 0 6px rgba(22, 163, 74, 0.09)',
              }}
              initial={reduceMotion ? false : { scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 480, damping: 22, delay: 0.04 }
              }
            >
              <svg
                viewBox="0 0 52 52"
                className="h-9 w-9 sm:h-10 sm:w-10"
                fill="none"
                aria-hidden="true"
              >
                <motion.circle
                  cx="26"
                  cy="26"
                  r="22"
                  stroke="#16a34a"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  initial={reduceMotion ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.34, ease: 'easeOut' }}
                />
                <motion.path
                  d="M15.5 27.2L22.6 34.3L36.8 19.2"
                  stroke="#16a34a"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={reduceMotion ? false : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { duration: 0.32, delay: 0.18, ease: 'easeOut' }
                  }
                />
              </svg>
            </motion.div>

            <div className="flex flex-col gap-1">
              <p
                className="m-0 text-[16px] font-semibold leading-snug tracking-tight sm:text-[17px]"
                style={{ color: isDark ? '#fafafa' : '#09090b' }}
              >
                {feedback.title}
              </p>
              {feedback.subtitle ? (
                <p
                  className="m-0 text-[13px] leading-relaxed"
                  style={{ color: isDark ? '#a1a1aa' : '#52525b' }}
                >
                  {feedback.subtitle}
                </p>
              ) : null}
            </div>

            {/* Auto-dismiss progress bar along the bottom edge */}
            <div
              className="absolute inset-x-0 bottom-0 h-[3px]"
              style={{
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.05)',
              }}
              aria-hidden="true"
            >
              <motion.div
                className="h-full origin-left"
                style={{ backgroundColor: '#16a34a' }}
                initial={reduceMotion ? false : { scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{
                  duration: reduceMotion ? 0 : durationMs / 1000,
                  ease: 'linear',
                }}
              />
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
