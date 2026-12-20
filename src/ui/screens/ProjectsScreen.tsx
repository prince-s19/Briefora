import { useCallback, useEffect, useId, useState, type SyntheticEvent } from 'react';
import { createProject, deleteProject, listProjects } from '@/services/project';
import type { BrieforaStore, DecryptedProject } from '@/services/runtime';
import { SupportedLanguageSchema, type SupportedLanguage } from '@/shared/schemas';
import { validateDeleteConfirmation } from '@/ui/state/app-state';

/**
 * Projects Screen — Create, switch, and permanently delete (crypto-shred) isolated projects.
 * Governing spec: BP §7 (F01, F02), §8.2, §15.1, §15.2, §20.1; Fig 8, Fig 9; AGENTS.md §2.9.
 * TODO(ui-brief): awaiting user instructions (neutral unstyled semantic HTML only).
 */

export interface ProjectsScreenProps {
  store: BrieforaStore;
  activeProjectId: string | null;
  onSelectProject: (id: string) => void;
  onProjectsChanged: () => void;
}

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English (en)',
  ta: 'Tamil (ta)',
  tanglish: 'Tanglish (tanglish)',
  hi: 'Hindi (hi)',
  hinglish: 'Hinglish (hinglish)',
};

export function ProjectsScreen({
  store,
  activeProjectId,
  onSelectProject,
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
  const [hourlyRate, setHourlyRate] = useState('1000');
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

    const parsedRate = Number(hourlyRate);
    if (!Number.isFinite(parsedRate) || parsedRate < 0) {
      setErrorMessage('Hourly rate must be a non-negative number.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createProject(store, {
        name: trimmedName,
        clientLabel: clientLabel.trim() || 'Client',
        language,
        hourlyRate: parsedRate,
        currency: currency.trim() || 'INR',
      });

      setName('');
      setClientLabel('');
      setLanguage('en');
      setHourlyRate('1000');
      setCurrency('INR');
      setStatusMessage(`Created project "${created.name}".`);
      await loadProjects();
      onProjectsChanged();
      onSelectProject(created.id);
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
      {/* TODO(ui-brief): awaiting user instructions */}
      <h2 id={`${formId}-heading`}>Projects</h2>
      <p>
        Each project uses its own encryption key on this device. Switching projects loads only that
        project&apos;s data.
      </p>

      {errorMessage && (
        <div role="alert" aria-live="assertive">
          {errorMessage}
        </div>
      )}

      {statusMessage && (
        <div role="status" aria-live="polite">
          {statusMessage}
        </div>
      )}

      <section aria-labelledby={`${formId}-create-heading`}>
        <h3 id={`${formId}-create-heading`}>New Project</h3>
        <form
          onSubmit={(e) => {
            void handleCreateSubmit(e);
          }}
        >
          <div>
            <label htmlFor={`${formId}-name`}>Project name</label>
            <input
              id={`${formId}-name`}
              name="projectName"
              type="text"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              placeholder="e.g. Bakery Website"
            />
          </div>

          <div>
            <label htmlFor={`${formId}-client`}>Client label</label>
            <input
              id={`${formId}-client`}
              name="clientLabel"
              type="text"
              value={clientLabel}
              onChange={(e) => {
                setClientLabel(e.target.value);
              }}
              placeholder="e.g. Meera"
            />
          </div>

          <div>
            <label htmlFor={`${formId}-lang`}>Project language</label>
            <select
              id={`${formId}-lang`}
              name="projectLanguage"
              value={language}
              onChange={(e) => {
                const parsed = SupportedLanguageSchema.safeParse(e.target.value);
                if (parsed.success) {
                  setLanguage(parsed.data);
                }
              }}
            >
              {SupportedLanguageSchema.options.map((lang) => (
                <option key={lang} value={lang}>
                  {LANGUAGE_LABELS[lang]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={`${formId}-rate`}>Hourly rate</label>
            <input
              id={`${formId}-rate`}
              name="hourlyRate"
              type="number"
              min="0"
              step="any"
              required
              value={hourlyRate}
              onChange={(e) => {
                setHourlyRate(e.target.value);
              }}
            />
          </div>

          <div>
            <label htmlFor={`${formId}-currency`}>Currency</label>
            <input
              id={`${formId}-currency`}
              name="currency"
              type="text"
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value);
              }}
            />
          </div>

          <button type="submit" disabled={submitting}>
            {submitting ? 'Creating project...' : 'Create project'}
          </button>
        </form>
      </section>

      <section aria-labelledby={`${formId}-list-heading`}>
        <h3 id={`${formId}-list-heading`}>Saved Projects</h3>
        {loading ? (
          <p role="status">Loading projects...</p>
        ) : projects.length === 0 ? (
          <p role="status">No projects yet. Create a project above to begin.</p>
        ) : (
          <ul>
            {projects.map((project) => {
              const isActive = project.id === activeProjectId;
              return (
                <li key={project.id}>
                  <div>
                    <strong>{project.name}</strong> — Client: {project.client_label} — Language:{' '}
                    {project.language} — Rate: {project.currency} {String(project.hourly_rate)}/hr
                    {isActive ? ' (Active)' : ''}
                  </div>
                  <div>
                    <button
                      type="button"
                      aria-current={isActive ? 'true' : undefined}
                      onClick={() => {
                        onSelectProject(project.id);
                        setStatusMessage(`Switched active project to "${project.name}".`);
                      }}
                    >
                      {isActive ? 'Active project' : 'Open project'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete project ${project.name} permanently`}
                      onClick={() => {
                        openDeleteConfirmation(project);
                      }}
                    >
                      Delete permanently
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {deleteTarget && (
        <section aria-labelledby={`${formId}-delete-heading`} role="region">
          <h3 id={`${formId}-delete-heading`}>Confirm Permanent Delete: {deleteTarget.name}</h3>
          <p>
            Permanent delete removes this project&apos;s encryption key first and then deletes all
            stored project rows (crypto-shredding). Without the key, the data cannot be read. Note:
            a browser or operating system backup may still hold encrypted ciphertext, which cannot
            be decrypted without the deleted key, so the data is gone for practical purposes.
          </p>
          <form
            onSubmit={(e) => {
              void handleConfirmDelete(e);
            }}
          >
            <div>
              <input
                id={`${formId}-delete-confirm-checkbox`}
                type="checkbox"
                checked={deleteConfirmed}
                onChange={(e) => {
                  setDeleteConfirmed(e.target.checked);
                }}
              />
              <label htmlFor={`${formId}-delete-confirm-checkbox`}>
                I understand this permanently destroys the project key and cannot be undone.
              </label>
            </div>

            <div>
              <label htmlFor={`${formId}-delete-typed-name`}>
                Type the project name &quot;{deleteTarget.name}&quot; to confirm
              </label>
              <input
                id={`${formId}-delete-typed-name`}
                type="text"
                value={deleteTypedName}
                onChange={(e) => {
                  setDeleteTypedName(e.target.value);
                }}
                autoComplete="off"
              />
            </div>

            <div>
              <button type="submit" disabled={!deleteValidation.valid || deleting}>
                {deleting ? 'Deleting permanently...' : 'Confirm permanent delete'}
              </button>
              <button type="button" onClick={cancelDeleteConfirmation} disabled={deleting}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}
    </section>
  );
}
