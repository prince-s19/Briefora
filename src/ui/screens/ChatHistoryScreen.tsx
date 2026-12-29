import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Copy,
  FileText,
  FolderKanban,
  FolderPlus,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { reconstructAnalysisResult, type AnalyzeRequestResult } from '@/services/analysis';
import {
  deleteChatFromProject,
  loadProjectHistory,
  type ProjectHistoryData,
} from '@/services/project';
import {
  copyTextToClipboard,
  type BrieforaStore,
  type DecryptedProject,
  type DecryptedRequest,
} from '@/services/runtime';
import { AutoDismissBanner } from '@/ui/components/AutoDismissBanner';
import { BentoPageHeader, pluralize } from '@/ui/components/BentoKit';
import { BrieforaSymbol } from '@/ui/components/BrieforaBrand';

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

function getSourceLabel(sourceType: string): string {
  switch (sourceType.toLowerCase()) {
    case 'whatsapp':
      return 'WhatsApp';
    case 'pdf':
      return 'PDF';
    case 'docx':
      return 'DOCX';
    case 'eml':
    case 'email':
      return 'Email';
    case 'mbox':
      return 'Mailbox (.mbox)';
    case 'json':
    case 'slack':
      return 'JSON export';
    case 'paste':
      return 'Pasted text';
    default:
      return sourceType;
  }
}

