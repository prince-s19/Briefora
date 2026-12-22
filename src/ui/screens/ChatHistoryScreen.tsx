import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { Item } from '@astryxdesign/core/Item';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { reconstructAnalysisResult, type AnalyzeRequestResult } from '@/services/analysis';
import { loadProjectHistory, type ProjectHistoryData } from '@/services/project';
import {
  copyTextToClipboard,
  type BrieforaStore,
  type DecryptedProject,
  type DecryptedRequest,
} from '@/services/runtime';
import { PlusIcon } from '@/ui/components/NavIcons';

export interface ChatHistoryScreenProps {
  store: BrieforaStore;
  project: DecryptedProject;
  scope?: 'general' | 'project';
  availableProjects?: DecryptedProject[];
  onStartNewChat: () => void;
  onOpenReview: (analysis: AnalyzeRequestResult) => void;
  onOpenBrief: (analysis: AnalyzeRequestResult) => void;
  onAddToProject?: (req: DecryptedRequest, targetProjectId: string) => Promise<void>;
  onCreateProjectForChat?: (req: DecryptedRequest) => void;
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Encrypted Chat History archive (works for both independent General Chats and
 * project-scoped Chat History). Includes an Astryx DropdownMenu to copy/add any
 * saved chat into any user project at any time (BP §15.1, §15.2; Fig 8, Fig 9).
 */
export function ChatHistoryScreen({
  store,
  project,
  scope = 'project',
  availableProjects = [],
  onStartNewChat,
  onOpenReview,
  onOpenBrief,
  onAddToProject,
  onCreateProjectForChat,
}: ChatHistoryScreenProps) {
  const sectionId = useId();
  const [history, setHistory] = useState<ProjectHistoryData | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [assigningRequestId, setAssigningRequestId] = useState<string | null>(null);

  const isGeneral = scope === 'general';

  const load = useCallback(async () => {
    try {
      const data = await loadProjectHistory(store, project.id);
      setHistory(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load chat history.');
    }
  }, [store, project.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const targetProjects = useMemo(
    () => availableProjects.filter((p) => p.id !== project.id),
    [availableProjects, project.id],
  );

  const filteredRequests = useMemo(() => {
    const items = history?.requests ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (q.length === 0) {
      return items;
    }
    return items.filter((req) => {
      const text = (req.original_text ?? req.masked_text).toLowerCase();
      return text.includes(q) || req.source_type.toLowerCase().includes(q);
    });
  }, [history, searchQuery]);

  const buildAnalysis = (req: DecryptedRequest): AnalyzeRequestResult => {
    const claims = history?.claimsByRequest[req.id] ?? [];
    const latestSnapshot = history?.snapshots[0] ?? null;
    return reconstructAnalysisResult(project, req, claims, latestSnapshot);
  };

  const handleCopyOriginal = async (req: DecryptedRequest) => {
    try {
      await copyTextToClipboard(req.original_text ?? req.masked_text);
      setNotice('Copied original chat text to clipboard.');
    } catch {
      setError('Clipboard access is unavailable.');
    }
  };

  const buildProjectMenuItems = (req: DecryptedRequest): DropdownMenuOption[] => {
    const items: DropdownMenuOption[] = targetProjects.map((target) => ({
      id: target.id,
      label: target.name,
      description: target.client_label,
      icon: <Icon icon="viewColumns" size="sm" />,
      onClick: () => {
        if (!onAddToProject) {
          return;
        }
        setAssigningRequestId(req.id);
        setError(null);
        setNotice(null);
        void onAddToProject(req, target.id)
          .then(() => {
            setNotice(`Added chat to "${target.name}".`);
          })
          .catch((err: unknown) => {
            setError(err instanceof Error ? err.message : 'Unable to add chat to project.');
          })
          .finally(() => {
            setAssigningRequestId(null);
          });
      },
    }));

    if (onCreateProjectForChat) {
      if (items.length > 0) {
        items.push({ type: 'divider' });
      }
      items.push({
        id: 'create-new-project',
        label: 'New Project',
        description: 'Create a project and copy this chat into it',
        icon: <Icon icon={PlusIcon} size="sm" />,
        onClick: () => {
          onCreateProjectForChat(req);
        },
      });
    }

    return items;
  };

  const showProjectMenu =
    (onAddToProject !== undefined && targetProjects.length > 0) ||
    onCreateProjectForChat !== undefined;

  return (
    <VStack
      as="section"
      gap={5}
      maxWidth={960}
      width="100%"
      className="mx-auto"
      aria-labelledby={`${sectionId}-heading`}
    >
      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
        <VStack gap={0.5}>
          <HStack gap={2} vAlign="center">
            <Heading level={2} id={`${sectionId}-heading`}>
              {isGeneral ? 'Chat History' : `Chat History — ${project.name}`}
            </Heading>
            <Badge label={history?.requests.length ?? 0} variant="info" />
          </HStack>
          <Text type="supporting" color="secondary">
            {isGeneral
              ? 'Independent chats saved privately on this device. Add any chat to a project anytime using "Add to project".'
              : 'Every client message, PDF, DOCX, and WhatsApp chat saved strictly inside this project.'}
          </Text>
        </VStack>

        <Button
          label="New Chat"
          variant="primary"
          icon={<Icon icon={PlusIcon} size="sm" />}
          onClick={onStartNewChat}
        />
      </HStack>

      {error ? <Banner status="error" role="alert" title={error} collapsible={false} /> : null}
      {notice ? <Banner status="success" role="status" title={notice} collapsible={false} /> : null}

      <TextInput
        label={isGeneral ? 'Search chats' : 'Search project chats'}
        value={searchQuery}
        width="100%"
        placeholder="Filter by message text or source (pdf, docx, whatsapp, paste)…"
        onChange={setSearchQuery}
      />

      {history === null ? (
        <VStack gap={3} aria-label="Loading chat history">
          <Skeleton height={88} width="100%" radius={2} index={0} />
          <Skeleton height={88} width="100%" radius={2} index={1} />
          <Skeleton height={88} width="100%" radius={2} index={2} />
        </VStack>
      ) : filteredRequests.length === 0 ? (
        <Card padding={6}>
          <EmptyState
            title={
              searchQuery.trim().length > 0
                ? 'No chats match your search'
                : isGeneral
                  ? 'No independent chats yet'
                  : `No chats saved for "${project.name}" yet`
            }
            description={
              searchQuery.trim().length > 0
                ? 'Try clearing the search box to see all saved chats.'
                : isGeneral
                  ? 'Start a chat to analyze any client request without picking a project. You can organize it into a project anytime.'
                  : 'Start a chat to analyze a client request. Each run is encrypted and stored here automatically.'
            }
            actions={
              <Button
                label="New Chat"
                variant="primary"
                icon={<Icon icon={PlusIcon} size="sm" />}
                onClick={onStartNewChat}
              />
            }
          />
        </Card>
      ) : (
        <VStack gap={3}>
          {filteredRequests.map((req) => {
            const claims = history.claimsByRequest[req.id] ?? [];
            const confirmed = claims.filter((c) => c.label === 'Confirmed').length;
            const unclear = claims.filter((c) => c.label === 'Unclear').length;
            const missing = claims.filter((c) => c.label === 'Missing').length;
            const displayText = (req.original_text ?? req.masked_text).trim();
            const preview =
              displayText.length > 220 ? `${displayText.slice(0, 217)}…` : displayText;
            const isAssigning = assigningRequestId === req.id;

            return (
              <Card key={req.id} padding={4}>
                <VStack gap={3}>
                  <Item
                    label={preview}
                    description={`${formatDate(req.created_at)} · Source: ${req.source_type}`}
                    descriptionLines={2}
                    labelLines={3}
                    startContent={<Icon icon="upload" size="md" />}
                    endContent={
                      <HStack gap={1.5} wrap="wrap" vAlign="center">
                        <Token size="sm" color="green" label={`${String(confirmed)} Confirmed`} />
                        <Token size="sm" color="yellow" label={`${String(unclear)} Unclear`} />
                        <Token size="sm" color="red" label={`${String(missing)} Missing`} />
                      </HStack>
                    }
                  />

                  <HStack gap={2} wrap="wrap" vAlign="center">
                    <Button
                      label="Open Review"
                      size="sm"
                      variant="primary"
                      icon={<Icon icon="search" size="sm" />}
                      onClick={() => {
                        onOpenReview(buildAnalysis(req));
                      }}
                    />
                    <Button
                      label="Open Brief"
                      size="sm"
                      variant="secondary"
                      icon={<Icon icon="copy" size="sm" />}
                      onClick={() => {
                        onOpenBrief(buildAnalysis(req));
                      }}
                    />
                    {showProjectMenu ? (
                      <DropdownMenu
                        button={{
                          label: isGeneral ? 'Add to project' : 'Copy to project',
                          variant: 'secondary',
                          size: 'sm',
                          icon: <Icon icon={PlusIcon} size="sm" />,
                          isLoading: isAssigning,
                          isDisabled: isAssigning,
                        }}
                        placement="below"
                        alignment="start"
                        presentation="adaptive"
                        items={buildProjectMenuItems(req)}
                      />
                    ) : null}
                    <Button
                      label="Copy original"
                      size="sm"
                      variant="ghost"
                      icon={<Icon icon="copy" size="sm" />}
                      onClick={() => {
                        void handleCopyOriginal(req);
                      }}
                    />
                  </HStack>
                </VStack>
              </Card>
            );
          })}
        </VStack>
      )}
    </VStack>
  );
}
