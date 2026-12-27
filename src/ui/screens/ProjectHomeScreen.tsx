import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileText,
  GitPullRequest,
  History,
  Link2,
  MessageSquare,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { InfoTip } from '@astryxdesign/core/InfoTip';
import { Item } from '@astryxdesign/core/Item';
import { List } from '@astryxdesign/core/List';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { AnalysisInsightsCard } from '@/ui/components/AnalysisInsightsCard';
import {
  BentoActionTile,
  BentoPageHeader,
  BentoSectionCard,
  BentoStatTile,
  ScopeHealthBar,
  pluralize,
  type BentoTone,
} from '@/ui/components/BentoKit';
import { BrieforaSymbol } from '@/ui/components/BrieforaBrand';
import { reconstructAnalysisResult, type AnalyzeRequestResult } from '@/services/analysis';
import { loadProjectHistory, type ProjectHistoryData } from '@/services/project';
import type { BrieforaStore, DecryptedProject, DecryptedRequest } from '@/services/runtime';

export interface ProjectHomeScreenProps {
  store: BrieforaStore;
  project: DecryptedProject;
  activeAnalysis: AnalyzeRequestResult | null;
  onOpenChat: () => void;
  onOpenChatHistory: () => void;
  onOpenReview: (analysis?: AnalyzeRequestResult) => void;
  onOpenBrief: (analysis?: AnalyzeRequestResult) => void;
  onOpenChanges: () => void;
  onOpenClientLink: () => void;
  onNewProject: () => void;
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function summarizeRequestPreview(req: DecryptedRequest): string {
  const source = (req.original_text ?? req.masked_text).replace(/\s+/g, ' ').trim();
  if (source.length <= 120) {
    return source;
  }
  return `${source.slice(0, 117)}…`;
}

/**
 * Isolated per-project Bento Dashboard overview displaying ONLY this project's
 * encrypted chats, quote-verified claims breakdown, scope health bar, 5-step
 * project journey, and 6 quick-action tiles.
 *
 * Governing spec: docs/ui-redesign-brief.md; BP §7 (F01, F11, F15-F20), §15.1, §15.2, §20.1;
 * Fig 8, Fig 9, Fig 10.
 */
export function ProjectHomeScreen({
  store,
  project,
  activeAnalysis,
  onOpenChat,
  onOpenChatHistory,
  onOpenReview,
  onOpenBrief,
  onOpenChanges,
  onOpenClientLink,
  onNewProject,
}: ProjectHomeScreenProps) {
  const sectionId = useId();
  const [history, setHistory] = useState<ProjectHistoryData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const data = await loadProjectHistory(store, project.id);
      setHistory(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project details.');
    }
  }, [store, project.id]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const latestCounts = useMemo(() => {
    const claims = activeAnalysis?.claims ?? [];
    const confirmed = claims.filter((c) => c.label === 'Confirmed').length;
    const unclear = claims.filter((c) => c.label === 'Unclear').length;
    const missing = claims.filter((c) => c.label === 'Missing').length;
    return {
      total: claims.length,
      confirmed,
      unclear,
      missing,
    };
  }, [activeAnalysis]);

  const readyChecklistCount = useMemo(() => {
    if (!activeAnalysis) {
      return 0;
    }
    return activeAnalysis.brief.checklist.filter((item) => item.status === 'confirmed').length;
  }, [activeAnalysis]);

  const readinessPercent = useMemo(() => {
    if (!activeAnalysis) {
      return 0;
    }
    const items = activeAnalysis.brief.checklist;
    if (items.length === 0) {
      return 0;
    }
    return Math.round((readyChecklistCount / items.length) * 100);
  }, [activeAnalysis, readyChecklistCount]);

  const unpaidHours = useMemo(() => {
    if (!history) {
      return 0;
    }
    return history.changeRequests
      .filter(
        (c) =>
          c.verdict === 'out_of_scope' &&
          c.status !== 'rejected' &&
          !c.paid &&
          c.reason.startsWith('Unplanned work'),
      )
      .reduce((sum, c) => sum + c.hours_est, 0);
  }, [history]);