/**
 * Encrypted Chat History archive (works for both independent General Chats and
 * project-scoped Chat History). Includes an Astryx DropdownMenu to attach/copy any
 * saved chat into any user project at any time.
 * Governing spec: docs/ui-redesign-brief.md; BP §15.1, §15.2, §20.1; Fig 8, Fig 9, Fig 10.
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
  const [history, setHistory] = useState<ProjectHistoryData | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [assigningRequestId, setAssigningRequestId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingRequestId, setDeletingRequestId] = useState<string | null>(null);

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

  const handleDeleteChat = async (req: DecryptedRequest) => {
    setDeletingRequestId(req.id);
    setError(null);
    setNotice(null);
    try {
      await deleteChatFromProject(store, project.id, req.id);
      setConfirmDeleteId(null);
      await load();
      setNotice('Chat deleted from this device.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete chat.');
    } finally {
      setDeletingRequestId(null);
    }
  };

  const buildProjectMenuItems = (req: DecryptedRequest): DropdownMenuOption[] => {
    const items: DropdownMenuOption[] = targetProjects.map((target) => ({
      id: target.id,
      label: target.name,
      description: target.client_label,
      icon: <FolderKanban size={15} aria-hidden="true" />,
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
        icon: <Plus size={15} aria-hidden="true" />,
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

  const totalCount = history?.requests.length ?? 0;

  return (
    <section
      className="bento-page"
      aria-label={isGeneral ? 'Independent Chats' : `Chat History for ${project.name}`}
    >
      <BentoPageHeader
        eyebrow={isGeneral ? 'General Workspace' : 'Project Archive'}
        title={isGeneral ? 'Independent Chats' : project.name}
        badge={<Badge label={pluralize(totalCount, 'chat')} variant="info" />}
        subtitle={
          isGeneral
            ? 'Independent chats saved privately on this device. Attach any chat to a project anytime.'
            : 'Every client message, email, PDF, DOCX, WhatsApp, and JSON export saved strictly inside this project.'
        }
        actions={
          <Button
            type="button"
            label="New Chat"
            variant="primary"
            icon={<Plus size={16} aria-hidden="true" />}
            onClick={onStartNewChat}
          />
        }
      />

      <AutoDismissBanner
        message={error}
        status="error"
        onDismiss={() => {
          setError(null);
        }}
      />
      <AutoDismissBanner
        message={notice}
        status="success"
        onDismiss={() => {
          setNotice(null);
        }}
      />

      {history !== null && (totalCount > 0 || searchQuery.trim().length > 0) ? (
        <div
          className="bento-card bento-tone-neutral"
          style={{
            padding: '12px 16px',
            borderTopWidth: 1.5,
          }}
        >
          <HStack gap={2} vAlign="end" wrap="nowrap" width="100%">
            <span
              className="bento-icon-chip"
              aria-hidden="true"
              style={{ width: 36, height: 36, marginBottom: 1 }}
            >
              <Search size={16} />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <TextInput
                label={isGeneral ? 'Search chats' : 'Search project chats'}
                value={searchQuery}
                width="100%"
                placeholder="Filter by message text or source (pdf, docx, whatsapp, .eml, .mbox, .json, paste)…"
                onChange={setSearchQuery}
              />
            </div>
            {searchQuery.trim().length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon={<X size={15} aria-hidden="true" />}
                label="Clear"
                onClick={() => {
                  setSearchQuery('');
                }}
              />
            ) : null}
          </HStack>
        </div>
      ) : null}

      {history === null ? (
        <VStack gap={3} role="status" aria-label="Loading chat history">
          <div className="bento-card bento-tone-neutral">
            <Skeleton height={104} width="100%" radius={2} index={0} />
          </div>
          <div className="bento-card bento-tone-neutral">
            <Skeleton height={104} width="100%" radius={2} index={1} />
          </div>
          <div className="bento-card bento-tone-neutral">
            <Skeleton height={104} width="100%" radius={2} index={2} />
          </div>
        </VStack>
      ) : filteredRequests.length === 0 ? (
        <div
          className={`bento-card ${searchQuery.trim().length > 0 ? 'bento-tone-neutral' : 'bento-tone-blue'}`}
          style={{ padding: '28px 24px' }}
        >
          <EmptyState
            icon={searchQuery.trim().length === 0 ? <BrieforaSymbol size={40} alt="" /> : undefined}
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
                  ? 'Start a chat to analyze any client request without picking a project. You can attach it to a project anytime.'
                  : 'Start a chat to analyze a client request. Each run is encrypted and stored here automatically.'
            }
            actions={
              searchQuery.trim().length > 0 ? (
                <Button
                  type="button"
                  label="Clear search"
                  variant="secondary"
                  onClick={() => {
                    setSearchQuery('');
                  }}
                />
              ) : (
                <Button
                  type="button"
                  label="Start New Chat"
                  variant="primary"
                  icon={<Plus size={16} aria-hidden="true" />}
                  onClick={onStartNewChat}
                />
              )
            }
          />
        </div>
      ) : (
        <VStack gap={3} width="100%">
          {filteredRequests.map((req) => {
            const claims = history.claimsByRequest[req.id] ?? [];
            const confirmed = claims.filter((c) => c.label === 'Confirmed').length;
            const unclear = claims.filter((c) => c.label === 'Unclear').length;
            const missing = claims.filter((c) => c.label === 'Missing').length;
            const displayText = (req.original_text ?? req.masked_text).trim();
            const isAssigning = assigningRequestId === req.id;

            return (
              <Card key={req.id} variant="default" padding={3}>
                <VStack gap={2} width="100%">
                  <HStack hAlign="between" vAlign="center" gap={2} wrap="nowrap" width="100%">
                    <Text type="supporting" color="secondary" className="min-w-0 truncate">
                      {getSourceLabel(req.source_type)} · {formatDate(req.created_at)}
                    </Text>

                    <HStack gap={2} vAlign="center" wrap="nowrap" className="shrink-0">
                      <HStack gap={1} vAlign="center" aria-label={`${String(confirmed)} Confirmed`}>
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ backgroundColor: '#16a34a' }}
                        />
                        <Text type="supporting" color="secondary">
                          {confirmed}
                        </Text>
                      </HStack>
                      <HStack gap={1} vAlign="center" aria-label={`${String(unclear)} Unclear`}>
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ backgroundColor: '#d97706' }}
                        />
                        <Text type="supporting" color="secondary">
                          {unclear}
                        </Text>
                      </HStack>
                      <HStack gap={1} vAlign="center" aria-label={`${String(missing)} Missing`}>
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ backgroundColor: '#dc2626' }}
                        />
                        <Text type="supporting" color="secondary">
                          {missing}
                        </Text>
                      </HStack>
                      <Button
                        type="button"
                        label="Copy original text"
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        icon={<Copy size={14} aria-hidden="true" />}
                        onClick={() => {
                          void handleCopyOriginal(req);
                        }}
                      />
                      <Button
                        type="button"
                        label="Delete chat"
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        isDisabled={deletingRequestId === req.id}
                        icon={<Trash2 size={14} aria-hidden="true" />}
                        onClick={() => {
                          setConfirmDeleteId((prev) => (prev === req.id ? null : req.id));
                        }}
                      />
                    </HStack>
                  </HStack>

                  <Text
                    as="p"
                    weight="medium"
                    textWrap="pretty"
                    className="m-0 line-clamp-2 break-words"
                  >
                    {displayText}
                  </Text>

                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Button
                      type="button"
                      label="Review"
                      size="sm"
                      variant="primary"
                      icon={<ShieldCheck size={14} aria-hidden="true" />}
                      onClick={() => {
                        onOpenReview(buildAnalysis(req));
                      }}
                    />
                    <Button
                      type="button"
                      label="Brief"
                      size="sm"
                      variant="secondary"
                      icon={<FileText size={14} aria-hidden="true" />}
                      onClick={() => {
                        onOpenBrief(buildAnalysis(req));
                      }}
                    />
                    {showProjectMenu ? (
                      <DropdownMenu
                        button={{
                          label: isGeneral ? 'Attach' : 'Copy to',
                          variant: 'secondary',
                          size: 'sm',
                          icon: <FolderPlus size={14} aria-hidden="true" />,
                          isLoading: isAssigning,
                          isDisabled: isAssigning,
                        }}
                        placement="below"
                        alignment="start"
                        presentation="adaptive"
                        items={buildProjectMenuItems(req)}
                      />
                    ) : null}
                  </HStack>
                  {confirmDeleteId === req.id ? (
                    <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap" width="100%">
                      <Text type="supporting" color="secondary">
                        Permanently delete this chat and its verified points?
                      </Text>
                      <HStack gap={2} vAlign="center">
                        <Button
                          type="button"
                          label="Cancel"
                          size="sm"
                          variant="secondary"
                          isDisabled={deletingRequestId === req.id}
                          onClick={() => {
                            setConfirmDeleteId(null);
                          }}
                        />
                        <Button
                          type="button"
                          label={deletingRequestId === req.id ? 'Deleting…' : 'Confirm delete'}
                          size="sm"
                          variant="destructive"
                          isLoading={deletingRequestId === req.id}
                          isDisabled={deletingRequestId === req.id}
                          onClick={() => {
                            void handleDeleteChat(req);
                          }}
                        />
                      </HStack>
                    </HStack>
                  ) : null}
                </VStack>
              </Card>
            );
          })}
        </VStack>
      )}
    </section>
  );
}
