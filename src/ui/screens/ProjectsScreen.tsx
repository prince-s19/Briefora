import { useCallback, useEffect, useId, useMemo, useState, type SyntheticEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  Globe,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Share2,
  ShieldCheck,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { AutoDismissBanner } from '@/ui/components/AutoDismissBanner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { createProject, deleteProject, listUserProjects } from '@/services/project';
import type { BrieforaStore, DecryptedProject } from '@/services/runtime';
import { SupportedLanguageSchema, type SupportedLanguage } from '@/shared/schemas';
import {
  BentoPageHeader,
  BentoSectionCard,
  pluralize,
  type BentoTone,
} from '@/ui/components/BentoKit';
import { BrieforaSymbol } from '@/ui/components/BrieforaBrand';

/**
 * Projects Screen — Separates "All Projects" (Bento card grid, destructive delete in MoreMenu)
 * from the dedicated "New Project" creation view.
 * Governing spec: docs/ui-redesign-brief.md; BP §7 (F01, F02), §8.2, §15.1, §15.2, §20.1, §20.2;
 * Fig 8, Fig 9, Fig 10.
 */

export type ProjectsViewMode = 'list' | 'create';

export interface ProjectsScreenProps {
  store: BrieforaStore;
  activeProjectId: string | null;
  mode?: ProjectsViewMode;
  onModeChange?: (mode: ProjectsViewMode) => void;
  onSelectProject: (id: string) => void;
  onOpenProjectChat?: (id: string) => void;
  onOpenProjectShare?: (id: string) => void;
  onProjectCreated?: (project: DecryptedProject) => void;
  onProjectsChanged: () => void;
  pendingChatBanner?: string | null;
}

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  ta: 'Tamil',
  tanglish: 'Tanglish',
  hi: 'Hindi',
  hinglish: 'Hinglish',
};

const LANGUAGE_TONE: Record<SupportedLanguage, BentoTone> = {
  en: 'blue',
  ta: 'violet',
  tanglish: 'violet',
  hi: 'green',
  hinglish: 'green',
};

const LANGUAGE_OPTIONS = SupportedLanguageSchema.options.map((lang) => ({
  value: lang,
  label: LANGUAGE_LABELS[lang],
}));