  const requestCount = history?.requests.length ?? 0;
  const snapshotCount = history?.snapshots.length ?? 0;
  const changeCount = history?.changeRequests.length ?? 0;
  const questionCount = activeAnalysis?.brief.questions.length ?? 0;
  const checklistCount = activeAnalysis?.brief.checklist.length ?? 0;
  const latestSnapshotVersion = history?.snapshots[0]?.version ?? 0;
  const isReadyToQuote = activeAnalysis?.brief.readiness === 'ready_to_quote';

  const healthTone: BentoTone =
    requestCount === 0
      ? 'blue'
      : isReadyToQuote
        ? 'green'
        : latestCounts.missing > 0
          ? 'red'
          : 'amber';

  const handleOpenSavedChat = (req: DecryptedRequest) => {
    const claims = history?.claimsByRequest[req.id] ?? [];
    const snap = history?.snapshots[0] ?? null;
    const restored = reconstructAnalysisResult(project, req, claims, snap);
    onOpenReview(restored);
  };

  if (history === null && error === null) {
    return (
      <div className="bento-page" aria-busy="true">
        <Skeleton height={44} width="45%" radius={2} index={0} />
        <Skeleton height={42} width="100%" radius={2} index={1} />
        <div className="bento-grid-4">
          <Skeleton height={126} width="100%" radius={2} index={2} />
          <Skeleton height={126} width="100%" radius={2} index={3} />
          <Skeleton height={126} width="100%" radius={2} index={4} />
          <Skeleton height={126} width="100%" radius={2} index={5} />
        </div>
        <div className="bento-grid-3">
          <Skeleton height={164} width="100%" radius={2} index={6} />
          <Skeleton height={164} width="100%" radius={2} index={7} />
          <Skeleton height={164} width="100%" radius={2} index={8} />
        </div>
      </div>
    );
  }

