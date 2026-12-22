import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { reconstructAnalysisResult, type AnalyzeRequestResult } from '@/services/analysis';
import { createProject, listProjects, loadProjectHistory, switchProject } from '@/services/project';
import {
  createAppStore,
  type BrieforaStore,
  type DecryptedProject,
  type DeviceStyleProfileRow,
} from '@/services/runtime';
import {
  EDIT_SIGNAL_THRESHOLD,
  getStyleProfile,
  updateStyleProfile,
  type StyleUpdateProposal,
} from '@/services/style';
import type { UiLanguage } from '@/shared/schemas';

/**
 * Shared application state and pure UI view-model helpers.
 * Governing spec: BP §7 (F01, F02, F22), §8.2, §12, §15.2, §19; docs/ui-brief.md §2.
 */

export type AppScreen =
  | 'landing'
  | 'project_home'
  | 'projects'
  | 'request'
  | 'chat_history'
  | 'review'
  | 'brief'
  | 'changes'
  | 'client_link'
  | 'share'
  | 'settings';

export const APP_SCREENS: readonly AppScreen[] = [
  'landing',
  'project_home',
  'projects',
  'request',
  'chat_history',
  'review',
  'brief',
  'changes',
  'client_link',
  'share',
  'settings',
];

export const SCREEN_LABELS: Record<AppScreen, string> = {
  landing: 'Overview',
  project_home: 'Home',
  projects: 'Projects',
  request: 'Chat',
  chat_history: 'Chat History',
  review: 'Review',
  brief: 'Brief',
  changes: 'Changes',
  client_link: 'Client Link',
  share: 'Share & Import',
  settings: 'Settings',
};

export interface AppShellState {
  screen: AppScreen;
  projects: DecryptedProject[];
  activeProjectId: string | null;
  activeProject: DecryptedProject | null;
  uiLanguage: UiLanguage;
  aiEnabled: boolean;
  isOnline: boolean;
  latestAnalysis: AnalyzeRequestResult | null;
  loading: boolean;
  error: string | null;
}

/**
 * Determines the starting screen from the URL `#` fragment (Fig 7 `#q=...`, Fig 9 `#share=...`).
 * Defaults to `'landing'` when no direct link fragment is present (docs/ui-brief.md §2).
 */
export function deriveInitialScreenFromHash(hash: string): AppScreen {
  const trimmed = hash.trim();
  const fragment = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (fragment.startsWith('q=')) {
    return 'client_link';
  }
  if (fragment.startsWith('share=')) {
    return 'share';
  }
  return 'landing';
}

export function createInitialAppState(initialOnline = true, initialHash = ''): AppShellState {
  return {
    screen: deriveInitialScreenFromHash(initialHash),
    projects: [],
    activeProjectId: null,
    activeProject: null,
    uiLanguage: 'en',
    aiEnabled: true,
    isOnline: initialOnline,
    latestAnalysis: null,
    loading: true,
    error: null,
  };
}

export function getScreenAvailability(
  screen: AppScreen,
  activeProject: DecryptedProject | null,
): { available: boolean; reason?: string } {
  if (
    screen === 'landing' ||
    screen === 'projects' ||
    screen === 'client_link' ||
    screen === 'share' ||
    screen === 'settings'
  ) {
    return { available: true };
  }
  if (!activeProject) {
    return {
      available: false,
      reason: 'Select or create a project first on the Projects screen.',
    };
  }
  return { available: true };
}

/**
 * Validates permanent crypto-shred delete confirmation (BP §8.2, §15.2):
 * requires both explicit checkbox confirmation and typing the exact project name.
 */
export function validateDeleteConfirmation(
  projectName: string,
  typedName: string,
  confirmedCheckbox: boolean,
): { valid: boolean; reason?: string } {
  if (!confirmedCheckbox) {
    return {
      valid: false,
      reason: 'Confirm that you understand permanent deletion cannot be undone.',
    };
  }
  if (typedName.trim() !== projectName.trim()) {
    return {
      valid: false,
      reason: `Type the exact project name "${projectName}" to confirm deletion.`,
    };
  }
  return { valid: true };
}

/**
 * Derives all pending style update proposals when edit signals reach >= 5 in the same direction (BP §12.3).
 * Never alters profile settings automatically.
 */
