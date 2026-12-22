import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Carousel } from '@astryxdesign/core/Carousel';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon, type IconProps } from '@astryxdesign/core/Icon';
import { PlusIcon } from '@/ui/components/NavIcons';
import { Item } from '@astryxdesign/core/Item';
import { List } from '@astryxdesign/core/List';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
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

interface WorkspaceShortcut {
  id: string;
  title: string;
  subtitle: string;
  count: number;
  icon: IconProps['icon'];
  variant: 'default' | 'green' | 'yellow' | 'blue' | 'purple' | 'muted';
  onOpen: () => void;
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
 * Isolated per-project Home overview displaying ONLY this project's encrypted chats,
 * quote-verified claims breakdown, brief readiness visualization, scope snapshots,
 * change requests, and Grill-Me client link launcher.
 *
 * Governing spec: BP §7 (F01, F11, F15-F20), §15.1, §15.2, §20.1; Fig 8, Fig 9, Fig 10.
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
  const [selectedModuleId, setSelectedModuleId] = useState<string>('chat');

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

  const readinessPercent = useMemo(() => {
    if (!activeAnalysis) {
      return 0;
    }
    const items = activeAnalysis.brief.checklist;
    if (items.length === 0) {
      return 0;
    }
    const confirmedCount = items.filter((item) => item.status === 'confirmed').length;
    return Math.round((confirmedCount / items.length) * 100);
  }, [activeAnalysis]);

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
  const latestSnapshotVersion = history?.snapshots[0]?.version ?? 0;

  const shortcuts: WorkspaceShortcut[] = [
    {
      id: 'chat',
      title: 'Chat',
      subtitle: 'Paste, dictate, or upload PDF/DOCX/WhatsApp',
      count: requestCount,
      icon: 'upload',
      variant: 'default',
      onOpen: onOpenChat,
    },
    {
      id: 'history',
      title: 'Chat History',
      subtitle: 'Saved encrypted chats for this project',
      count: requestCount,
      icon: 'clock',
      variant: 'blue',
      onOpen: onOpenChatHistory,
    },
    {
      id: 'review',
      title: 'Review',
      subtitle: 'Verified quotes & confidence gates',
      count: latestCounts.total,
      icon: 'search',
      variant: 'green',
      onOpen: () => {
        onOpenReview();
      },
    },
    {
      id: 'brief',
      title: 'Brief & Exports',
      subtitle: 'Editable brief, PDF, DOCX, Markdown',
      count: activeAnalysis?.brief.checklist.length ?? 0,
      icon: 'copy',
      variant: 'muted',
      onOpen: () => {
        onOpenBrief();
      },
    },
    {
      id: 'changes',
      title: 'Changes & Evidence',
      subtitle: `${String(unpaidHours)} unpaid unplanned hr(s)`,
      count: changeCount,
      icon: 'arrowsUpDown',
      variant: 'yellow',
      onOpen: onOpenChanges,
    },
    {
      id: 'client_link',
      title: 'Client Grill-Me Form',
      subtitle: 'Share questions via zero-server #q= link',
      count: questionCount,
      icon: 'externalLink',
      variant: 'purple',
      onOpen: onOpenClientLink,
    },
  ];

  const handleOpenSavedChat = (req: DecryptedRequest) => {
    const claims = history?.claimsByRequest[req.id] ?? [];
    const snap = history?.snapshots[0] ?? null;
    const restored = reconstructAnalysisResult(project, req, claims, snap);
    onOpenReview(restored);
  };

  if (history === null && error === null) {
    return (
      <VStack gap={4} maxWidth={1040} width="100%" className="mx-auto">
        <Skeleton height={36} width="40%" radius={2} index={0} />
        <Skeleton height={72} width="100%" radius={2} index={1} />
        <Grid columns={{ minWidth: 200, max: 3 }} gap={3} width="100%">
          <Skeleton height={112} width="100%" radius={2} index={2} />
          <Skeleton height={112} width="100%" radius={2} index={3} />
          <Skeleton height={112} width="100%" radius={2} index={4} />
        </Grid>
      </VStack>
    );
  }

