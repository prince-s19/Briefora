import { Blockquote } from '@astryxdesign/core/Blockquote';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { MatchType } from '@/shared/schemas';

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
  fuzzy: 'Close quote match (95%+ similar)',
  none: 'No verified quote match',
};

/**
 * Accessible Astryx block displaying a verified quote, match type, sentence/span info,
 * and click/keyboard jump control to highlight the span in the original request text.
 * Governing spec: BP §8.2, §9.1, §20.1, §20.2; Fig 5; docs/ui-brief.md.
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
      <Card
        variant="muted"
        padding={2}
        className="max-sm:border-0 max-sm:shadow-none"
        data-quote-match={matchType}
      >
        <HStack gap={2} align="center" wrap="wrap">
          <Icon icon="info" color="secondary" size="sm" />
          <Text type="supporting" color="secondary">
            No verified quote in original text ({MATCH_TYPE_LABEL[matchType]})
          </Text>
        </HStack>
      </Card>
    );
  }

  return (
    <Card
      variant={isActive ? 'green' : 'muted'}
      padding={2}
      className="max-sm:border-0 max-sm:shadow-none"
      data-quote-match={matchType}
    >
      <VStack gap={2}>
        <Blockquote>{quote}</Blockquote>

        <HStack gap={2} wrap="wrap" align="center">
          <Icon
            icon={matchType === 'exact' ? 'check' : 'info'}
            color={matchType === 'exact' ? 'green' : 'secondary'}
            size="xsm"
          />
          <Text type="supporting" color="secondary">
            {MATCH_TYPE_LABEL[matchType]}
            {sentenceNumber !== null ? ` · Sentence ${String(sentenceNumber)}` : ''}
            {` · Characters ${String(spanStart)}–${String(spanEnd)}`}
          </Text>
        </HStack>

        {onJumpToSpan ? (
          <HStack>
            <Button
              type="button"
              size="sm"
              variant={isActive ? 'primary' : 'secondary'}
              icon={<Icon icon={isActive ? 'check' : 'search'} size="sm" />}
              aria-pressed={isActive}
              aria-label={`Jump to quote in request (characters ${String(spanStart)} to ${String(spanEnd)})`}
              label={isActive ? 'Highlighted in request' : 'Jump to quote in request'}
              onClick={() => {
                onJumpToSpan(spanStart, spanEnd);
              }}
            />
          </HStack>
        ) : null}
      </VStack>
    </Card>
  );
}