  return (
    <section className="bento-page" aria-labelledby={sectionId}>
      <div id={sectionId} className="sr-only">
        {project.name} dashboard
      </div>

      <BentoPageHeader
        eyebrow="Project Dashboard · Encrypted on device"
        title={project.name}
        subtitle={`Client: ${project.client_label} · ${pluralize(project.revision_rounds, 'revision round')} · Snapshot v${String(latestSnapshotVersion)}`}
        badge={
          <HStack gap={2} wrap="wrap" vAlign="center">
            <Token
              size="sm"
              color="gray"
              label={`${project.language} · ${project.currency} ${String(project.hourly_rate)}/hr`}
            />
            {requestCount > 0 ? (
              <Token
                size="sm"
                color={isReadyToQuote ? 'green' : latestCounts.missing > 0 ? 'red' : 'yellow'}
                label={isReadyToQuote ? 'Ready to quote' : 'Needs clarification'}
              />
            ) : null}
          </HStack>
        }
        actions={
          <HStack gap={2} wrap="wrap">
            <Button
              label="Open AI Chat"
              variant="primary"
              icon={<MessageSquare size={16} aria-hidden="true" />}
              onClick={onOpenChat}
            />
            <Button
              label="New Project"
              variant="secondary"
              icon={<Plus size={16} aria-hidden="true" />}
              onClick={onNewProject}
            />
          </HStack>
        }
      />

      {error ? <Banner status="error" role="alert" title={error} collapsible={false} /> : null}

      {/* Journey progress is shown in the top WorkflowGuideBar */}

      <div className="bento-grid-4">
        <BentoStatTile
          tone="green"
          label="Confirmed"
          value={latestCounts.confirmed}
          hint={
            latestCounts.total > 0
              ? `${String(latestCounts.confirmed)} of ${pluralize(latestCounts.total, 'point')} confirmed`
              : 'Backed by verified quotes'
          }
          infoTip={
            latestCounts.total > 0
              ? `Quote confirmation counts extracted points (${String(latestCounts.confirmed)} of ${String(latestCounts.total)}). Checklist readiness below tracks brief deliverable items (${String(readyChecklistCount)} of ${String(checklistCount)}).`
              : 'Counts extracted points backed by a quote found in the client request.'
          }
          icon={<CheckCircle2 size={18} aria-hidden="true" />}
          onClick={() => {
            onOpenReview();
          }}
        />
        <BentoStatTile
          tone="amber"
          label="Unclear"
          value={latestCounts.unclear}
          hint="Needs client clarification"
          icon={<AlertTriangle size={18} aria-hidden="true" />}
          onClick={() => {
            onOpenReview();
          }}
        />
        <BentoStatTile
          tone="red"
          label="Missing"
          value={latestCounts.missing}
          hint="Not stated in request yet"
          icon={<AlertCircle size={18} aria-hidden="true" />}
          onClick={() => {
            onOpenReview();
          }}
        />
        <BentoStatTile
          tone="violet"
          label="Change Orders"
          value={changeCount}
          hint={`${pluralize(requestCount, 'saved chat')} · ${pluralize(unpaidHours, 'unpaid hr')}`}
          icon={<GitPullRequest size={18} aria-hidden="true" />}
          onClick={onOpenChanges}
        />
      </div>

      <BentoSectionCard
        tone={healthTone}
        title={
          requestCount === 0
            ? 'Ready for your first client message'
            : isReadyToQuote
              ? 'Scope health: Ready to quote'
              : `${String(latestCounts.unclear)} unclear & ${String(latestCounts.missing)} missing ${latestCounts.unclear + latestCounts.missing === 1 ? 'point' : 'points'} to confirm`
        }
        description={
          requestCount === 0
            ? 'Open AI Chat and paste, dictate, or upload a client request. Every Confirmed label is backed by a verified quote.'
            : `${String(readyChecklistCount)} of ${pluralize(checklistCount, 'checklist item')} ready · ${pluralize(snapshotCount, 'scope snapshot')} · ${pluralize(questionCount, 'ranked question')}.`
        }
        icon={<ShieldCheck size={18} aria-hidden="true" />}
        headerRight={
          requestCount === 0 ? (
            <Button
              label="Open AI Chat"
              variant="primary"
              size="sm"
              icon={<MessageSquare size={15} aria-hidden="true" />}
              onClick={onOpenChat}
            />
          ) : (
            <HStack gap={1.5} vAlign="center">
              <span className="bento-pill tabular-nums">{String(readinessPercent)}% Ready</span>
              <InfoTip
                size="xsm"
                label="How Ready percentage differs from Confirmed percentage"
                content={`Checklist ready (${String(readyChecklistCount)} of ${String(checklistCount)} checklist items) tracks deliverables in your brief. Confirmed (${String(latestCounts.confirmed)} of ${String(latestCounts.total)} points) tracks extracted request points backed by a quote.`}
              />
            </HStack>
          )
        }
      >
        <ScopeHealthBar
          confirmed={latestCounts.confirmed}
          unclear={latestCounts.unclear}
          missing={latestCounts.missing}
          label="Extracted points breakdown"
        />
      </BentoSectionCard>

      <AnalysisInsightsCard
        title="Quote Check Breakdown"
        subtitle={
          latestCounts.total > 0
            ? `${String(latestCounts.confirmed)} of ${pluralize(latestCounts.total, 'point')} backed by an exact quote — separate from ${String(readyChecklistCount)} of ${pluralize(checklistCount, 'checklist item')} ready above.`
            : 'Add a client request to see how many points are backed by an exact quote.'
        }
        confirmed={latestCounts.confirmed}
        unclear={latestCounts.unclear}
        missing={latestCounts.missing}
      />

      <div className="bento-grid-3">
        <BentoActionTile
          tone="blue"
          title="Open AI Chat"
          description="Paste text, dictate by voice, or upload PDF, DOCX, or WhatsApp exports."
          icon={<MessageSquare size={22} aria-hidden="true" />}
          badgeText={pluralize(requestCount, 'chat')}
          ctaLabel="Start or continue chat"
          onClick={onOpenChat}
        />
        <BentoActionTile
          tone="neutral"
          title="Chat History"
          description="Browse and reopen every encrypted chat saved inside this project."
          icon={<History size={22} aria-hidden="true" />}
          badgeText={String(requestCount)}
          ctaLabel="View saved chats"
          onClick={onOpenChatHistory}
        />
        <BentoActionTile
          tone="green"
          title="Review Claims"
          description="Inspect verified quotes, vague wording warnings, and confidence scores."
          icon={<ShieldCheck size={22} aria-hidden="true" />}
          badgeText={pluralize(latestCounts.total, 'point')}
          ctaLabel="Review quotes"
          onClick={() => {
            onOpenReview();
          }}
        />
        <BentoActionTile
          tone="blue"
          title="Brief & Downloads"
          description="Edit scope details and export PDF, DOCX, Markdown, or WhatsApp text."
          icon={<FileText size={22} aria-hidden="true" />}
          badgeText={pluralize(checklistCount, 'item')}
          ctaLabel="Open brief"
          onClick={() => {
            onOpenBrief();
          }}
        />
        <BentoActionTile
          tone="blue"
          title="Client Link & QR"
          description="Share ranked questions as a simple client question form link or QR poster — nothing is stored on a server."
          icon={<Link2 size={22} aria-hidden="true" />}
          badgeText={pluralize(questionCount, 'question')}
          ctaLabel="Create client link"
          onClick={onOpenClientLink}
        />
        <BentoActionTile
          tone="violet"
          title="Changes & Evidence"
          description={
            unpaidHours > 0
              ? `${pluralize(unpaidHours, 'unpaid unplanned hr')} tracked. Check new scope changes.`
              : 'Compare later messages against your snapshot and export evidence PDFs.'
          }
          icon={<GitPullRequest size={22} aria-hidden="true" />}
          badgeText={`${String(changeCount)} logged`}
          ctaLabel="Open changes"
          onClick={onOpenChanges}
        />
      </div>

      <BentoSectionCard
        tone="neutral"
        title="Recent Chats"
        description={`Latest encrypted messages stored strictly inside ${project.name}.`}
        icon={<History size={18} aria-hidden="true" />}
        headerRight={
          <HStack gap={2} vAlign="center">
            <Badge label={requestCount} variant="neutral" />
            <Button label="View all" variant="ghost" size="sm" onClick={onOpenChatHistory} />
          </HStack>
        }
      >
        {requestCount === 0 ? (
          <EmptyState
            isCompact
            icon={<BrieforaSymbol size={28} alt="" />}
            title="No chats saved for this project"
            description="Open AI Chat to analyze your first client request, document, or WhatsApp export."
            actions={
              <Button
                label="Open AI Chat"
                variant="primary"
                size="sm"
                icon={<MessageSquare size={15} aria-hidden="true" />}
                onClick={onOpenChat}
              />
            }
          />
        ) : (
          <VStack gap={1}>
            <List hasDividers edge="flush">
              {(history?.requests ?? []).slice(0, 4).map((req) => {
                const reqClaims = history?.claimsByRequest[req.id] ?? [];
                const confirmed = reqClaims.filter((c) => c.label === 'Confirmed').length;
                const unclear = reqClaims.filter((c) => c.label === 'Unclear').length;
                const missing = reqClaims.filter((c) => c.label === 'Missing').length;
                return (
                  <Item
                    key={req.id}
                    label={summarizeRequestPreview(req)}
                    description={`${formatDate(req.created_at)} · Source: ${req.source_type}`}
                    startContent={<MessageSquare size={16} aria-hidden="true" />}
                    endContent={
                      <HStack gap={1.5} wrap="wrap" vAlign="center">
                        <Token size="sm" color="green" label={String(confirmed)} />
                        <Token size="sm" color="yellow" label={String(unclear)} />
                        <Token size="sm" color="red" label={String(missing)} />
                      </HStack>
                    }
                    onClick={() => {
                      handleOpenSavedChat(req);
                    }}
                  />
                );
              })}
            </List>
          </VStack>
        )}
      </BentoSectionCard>
    </section>
  );
}
