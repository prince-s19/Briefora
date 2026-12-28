import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { reconstructAnalysisResult, type AnalyzeRequestResult } from '@/services/analysis';
import {
  createProject,
  ensureGeneralChatsProject,
  listProjects,
  listUserProjects,
  loadProjectHistory,
  switchProject,
} from '@/services/project';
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
  generalProject: DecryptedProject | null;
  activeProjectId: string | null;
  activeProject: DecryptedProject | null;
  isInsideProject: boolean;
  uiLanguage: UiLanguage;
  aiEnabled: boolean;
  isOnline: boolean;
  latestAnalysis: AnalyzeRequestResult | null;
  loading: boolean;
  error: string | null;
}

export const LAST_ROUTE_STORAGE_KEY = 'briefora:last-route';

export interface ParsedHashRoute {
  screen: AppScreen;
  projectId: string | null;
  isDeepLink: boolean;
}

const PROJECT_SCREEN_SLUG_MAP: Record<string, AppScreen> = {
  chat: 'request',
  history: 'chat_history',
  review: 'review',
  brief: 'brief',
  changes: 'changes',
  client: 'client_link',
};

const GLOBAL_SCREEN_HASH_MAP: Partial<Record<AppScreen, string>> = {
  landing: '#/',
  request: '#/chat',
  chat_history: '#/history',
  review: '#/review',
  brief: '#/brief',
  client_link: '#/client',
  projects: '#/projects',
  share: '#/share',
  settings: '#/settings',
};

const PROJECT_SCREEN_SUFFIX_MAP: Partial<Record<AppScreen, string>> = {
  project_home: '',
  request: '/chat',
  chat_history: '/history',
  review: '/review',
  brief: '/brief',
  changes: '/changes',
  client_link: '/client',
};

