import { useCallback, useEffect, useId, useMemo, useState, type SyntheticEvent } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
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
import { HomeIcon, PlusIcon, TrashIcon } from '@/ui/components/NavIcons';
import { validateDeleteConfirmation } from '@/ui/state/app-state';

/**
 * Projects Screen — Separates "All Projects" (list only, destructive delete in MoreMenu)
 * from the dedicated "New Project" creation view.
 * Governing spec: BP §7 (F01, F02), §8.2, §15.1, §15.2, §20.1, §20.2; Fig 8, Fig 9; docs/ui-brief.md.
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
  en: 'English (en)',
  ta: 'Tamil (ta)',
  tanglish: 'Tanglish (tanglish)',
  hi: 'Hindi (hi)',
  hinglish: 'Hinglish (hinglish)',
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
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DecryptedProject | null>(null);
  const [deleteTypedName, setDeleteTypedName] = useState('');
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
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
        proj.language.toLowerCase().includes(q),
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

    setSubmitting(true);
    try {
      const created = await createProject(store, {
        name: trimmedName,
        clientLabel: clientLabel.trim() || 'Client',
        language,
        hourlyRate,
        currency: currency.trim() || 'INR',
      });

      setName('');
      setClientLabel('');
      setLanguage('en');
      setHourlyRate(1000);
      setCurrency('INR');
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
    setDeleteTypedName('');
    setDeleteConfirmed(false);
    setErrorMessage(null);
    setStatusMessage(null);
  };

  const cancelDeleteConfirmation = () => {
    setDeleteTarget(null);
    setDeleteTypedName('');
    setDeleteConfirmed(false);
  };

  const handleConfirmDelete = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!deleteTarget) {
      return;
    }

    const check = validateDeleteConfirmation(deleteTarget.name, deleteTypedName, deleteConfirmed);
    if (!check.valid) {
      setErrorMessage(check.reason ?? 'Delete confirmation is incomplete.');
      return;
    }

    setDeleting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetName = deleteTarget.name;
      await deleteProject(store, deleteTarget.id);
      setDeleteTarget(null);
      setDeleteTypedName('');
      setDeleteConfirmed(false);
      setStatusMessage(`Permanently deleted project "${targetName}" and destroyed its key.`);
      await loadProjects();
      onProjectsChanged();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to delete project.');
    } finally {
      setDeleting(false);
    }
  };

  const deleteValidation = deleteTarget
    ? validateDeleteConfirmation(deleteTarget.name, deleteTypedName, deleteConfirmed)
    : { valid: false };

  if (mode === 'create') {
    return (
      <VStack
        as="section"
        gap={5}
        maxWidth={720}
        width="100%"
        className="mx-auto"
        aria-labelledby={`${formId}-create-heading`}
      >
        <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
          <VStack gap={0.5}>
            <Heading level={2} id={`${formId}-create-heading`}>
              New Project
            </Heading>
            <Text type="supporting" color="secondary">
              Set up a private workspace for one client. Chats, briefs, and forms stay separated.
            </Text>
          </VStack>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            icon={<Icon icon="chevronLeft" size="sm" />}
            label="All Projects"
            onClick={() => {
              setErrorMessage(null);
              setMode('list');
            }}
          />
        </HStack>

        {pendingChatBanner ? (
          <Banner
            status="info"
            collapsible={false}
            title="Create a project for your chat"
            description={pendingChatBanner}
          />
        ) : null}

        {errorMessage && (
          <Banner status="error" role="alert" aria-live="assertive" title={errorMessage} />
        )}

        <Card padding={5}>
          <form
            onSubmit={(e) => {
              void handleCreateSubmit(e);
            }}
          >
            <FormLayout>
              <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                <TextInput
                  id={`${formId}-name`}
                  htmlName="projectName"
                  label="Project name"
                  isRequired
                  value={name}
                  onChange={setName}
                  placeholder="e.g. Bakery Website"
                  description="Short title shown in your sidebar and reports"
                />
                <TextInput
                  id={`${formId}-client`}
                  htmlName="clientLabel"
                  label="Client label"
                  value={clientLabel}
                  onChange={setClientLabel}
                  placeholder="e.g. Meera"
                  description="Who this project is for (optional)"
                />
              </Grid>

              <Grid columns={{ minWidth: 160, max: 3 }} gap={3}>
                <Selector
                  id={`${formId}-lang`}
                  htmlName="projectLanguage"
                  label="Project language"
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
                  label="Hourly rate"
                  min={0}
                  step={1}
                  isRequired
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

              <Divider />

              <HStack gap={2} wrap="wrap">
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={submitting}
                  isDisabled={submitting}
                  icon={<Icon icon={PlusIcon} size="sm" />}
                  label={submitting ? 'Creating project...' : 'Create project'}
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
        </Card>

        <Banner
          status="info"
          collapsible={false}
          title="Saved privately on this device"
          description="No account needed. Each project gets its own encryption key in your browser. You can export briefs or a Share & Import backup link anytime."
        />
      </VStack>
    );
  }

  return (
    <VStack
      as="section"
      gap={5}
      maxWidth={960}
      width="100%"
      className="mx-auto"
      aria-labelledby={`${formId}-heading`}
    >
      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
        <VStack gap={0.5}>
          <HStack gap={2} vAlign="center">
            <Heading level={2} id={`${formId}-heading`}>
              All Projects
            </Heading>
            <Badge label={projects.length} variant="neutral" />
          </HStack>
          <Text type="supporting" color="secondary">
            Pick a previous project to open its Home, Chat History, Brief, and reports. Every
            project is encrypted separately on this device.
          </Text>
        </VStack>

        <Button
          type="button"
          variant="primary"
          icon={<Icon icon={PlusIcon} size="sm" />}
          label="New Project"
          onClick={() => {
            setErrorMessage(null);
            setStatusMessage(null);
            setMode('create');
          }}
        />
      </HStack>

      {errorMessage && (
        <Banner status="error" role="alert" aria-live="assertive" title={errorMessage} />
      )}

      {statusMessage && (
        <Banner status="success" role="status" aria-live="polite" title={statusMessage} />
      )}

      {projects.length > 2 && (
        <TextInput
          id={`${formId}-search`}
          label="Search projects"
          placeholder="Filter by project name, client, or language..."
          value={searchQuery}
          onChange={setSearchQuery}
        />
      )}

      {loading ? (
        <Grid columns={{ minWidth: 260, max: 2 }} gap={3} width="100%" role="status" aria-label="Loading projects">
          <Skeleton height={116} width="100%" radius={2} index={0} />
          <Skeleton height={116} width="100%" radius={2} index={1} />
        </Grid>
      ) : projects.length === 0 ? (
        <Card padding={5}>
          <EmptyState
            title="No saved projects yet"
            description="Create your first project to keep client requests, verified quotes, briefs, and change records organized privately on this device."
            actions={
              <Button
                type="button"
                variant="primary"
                icon={<Icon icon={PlusIcon} size="sm" />}
                label="New Project"
                onClick={() => {
                  setMode('create');
                }}
              />
            }
          />
        </Card>
      ) : filteredProjects.length === 0 ? (
        <Card padding={4}>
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
        </Card>
      ) : (
        <Grid columns={{ minWidth: 260, max: 2 }} gap={3} width="100%">
          {filteredProjects.map((project) => {
            const isActive = project.id === activeProjectId;
            return (
              <Card key={project.id} padding={4} variant={isActive ? 'muted' : 'default'}>
                <VStack gap={3} width="100%">
                  <HStack hAlign="between" vAlign="start" gap={2} width="100%">
                    <VStack gap={0.5}>
                      <HStack gap={2} vAlign="center" wrap="wrap">
                        <Heading level={3}>{project.name}</Heading>
                        {isActive ? (
                          <Token
                            size="sm"
                            color="green"
                            icon={<Icon icon="check" color="green" size="xsm" />}
                            label="Active"
                          />
                        ) : null}
                      </HStack>
                      <Text type="supporting" color="secondary">
                        Client: {project.client_label}
                      </Text>
                    </VStack>

                    <MoreMenu
                      label={`More actions for ${project.name}`}
                      placement="below"
                      alignment="end"
                      presentation="adaptive"
                      items={[
                        {
                          id: 'open-home',
                          label: 'Open Home',
                          icon: <Icon icon={HomeIcon} size="sm" />,
                          onClick: () => {
                            onSelectProject(project.id);
                          },
                        },
                        ...(onOpenProjectChat
                          ? [
                              {
                                id: 'open-chat',
                                label: 'Start Chat',
                                icon: 'upload' as const,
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
                                icon: 'externalLink' as const,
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
                          icon: <Icon icon={TrashIcon} size="sm" />,
                          onClick: () => {
                            openDeleteConfirmation(project);
                          },
                        },
                      ]}
                    />
                  </HStack>

                  <HStack gap={1.5} wrap="wrap">
                    <Token size="sm" label={LANGUAGE_LABELS[project.language]} />
                    <Token
                      size="sm"
                      label={`${project.currency} ${String(project.hourly_rate)}/hr`}
                    />
                  </HStack>

                  <HStack hAlign="between" vAlign="center" gap={2} width="100%">
                    <Text type="supporting" color="secondary">
                      Encrypted locally
                    </Text>
                    <Button
                      type="button"
                      size="sm"
                      variant={isActive ? 'primary' : 'secondary'}
                      aria-current={isActive ? 'true' : undefined}
                      label={isActive ? 'Open Home' : 'Open project'}
                      onClick={() => {
                        onSelectProject(project.id);
                        setStatusMessage(`Opened project "${project.name}".`);
                      }}
                    />
                  </HStack>
                </VStack>
              </Card>
            );
          })}
        </Grid>
      )}

      {deleteTarget && (
        <section aria-labelledby={`${formId}-delete-heading`} role="region">
          <Card variant="red" padding={4}>
            <VStack gap={4}>
              <Heading level={3} id={`${formId}-delete-heading`}>
                Confirm Permanent Delete: {deleteTarget.name}
              </Heading>

              <Banner
                status="warning"
                collapsible={false}
                title="Crypto-shredding permanently destroys this project key"
                description="Permanent delete removes this project's encryption key first and then deletes all stored project rows. Without the key, the data cannot be read again."
              />

              <form
                onSubmit={(e) => {
                  void handleConfirmDelete(e);
                }}
              >
                <FormLayout>
                  <CheckboxInput
                    id={`${formId}-delete-confirm-checkbox`}
                    label="I understand this permanently destroys the project key and cannot be undone."
                    value={deleteConfirmed}
                    onChange={setDeleteConfirmed}
                  />

                  <TextInput
                    id={`${formId}-delete-typed-name`}
                    label={`Type the project name "${deleteTarget.name}" to confirm`}
                    value={deleteTypedName}
                    onChange={setDeleteTypedName}
                    autoComplete="off"
                  />

                  <HStack gap={2} wrap="wrap">
                    <Button
                      type="submit"
                      variant="destructive"
                      isLoading={deleting}
                      isDisabled={!deleteValidation.valid || deleting}
                      label={deleting ? 'Deleting permanently...' : 'Confirm permanent delete'}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      isDisabled={deleting}
                      label="Cancel"
                      onClick={cancelDeleteConfirmation}
                    />
                  </HStack>
                </FormLayout>
              </form>
            </VStack>
          </Card>
        </section>
      )}

      <Card padding={4} variant="muted">
        <VStack gap={2}>
          <Heading level={3}>Quick Guide: How Briefora saves your work</Heading>
          <Grid columns={{ minWidth: 200, max: 3 }} gap={3} width="100%">
            <VStack gap={0.5}>
              <Text weight="semibold">1. Create a project</Text>
              <Text type="supporting" color="secondary">
                Keep each client&apos;s chats, quotes, brief, and changes in its own locked space.
              </Text>
            </VStack>
            <VStack gap={0.5}>
              <Text weight="semibold">2. Understand reports</Text>
              <Text type="supporting" color="secondary">
                Confirmed = backed by a quote. Unclear = needs detail. Missing = not mentioned yet.
              </Text>
            </VStack>
            <VStack gap={0.5}>
              <Text weight="semibold">3. Save for later</Text>
              <Text type="supporting" color="secondary">
                Work auto-saves locally in this browser. Use Export or Share backup link to keep an
                off-device copy.
              </Text>
            </VStack>
          </Grid>
        </VStack>
      </Card>
    </VStack>
  );
}
