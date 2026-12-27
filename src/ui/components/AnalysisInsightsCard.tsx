import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { InfoTip } from '@astryxdesign/core/InfoTip';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { DonutChart, type DonutChartSegment } from '@/components/ui/donut-chart';
import { ThermalDial } from '@/components/ui/thermal-dial';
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
 * Clean Meta Astryx analysis card pairing:
 * - Interactive Donut Chart (Confirmed / Unclear / Missing breakdown)
 * - ONE live Thermal Dial automatically turning & shifting color (Low -> Medium -> High)
 */
export function AnalysisInsightsCard({
  title = 'Quote Check Breakdown',
  subtitle,
  confirmed,
  unclear,
  missing,
  compact = false,
  denominatorLabel,
}: AnalysisInsightsCardProps) {
  const [hovered, setHovered] = useState<DonutChartSegment | null>(null);

  const total = confirmed + unclear + missing;
  const confirmedPct = total === 0 ? 0 : Math.round((confirmed / total) * 100);
  const isChecklistContext =
    denominatorLabel !== undefined
      ? denominatorLabel.toLowerCase().includes('checklist')
      : (subtitle?.toLowerCase().includes('checklist') ?? false);
  const resolvedSubtitle =
    subtitle ??
    (total === 0
      ? 'Add a client request to see how many points are backed by an exact quote.'
      : `${String(confirmed)} of ${pluralize(total, 'point')} backed by an exact quote.`);

  const chartData = useMemo<DonutChartSegment[]>(
    () => [
      { value: confirmed, color: '#16a34a', label: 'Confirmed' },
      { value: unclear, color: '#d97706', label: 'Unclear' },
      { value: missing, color: '#dc2626', label: 'Missing' },
    ],
    [confirmed, unclear, missing],
  );

  const displayLabel = hovered?.label ?? 'Total Points';
  const displayValue = hovered ? hovered.value : total;
  const displayPct = hovered
    ? total === 0
      ? 0
      : Math.round((hovered.value / total) * 100)
    : confirmedPct;

  const levelText =
    total === 0
      ? 'No points yet'
      : confirmedPct < 35
        ? 'Low — clarify missing details'
        : confirmedPct < 70
          ? 'Medium — review unclear points'
          : 'High — ready to quote';

  const dialUnitPhrase = isChecklistContext
    ? `${pluralize(total, 'checklist item')} ready`
    : `${pluralize(total, 'point')} backed by an exact quote`;

  return (
    <Card padding={4} variant="default">
      <VStack gap={4} width="100%">
        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
          <VStack gap={0.5}>
            <HStack gap={1.5} vAlign="center">
              <Heading level={3}>{title}</Heading>
              <InfoTip
                size="xsm"
                label={`About ${title}`}
                content={
                  isChecklistContext
                    ? `Shows how many deliverables checklist items are confirmed (${String(confirmed)} of ${String(total)}).`
                    : `Shows how many extracted points are backed by an exact quote or 95%+ match (${String(confirmed)} of ${String(total)}).`
                }
              />
            </HStack>
            <Text type="supporting" color="secondary">
              {resolvedSubtitle}
            </Text>
          </VStack>
          <HStack gap={3} wrap="wrap">
            {chartData.map((seg) => (
              <HStack key={seg.label} gap={1.5} vAlign="center">
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '9999px',
                    backgroundColor: seg.color,
                    display: 'inline-block',
                  }}
                />
                <Text type="supporting" color="secondary">
                  {seg.label}: <strong>{seg.value}</strong>
                </Text>
              </HStack>
            ))}
          </HStack>
        </HStack>

        <Divider />

        <div className="flex flex-wrap items-center justify-around gap-8 py-2">
          <div className="flex flex-col items-center">
            <DonutChart
              data={chartData}
              totalValue={Math.max(1, total)}
              size={compact ? 176 : 204}
              strokeWidth={compact ? 19 : 22}
              onSegmentHover={setHovered}
              centerContent={
                <AnimatePresence mode="wait">
                  <motion.div
                    key={displayLabel}
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={{ duration: 0.16 }}
                    className="flex flex-col items-center justify-center"
                  >
                    <span className="text-[11px] font-medium text-secondary">{displayLabel}</span>
                    <span className="text-3xl font-bold tabular-nums leading-tight">
                      {displayValue}
                    </span>
                    <span className="text-[11px] tabular-nums text-secondary">
                      {hovered
                        ? `${String(displayPct)}%`
                        : `${String(displayPct)}% ${isChecklistContext ? 'ready' : 'quoted'}`}
                    </span>
                  </motion.div>
                </AnimatePresence>
              }
            />
          </div>

          <ThermalDial
            value={confirmedPct}
            size={compact ? 210 : 244}
            sublabel={
              total === 0
                ? isChecklistContext
                  ? '0 of 0 checklist items ready'
                  : '0 of 0 points backed by an exact quote'
                : `${String(confirmed)} of ${dialUnitPhrase} · ${levelText}`
            }
          />
        </div>
      </VStack>
    </Card>
  );
}