  return (
    <VStack
      as="section"
      gap={5}
      maxWidth={1040}
      width="100%"
      className="mx-auto"
      aria-labelledby={`${sectionId}-heading`}
    >
      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
        <VStack gap={0.5}>
          <Heading level={2} id={`${sectionId}-heading`}>
            {project.name}
          </Heading>
          <Text type="supporting" color="secondary">
            Client: {project.client_label} · Language: {project.language} · Rate: {project.currency}{' '}
            {String(project.hourly_rate)}/hr · {String(project.revision_rounds)} revision round(s)
          </Text>
        </VStack>

        <HStack gap={2} wrap="wrap">
          <Button
            label="Start Chat"
            variant="primary"
            icon={<Icon icon="upload" size="sm" />}
            onClick={onOpenChat}
          />
          <Button
            label="New Project"
            variant="secondary"
            icon={<Icon icon={PlusIcon} size="sm" />}
            onClick={onNewProject}
          />
        </HStack>
      </HStack>

      {error ? <Banner status="error" role="alert" title={error} collapsible={false} /> : null}

      <Banner
        status={
          requestCount === 0
            ? 'info'
            : activeAnalysis?.brief.readiness === 'ready_to_quote'
              ? 'success'
              : 'warning'
        }
        collapsible={false}
        title={
          requestCount === 0
            ? 'No client requests analyzed in this project yet'
            : activeAnalysis?.brief.readiness === 'ready_to_quote'
              ? 'Project is ready to quote'
              : `${String(latestCounts.unclear)} unclear and ${String(latestCounts.missing)} missing point(s) to confirm`
        }
        description={
          requestCount === 0
            ? 'Step 1: Open Chat and paste, dictate, or upload a client message. Step 2: Check quotes in Review. Step 3: Export Brief or Share backup link to save a copy.'
            : `Latest scope snapshot v${String(latestSnapshotVersion)} · ${String(requestCount)} saved chat(s) · ${String(questionCount)} ranked client question(s). Auto-saved on this device.`
        }
      />

      <VStack gap={2}>
        <HStack hAlign="between" vAlign="center">
          <Heading level={3}>Workspace</Heading>
          <Text type="supporting" color="secondary">
            Isolated to {project.name}
          </Text>
        </HStack>

        <Carousel label={`${project.name} workspace modules`} gap={3} hasSnap hasButtons>
          {shortcuts.map((card) => (
            <SelectableCard
              key={card.id}
              label={card.title}
              isSelected={selectedModuleId === card.id}
              variant={card.variant}
              width={230}
              padding={4}
              onChange={() => {
                setSelectedModuleId(card.id);
                card.onOpen();
              }}
            >
              <VStack gap={2} width="100%">
                <HStack hAlign="between" vAlign="center" width="100%">
                  <Icon icon={card.icon} size="md" />
                  <Badge label={card.count} variant="neutral" />
                </HStack>
                <VStack gap={0.5}>
                  <Text weight="semibold">{card.title}</Text>
                  <Text type="supporting" color="secondary" maxLines={2}>
                    {card.subtitle}
                  </Text>
                </VStack>
              </VStack>
            </SelectableCard>
          ))}
        </Carousel>
      </VStack>

      <Grid columns={{ minWidth: 280, max: 2 }} gap={4} width="100%">
        <Card padding={4}>
          <VStack gap={3}>
            <HStack hAlign="between" vAlign="center">
              <Heading level={3}>Analysis Visualization</Heading>
              <Badge label={latestCounts.total} variant="info" />
            </HStack>

            {latestCounts.total === 0 ? (
              <EmptyState
                isCompact
                title="No analysis yet"
                description="Send a client message in Chat to visualize Confirmed, Unclear, and Missing points."
              />
            ) : (
              <VStack gap={3}>
                <ProgressBar
                  label="Quote readiness (confirmed checklist items)"
                  value={readinessPercent}
                  max={100}
                  variant="accent"
                  hasValueLabel
                />
                <ProgressBar
                  label={`Confirmed (${String(latestCounts.confirmed)}) — backed by verified quote`}
                  value={latestCounts.confirmed}
                  max={Math.max(1, latestCounts.total)}
                  variant="success"
                  hasValueLabel
                />
                <ProgressBar
                  label={`Unclear (${String(latestCounts.unclear)}) — needs client detail`}
                  value={latestCounts.unclear}
                  max={Math.max(1, latestCounts.total)}
                  variant="warning"
                  hasValueLabel
                />
                <ProgressBar
                  label={`Missing (${String(latestCounts.missing)}) — not mentioned yet`}
                  value={latestCounts.missing}
                  max={Math.max(1, latestCounts.total)}
                  variant="error"
                  hasValueLabel
                />
              </VStack>
            )}
          </VStack>
        </Card>

        <Card padding={4}>
          <VStack gap={3}>
            <Heading level={3}>Project Snapshot &amp; Forms</Heading>
            <VStack gap={1}>
              <Item
                label="Latest scope snapshot"
                description={
                  snapshotCount > 0
                    ? `Version v${String(latestSnapshotVersion)} saved securely on device`
                    : 'No snapshots yet — analyze a request first'
                }
                startContent={<Icon icon="check" size="sm" />}
                endContent={<Badge label={snapshotCount} variant="neutral" />}
                onClick={onOpenChanges}
              />
              <Divider />
              <Item
                label="Change requests & unplanned work"
                description={`${String(changeCount)} recorded item(s) · ${String(unpaidHours)} unpaid hr(s)`}
                startContent={<Icon icon="arrowsUpDown" size="sm" />}
                endContent={<Badge label={changeCount} variant="neutral" />}
                onClick={onOpenChanges}
              />
              <Divider />
              <Item
                label="Client Grill-Me Form (#q= link)"
                description="Send ranked questions with zero server storage"
                startContent={<Icon icon="externalLink" size="sm" />}
                endContent={<Badge label={questionCount} variant="info" />}
                onClick={onOpenClientLink}
              />
            </VStack>
          </VStack>
        </Card>
      </Grid>

      <Card padding={4}>
        <VStack gap={3}>
          <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
            <HStack gap={2} vAlign="center">
              <Heading level={3}>Recent Chats</Heading>
              <Badge label={requestCount} variant="neutral" />
            </HStack>
            <Button
              label="View all Chat History"
              variant="ghost"
              size="sm"
              onClick={onOpenChatHistory}
            />
          </HStack>

          {requestCount === 0 ? (
            <EmptyState
              isCompact
              title="No chats saved for this project"
              description="Start a chat to paste a message, dictate by voice, or upload a PDF, DOCX, or WhatsApp export."
            />
          ) : (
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
                    startContent={<Icon icon="upload" size="sm" />}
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
          )}
        </VStack>
      </Card>
    </VStack>
  );
}
