import type { MatchType } from '@/shared/schemas';

/* TODO(ui-brief): awaiting user instructions (AGENTS.md §2.9) */

export interface QuoteBlockProps {
  quote: string;
  matchType: MatchType;
  spanStart: number;
  spanEnd: number;
  sentenceNumber?: number | null;
  isActive?: boolean;
  onJumpToSpan?: (spanStart: number, spanEnd: number) => void;
}

const MATCH_TYPE_LABEL: Record<MatchType, string> = {
  exact: 'Exact quote match',
  fuzzy: 'Fuzzy quote match (>=95%)',
  none: 'No verified quote match',
};

/**
 * Neutral accessible block displaying a verified quote, match type, sentence/span info,
 * and click/keyboard jump control to highlight the span in the original request text.
 * Governing spec: BP §8.2, §9.1, §20.1; Fig 5; AGENTS.md §2.9, §2.10.
 */
export function QuoteBlock({
  quote,
  matchType,
  spanStart,
  spanEnd,
  sentenceNumber = null,
  isActive = false,
  onJumpToSpan,
}: QuoteBlockProps) {
  const hasVerifiedSpan =
    matchType !== 'none' && spanStart >= 0 && spanEnd > spanStart && quote.trim().length > 0;

  if (!hasVerifiedSpan) {
    return (
      <div data-quote-match={matchType}>
        <p>
          <span>No verified quote in original text</span> ({MATCH_TYPE_LABEL[matchType]})
        </p>
      </div>
    );
  }

  return (
    <div data-quote-match={matchType}>
      <blockquote>{quote}</blockquote>
      <p>
        <span>{MATCH_TYPE_LABEL[matchType]}</span>
        {sentenceNumber !== null ? <span> · Sentence {sentenceNumber}</span> : null}
        <span>
          {' '}
          · Characters {spanStart}–{spanEnd}
        </span>
      </p>
      {onJumpToSpan ? (
        <button
          type="button"
          aria-pressed={isActive}
          aria-label={`Jump to quote in request (characters ${String(spanStart)} to ${String(spanEnd)})`}
          onClick={() => {
            onJumpToSpan(spanStart, spanEnd);
          }}
        >
          {isActive ? 'Highlighted in request' : 'Jump to quote in request'}
        </button>
      ) : null}
    </div>
  );
}
