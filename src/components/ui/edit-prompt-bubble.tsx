import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, ChevronLeft, ChevronRight, Copy, Pencil } from 'lucide-react';
import './edit-prompt.css';

export interface EditPromptBubbleProps {
  /** Current text of the sent user prompt. */
  text: string;
  /** Optional version history of this prompt (oldest -> newest). */
  versions?: readonly string[];
  /** Currently viewed version index. */
  activeVersionIndex?: number;
  /** Switch displayed prompt version. */
  onSelectVersion?: (index: number) => void;
  /** Called when the user saves an edited prompt and wants to resend/re-analyze. */
  onSaveAndResend: (newText: string) => void;
  /** Disables edit while the assistant is busy analyzing. */
  disabled?: boolean;
}

const MORPH = { type: 'spring' as const, bounce: 0.14, duration: 0.36 };

/**
 * In-place morphing prompt editor adapted from pinui.xyz Edit Prompt.
 * Lets users edit a sent prompt directly inside its chat bubble without touching the chat bar.
 */
export function EditPromptBubble({
  text,
  versions,
  activeVersionIndex,
  onSelectVersion,
  onSaveAndResend,
  disabled = false,
}: EditPromptBubbleProps) {
  const reduce = useReducedMotion();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (editing && textareaRef.current) {
      const el = textareaRef.current;
      el.style.height = 'auto';
      el.style.height = `${String(Math.min(el.scrollHeight, 240))}px`;
    }
  }, [editing, draft]);

  const trimmed = draft.trim();
  const canSave = trimmed.length > 0 && trimmed !== text.trim();
  const totalVersions = versions?.length ?? 1;
  const activeIdx = activeVersionIndex ?? totalVersions - 1;

  const startEdit = () => {
    setDraft(text);
    setEditing(true);
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  };

  const handleSave = () => {
    if (!canSave) return;
    setEditing(false);
    onSaveAndResend(trimmed);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
    setCopied(true);
    window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
    }, 1500);
  };

  return (
    <div className="pedit-inline">
      {editing ? (
        <motion.div
          layout={!reduce}
          transition={reduce ? { duration: 0 } : MORPH}
          className="pedit-inline__editor"
        >
          <textarea
            ref={textareaRef}
            aria-label="Edit sent prompt"
            className="pedit-inline__field"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(false);
              } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                handleSave();
              }
            }}
          />
          <div className="pedit-inline__footer">
            <motion.button
              type="button"
              className="pedit-inline__btn"
              whileHover={reduce ? undefined : { scale: 1.02 }}
              whileTap={reduce ? undefined : { scale: 0.97 }}
              transition={reduce ? { duration: 0 } : MORPH}
              onClick={() => {
                setEditing(false);
              }}
            >
              Cancel
            </motion.button>
            <motion.button
              type="button"
              className="pedit-inline__btn pedit-inline__btn--primary"
              disabled={!canSave || disabled}
              whileHover={reduce ? undefined : { scale: 1.02 }}
              whileTap={reduce ? undefined : { scale: 0.97 }}
              transition={reduce ? { duration: 0 } : MORPH}
              onClick={handleSave}
            >
              Save &amp; resend
            </motion.button>
          </div>
        </motion.div>
      ) : (
        <>
          <p className="m-0 whitespace-pre-wrap break-words text-left">{text}</p>
          <div className="pedit-inline__actions">
            {totalVersions > 1 && onSelectVersion ? (
              <>
                <motion.button
                  type="button"
                  className="pedit-inline__icon"
                  aria-label="Previous prompt version"
                  disabled={activeIdx <= 0}
                  whileHover={reduce ? undefined : { scale: 1.02 }}
                  whileTap={reduce ? undefined : { scale: 0.97 }}
                  transition={reduce ? { duration: 0 } : MORPH}
                  onClick={() => {
                    onSelectVersion(Math.max(0, activeIdx - 1));
                  }}
                >
                  <ChevronLeft size={14} />
                </motion.button>
                <span className="pedit-inline__count">
                  {activeIdx + 1}/{totalVersions}
                </span>
                <motion.button
                  type="button"
                  className="pedit-inline__icon"
                  aria-label="Next prompt version"
                  disabled={activeIdx >= totalVersions - 1}
                  whileHover={reduce ? undefined : { scale: 1.02 }}
                  whileTap={reduce ? undefined : { scale: 0.97 }}
                  transition={reduce ? { duration: 0 } : MORPH}
                  onClick={() => {
                    onSelectVersion(Math.min(totalVersions - 1, activeIdx + 1));
                  }}
                >
                  <ChevronRight size={14} />
                </motion.button>
              </>
            ) : null}
            <motion.button
              type="button"
              className="pedit-inline__icon"
              aria-label="Copy prompt"
              title="Copy prompt"
              whileHover={reduce ? undefined : { scale: 1.02 }}
              whileTap={reduce ? undefined : { scale: 0.97 }}
              transition={reduce ? { duration: 0 } : MORPH}
              onClick={() => {
                void handleCopy();
              }}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
            </motion.button>
            <motion.button
              type="button"
              className="pedit-inline__icon"
              aria-label="Edit prompt"
              title="Edit prompt"
              disabled={disabled}
              whileHover={reduce ? undefined : { scale: 1.02 }}
              whileTap={reduce ? undefined : { scale: 0.97 }}
              transition={reduce ? { duration: 0 } : MORPH}
              onClick={startEdit}
            >
              <Pencil size={13} />
            </motion.button>
          </div>
        </>
      )}
    </div>
  );
}

export default EditPromptBubble;