export function getPendingStyleProposals(profile: DeviceStyleProfileRow): StyleUpdateProposal[] {
  const proposals: StyleUpdateProposal[] = [];
  const signals = profile.edit_signals;

  if (signals.shorter >= EDIT_SIGNAL_THRESHOLD && profile.reply_length !== 'short') {
    proposals.push({
      direction: 'shorter',
      field: 'reply_length',
      currentValue: profile.reply_length,
      suggestedValue: 'short',
      count: signals.shorter,
      reason: `You shortened ${String(signals.shorter)} drafts. Switch default reply length to "short"?`,
    });
  }

  if (signals.longer >= EDIT_SIGNAL_THRESHOLD && profile.reply_length !== 'detailed') {
    proposals.push({
      direction: 'longer',
      field: 'reply_length',
      currentValue: profile.reply_length,
      suggestedValue: 'detailed',
      count: signals.longer,
      reason: `You expanded ${String(signals.longer)} drafts. Switch default reply length to "detailed"?`,
    });
  }

  if (signals.more_formal >= EDIT_SIGNAL_THRESHOLD && profile.tone !== 'formal') {
    proposals.push({
      direction: 'more_formal',
      field: 'tone',
      currentValue: profile.tone,
      suggestedValue: 'formal',
      count: signals.more_formal,
      reason: `You made ${String(signals.more_formal)} drafts more formal. Switch default tone to "formal"?`,
    });
  }

  if (signals.more_friendly >= EDIT_SIGNAL_THRESHOLD && profile.tone !== 'friendly') {
    proposals.push({
      direction: 'more_friendly',
      field: 'tone',
      currentValue: profile.tone,
      suggestedValue: 'friendly',
      count: signals.more_friendly,
      reason: `You made ${String(signals.more_friendly)} drafts friendlier. Switch default tone to "friendly"?`,
    });
  }

  return proposals;
}

function readBrowserOnline(): boolean {
  return typeof navigator !== 'undefined' ? navigator.onLine : true;
}

function readBrowserHash(): string {
  return typeof window !== 'undefined' ? window.location.hash : '';
}

export interface UseBrieforaAppResult {
  store: BrieforaStore;
  state: AppShellState;
  setScreen: (screen: AppScreen) => void;
  setAiEnabled: (enabled: boolean) => void;
  setLatestAnalysis: (analysis: AnalyzeRequestResult | null) => void;
  selectProject: (projectId: string) => Promise<void>;
  startWorkspace: () => Promise<DecryptedProject | null>;
  refreshProjects: () => Promise<void>;
  refreshActiveProject: () => Promise<void>;
  changeUiLanguage: (lang: UiLanguage) => Promise<void>;
}

/**
 * Pure async helper used by `startWorkspace()` so the "Get Started" entry flow
 * selects the active/first project or creates a default "Quick Brief" project.
 * Governing spec: docs/ui-brief.md §2; BP §7 (F01).
 */
export async function ensureQuickStartProject(
  store: BrieforaStore,
  activeProject: DecryptedProject | null,
): Promise<{ project: DecryptedProject; projects: DecryptedProject[] }> {
  if (activeProject !== null) {
    const projects = await listProjects(store);
    const matching = projects.find((project) => project.id === activeProject.id);
    if (matching) {
      return { project: matching, projects };
    }
  }

  const existing = await listProjects(store);
  const first = existing[0];
  if (first !== undefined) {
    return { project: first, projects: existing };
  }

  const created = await createProject(store, {
    name: 'Quick Brief',
    clientLabel: 'Client',
    language: 'en',
    hourlyRate: 0,
    currency: 'INR',
  });
  const updatedProjects = await listProjects(store);
  return {
    project: created,
    projects: updatedProjects.length > 0 ? updatedProjects : [created],
  };
}

