import { useEffect, useId, useRef, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import {
  applyConfidenceGate,
  type AnalyzeRequestResult,
  type ConfidenceGateDecision,
  type GatedClaim,
  type VerifierDropLogEntry,
} from '@/services/analysis';
import type { switchProject } from '@/services/project';
import type { ClaimLabel } from '@/shared/schemas';
import { LabelBadge } from '@/ui/components/LabelBadge';
import { QuoteBlock } from '@/ui/components/QuoteBlock';

type DecryptedProject = NonNullable<Awaited<ReturnType<typeof switchProject>>>;

export type LabelFilter = 'all' | ClaimLabel;

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

export interface ClaimLabelCounts {
  all: number;
  Confirmed: number;
  Unclear: number;
  Missing: number;
}

export type ConfidenceBucketGroups<T> = Record<ConfidenceGateDecision, T[]>;

export interface ReviewScreenProps {
  project: DecryptedProject;
  analysis: AnalyzeRequestResult | null;
  resolvedClaimIds?: ReadonlySet<string>;
  onResolveClaim?: (claimId: string) => void;
  onOverrideLabel?: (claimId: string, label: ClaimLabel) => void;
  onOpenChat?: () => void;
  onProceedToBrief: () => void;
}

/**
 * Splits request text into non-overlapping segments so the active `[spanStart, spanEnd]`
 * slice can be rendered inside a semantic `<mark>` element.
 */
export function buildHighlightSegments(
  text: string,
  spanStart: number | null,
  spanEnd: number | null,
): HighlightSegment[] {
  if (text.length === 0) {
    return [];
  }
  if (
    spanStart === null ||
    spanEnd === null ||
    !Number.isFinite(spanStart) ||
    !Number.isFinite(spanEnd) ||
    spanStart < 0 ||
    spanEnd <= spanStart ||
    spanStart >= text.length
  ) {
    return [{ text, highlighted: false }];
  }

  const safeEnd = Math.min(text.length, spanEnd);
  const segments: HighlightSegment[] = [];

  if (spanStart > 0) {
    segments.push({ text: text.slice(0, spanStart), highlighted: false });
  }
  segments.push({ text: text.slice(spanStart, safeEnd), highlighted: true });
  if (safeEnd < text.length) {
    segments.push({ text: text.slice(safeEnd), highlighted: false });
  }
  return segments;
}

/**
 * Counts claims per label (`all`, `Confirmed`, `Unclear`, `Missing`).
 */
export function countClaimLabels(claims: readonly Pick<GatedClaim, 'label'>[]): ClaimLabelCounts {
  const counts: ClaimLabelCounts = {
    all: claims.length,
    Confirmed: 0,
    Unclear: 0,
    Missing: 0,
  };
  for (const claim of claims) {
    counts[claim.label] += 1;
  }
  return counts;
}

/**
 * Filters claims by `'all'` or a specific `ClaimLabel`.
 */
export function filterClaimsByLabel<T extends Pick<GatedClaim, 'label'>>(
  claims: readonly T[],
  filter: LabelFilter,
): T[] {
  if (filter === 'all') {
    return [...claims];
  }
  return claims.filter((claim) => claim.label === filter);
}

/**
 * Resolves the BP §11.1 confidence gate bucket for a claim:
 * - `>= 0.80`: `auto_apply`
 * - `0.50..0.79`: `quick_check`
 * - `< 0.50`: `manual_decision`
 * - `null`: `unscored` (offline/unconfigured confidence service)
 */
export function getConfidenceBucket(
  claim: Pick<GatedClaim, 'confidence' | 'gate'>,
): ConfidenceGateDecision {
  if (claim.confidence === null) {
    return claim.gate;
  }
  return applyConfidenceGate(claim.confidence).decision;
}

/**
 * Groups claims into BP §11.1 confidence gating buckets.
 */
export function groupClaimsByConfidenceGate<T extends Pick<GatedClaim, 'confidence' | 'gate'>>(
  claims: readonly T[],
): ConfidenceBucketGroups<T> {
  const groups: ConfidenceBucketGroups<T> = {
    auto_apply: [],
    quick_check: [],
    manual_decision: [],
    unscored: [],
  };

  for (const claim of claims) {
    const bucket = getConfidenceBucket(claim);
    groups[bucket].push(claim);
  }
  return groups;
}

/**
 * Counts `< 0.50` (`manual_decision`) claims that have not yet received a freelancer decision.
 */
export function countUnresolvedManualDecisions(
  claims: readonly Pick<GatedClaim, 'id' | 'confidence' | 'gate'>[],
  resolvedIds: ReadonlySet<string>,
): number {
  let unresolved = 0;
  for (const claim of claims) {
    if (getConfidenceBucket(claim) === 'manual_decision' && !resolvedIds.has(claim.id)) {
      unresolved += 1;
    }
  }
  return unresolved;
}

const VAGUE_REASON_PATTERNS: readonly RegExp[] = [
  /quote contains vague or relative wording \(([^)]+)\)/i,
  /flagged vague\/relative wording:\s*([^;]+)/i,
];

