import { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Info,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import {
  applyConfidenceGate,
  type AnalyzeRequestResult,
  type ConfidenceGateDecision,
  type GatedClaim,
  type VerifierDropLogEntry,
} from '@/services/analysis';
import { isSystemProject, type switchProject } from '@/services/project';
import type { ClaimLabel } from '@/shared/schemas';
import { AnalysisInsightsCard } from '@/ui/components/AnalysisInsightsCard';
import {
  BentoPageHeader,
  BentoSectionCard,
  BentoStatTile,
  ScopeHealthBar,
  pluralize,
  type BentoTone,
} from '@/ui/components/BentoKit';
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
  auto_apply: 'High score (0.80+): Verified and applied',
  quick_check: 'Medium score (0.50–0.79): Quick check (accept or change)',
  manual_decision: 'Low score (<0.50): Manual decision required before brief',
  unscored: 'Not scored offline (local quote check only)',
};

const QUOTE_CHECK_INFOTIP =
  'Quote Check keeps a Confirmed label only when the quote matches the client’s original message exactly or at 95%+ similarity. Anything weaker is downgraded or dropped.';

const LABEL_TONE: Record<ClaimLabel, BentoTone> = {
  Confirmed: 'green',
  Unclear: 'amber',
  Missing: 'red',
};

function ClaimStatusIcon({ label }: { label: ClaimLabel }) {
  if (label === 'Confirmed') {
    return <CheckCircle2 size={18} aria-hidden="true" />;
  }
  if (label === 'Unclear') {
    return <AlertTriangle size={18} aria-hidden="true" />;
  }
  return <AlertCircle size={18} aria-hidden="true" />;
}

function ConfidenceIcon({ bucket }: { bucket: ConfidenceGateDecision }) {
  if (bucket === 'auto_apply') {
    return <ShieldCheck size={15} aria-hidden="true" />;
  }
  if (bucket === 'quick_check') {
    return <AlertTriangle size={15} aria-hidden="true" />;
  }
  if (bucket === 'manual_decision') {
    return <ShieldAlert size={15} aria-hidden="true" />;
  }
  return <Info size={15} aria-hidden="true" />;
}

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