export function useBrieforaAppState(storeOverride?: BrieforaStore): UseBrieforaAppResult {
  const ownedStoreRef = useRef<BrieforaStore | null>(null);
  const store = useMemo(() => {
    if (storeOverride) {
      return storeOverride;
    }
    if (!ownedStoreRef.current) {
      ownedStoreRef.current = createAppStore();
    }
    return ownedStoreRef.current;
  }, [storeOverride]);

  const [state, setState] = useState<AppShellState>(() =>
    createInitialAppState(readBrowserOnline(), readBrowserHash()),
  );
  const activeProjectRef = useRef<DecryptedProject | null>(null);
  activeProjectRef.current = state.activeProject;

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleOnline = () => {
      setState((prev) => ({ ...prev, isOnline: true }));
    };
    const handleOffline = () => {
      setState((prev) => ({ ...prev, isOnline: false }));
    };
    const handleHashChange = () => {
      const next = deriveInitialScreenFromHash(window.location.hash);
      if (next === 'client_link' || next === 'share') {
        setState((prev) => ({ ...prev, screen: next }));
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      const projects = await listProjects(store);
      setState((prev) => {
        const stillExists =
          prev.activeProjectId !== null && projects.some((p) => p.id === prev.activeProjectId);
        const nextActive = stillExists
          ? (projects.find((p) => p.id === prev.activeProjectId) ?? null)
          : (projects[0] ?? null);
        return {
          ...prev,
          projects,
          activeProjectId: nextActive?.id ?? null,
          activeProject: nextActive,
          latestAnalysis: nextActive?.id === prev.activeProjectId ? prev.latestAnalysis : null,
          loading: false,
          error: null,
        };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load projects.';
      setState((prev) => ({ ...prev, loading: false, error: message }));
    }
  }, [store]);

  const hydrateLatestAnalysisForProject = useCallback(
    async (project: DecryptedProject | null): Promise<AnalyzeRequestResult | null> => {
      if (!project) {
        return null;
      }
      const history = await loadProjectHistory(store, project.id);
      const latestReq = history.requests[0];
      if (!latestReq) {
        return null;
      }
      const claims = history.claimsByRequest[latestReq.id] ?? [];
      const latestSnapshot = history.snapshots[0] ?? null;
      return reconstructAnalysisResult(project, latestReq, claims, latestSnapshot);
    },
    [store],
  );

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const [projects, profile] = await Promise.all([
          listProjects(store),
          getStyleProfile(store),
        ]);
        if (cancelled) {
          return;
        }
        const firstProject = projects[0] ?? null;
        const restored = await hydrateLatestAnalysisForProject(firstProject);
        setState((prev) => ({
          ...prev,
          projects,
          activeProjectId: firstProject?.id ?? null,
          activeProject: firstProject,
          latestAnalysis: restored,
          uiLanguage: profile.language,
          loading: false,
          error: null,
        }));
      } catch (err) {
        if (cancelled) {
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Local encrypted storage is unavailable.';
        setState((prev) => ({ ...prev, loading: false, error: message }));
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [store, hydrateLatestAnalysisForProject]);

  const selectProject = useCallback(
    async (projectId: string) => {
      try {
        const loaded = await switchProject(store, projectId);
        // Immediately drop previous project's analysis so projects never mix while loading.
        setState((prev) => ({
          ...prev,
          activeProjectId: loaded?.id ?? null,
          activeProject: loaded,
          latestAnalysis: null,
          error: null,
        }));
        if (loaded) {
          const restored = await hydrateLatestAnalysisForProject(loaded);
          setState((prev) =>
            prev.activeProjectId === loaded.id ? { ...prev, latestAnalysis: restored } : prev,
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to switch project.';
        setState((prev) => ({ ...prev, error: message }));
      }
    },
    [store, hydrateLatestAnalysisForProject],
  );

  const startWorkspace = useCallback(async (): Promise<DecryptedProject | null> => {
    try {
      const { project, projects } = await ensureQuickStartProject(store, activeProjectRef.current);
      setState((prev) => ({
        ...prev,
        projects,
        activeProjectId: project.id,
        activeProject: project,
        screen: 'request',
        loading: false,
        error: null,
      }));
      return project;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to open the Request workspace.';
      setState((prev) => ({ ...prev, loading: false, error: message }));
      return null;
    }
  }, [store]);

  const refreshActiveProject = useCallback(async () => {
    await refreshProjects();
  }, [refreshProjects]);

  const changeUiLanguage = useCallback(
    async (lang: UiLanguage) => {
      setState((prev) => ({ ...prev, uiLanguage: lang }));
      try {
        await updateStyleProfile(store, { language: lang });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to save UI language.';
        setState((prev) => ({ ...prev, error: message }));
      }
    },
    [store],
  );

  const setScreen = useCallback((screen: AppScreen) => {
    setState((prev) => ({ ...prev, screen }));
  }, []);

  const setAiEnabled = useCallback((aiEnabled: boolean) => {
    setState((prev) => ({ ...prev, aiEnabled }));
  }, []);

  const setLatestAnalysis = useCallback((latestAnalysis: AnalyzeRequestResult | null) => {
    setState((prev) => ({ ...prev, latestAnalysis }));
  }, []);

  return {
    store,
    state,
    setScreen,
    setAiEnabled,
    setLatestAnalysis,
    selectProject,
    startWorkspace,
    refreshProjects,
    refreshActiveProject,
    changeUiLanguage,
  };
}