export function parseHashRoute(hash: string): ParsedHashRoute {
  const trimmed = hash.trim();
  const fragment = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (fragment.startsWith('q=')) {
    return { screen: 'client_link', projectId: null, isDeepLink: true };
  }
  if (fragment.startsWith('share=')) {
    return { screen: 'share', projectId: null, isDeepLink: true };
  }

  const cleanPath = fragment.replace(/^\/+|\/+$/g, '');
  if (!cleanPath) {
    return { screen: 'landing', projectId: null, isDeepLink: false };
  }

  const parts = cleanPath.split('/');
  if (parts[0] === 'p' && parts[1]) {
    const projectId = decodeURIComponent(parts[1]);
    const sub = parts[2] ? PROJECT_SCREEN_SLUG_MAP[parts[2]] : 'project_home';
    return { screen: sub ?? 'project_home', projectId, isDeepLink: false };
  }

  const globalMatch = (Object.entries(GLOBAL_SCREEN_HASH_MAP) as [AppScreen, string][]).find(
    ([, h]) => h.replace(/^#\/?/, '') === cleanPath,
  );
  if (globalMatch) {
    return { screen: globalMatch[0], projectId: null, isDeepLink: false };
  }

  return { screen: 'landing', projectId: null, isDeepLink: false };
}

export function buildHashForRoute(
  screen: AppScreen,
  projectId: string | null,
  isInsideProject: boolean,
): string {
  if (isInsideProject && projectId && screen in PROJECT_SCREEN_SUFFIX_MAP) {
    const suffix = PROJECT_SCREEN_SUFFIX_MAP[screen] ?? '';
    return `#/p/${encodeURIComponent(projectId)}${suffix}`;
  }
  return GLOBAL_SCREEN_HASH_MAP[screen] ?? '#/';
}

/**
 * Determines the starting screen from the URL `#` fragment (Fig 7 `#q=...`, Fig 9 `#share=...`).
 * Defaults to `'landing'` when no direct link fragment is present (docs/ui-brief.md §2).
 */
export function deriveInitialScreenFromHash(hash: string): AppScreen {
  return parseHashRoute(hash).screen;
}

export function createInitialAppState(initialOnline = true, initialHash = ''): AppShellState {
  return {
    screen: deriveInitialScreenFromHash(initialHash),
    projects: [],
    generalProject: null,
    activeProjectId: null,
    activeProject: null,
    isInsideProject: false,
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
    screen === 'request' ||
    screen === 'chat_history' ||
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
  enterProject: (projectId: string, targetScreen?: AppScreen) => Promise<void>;
  exitToGlobal: (targetScreen?: AppScreen) => void;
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
      const projects = await listUserProjects(store);
      setState((prev) => {
        const stillExists =
          prev.activeProjectId !== null && projects.some((p) => p.id === prev.activeProjectId);
        const nextActive = stillExists
          ? (projects.find((p) => p.id === prev.activeProjectId) ?? null)
          : null;
        return {
          ...prev,
          projects,
          activeProjectId: nextActive?.id ?? null,
          activeProject: nextActive,
          isInsideProject: nextActive !== null ? prev.isInsideProject : false,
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
        const [projects, generalProject, profile] = await Promise.all([
          listUserProjects(store),
          ensureGeneralChatsProject(store),
          getStyleProfile(store),
        ]);
        if (cancelled) {
          return;
        }

        const rawHash = typeof window !== 'undefined' ? window.location.hash : '';
        let route = parseHashRoute(rawHash);
        if (
          !route.isDeepLink &&
          (!rawHash || rawHash === '#' || rawHash === '#/') &&
          typeof window !== 'undefined'
        ) {
          try {
            const saved = window.localStorage.getItem(LAST_ROUTE_STORAGE_KEY);
            if (saved && saved !== '#/' && saved !== '#') {
              const savedRoute = parseHashRoute(saved);
              if (savedRoute.screen !== 'landing') {
                route = savedRoute;
                window.history.replaceState(null, '', saved);
              }
            }
          } catch {
            // Ignore localStorage restrictions
          }
        }

        if (route.projectId) {
          const targetProj = projects.find((p) => p.id === route.projectId) ?? null;
          if (targetProj) {
            await switchProject(store, targetProj.id);
            const restored = await hydrateLatestAnalysisForProject(targetProj);
            setState((prev) => ({
              ...prev,
              projects,
              generalProject,
              activeProjectId: targetProj.id,
              activeProject: targetProj,
              isInsideProject: true,
              screen: route.screen,
              latestAnalysis: restored,
              uiLanguage: profile.language,
              loading: false,
              error: null,
            }));
            return;
          }
        }

        const restoredGeneral =
          !route.isDeepLink && (route.screen === 'review' || route.screen === 'brief')
            ? await hydrateLatestAnalysisForProject(generalProject)
            : null;

        setState((prev) => ({
          ...prev,
          projects,
          generalProject,
          activeProjectId: null,
          activeProject: null,
          isInsideProject: false,
          screen: route.isDeepLink ? prev.screen : route.screen,
          latestAnalysis: restoredGeneral,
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

  // Sync URL hash & last-route persistence for Back/Forward & Reload support (FX-09)
  const isApplyingHashRef = useRef(false);
  useEffect(() => {
    if (typeof window === 'undefined' || state.loading) return;
    const currentHash = window.location.hash;
    if (currentHash.startsWith('#q=') || currentHash.startsWith('#share=')) return;
    if (isApplyingHashRef.current) {
      isApplyingHashRef.current = false;
      return;
    }
    const targetHash = buildHashForRoute(
      state.screen,
      state.activeProjectId,
      state.isInsideProject,
    );
    if (currentHash !== targetHash) {
      window.history.pushState(null, '', targetHash);
    }
    try {
      window.localStorage.setItem(LAST_ROUTE_STORAGE_KEY, targetHash);
    } catch {
      // Ignore storage restrictions
    }
  }, [state.loading, state.screen, state.activeProjectId, state.isInsideProject]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => {
      const parsed = parseHashRoute(window.location.hash);
      if (parsed.isDeepLink) return;
      isApplyingHashRef.current = true;
      if (parsed.projectId) {
        const target = state.projects.find((p) => p.id === parsed.projectId);
        if (target) {
          void (async () => {
            await switchProject(store, target.id);
            const restored = await hydrateLatestAnalysisForProject(target);
            setState((prev) => ({
              ...prev,
              activeProjectId: target.id,
              activeProject: target,
              isInsideProject: true,
              screen: parsed.screen,
              latestAnalysis: restored,
            }));
          })();
          return;
        }
      }
      setState((prev) => ({
        ...prev,
        ...(parsed.projectId
          ? {}
          : { isInsideProject: false, activeProject: null, activeProjectId: null }),
        screen: parsed.screen,
      }));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [store, state.projects, hydrateLatestAnalysisForProject]);

  const selectProject = useCallback(
    async (projectId: string) => {
      try {
        const loaded = await switchProject(store, projectId);
        // Immediately drop previous project's analysis so projects never mix while loading.
        setState((prev) => ({
          ...prev,
          activeProjectId: loaded?.id ?? null,
          activeProject: loaded,
          isInsideProject: loaded !== null,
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

  const enterProject = useCallback(
    async (projectId: string, targetScreen: AppScreen = 'project_home') => {
      try {
        const loaded = await switchProject(store, projectId);
        if (!loaded) {
          setState((prev) => ({ ...prev, error: 'Project could not be found.' }));
          return;
        }
        const projects = await listUserProjects(store);
        setState((prev) => ({
          ...prev,
          projects,
          activeProjectId: loaded.id,
          activeProject: loaded,
          isInsideProject: true,
          screen: targetScreen,
          latestAnalysis: null,
          error: null,
        }));
        const restored = await hydrateLatestAnalysisForProject(loaded);
        setState((prev) =>
          prev.activeProjectId === loaded.id ? { ...prev, latestAnalysis: restored } : prev,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to open project.';
        setState((prev) => ({ ...prev, error: message }));
      }
    },
    [store, hydrateLatestAnalysisForProject],
  );

  const exitToGlobal = useCallback((targetScreen: AppScreen = 'request') => {
    setState((prev) => ({
      ...prev,
      activeProjectId: null,
      activeProject: null,
      isInsideProject: false,
      latestAnalysis: null,
      screen: targetScreen,
      error: null,
    }));
  }, []);

  const startWorkspace = useCallback(async (): Promise<DecryptedProject | null> => {
    try {
      const [projects, generalProject] = await Promise.all([
        listUserProjects(store),
        ensureGeneralChatsProject(store),
      ]);
      setState((prev) => ({
        ...prev,
        projects,
        generalProject,
        activeProjectId: null,
        activeProject: null,
        isInsideProject: false,
        latestAnalysis: null,
        screen: 'request',
        loading: false,
        error: null,
      }));
      return generalProject;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to open Chat.';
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
    enterProject,
    exitToGlobal,
    startWorkspace,
    refreshProjects,
    refreshActiveProject,
    changeUiLanguage,
  };
}
