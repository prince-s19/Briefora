import { useEffect, useId, useRef, useState } from 'react';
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

/* TODO(ui-brief): awaiting user instructions (AGENTS.md §2.9) */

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

/**
 * Neutral accessible Review screen showing original request text alongside extracted claims,
 * label filters, active quote `<mark>` highlighting, vague-term flags, and confidence gating controls.
 * Governing spec: BP §7 (F07-F10), §8.2, §9, §9.1, §11.1, §19, §20.1; Fig 4, Fig 5, Fig 10; AGENTS.md §2.9, §2.10.
 */
export function ReviewScreen({
  project,
  analysis,
  resolvedClaimIds,
  onResolveClaim,
  onOverrideLabel,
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
        <h2 id="review-screen-heading">Review Extracted Points — {project.name}</h2>
        <p role="status">
          No request has been analyzed yet. Paste or upload a client request first.
        </p>
        <button type="button" disabled>
          Proceed to brief
        </button>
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
      <h2 id="review-screen-heading">Review Extracted Points — {project.name}</h2>

      <p role="status" aria-live="polite">
        {analysis.aiUsed
          ? 'Reviewed with AI on masked text and verified on device with Quote-or-Drop.'
          : (analysis.aiNotice ?? 'Reviewed locally in rule-only mode with Quote-or-Drop.')}
      </p>

      <section aria-labelledby="confidence-summary-heading">
        <h3 id="confidence-summary-heading">Confidence gating summary</h3>
        <ul>
          <li>Applied (&gt;= 0.80): {bucketGroups.auto_apply.length}</li>
          <li>Quick check (0.50–0.79): {bucketGroups.quick_check.length}</li>
          <li>
            Manual decision required (&lt; 0.50): {bucketGroups.manual_decision.length} (
            {unresolvedManualCount} remaining)
          </li>
          <li>Unscored (offline / unconfigured): {bucketGroups.unscored.length}</li>
        </ul>
      </section>

      <div role="group" aria-label="Filter claims by label">
        {(['all', 'Confirmed', 'Unclear', 'Missing'] as const).map((filterOption) => (
          <button
            key={filterOption}
            type="button"
            aria-pressed={labelFilter === filterOption}
            onClick={() => {
              setLabelFilter(filterOption);
            }}
          >
            {filterOption === 'all' ? 'All' : filterOption} ({labelCounts[filterOption]})
          </button>
        ))}
      </div>

      {/* TODO(ui-brief): awaiting user instructions for side-by-side desktop / stacked mobile layout (BP §8.2, §19.1) */}
      <div>
        <section aria-labelledby="original-request-heading">
          <h3 id="original-request-heading">Original request text</h3>
          {jumpAnnouncement !== null ? (
            <p role="status" aria-live="polite">
              {jumpAnnouncement}
            </p>
          ) : null}
          <pre>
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
                <span key={`seg-${String(index)}`}>{segment.text}</span>
              ),
            )}
          </pre>

          {hasMaskedDiff ? (
            <details>
              <summary>Masked request text (PII removed before any AI call)</summary>
              <pre>{analysis.maskedText}</pre>
            </details>
          ) : null}
        </section>

        <section aria-labelledby="extracted-points-heading">
          <h3 id="extracted-points-heading">Extracted points ({filteredClaims.length})</h3>

          {filteredClaims.length === 0 ? (
            <p>No points match the selected filter.</p>
          ) : (
            <ul>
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
                  <li key={claim.id}>
                    <article aria-label={claim.point}>
                      <p>
                        <LabelBadge label={claim.label} /> <strong>{claim.point}</strong>
                        {claim.slot !== undefined ? <span> · Slot: {claim.slot}</span> : null}
                      </p>

                      <p>
                        <span>{CONFIDENCE_BUCKET_LABEL[bucket]}</span>
                        {claim.confidence !== null ? (
                          <span> (score: {claim.confidence.toFixed(2)})</span>
                        ) : null}
                        {bucket === 'manual_decision' || bucket === 'quick_check' ? (
                          <span> · {isResolved ? 'Decision recorded' : 'Needs your review'}</span>
                        ) : null}
                      </p>

                      <p>Reason: {claim.reason}</p>

                      {vagueFlags.length > 0 ? (
                        <p role="note">Vague or relative terms flagged: {vagueFlags.join(', ')}</p>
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

                      <div role="group" aria-label={`Review actions for ${claim.point}`}>
                        {bucket === 'quick_check' || bucket === 'manual_decision' ? (
                          <button
                            type="button"
                            disabled={claim.label === 'Confirmed' && !quoteVerified}
                            onClick={() => {
                              handleDecision(claim, claim.label);
                            }}
                          >
                            Accept as {claim.label}
                          </button>
                        ) : null}

                        {quoteVerified ? (
                          <button
                            type="button"
                            aria-pressed={claim.label === 'Confirmed'}
                            onClick={() => {
                              handleDecision(claim, 'Confirmed');
                            }}
                          >
                            Set Confirmed
                          </button>
                        ) : null}

                        <button
                          type="button"
                          aria-pressed={claim.label === 'Unclear'}
                          onClick={() => {
                            handleDecision(claim, 'Unclear');
                          }}
                        >
                          Set Unclear
                        </button>

                        <button
                          type="button"
                          aria-pressed={claim.label === 'Missing'}
                          onClick={() => {
                            handleDecision(claim, 'Missing');
                          }}
                        >
                          Set Missing
                        </button>
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {analysis.dropLog.length > 0 ? (
        <details>
          <summary>Quote-or-Drop verifier log ({analysis.dropLog.length} entries)</summary>
          <ul>
            {analysis.dropLog.map((entry, idx) => (
              <li key={`drop-${String(idx)}`}>
                <strong>{entry.point}</strong>: {entry.originalLabel} -&gt; {entry.resultingLabel} (
                {entry.reason})
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <footer>
        {!canProceed ? (
          <p id={manualNoticeId} role="alert">
            {unresolvedManualCount} low-confidence (&lt; 0.50) claim(s) require a manual decision
            before proceeding to the brief.
          </p>
        ) : null}
        <button
          type="button"
          disabled={!canProceed}
          aria-describedby={!canProceed ? manualNoticeId : undefined}
          onClick={onProceedToBrief}
        >
          Proceed to brief
        </button>
      </footer>
    </section>
  );
}
