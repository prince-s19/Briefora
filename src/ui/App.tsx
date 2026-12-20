import { useId } from 'react';
import { ProjectsScreen } from '@/ui/screens/ProjectsScreen';
import { SettingsScreen } from '@/ui/screens/SettingsScreen';
import {
  APP_SCREENS,
  SCREEN_LABELS,
  getScreenAvailability,
  useBrieforaAppState,
} from '@/ui/state/app-state';

/**
 * Briefora Root Shell (neutral semantic HTML pending `Q-001` / `docs/ui-brief.md`).
 * Governing spec: BP §8.2, §19, §20.1; AGENTS.md §2.9.
 * TODO(ui-brief): awaiting user instructions for theme, typography, colours, layout, icons, copy, and motion.
 */
export function App() {
  const headingId = useId();
  const {
    store,
    state,
    setScreen,
    setAiEnabled,
    selectProject,
    refreshProjects,
    refreshActiveProject,
    changeUiLanguage,
  } = useBrieforaAppState();

  const availability = getScreenAvailability(state.screen, state.activeProject);

  return (
    <div>
      {/* TODO(ui-brief): awaiting user instructions */}
      <header aria-labelledby={headingId}>
        <h1 id={headingId}>Briefora</h1>

        <div role="status" aria-live="polite">
          {state.isOnline
            ? 'Network status: Online'
            : 'Network status: Offline — local rules and briefs work without network; AI features are unavailable.'}
        </div>

        <div>
          <input
            id="briefora-ai-toggle"
            type="checkbox"
            checked={state.aiEnabled}
            onChange={(e) => {
              setAiEnabled(e.target.checked);
            }}
          />
          <label htmlFor="briefora-ai-toggle">
            Enable optional AI assistance (masked text only)
          </label>
        </div>

        <p>
          Active project:{' '}
          {state.activeProject
            ? `${state.activeProject.name} (${state.activeProject.client_label})`
            : 'None selected'}{' '}
          | UI language: {state.uiLanguage}
        </p>

        <nav aria-label="Primary navigation">
          <ul>
            {APP_SCREENS.map((screenId) => (
              <li key={screenId}>
                <button
                  type="button"
                  aria-current={state.screen === screenId ? 'page' : undefined}
                  onClick={() => {
                    setScreen(screenId);
                  }}
                >
                  {SCREEN_LABELS[screenId]}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main>
        {state.error && (
          <div role="alert" aria-live="assertive">
            {state.error}
          </div>
        )}

        {!availability.available ? (
          <section aria-label="Project required">
            <h2>Project Required</h2>
            <p role="status">{availability.reason}</p>
            <button
              type="button"
              onClick={() => {
                setScreen('projects');
              }}
            >
              Go to Projects
            </button>
          </section>
        ) : state.screen === 'projects' ? (
          <ProjectsScreen
            store={store}
            activeProjectId={state.activeProjectId}
            onSelectProject={(id) => {
              void selectProject(id);
            }}
            onProjectsChanged={() => {
              void refreshProjects();
            }}
          />
        ) : state.screen === 'settings' ? (
          <SettingsScreen
            store={store}
            project={state.activeProject}
            uiLanguage={state.uiLanguage}
            onUiLanguageChange={(lang) => {
              void changeUiLanguage(lang);
            }}
            onProjectUpdated={() => {
              void refreshActiveProject();
            }}
            onOpenShareExport={() => {
              setScreen('share');
            }}
          />
        ) : (
          <section aria-label={SCREEN_LABELS[state.screen]}>
            <h2>{SCREEN_LABELS[state.screen]}</h2>
            <p>TODO(ui-brief): awaiting user instructions (screen module pending integration)</p>
          </section>
        )}
      </main>
    </div>
  );
}
