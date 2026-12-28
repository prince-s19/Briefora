import { Card } from '@astryxdesign/core/Card';
import { InfoTip } from '@astryxdesign/core/InfoTip';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { pluralize } from '@/ui/components/BentoKit';

export interface AnalysisInsightsCardProps {
  title?: string;
  subtitle?: string;
  confirmed: number;
  unclear: number;
  missing: number;
  compact?: boolean;
  denominatorLabel?: string;
}

/**
 * Single compact segmented readiness bar (UX-02):
 * Displays one canonical percentage and proportional green / amber / neutral segments
 * without duplicate charts or conflicting percentages.
 */
export function AnalysisInsightsCard({
  title = 'Readiness Summary',
  subtitle,
  confirmed,
  unclear,
  missing,
  denominatorLabel,
}: AnalysisInsightsCardProps) {
  const total = confirmed + unclear + missing;
  const confirmedPct = total === 0 ? 0 : Math.round((confirmed / total) * 100);
  const isChecklistContext =
    denominatorLabel !== undefined
      ? denominatorLabel.toLowerCase().includes('checklist')
      : (subtitle?.toLowerCase().includes('checklist') ?? false);

  const summaryLine =
    total === 0
      ? 'Add a client request to see what is confirmed and what needs detail.'
      : `${String(confirmed)} of ${pluralize(total, 'detail')} confirmed · ${String(unclear)} need detail · ${String(missing)} not mentioned`;

  const confirmedWidth = total === 0 ? 0 : (confirmed / total) * 100;
  const unclearWidth = total === 0 ? 0 : (unclear / total) * 100;
  const missingWidth = Math.max(0, 100 - confirmedWidth - unclearWidth);

  return (
    <Card padding={4} variant="default">
      <VStack gap={3} width="100%">
        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
          <VStack gap={0.5}>
            <HStack gap={1.5} vAlign="center">
              <Heading level={3}>{title}</Heading>
              <InfoTip
                size="xsm"
                label={`About ${title}`}
                content={
                  isChecklistContext
                    ? `Shows how many checklist details are confirmed (${String(confirmed)} of ${String(total)}).`
                    : `Shows how many details are confirmed with quotes (${String(confirmed)} of ${String(total)}).`
                }
              />
            </HStack>
            <Text type="supporting" color="secondary">
              {subtitle ?? summaryLine}
            </Text>
          </VStack>

          <Text weight="semibold" className="tabular-nums">
            {String(confirmedPct)}% ready
          </Text>
        </HStack>

        <div
          className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface"
          role="img"
          aria-label={summaryLine}
        >
          {confirmedWidth > 0 ? (
            <div style={{ width: `${String(confirmedWidth)}%`, backgroundColor: '#16a34a' }} />
          ) : null}
          {unclearWidth > 0 ? (
            <div style={{ width: `${String(unclearWidth)}%`, backgroundColor: '#d97706' }} />
          ) : null}
          {missingWidth > 0 ? (
            <div style={{ width: `${String(missingWidth)}%`, backgroundColor: '#cbd5e1' }} />
          ) : null}
        </div>

        <HStack gap={3} wrap="wrap">
          <HStack gap={1.5} vAlign="center">
            <span
              className="inline-block size-2 rounded-full"
              style={{ backgroundColor: '#16a34a' }}
              aria-hidden="true"
            />
            <Text type="supporting" color="secondary">
              Confirmed: <strong>{confirmed}</strong>
            </Text>
          </HStack>
          <HStack gap={1.5} vAlign="center">
            <span
              className="inline-block size-2 rounded-full"
              style={{ backgroundColor: '#d97706' }}
              aria-hidden="true"
            />
            <Text type="supporting" color="secondary">
              Needs detail: <strong>{unclear}</strong>
            </Text>
          </HStack>
          <HStack gap={1.5} vAlign="center">
            <span
              className="inline-block size-2 rounded-full"
              style={{ backgroundColor: '#94a3b8' }}
              aria-hidden="true"
            />
            <Text type="supporting" color="secondary">
              Not mentioned: <strong>{missing}</strong>
            </Text>
          </HStack>
        </HStack>
      </VStack>
    </Card>
  );
}
