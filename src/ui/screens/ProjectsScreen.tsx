import { useCallback, useEffect, useId, useState, type SyntheticEvent } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { List, ListItem } from '@astryxdesign/core/List';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { createProject, deleteProject, listProjects } from '@/services/project';
import type { BrieforaStore, DecryptedProject } from '@/services/runtime';
import { SupportedLanguageSchema, type SupportedLanguage } from '@/shared/schemas';
import { validateDeleteConfirmation } from '@/ui/state/app-state';

/**
 * Projects Screen — Create, switch, and permanently delete (crypto-shred) isolated projects.
 * Governing spec: BP §7 (F01, F02), §8.2, §15.1, §15.2, §20.1, §20.2; Fig 8, Fig 9; docs/ui-brief.md.
 */

export interface ProjectsScreenProps {
  store: BrieforaStore;
  activeProjectId: string | null;
  onSelectProject: (id: string) => void;
  onProjectCreated?: (project: DecryptedProject) => void;
  onProjectsChanged: () => void;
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
  onSelectProject,
  onProjectCreated,
  onProjectsChanged,
}: ProjectsScreenProps) {
  const formId = useId();
  const [projects, setProjects] = useState<DecryptedProject[]>([]);
  const [loading, setLoading] = useState(true);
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
      const items = await listProjects(store);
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

  return (
    <section aria-labelledby={`${formId}-heading`}>
      <VStack gap={5}>
        <VStack gap={1}>
          <Heading level={2} id={`${formId}-heading`}>
            Projects
          </Heading>
          <Text type="supporting" color="secondary">
            Each project uses its own encryption key on this device. Switching projects loads only
            that project&apos;s data.
          </Text>
        </VStack>

        {errorMessage && (
          <Banner status="error" role="alert" aria-live="assertive" title={errorMessage} />
        )}

        {statusMessage && (
          <Banner status="success" role="status" aria-live="polite" title={statusMessage} />
        )}

        <section aria-labelledby={`${formId}-create-heading`}>
          <Card>
            <VStack gap={4}>
              <Heading level={3} id={`${formId}-create-heading`}>
                New Project
              </Heading>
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
                    />
                    <TextInput
                      id={`${formId}-client`}
                      htmlName="clientLabel"
                      label="Client label"
                      value={clientLabel}
                      onChange={setClientLabel}
                      placeholder="e.g. Meera"
                    />
                  </Grid>

                  <Grid columns={{ minWidth: 180, max: 3 }} gap={3}>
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

                  <HStack>
                    <Button
                      type="submit"
                      variant="primary"
                      isLoading={submitting}
                      isDisabled={submitting}
                      label={submitting ? 'Creating project...' : 'Create project'}
                    />
                  </HStack>
                </FormLayout>
              </form>
            </VStack>
          </Card>
        </section>

        <section aria-labelledby={`${formId}-list-heading`}>
          <Card>
            <VStack gap={3}>
              <HStack gap={2} align="center">
                <Heading level={3} id={`${formId}-list-heading`}>
                  Saved Projects
                </Heading>
                <Badge label={projects.length} />
              </HStack>

              {loading ? (
                <VStack gap={3} role="status" aria-label="Loading projects">
                  <Skeleton height={52} width="100%" radius={2} index={0} />
                  <Skeleton height={52} width="100%" radius={2} index={1} />
                  <Skeleton height={52} width="100%" radius={2} index={2} />
                </VStack>
              ) : projects.length === 0 ? (
                <EmptyState
                  isCompact
                  title="No projects yet"
                  description="Create a project above to begin."
                />
              ) : (
                <List hasDividers edge="flush">
                  {projects.map((project) => {
                    const isActive = project.id === activeProjectId;
                    return (
                      <ListItem
                        key={project.id}
                        itemKey={project.id}
                        isSelected={isActive}
                        label={
                          <HStack gap={2} align="center" wrap="wrap">
                            <Text weight="semibold">{project.name}</Text>
                            {isActive ? (
                              <Token
                                size="sm"
                                color="green"
                                icon={<Icon icon="check" color="green" size="xsm" />}
                                label="Active"
                              />
                            ) : null}
                          </HStack>
                        }
                        description={`Client: ${project.client_label} · Language: ${project.language} · Rate: ${project.currency} ${String(project.hourly_rate)}/hr`}
                        endContent={
                          <HStack gap={2} wrap="wrap">
                            <Button
                              type="button"
                              size="sm"
                              variant={isActive ? 'primary' : 'secondary'}
                              aria-current={isActive ? 'true' : undefined}
                              label={isActive ? 'Active project' : 'Open project'}
                              onClick={() => {
                                onSelectProject(project.id);
                                setStatusMessage(`Switched active project to "${project.name}".`);
                              }}
                            />
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              aria-label={`Delete project ${project.name} permanently`}
                              label="Delete permanently"
                              onClick={() => {
                                openDeleteConfirmation(project);
                              }}
                            />
                          </HStack>
                        }
                      />
                    );
                  })}
                </List>
              )}
            </VStack>
          </Card>
        </section>

        {deleteTarget && (
          <section aria-labelledby={`${formId}-delete-heading`} role="region">
            <Card variant="red">
              <VStack gap={4}>
                <Heading level={3} id={`${formId}-delete-heading`}>
                  Confirm Permanent Delete: {deleteTarget.name}
                </Heading>

                <Banner
                  status="warning"
                  title="Crypto-shredding permanently destroys this project key"
                  description="Permanent delete removes this project's encryption key first and then deletes all stored project rows (crypto-shredding). Without the key, the data cannot be read. Note: a browser or operating system backup may still hold encrypted ciphertext, which cannot be decrypted without the deleted key, so the data is gone for practical purposes."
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
      </VStack>
    </section>
  );
}
