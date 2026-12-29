import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Banner } from '@astryxdesign/core/Banner';

export const DEFAULT_BANNER_AUTO_DISMISS_MS = 5000;

export interface AutoDismissBannerProps {
  message: string | null | undefined;
  status: 'error' | 'success' | 'warning' | 'info';
  onDismiss: () => void;
  durationMs?: number;
  role?: 'alert' | 'status';
  dismissLabel?: string;
  id?: string;
}

/**
 * Reusable animated alert/success banner that automatically disappears after a few seconds
 * while remaining manually dismissible. Automatically respects prefers-reduced-motion via
 * <MotionConfig reducedMotion="user">.
 */
export function AutoDismissBanner({
  message,
  status,
  onDismiss,
  durationMs = DEFAULT_BANNER_AUTO_DISMISS_MS,
  role,
  dismissLabel,
  id,
}: AutoDismissBannerProps) {
  const hasMessage = message !== null && message !== undefined && message.trim().length > 0;

  useEffect(() => {
    if (!hasMessage) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      onDismiss();
    }, durationMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [hasMessage, message, durationMs, onDismiss]);

  const effectiveRole = role ?? (status === 'error' || status === 'warning' ? 'alert' : 'status');
  const effectiveDismissLabel =
    dismissLabel ?? (status === 'success' ? 'Dismiss notification' : 'Dismiss message');

  return (
    <AnimatePresence initial={false}>
      {hasMessage ? (
        <motion.div
          key={`${status}-${message}`}
          initial={{ opacity: 0, y: 6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, scale: 0.98 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        >
          <Banner
            id={id}
            status={status}
            role={effectiveRole}
            title={message}
            isDismissable
            dismissLabel={effectiveDismissLabel}
            onDismiss={onDismiss}
            collapsible={false}
          />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