/**
 * Extracts vague-word or relative-date flags associated with a claim from its reason
 * and matching verifier downgrade log entries.
 */
export function extractVagueTermFlags(
  claim: Pick<GatedClaim, 'reason' | 'quote'>,
  dropLog: readonly VerifierDropLogEntry[],
): string[] {
  const found = new Set<string>();

  const collectFromText = (text: string) => {
    for (const pattern of VAGUE_REASON_PATTERNS) {
      const match = pattern.exec(text);
      const rawTerms = match?.[1];
      if (rawTerms) {
        for (const term of rawTerms.split(',')) {
          const clean = term.trim();
          if (clean.length > 0) {
            found.add(clean);
          }
        }
      }
    }
  };

  collectFromText(claim.reason);
  for (const entry of dropLog) {
    if (entry.resultingLabel === 'Unclear' && entry.quote === claim.quote) {
      collectFromText(entry.reason);
    }
  }

  return Array.from(found);
}

/**
 * Computes a 1-based sentence number in `text` containing `spanStart`, or `null` if out of range.
 */
export function computeSentenceNumber(text: string, spanStart: number): number | null {
  if (spanStart < 0 || spanStart >= text.length) {
    return null;
  }
  const prefix = text.slice(0, spanStart);
  const boundaries = prefix.match(/[.!?।\n]+/g);
  return (boundaries ? boundaries.length : 0) + 1;
}

const CONFIDENCE_BUCKET_LABEL: Record<ConfidenceGateDecision, string> = {
  auto_apply: 'Confidence >= 0.80: Applied (verified)',
  quick_check: 'Confidence 0.50–0.79: Quick check (accept or change)',
  manual_decision: 'Confidence < 0.50: Manual decision required before brief',
  unscored: 'Confidence unscored (local verification only)',
};

function hasVerifiedQuote(
  claim: Pick<GatedClaim, 'match_type' | 'quote' | 'span_start' | 'span_end'>,
): boolean {
  return (
    claim.match_type !== 'none' &&
    claim.quote.trim().length > 0 &&
    claim.span_start >= 0 &&
    claim.span_end > claim.span_start
  );
}

function isLabelFilter(value: string): value is LabelFilter {
  return value === 'all' || value === 'Confirmed' || value === 'Unclear' || value === 'Missing';
}

/**
 * Accessible Astryx Review screen showing original request text alongside extracted claims,
 * label filter tabs, active quote `<mark>` highlighting, vague-term flags, and confidence gating controls.
 * Governing spec: BP §7 (F07-F10), §8.2, §9, §9.1, §11.1, §19, §20.1, §20.2; Fig 4, Fig 5, Fig 10; docs/ui-brief.md.
 */