/**
 * Calm, color-coded Claim Review workspace using BentoKit semantic cards, interactive
 * KPI filter tiles, ScopeHealthBar, active quote `<mark>` highlighting, vague-term
 * flags, and confidence gating controls.
 *
 * Governing spec: docs/ui-redesign-brief.md; BP §7 (F07-F10), §8.2, §9, §9.1, §11.1,
 * §19, §20.1, §20.2; Fig 4, Fig 5, Fig 10.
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
  const [showOriginalPanel, setShowOriginalPanel] = useState<boolean>(true);
  const [activeSpan, setActiveSpan] = useState<{ start: number; end: number } | null>(null);
  const [localResolvedClaimIds, setLocalResolvedClaimIds] = useState<Set<string>>(() => new Set());
  const [localLabelOverrides, setLocalLabelOverrides] = useState<Record<string, ClaimLabel>>({});
  const [jumpAnnouncement, setJumpAnnouncement] = useState<string | null>(null);

  const effectiveResolvedClaimIds = resolvedClaimIds ?? localResolvedClaimIds;
  const isStandalone = isSystemProject(project.id);

  useEffect(() => {
    setLabelFilter('all');
    setShowOriginalPanel(true);
    setActiveSpan(null);
    setLocalResolvedClaimIds(new Set());
    setLocalLabelOverrides({});
    setJumpAnnouncement(null);
  }, [analysis?.requestId]);

  if (analysis === null) {
    return (
      <section className="bento-page" aria-label={`Review Extracted Points — ${project.name}`}>
        <BentoPageHeader
          eyebrow="Quote Check"
          infoTip={QUOTE_CHECK_INFOTIP}
          title={`Review Extracted Points — ${project.name}`}
          subtitle="Every Confirmed point is backed by an exact quote from the client's original message."
          actions={
            onOpenChat ? (
              <Button
                type="button"
                variant="primary"
                icon={<MessageSquare size={16} aria-hidden="true" />}
                label="Go to Chat"
                onClick={onOpenChat}
              />
            ) : (
              <Button type="button" isDisabled label="Proceed to brief" />
            )
          }
        />
        <BentoSectionCard tone="neutral">
          <EmptyState
            title="No request analyzed yet"
            description="Go to Chat to paste, dictate, or upload a client request. Every confirmed point will be backed by a quote here."
            actions={
              onOpenChat ? (
                <Button
                  type="button"
                  variant="primary"
                  icon={<MessageSquare size={16} aria-hidden="true" />}
                  label="Open AI Chat"
                  onClick={onOpenChat}
                />
              ) : undefined
            }
          />
        </BentoSectionCard>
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

  function toggleFilter(target: ClaimLabel) {
    setLabelFilter((prev) => (prev === target ? 'all' : target));
  }

  function handleJumpToSpan(spanStart: number, spanEnd: number) {
    setShowOriginalPanel(true);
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
    <section className="bento-page" aria-label={`Review Extracted Points — ${project.name}`}>
      <BentoPageHeader
        eyebrow="Quote Check"
        infoTip={QUOTE_CHECK_INFOTIP}
        title={`Review Extracted Points — ${project.name}`}
        subtitle={
          analysis.aiUsed
            ? 'Reviewed with AI on masked text and verified against the original message on your device.'
            : (analysis.aiNotice ?? 'Checked offline against the original message (no AI used).')
        }
        badge={
          <Token
            size="sm"
            color={analysis.aiUsed ? 'blue' : 'yellow'}
            label={analysis.aiUsed ? 'AI (masked) + Quote Check' : 'Checked offline (no AI)'}
          />
        }
        actions={
          <HStack gap={2} wrap="wrap">
            <Button
              type="button"
              variant="secondary"
              aria-pressed={showOriginalPanel}
              icon={
                showOriginalPanel ? (
                  <EyeOff size={16} aria-hidden="true" />
                ) : (
                  <Eye size={16} aria-hidden="true" />
                )
              }
              label={showOriginalPanel ? 'Hide Original Request' : 'Original Request'}
              onClick={() => {
                setShowOriginalPanel((prev) => !prev);
              }}
            />
            {isStandalone ? (
              <Button
                type="button"
                variant="primary"
                isDisabled={!canProceed}
                aria-describedby={!canProceed ? manualNoticeId : undefined}
                icon={<ArrowRight size={16} aria-hidden="true" />}
                label="Proceed to brief"
                onClick={onProceedToBrief}
              />
            ) : null}
          </HStack>
        }
      />

      <div className="bento-grid-3" role="group" aria-label="Filter claims by label">
        <div
          className={
            labelFilter === 'Confirmed'
              ? 'rounded-2xl ring-2 ring-emerald-600 ring-offset-2 dark:ring-emerald-400 dark:ring-offset-zinc-950'
              : ''
          }
        >
          <BentoStatTile
            tone="green"
            label="Confirmed"
            value={labelCounts.Confirmed}
            hint={
              labelFilter === 'Confirmed'
                ? 'Active filter · Click to show all'
                : 'Verified quote · Click to filter'
            }
            icon={<CheckCircle2 size={18} aria-hidden="true" />}
            onClick={() => {
              toggleFilter('Confirmed');
            }}
          />
        </div>
        <div
          className={
            labelFilter === 'Unclear'
              ? 'rounded-2xl ring-2 ring-amber-600 ring-offset-2 dark:ring-amber-400 dark:ring-offset-zinc-950'
              : ''
          }
        >
          <BentoStatTile
            tone="amber"
            label="Unclear"
            value={labelCounts.Unclear}
            hint={
              labelFilter === 'Unclear'
                ? 'Active filter · Click to show all'
                : 'Needs detail · Click to filter'
            }
            icon={<AlertTriangle size={18} aria-hidden="true" />}
            onClick={() => {
              toggleFilter('Unclear');
            }}
          />
        </div>
        <div
          className={
            labelFilter === 'Missing'
              ? 'rounded-2xl ring-2 ring-red-600 ring-offset-2 dark:ring-red-400 dark:ring-offset-zinc-950'
              : ''
          }
        >
          <BentoStatTile
            tone="red"
            label="Missing"
            value={labelCounts.Missing}
            hint={
              labelFilter === 'Missing'
                ? 'Active filter · Click to show all'
                : 'Not mentioned · Click to filter'
            }
            icon={<AlertCircle size={18} aria-hidden="true" />}
            onClick={() => {
              toggleFilter('Missing');
            }}
          />
        </div>
      </div>

      <AnalysisInsightsCard
        compact
        title="Quote Check Breakdown"
        subtitle={
          labelCounts.all > 0
            ? `${String(labelCounts.Confirmed)} of ${pluralize(labelCounts.all, 'point')} backed by an exact quote.`
            : 'No extracted points yet.'
        }
        confirmed={labelCounts.Confirmed}
        unclear={labelCounts.Unclear}
        missing={labelCounts.Missing}
      />

      <BentoSectionCard tone="neutral" ariaLabel="Quote check summary and technical details">
        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
          <div className="min-w-0 flex-1">
            <ScopeHealthBar
              confirmed={labelCounts.Confirmed}
              unclear={labelCounts.Unclear}
              missing={labelCounts.Missing}
              label="Quote check ratio"
            />
          </div>
          {labelFilter !== 'all' ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              label={`Show all (${String(labelCounts.all)})`}
              onClick={() => {
                setLabelFilter('all');
              }}
            />
          ) : null}
        </HStack>

        <Collapsible defaultIsOpen={false} trigger="Technical verification & score details">
          <VStack gap={3}>
            <HStack gap={2} wrap="wrap" vAlign="center" aria-label="Confidence gating summary">
              <Token
                size="sm"
                color="green"
                label={`Applied >=0.80: ${String(bucketGroups.auto_apply.length)}`}
              />
              <Token
                size="sm"
                color="yellow"
                label={`Quick check 0.50–0.79: ${String(bucketGroups.quick_check.length)}`}
              />
              <Token
                size="sm"
                color={unresolvedManualCount > 0 ? 'red' : 'gray'}
                label={`Manual <0.50: ${String(bucketGroups.manual_decision.length)} (${String(unresolvedManualCount)} left)`}
              />
              <Token
                size="sm"
                color="gray"
                label={`Not scored offline: ${String(bucketGroups.unscored.length)}`}
              />
            </HStack>

            {analysis.dropLog.length > 0 ? (
              <VStack gap={1}>
                <Text type="supporting" color="secondary">
                  {`Quote Check downgraded or dropped ${pluralize(analysis.dropLog.length, 'entry', 'entries')}:`}
                </Text>
                <List hasDividers edge="flush">
                  {analysis.dropLog.map((entry, idx) => (
                    <ListItem
                      key={`drop-${String(idx)}`}
                      label={entry.point}
                      description={`${entry.originalLabel} -> ${entry.resultingLabel} (${entry.reason})`}
                    />
                  ))}
                </List>
              </VStack>
            ) : (
              <Text type="supporting" color="secondary">
                No quotes were downgraded or dropped during Quote Check.
              </Text>
            )}
          </VStack>
        </Collapsible>
      </BentoSectionCard>

      {!canProceed ? (
        <Banner
          status="error"
          role="alert"
          id={manualNoticeId}
          title={`${pluralize(unresolvedManualCount, 'low-confidence (< 0.50) point')} ${unresolvedManualCount === 1 ? 'requires' : 'require'} a manual decision before proceeding to the brief.`}
        />
      ) : null}

      <div
        className={
          showOriginalPanel
            ? 'grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]'
            : 'grid grid-cols-1 gap-5'
        }
      >
        {showOriginalPanel ? (
          <div className="lg:sticky lg:top-4">
            <BentoSectionCard
              tone="neutral"
              title="Original request text"
              description="Click “Jump to quote” on any claim card to highlight its exact source span."
              icon={<FileText size={18} aria-hidden="true" />}
            >
              {jumpAnnouncement !== null ? (
                <Banner status="info" role="status" aria-live="polite" title={jumpAnnouncement} />
              ) : null}

              <div className="rounded-lg bg-zinc-50 p-3 sm:rounded-xl sm:border sm:border-zinc-200 sm:p-4 dark:bg-zinc-900/70 sm:dark:border-zinc-800">
                <pre className="m-0 whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-zinc-900 dark:text-zinc-100">
                  {highlightSegments.map((segment, index) =>
                    segment.highlighted ? (
                      <mark
                        key={`seg-${String(index)}`}
                        ref={activeMarkRef}
                        tabIndex={-1}
                        aria-label="Selected quote span"
                        className="rounded bg-amber-200 px-1 py-0.5 text-amber-950 ring-1 ring-amber-500/70 dark:bg-amber-500/35 dark:text-amber-100 dark:ring-amber-400/70"
                      >
                        {segment.text}
                      </mark>
                    ) : (
                      segment.text
                    ),
                  )}
                </pre>
              </div>

              {hasMaskedDiff ? (
                <Collapsible
                  defaultIsOpen={false}
                  trigger="Masked request text (personal details removed before AI)"
                >
                  <div className="mt-2 rounded-lg bg-zinc-50 p-2.5 sm:rounded-xl sm:border sm:border-zinc-200 sm:p-3 dark:bg-zinc-900/70 sm:dark:border-zinc-800">
                    <pre className="m-0 whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-zinc-800 dark:text-zinc-200">
                      {analysis.maskedText}
                    </pre>
                  </div>
                </Collapsible>
              ) : null}
            </BentoSectionCard>
          </div>
        ) : null}

        <section aria-labelledby="extracted-points-heading" className="min-w-0">
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
              <HStack gap={2} vAlign="center">
                <h2 id="extracted-points-heading" className="bento-section-title m-0">
                  Extracted points
                </h2>
                <Badge label={filteredClaims.length} />
              </HStack>
              {labelFilter !== 'all' ? (
                <Token size="sm" color="gray" label={`Filtered: ${labelFilter}`} />
              ) : null}
            </HStack>

            {filteredClaims.length === 0 ? (
              <BentoSectionCard tone="neutral">
                <EmptyState
                  isCompact
                  title="No matching points"
                  description="No points match the selected label filter."
                  actions={
                    labelFilter !== 'all' ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        label="Show all points"
                        onClick={() => {
                          setLabelFilter('all');
                        }}
                      />
                    ) : undefined
                  }
                />
              </BentoSectionCard>
            ) : (
              <div className="flex flex-col gap-4">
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
                    <article
                      key={claim.id}
                      aria-label={claim.point}
                      className={`bento-card bento-tone-${LABEL_TONE[claim.label]}`}
                    >
                      <HStack hAlign="between" vAlign="start" gap={2} wrap="wrap">
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <span className="bento-icon-chip">
                            <ClaimStatusIcon label={claim.label} />
                          </span>
                          <LabelBadge label={claim.label} />
                          <h3 className="m-0 text-base font-bold leading-snug">{claim.point}</h3>
                        </HStack>
                        {claim.slot !== undefined ? (
                          <Token size="sm" color="gray" label={`Category: ${claim.slot}`} />
                        ) : null}
                      </HStack>

                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <ConfidenceIcon bucket={bucket} />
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

                      <p className="m-0 text-sm leading-relaxed">
                        <strong className="font-semibold">Reason:</strong> {claim.reason}
                      </p>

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
                    </article>
                  );
                })}
              </div>
            )}
          </VStack>
        </section>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <Text type="supporting" color="secondary">
          {canProceed
            ? `${String(labelCounts.Confirmed)} confirmed · ${String(labelCounts.Unclear)} unclear · ${String(labelCounts.Missing)} missing`
            : `${pluralize(unresolvedManualCount, 'manual decision')} remaining before brief.`}
        </Text>
        <Button
          type="button"
          variant="primary"
          isDisabled={!canProceed}
          icon={<ArrowRight size={16} aria-hidden="true" />}
          label="Continue to brief"
          onClick={onProceedToBrief}
        />
      </footer>
    </section>
  );
}