export function ProjectsScreen({
  store,
  activeProjectId,
  mode: controlledMode,
  onModeChange,
  onSelectProject,
  onOpenProjectChat,
  onOpenProjectShare,
  onProjectCreated,
  onProjectsChanged,
  pendingChatBanner,
}: ProjectsScreenProps) {
  const formId = useId();
  const [internalMode, setInternalMode] = useState<ProjectsViewMode>('list');
  const mode = controlledMode ?? internalMode;
  const setMode = useCallback(
    (next: ProjectsViewMode) => {
      if (onModeChange) {
        onModeChange(next);
      } else {
        setInternalMode(next);
      }
    },
    [onModeChange],
  );

  const [projects, setProjects] = useState<DecryptedProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [clientLabel, setClientLabel] = useState('');
  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [hourlyRate, setHourlyRate] = useState<number>(1000);
  const [currency, setCurrency] = useState('INR');
  const [revisionRounds, setRevisionRounds] = useState<number>(2);
  const [extraRoundFee, setExtraRoundFee] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DecryptedProject | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadProjects = useCallback(async () => {
    try {
      const items = await listUserProjects(store);
      setProjects(items);
      setErrorMessage(null);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load projects.');
    } finally {
      setLoading(false);
    }
  }, [store]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects, activeProjectId]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length === 0) {
      return projects;
    }
    return projects.filter(
      (proj) =>
        proj.name.toLowerCase().includes(q) ||
        proj.client_label.toLowerCase().includes(q) ||
        proj.language.toLowerCase().includes(q) ||
        LANGUAGE_LABELS[proj.language].toLowerCase().includes(q),
    );
  }, [projects, searchQuery]);

  const handleCreateSubmit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      setErrorMessage('Project name is required.');
      return;
    }

    if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
      setErrorMessage('Hourly rate must be a non-negative number.');
      return;
    }

    if (!Number.isFinite(revisionRounds) || revisionRounds < 0) {
      setErrorMessage('Included revision rounds must be a non-negative number.');
      return;
    }

    if (!Number.isFinite(extraRoundFee) || extraRoundFee < 0) {
      setErrorMessage('Extra revision round fee must be a non-negative number.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createProject(store, {
        name: trimmedName,
        clientLabel: clientLabel.trim() || 'Client',
        language,
        hourlyRate,
        currency: currency.trim() || 'INR',
        revisionRounds: Math.round(revisionRounds),
        extraRoundFee,
      });

      setName('');
      setClientLabel('');
      setLanguage('en');
      setHourlyRate(1000);
      setCurrency('INR');
      setRevisionRounds(2);
      setExtraRoundFee(0);
      setStatusMessage(`Created project "${created.name}".`);
      await loadProjects();
      onProjectsChanged();
      if (onProjectCreated) {
        onProjectCreated(created);
      } else {
        setMode('list');
        onSelectProject(created.id);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not create project.');
    } finally {
      setSubmitting(false);
    }
  };

  const openDeleteConfirmation = (project: DecryptedProject) => {
    setDeleteTarget(project);
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const cancelDeleteConfirmation = () => {
    setDeleteTarget(null);
  };

  const executePermanentDelete = async () => {
    if (!deleteTarget) {
      return;
    }

    setDeleting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetName = deleteTarget.name;
      await deleteProject(store, deleteTarget.id);
      setDeleteTarget(null);
      setStatusMessage(
        `Permanently deleted "${targetName}" from this device. It cannot be recovered.`,
      );
      await loadProjects();
      onProjectsChanged();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete project.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  if (mode === 'create') {
    return (
      <section className="bento-page" style={{ maxWidth: 740 }} aria-label="New Project">
        <BentoPageHeader
          eyebrow="New Workspace"
          title="New Project"
          subtitle="Set up a private workspace for one client. Chats, briefs, and forms stay separated."
          actions={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={<ArrowLeft size={16} aria-hidden="true" />}
              label="All Projects"
              onClick={() => {
                setErrorMessage(null);
                setMode('list');
              }}
            />
          }
        />

        {pendingChatBanner ? (
          <Banner
            status="info"
            collapsible={false}
            title="Create a project for your chat"
            description={pendingChatBanner}
          />
        ) : null}

        {errorMessage ? (
          <Banner status="error" role="alert" aria-live="assertive" title={errorMessage} />
        ) : null}

        <BentoSectionCard
          tone={LANGUAGE_TONE[language]}
          icon={<FolderPlus size={18} aria-hidden="true" />}
          title="Workspace details"
          description="Keep each client's requests, verified quotes, and rate defaults inside one locked project."
        >
          <form
            onSubmit={(e) => {
              void handleCreateSubmit(e);
            }}
          >
            <FormLayout>
              <VStack gap={2}>
                <Text weight="semibold" size="sm">
                  Workspace identity
                </Text>
                <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                  <TextInput
                    id={`${formId}-name`}
                    htmlName="projectName"
                    label="Project Name"
                    isRequired
                    value={name}
                    onChange={setName}
                    placeholder="e.g. Bakery Website"
                    description="Short title shown in your sidebar and reports"
                  />
                  <TextInput
                    id={`${formId}-client`}
                    htmlName="clientLabel"
                    label="Client Name"
                    value={clientLabel}
                    onChange={setClientLabel}
                    placeholder="e.g. Meera"
                    description="Who this project is for (optional)"
                  />
                </Grid>
              </VStack>

              <Divider />

              <Collapsible
                defaultIsOpen={false}
                trigger={
                  <VStack gap={0.5} hAlign="start">
                    <Text weight="semibold" size="sm">
                      Optional: revision &amp; billing defaults
                    </Text>
                    <Text type="supporting" color="secondary">
                      {LANGUAGE_LABELS[language]} · {currency.trim() || 'INR'} {String(hourlyRate)}
                      /hr · {pluralize(Math.round(revisionRounds), 'revision')}
                    </Text>
                  </VStack>
                }
              >
                <VStack gap={3} paddingBlockStart={3}>
                  <Grid columns={{ minWidth: 160, max: 3 }} gap={3}>
                    <Selector
                      id={`${formId}-lang`}
                      htmlName="projectLanguage"
                      label="Language"
                      options={LANGUAGE_OPTIONS}
                      value={language}
                      onChange={(value) => {
                        const parsed = SupportedLanguageSchema.safeParse(value);
                        if (parsed.success) {
                          setLanguage(parsed.data);
                        }
                      }}
                    />
                    <NumberInput
                      id={`${formId}-rate`}
                      htmlName="hourlyRate"
                      label="Hourly Rate"
                      min={0}
                      step={1}
                      value={hourlyRate}
                      onChange={setHourlyRate}
                    />
                    <TextInput
                      id={`${formId}-currency`}
                      htmlName="currency"
                      label="Currency"
                      value={currency}
                      onChange={setCurrency}
                    />
                  </Grid>
                  <Grid columns={{ minWidth: 180, max: 2 }} gap={3}>
                    <NumberInput
                      id={`${formId}-revisions`}
                      htmlName="revisionRounds"
                      label="Included revision rounds"
                      min={0}
                      step={1}
                      value={revisionRounds}
                      onChange={setRevisionRounds}
                    />
                    <NumberInput
                      id={`${formId}-extra-fee`}
                      htmlName="extraRoundFee"
                      label={`Extra round fee (${currency.trim() || 'INR'})`}
                      min={0}
                      step={50}
                      value={extraRoundFee}
                      onChange={setExtraRoundFee}
                    />
                  </Grid>
                </VStack>
              </Collapsible>

              <Divider />

              <HStack gap={2} wrap="wrap" vAlign="center">
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={submitting}
                  isDisabled={submitting}
                  icon={<Plus size={16} aria-hidden="true" />}
                  label={submitting ? 'Creating Project…' : 'Create Project'}
                />
                <Button
                  type="button"
                  variant="secondary"
                  isDisabled={submitting}
                  label="Cancel"
                  onClick={() => {
                    setErrorMessage(null);
                    setMode('list');
                  }}
                />
              </HStack>
            </FormLayout>
          </form>
        </BentoSectionCard>

        <div className="bento-card bento-tone-green" style={{ padding: '16px 20px' }}>
          <VStack gap={2} width="100%">
            <HStack gap={3} vAlign="center" wrap="nowrap">
              <span className="bento-icon-chip" aria-hidden="true">
                <Lock size={16} />
              </span>
              <VStack gap={0.5}>
                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--b-title)' }}>
                  Saved privately on this device
                </span>
                <span style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--b-body)' }}>
                  No account needed. Each project is locked separately inside your browser. Export
                  briefs or a Share &amp; Import backup link anytime.
                </span>
              </VStack>
            </HStack>
            <Collapsible
              defaultIsOpen={false}
              trigger={
                <Text type="supporting" color="secondary">
                  Technical security details
                </Text>
              }
            >
              <Text type="supporting" color="secondary">
                Each project receives its own non-extractable AES-256-GCM encryption key stored
                separately from ciphertext rows in IndexedDB. Deleting a project destroys its key
                first (crypto-shredding) before removing stored records.
              </Text>
            </Collapsible>
          </VStack>
        </div>
      </section>
    );
  }

  return (
    <section className="bento-page" aria-label="All Projects">
      <BentoPageHeader
        eyebrow="Workspaces"
        title="All Projects"
        badge={<Badge label={pluralize(projects.length, 'project')} variant="neutral" />}
        subtitle="Open a project to manage its Home, Chat History, Brief, and Change Orders. Every project stays private and separated on this device."
        actions={
          <Button
            type="button"
            variant="primary"
            icon={<Plus size={16} aria-hidden="true" />}
            label="New Project"
            onClick={() => {
              setErrorMessage(null);
              setStatusMessage(null);
              setMode('create');
            }}
          />
        }
      />

      <AutoDismissBanner
        message={errorMessage}
        status="error"
        onDismiss={() => {
          setErrorMessage(null);
        }}
      />

      <AutoDismissBanner
        message={statusMessage}
        status="success"
        onDismiss={() => {
          setStatusMessage(null);
        }}
      />

      {!loading && projects.length > 0 ? (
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
                id={`${formId}-search`}
                label="Search projects"
                placeholder="Filter by project name, client, or language…"
                value={searchQuery}
                width="100%"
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

      {loading ? (
        <div className="bento-grid-2" role="status" aria-label="Loading projects">
          <div className="bento-card bento-tone-neutral">
            <Skeleton height={132} width="100%" radius={2} index={0} />
          </div>
          <div className="bento-card bento-tone-neutral">
            <Skeleton height={132} width="100%" radius={2} index={1} />
          </div>
        </div>
      ) : projects.length === 0 ? (
        <div className="bento-card bento-tone-blue" style={{ padding: '28px 24px' }}>
          <EmptyState
            icon={<BrieforaSymbol size={40} alt="" />}
            title="Start your first private project"
            description="Keep each client's requests, verified quotes, briefs, and change records organized in an encrypted workspace on this device."
            actions={
              <Button
                type="button"
                variant="primary"
                icon={<Plus size={16} aria-hidden="true" />}
                label="New Project"
                onClick={() => {
                  setMode('create');
                }}
              />
            }
          />
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="bento-card bento-tone-neutral" style={{ padding: '24px' }}>
          <EmptyState
            isCompact
            title="No matching projects"
            description="Try a different project name, client, or language."
            actions={
              <Button
                type="button"
                variant="secondary"
                label="Clear search"
                onClick={() => {
                  setSearchQuery('');
                }}
              />
            }
          />
        </div>
      ) : (
        <div className="bento-grid-2">
          {filteredProjects.map((project) => {
            const isActive = project.id === activeProjectId;
            return (
              <ClickableCard
                key={project.id}
                label={`Open project ${project.name}`}
                variant="default"
                padding={4}
                onClick={() => {
                  onSelectProject(project.id);
                  setStatusMessage(`Opened project "${project.name}".`);
                }}
              >
                <VStack gap={3} width="100%">
                  <HStack hAlign="between" vAlign="start" gap={3} width="100%">
                    <HStack gap={3} vAlign="start" style={{ minWidth: 0, flex: 1 }}>
                      <span
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-default bg-muted text-primary"
                        aria-hidden="true"
                      >
                        {isActive ? <FolderOpen size={18} /> : <FolderKanban size={18} />}
                      </span>
                      <VStack gap={1} style={{ minWidth: 0, flex: 1 }}>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <Heading level={4}>{project.name}</Heading>
                          {isActive ? (
                            <Badge
                              label="Active"
                              variant="success"
                              icon={<CheckCircle2 size={12} aria-hidden="true" />}
                            />
                          ) : null}
                        </HStack>
                        <HStack gap={1.5} vAlign="center">
                          <User size={13} aria-hidden="true" className="shrink-0 text-secondary" />
                          <Text type="supporting" color="secondary">
                            Client: {project.client_label}
                          </Text>
                        </HStack>
                      </VStack>
                    </HStack>

                    <MoreMenu
                      label={`More actions for ${project.name}`}
                      placement="below"
                      alignment="end"
                      presentation="adaptive"
                      items={[
                        {
                          id: 'open-home',
                          label: 'Open Home',
                          icon: <FolderOpen size={15} aria-hidden="true" />,
                          onClick: () => {
                            onSelectProject(project.id);
                          },
                        },
                        ...(onOpenProjectChat
                          ? [
                              {
                                id: 'open-chat',
                                label: 'Start Chat',
                                icon: <MessageSquare size={15} aria-hidden="true" />,
                                onClick: () => {
                                  onOpenProjectChat(project.id);
                                },
                              },
                            ]
                          : []),
                        ...(onOpenProjectShare
                          ? [
                              {
                                id: 'share-backup',
                                label: 'Save / Share backup',
                                icon: <Share2 size={15} aria-hidden="true" />,
                                onClick: () => {
                                  onOpenProjectShare(project.id);
                                },
                              },
                            ]
                          : []),
                        { type: 'divider' },
                        {
                          id: 'delete-permanently',
                          label: 'Delete permanently',
                          variant: 'destructive',
                          icon: <Trash2 size={15} aria-hidden="true" />,
                          onClick: () => {
                            openDeleteConfirmation(project);
                          },
                        },
                      ]}
                    />
                  </HStack>

                  <HStack gap={1.5} wrap="wrap">
                    <Token
                      size="sm"
                      icon={<Globe size={12} aria-hidden="true" />}
                      label={LANGUAGE_LABELS[project.language]}
                    />
                    <Token
                      size="sm"
                      label={`${project.currency} ${String(project.hourly_rate)}/hr`}
                    />
                  </HStack>

                  <Divider />

                  <HStack hAlign="between" vAlign="center" gap={2} width="100%">
                    <HStack gap={1.5} vAlign="center">
                      <Lock size={13} aria-hidden="true" className="shrink-0 text-secondary" />
                      <Text type="supporting" color="secondary">
                        Encrypted locally
                      </Text>
                    </HStack>
                    <Button
                      type="button"
                      size="sm"
                      variant={isActive ? 'primary' : 'secondary'}
                      aria-current={isActive ? 'true' : undefined}
                      icon={<ArrowRight size={14} aria-hidden="true" />}
                      label="Open"
                      onClick={() => {
                        onSelectProject(project.id);
                        setStatusMessage(`Opened project "${project.name}".`);
                      }}
                    />
                  </HStack>
                </VStack>
              </ClickableCard>
            );
          })}
        </div>
      )}

      <AlertDialog
        isOpen={deleteTarget !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen && !deleting) {
            cancelDeleteConfirmation();
          }
        }}
        title={deleteTarget ? `Delete "${deleteTarget.name}" permanently?` : 'Delete project?'}
        description="Permanent delete removes all stored chats, briefs, snapshots, and change orders for this project from your device. This action cannot be undone."
        cancelLabel="Cancel"
        actionLabel={deleting ? 'Deleting permanently...' : 'Delete permanently'}
        actionVariant="destructive"
        isActionLoading={deleting}
        onAction={() => {
          void executePermanentDelete();
        }}
      />

      <VStack gap={3} width="100%">
        <h2
          style={{
            margin: 0,
            fontSize: 14,
            fontWeight: 700,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
            color: 'var(--color-text-secondary, #6b7280)',
          }}
        >
          How Briefora protects your work
        </h2>
        <div className="bento-grid-3">
          <Card variant="default" padding={4}>
            <VStack gap={2}>
              <span
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-default bg-muted text-primary"
                aria-hidden="true"
              >
                <Lock size={16} />
              </span>
              <Heading level={4}>Separate &amp; private</Heading>
              <Text type="supporting" color="secondary">
                Each client workspace is locked separately in this browser. Deleting a project
                removes it permanently so it cannot be recovered.
              </Text>
              <Collapsible
                defaultIsOpen={false}
                trigger={
                  <Text type="supporting" color="secondary">
                    Technical security details
                  </Text>
                }
              >
                <Text type="supporting" color="secondary">
                  Protected with per-project non-extractable AES-256-GCM keys stored apart from
                  encrypted rows. Permanent delete crypto-shreds the key before deleting records.
                </Text>
              </Collapsible>
            </VStack>
          </Card>

          <Card variant="default" padding={4}>
            <VStack gap={2}>
              <span
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-default bg-muted text-primary"
                aria-hidden="true"
              >
                <ShieldCheck size={16} />
              </span>
              <Heading level={4}>Verified quotes only</Heading>
              <Text type="supporting" color="secondary">
                Confirmed = backed by a real quote. Unclear = needs detail. Missing = not mentioned
                yet.
              </Text>
            </VStack>
          </Card>

          <Card variant="default" padding={4}>
            <VStack gap={2}>
              <span
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-default bg-muted text-primary"
                aria-hidden="true"
              >
                <Download size={16} />
              </span>
              <Heading level={4}>Portable backups</Heading>
              <Text type="supporting" color="secondary">
                Work auto-saves locally on this device. Export briefs or encrypted Share backup
                links anytime.
              </Text>
            </VStack>
          </Card>
        </div>
      </VStack>
    </section>
  );
}