export function ReviewScreen({
  project,
  analysis,
  resolvedClaimIds,
  onResolveClaim,
  onOverrideLabel,
  onOpenChat,
  onProceedToBrief,
}: ReviewScreenProps) {
  const manualNoticeId = useId();
  const activeMarkRef = useRef<HTMLElement | null>(null);

  const [labelFilter, setLabelFilter] = useState<LabelFilter>('all');
  const [activeSpan, setActiveSpan] = useState<{ start: number; end: number } | null>(null);
  const [localResolvedClaimIds, setLocalResolvedClaimIds] = useState<Set<string>>(() => new Set());
  const [localLabelOverrides, setLocalLabelOverrides] = useState<Record<string, ClaimLabel>>({});
  const [jumpAnnouncement, setJumpAnnouncement] = useState<string | null>(null);

  const effectiveResolvedClaimIds = resolvedClaimIds ?? localResolvedClaimIds;

  useEffect(() => {
    setLabelFilter('all');
    setActiveSpan(null);
    setLocalResolvedClaimIds(new Set());
    setLocalLabelOverrides({});
    setJumpAnnouncement(null);
  }, [analysis?.requestId]);

  if (analysis === null) {
    return (
      <section aria-labelledby="review-screen-heading">
        <VStack gap={4}>
          <Heading level={2} id="review-screen-heading">
            Review Extracted Points — {project.name}
          </Heading>
          <Card>
            <EmptyState
              title="No request analyzed yet"
              description="Go to Chat to paste, dictate, or upload a client request. Every confirmed point will be backed by a quote here."
              actions={
                onOpenChat ? (
                  <Button
                    type="button"
                    variant="primary"
                    icon={<Icon icon="upload" size="sm" />}
                    label="Go to Chat"
                    onClick={onOpenChat}
                  />
                ) : (
                  <Button type="button" isDisabled label="Proceed to brief" />
                )
              }
            />
          </Card>
        </VStack>
      </section>
    );
  }

  const effectiveClaims: GatedClaim[] = analysis.claims.map((claim) => {
    const overriddenLabel = localLabelOverrides[claim.id];
    if (overriddenLabel === undefined) {
      return claim;
    }
    return { ...claim, label: overriddenLabel };
  });

  const displayText =
    analysis.originalText.length > 0 ? analysis.originalText : analysis.maskedText;
  const hasMaskedDiff =
    analysis.maskedText.length > 0 && analysis.maskedText !== analysis.originalText;

  const labelCounts = countClaimLabels(effectiveClaims);
  const filteredClaims = filterClaimsByLabel(effectiveClaims, labelFilter);
  const bucketGroups = groupClaimsByConfidenceGate(effectiveClaims);
  const unresolvedManualCount = countUnresolvedManualDecisions(
    effectiveClaims,
    effectiveResolvedClaimIds,
  );
  const canProceed = unresolvedManualCount === 0;

  const highlightSegments = buildHighlightSegments(
    displayText,
    activeSpan?.start ?? null,
    activeSpan?.end ?? null,
  );

  function handleJumpToSpan(spanStart: number, spanEnd: number) {
    setActiveSpan({ start: spanStart, end: spanEnd });
    setJumpAnnouncement(
      `Highlighted quote in request from character ${String(spanStart)} to ${String(spanEnd)}.`,
    );
    requestAnimationFrame(() => {
      activeMarkRef.current?.scrollIntoView({ block: 'center' });
      activeMarkRef.current?.focus();
    });
  }

  function handleDecision(claim: GatedClaim, nextLabel: ClaimLabel) {
    if (nextLabel === 'Confirmed' && !hasVerifiedQuote(claim)) {
      return;
    }
    setLocalLabelOverrides((prev) => ({ ...prev, [claim.id]: nextLabel }));
    if (resolvedClaimIds === undefined) {
      setLocalResolvedClaimIds((prev) => {
        const next = new Set(prev);
        next.add(claim.id);
        return next;
      });
    }
    onResolveClaim?.(claim.id);
    onOverrideLabel?.(claim.id, nextLabel);
  }

  return (
    <section aria-labelledby="review-screen-heading">
      <VStack gap={5}>
        <Heading level={2} id="review-screen-heading">
          Review Extracted Points — {project.name}
        </Heading>

        <Banner
          status={analysis.aiUsed ? 'info' : 'warning'}
          role="status"
          aria-live="polite"
          title={
            analysis.aiUsed
              ? 'Reviewed with AI on masked text and verified on device with Quote-or-Drop.'
              : (analysis.aiNotice ?? 'Reviewed locally in rule-only mode with Quote-or-Drop.')
          }
        />

        <section aria-labelledby="confidence-summary-heading">
          <VStack gap={2}>
            <Heading level={3} id="confidence-summary-heading">
              Confidence gating summary
            </Heading>
            <Grid columns={{ minWidth: 180, max: 4 }} gap={3}>
              <Card variant="green" padding={3}>
                <HStack justify="between" align="center" gap={2}>
                  <Text type="supporting" weight="medium">
                    Applied (&gt;= 0.80)
                  </Text>
                  <Badge variant="success" label={bucketGroups.auto_apply.length} />
                </HStack>
              </Card>
              <Card variant="yellow" padding={3}>
                <HStack justify="between" align="center" gap={2}>
                  <Text type="supporting" weight="medium">
                    Quick check (0.50–0.79)
                  </Text>
                  <Badge variant="warning" label={bucketGroups.quick_check.length} />
                </HStack>
              </Card>
              <Card variant={unresolvedManualCount > 0 ? 'red' : 'muted'} padding={3}>
                <HStack justify="between" align="center" gap={2}>
                  <Text type="supporting" weight="medium">
                    Manual (&lt; 0.50, {String(unresolvedManualCount)} left)
                  </Text>
                  <Badge variant="error" label={bucketGroups.manual_decision.length} />
                </HStack>
              </Card>
              <Card variant="muted" padding={3}>
                <HStack justify="between" align="center" gap={2}>
                  <Text type="supporting" weight="medium">
                    Unscored (local)
                  </Text>
                  <Badge variant="neutral" label={bucketGroups.unscored.length} />
                </HStack>
              </Card>
            </Grid>
          </VStack>
        </section>

        <TabList
          role="tablist"
          aria-label="Filter claims by label"
          hasDivider
          value={labelFilter}
          onChange={(nextValue) => {
            if (isLabelFilter(nextValue)) {
              setLabelFilter(nextValue);
            }
          }}
        >
          <Tab value="all" label="All" endContent={<Badge label={labelCounts.all} />} />
          <Tab
            value="Confirmed"
            label="Confirmed"
            endContent={<Badge variant="success" label={labelCounts.Confirmed} />}
          />
          <Tab
            value="Unclear"
            label="Unclear"
            endContent={<Badge variant="warning" label={labelCounts.Unclear} />}
          />
          <Tab
            value="Missing"
            label="Missing"
            endContent={<Badge variant="error" label={labelCounts.Missing} />}
          />
        </TabList>

        <Grid columns={{ minWidth: 300, max: 2 }} gap={4} align="start">
          <section aria-labelledby="original-request-heading">
            <Card>
              <VStack gap={3}>
                <Heading level={3} id="original-request-heading">
                  Original request text
                </Heading>

                {jumpAnnouncement !== null ? (
                  <Banner status="info" role="status" aria-live="polite" title={jumpAnnouncement} />
                ) : null}

                <Card variant="muted" padding={3}>
                  <pre className="m-0 whitespace-pre-wrap break-words font-sans text-sm">
                    {highlightSegments.map((segment, index) =>
                      segment.highlighted ? (
                        <mark
                          key={`seg-${String(index)}`}
                          ref={activeMarkRef}
                          tabIndex={-1}
                          aria-label="Selected quote span"
                        >
                          {segment.text}
                        </mark>
                      ) : (
                        segment.text
                      ),
                    )}
                  </pre>
                </Card>

                {hasMaskedDiff ? (
                  <Collapsible
                    defaultIsOpen={false}
                    trigger="Masked request text (PII removed before any AI call)"
                  >
                    <Card variant="muted" padding={3}>
                      <pre className="m-0 whitespace-pre-wrap break-words font-sans text-sm">
                        {analysis.maskedText}
                      </pre>
                    </Card>
                  </Collapsible>
                ) : null}
              </VStack>
            </Card>
          </section>

          <section aria-labelledby="extracted-points-heading">
            <VStack gap={3}>
              <HStack gap={2} align="center">
                <Heading level={3} id="extracted-points-heading">
                  Extracted points
                </Heading>
                <Badge label={filteredClaims.length} />
              </HStack>

              {filteredClaims.length === 0 ? (
                <Card>
                  <EmptyState
                    isCompact
                    title="No matching points"
                    description="No points match the selected label filter."
                  />
                </Card>
              ) : (
                <VStack gap={3}>
                  {filteredClaims.map((claim) => {
                    const bucket = getConfidenceBucket(claim);
                    const isResolved = effectiveResolvedClaimIds.has(claim.id);
                    const vagueFlags = extractVagueTermFlags(claim, analysis.dropLog);
                    const quoteVerified = hasVerifiedQuote(claim);
                    const isActive =
                      activeSpan !== null &&
                      activeSpan.start === claim.span_start &&
                      activeSpan.end === claim.span_end;
                    const sentenceNumber =
                      claim.span_start >= 0
                        ? computeSentenceNumber(displayText, claim.span_start)
                        : null;

                    return (
                      <Card key={claim.id}>
                        <article aria-label={claim.point}>
                          <VStack gap={3}>
                            <HStack gap={2} align="center" wrap="wrap">
                              <LabelBadge label={claim.label} />
                              <Text weight="semibold">{claim.point}</Text>
                              {claim.slot !== undefined ? (
                                <Token size="sm" color="gray" label={`Slot: ${claim.slot}`} />
                              ) : null}
                            </HStack>

                            <HStack gap={2} align="center" wrap="wrap">
                              <Icon
                                icon={
                                  bucket === 'auto_apply'
                                    ? 'check'
                                    : bucket === 'quick_check'
                                      ? 'warning'
                                      : bucket === 'manual_decision'
                                        ? 'error'
                                        : 'info'
                                }
                                color={
                                  bucket === 'auto_apply'
                                    ? 'green'
                                    : bucket === 'quick_check'
                                      ? 'warning'
                                      : bucket === 'manual_decision'
                                        ? 'error'
                                        : 'secondary'
                                }
                                size="xsm"
                              />
                              <Text type="supporting" color="secondary">
                                {CONFIDENCE_BUCKET_LABEL[bucket]}
                                {claim.confidence !== null
                                  ? ` (score: ${claim.confidence.toFixed(2)})`
                                  : ''}
                                {bucket === 'manual_decision' || bucket === 'quick_check'
                                  ? ` · ${isResolved ? 'Decision recorded' : 'Needs your review'}`
                                  : ''}
                              </Text>
                            </HStack>

                            <Text>Reason: {claim.reason}</Text>

                            {vagueFlags.length > 0 ? (
                              <Banner
                                status="warning"
                                role="note"
                                title="Vague or relative terms flagged"
                                description={vagueFlags.join(', ')}
                              />
                            ) : null}

                            <QuoteBlock
                              quote={claim.quote}
                              matchType={claim.match_type}
                              spanStart={claim.span_start}
                              spanEnd={claim.span_end}
                              sentenceNumber={sentenceNumber}
                              isActive={isActive}
                              onJumpToSpan={handleJumpToSpan}
                            />

                            <HStack
                              role="group"
                              aria-label={`Review actions for ${claim.point}`}
                              gap={2}
                              wrap="wrap"
                            >
                              {bucket === 'quick_check' || bucket === 'manual_decision' ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="primary"
                                  isDisabled={claim.label === 'Confirmed' && !quoteVerified}
                                  label={`Accept as ${claim.label}`}
                                  onClick={() => {
                                    handleDecision(claim, claim.label);
                                  }}
                                />
                              ) : null}

                              {quoteVerified ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={claim.label === 'Confirmed' ? 'primary' : 'secondary'}
                                  aria-pressed={claim.label === 'Confirmed'}
                                  label="Set Confirmed"
                                  onClick={() => {
                                    handleDecision(claim, 'Confirmed');
                                  }}
                                />
                              ) : null}

                              <Button
                                type="button"
                                size="sm"
                                variant={claim.label === 'Unclear' ? 'primary' : 'secondary'}
                                aria-pressed={claim.label === 'Unclear'}
                                label="Set Unclear"
                                onClick={() => {
                                  handleDecision(claim, 'Unclear');
                                }}
                              />

                              <Button
                                type="button"
                                size="sm"
                                variant={claim.label === 'Missing' ? 'primary' : 'secondary'}
                                aria-pressed={claim.label === 'Missing'}
                                label="Set Missing"
                                onClick={() => {
                                  handleDecision(claim, 'Missing');
                                }}
                              />
                            </HStack>
                          </VStack>
                        </article>
                      </Card>
                    );
                  })}
                </VStack>
              )}
            </VStack>
          </section>
        </Grid>

        {analysis.dropLog.length > 0 ? (
          <Card>
            <Collapsible
              defaultIsOpen={false}
              trigger={`Quote-or-Drop verifier log (${String(analysis.dropLog.length)} entries)`}
            >
              <List hasDividers edge="flush">
                {analysis.dropLog.map((entry, idx) => (
                  <ListItem
                    key={`drop-${String(idx)}`}
                    label={entry.point}
                    description={`${entry.originalLabel} -> ${entry.resultingLabel} (${entry.reason})`}
                  />
                ))}
              </List>
            </Collapsible>
          </Card>
        ) : null}

        <footer>
          <VStack gap={3}>
            {!canProceed ? (
              <Banner
                status="error"
                role="alert"
                id={manualNoticeId}
                title={`${String(unresolvedManualCount)} low-confidence (< 0.50) claim(s) require a manual decision before proceeding to the brief.`}
              />
            ) : null}
            <HStack>
              <Button
                type="button"
                variant="primary"
                isDisabled={!canProceed}
                aria-describedby={!canProceed ? manualNoticeId : undefined}
                label="Proceed to brief"
                onClick={onProceedToBrief}
              />
            </HStack>
          </VStack>
        </footer>
      </VStack>
    </section>
  );
}
