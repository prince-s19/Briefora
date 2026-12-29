import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  FileText,
  FolderKanban,
  GitCompareArrows,
  History,
  Home,
  Link2,
  MessageSquare,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { MotionConfig } from 'framer-motion';
import { AppShell } from '@astryxdesign/core/AppShell';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Divider } from '@astryxdesign/core/Divider';
import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { MobileNav } from '@astryxdesign/core/MobileNav';
import { Section } from '@astryxdesign/core/Section';
import {
  SideNav,
  SideNavCollapseButton,
  SideNavItem,
  SideNavSection,
} from '@astryxdesign/core/SideNav';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { Theme } from '@astryxdesign/core/theme';
import { TopNav } from '@astryxdesign/core/TopNav';
import { VStack } from '@astryxdesign/core/VStack';
import { useHotkeys, useMediaQuery } from '@astryxdesign/core/hooks';
import { BrieforaCombinationLogo, BrieforaSymbol } from '@/ui/components/BrieforaBrand';
import { PlusIcon } from '@/ui/components/NavIcons';
import { WorkflowGuideBar } from '@/ui/components/WorkflowGuideBar';
import { ThemeToggle, useThemeMode, useThemePreset } from '@/ui/components/ThemeToggle';
import { Tour, useTour, type TourStep } from '@/components/ui/product-tour';
import {
  createDefaultAnalysisCorePort,
  reconstructAnalysisResult,
  type AnalyzeRequestResult,
  type VerifiedCoreClaim,
} from '@/services/analysis';
import { copyChatToProject, loadProjectHistory } from '@/services/project';
import {
  copyTextToClipboard,
  downloadFileInBrowser,
  exportBriefDocument,
  parseUploadedRequestFile,
  type DecryptedRequest,
  type ExportDocumentOptions,
} from '@/services/runtime';
import type { ClaimLabel } from '@/shared/schemas';
import type { BriefExportFormat, ComposedBriefView } from '@/ui/screens/BriefScreen';
import { LandingScreen } from '@/ui/screens/LandingScreen';

const BriefScreen = lazy(() =>
  import('@/ui/screens/BriefScreen').then((m) => ({ default: m.BriefScreen })),
);
const ChangesScreen = lazy(() =>
  import('@/ui/screens/ChangesScreen').then((m) => ({ default: m.ChangesScreen })),
);
const ChatHistoryScreen = lazy(() =>
  import('@/ui/screens/ChatHistoryScreen').then((m) => ({ default: m.ChatHistoryScreen })),
);
const ClientLinkScreen = lazy(() =>
  import('@/ui/screens/ClientLinkScreen').then((m) => ({ default: m.ClientLinkScreen })),
);
const ProjectHomeScreen = lazy(() =>
  import('@/ui/screens/ProjectHomeScreen').then((m) => ({ default: m.ProjectHomeScreen })),
);
const ProjectsScreen = lazy(() =>
  import('@/ui/screens/ProjectsScreen').then((m) => ({ default: m.ProjectsScreen })),
);
const RequestScreen = lazy(() =>
  import('@/ui/screens/RequestScreen').then((m) => ({ default: m.RequestScreen })),
);
const ReviewScreen = lazy(() =>
  import('@/ui/screens/ReviewScreen').then((m) => ({ default: m.ReviewScreen })),
);
const SettingsScreen = lazy(() =>
  import('@/ui/screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen })),
);
const ShareImportScreen = lazy(() =>
  import('@/ui/screens/ShareImportScreen').then((m) => ({ default: m.ShareImportScreen })),
);
import {
  SCREEN_LABELS,
  getScreenAvailability,
  useBrieforaAppState,
  type AppScreen,
} from '@/ui/state/app-state';
import { BRIEFORA_THEME_PRESETS } from '@/ui/theme/brieforaTheme';

const EMPTY_RESOLVED_CLAIM_IDS: ReadonlySet<string> = new Set();

const WORKSPACE_SCREENS: readonly AppScreen[] = [
  'project_home',
  'request',
  'chat_history',
  'review',
  'brief',
  'changes',
];

const UTILITY_SCREENS: readonly AppScreen[] = ['share', 'settings', 'landing'];
const PROJECT_UTILITY_SCREENS: readonly AppScreen[] = ['client_link', 'share', 'settings'];

function getNavScreenLabel(screenId: AppScreen): string {
  return screenId === 'landing' ? 'Welcome Page' : SCREEN_LABELS[screenId];
}

function renderScreenIcon(screenId: AppScreen, size = 16) {
  switch (screenId) {
    case 'landing':
      return <Sparkles size={size} aria-hidden="true" />;
    case 'project_home':
      return <Home size={size} aria-hidden="true" />;
    case 'projects':
      return <FolderKanban size={size} aria-hidden="true" />;
    case 'request':
      return <MessageSquare size={size} aria-hidden="true" />;
    case 'chat_history':
      return <History size={size} aria-hidden="true" />;
    case 'review':
      return <ShieldCheck size={size} aria-hidden="true" />;
    case 'brief':
      return <FileText size={size} aria-hidden="true" />;
    case 'changes':
      return <GitCompareArrows size={size} aria-hidden="true" />;
    case 'client_link':
      return <Link2 size={size} aria-hidden="true" />;
    case 'share':
      return <Share2 size={size} aria-hidden="true" />;
    case 'settings':
      return <Settings size={size} aria-hidden="true" />;
  }
}

function focusNextFocusableItem(): void {
  if (typeof document === 'undefined') {
    return;
  }
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-claim-label], [role="listitem"] button, main button, main [tabindex="0"]',
    ),
  ).filter((el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0);
  if (candidates.length === 0) {
    return;
  }
  const active = document.activeElement;
  const currentIndex = active instanceof HTMLElement ? candidates.indexOf(active) : -1;
  const next = candidates[(currentIndex + 1) % candidates.length];
  next?.focus();
}

function focusLabelFilterControl(): void {
  if (typeof document === 'undefined') {
    return;
  }
  const filterTarget = document.querySelector<HTMLElement>(
    'button[aria-label*="filter" i], [role="tablist"] button, [aria-label*="Label filter" i]',
  );
  filterTarget?.focus();
}

function TourCompassIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <polygon points="16 8 14 14 8 16 10 10 16 8" />
    </svg>
  );
}

const PRODUCT_TOUR_STORAGE_KEY = 'briefora_product_tour_seen_v1';
const NOTICE_AUTO_DISMISS_MS = 4500;

const BRIEFORA_WELCOME_TOUR_STEPS: TourStep[] = [
  {
    target: '#tour-nav-chat',
    title: '1. Paste, dictate, or upload a request',
    content:
      'Start in Independent Chats with any client message or file (.txt, .pdf, .docx, .eml, .mbox, .json). Personal details are masked on your device before any AI call.',
    placement: 'right',
  },
  {
    title: '2. Check every quote side by side',
    content:
      'Open Quote Check to review Confirmed, Unclear, and Missing points beside the original text. Every Confirmed point must match a real quote — zero guessing.',
    placement: 'center',
  },
  {
    target: '#tour-nav-client-link',
    title: '3. Export a brief or client question form',
    content:
      'Build an editable brief and checklist, mask private info in one click, or share a no-login client question form link or QR poster.',
    placement: 'right',
  },
  {
    target: '#tour-ai-toggle',
    title: '4. AI on or 100% offline — your choice',
    content:
      'Toggle AI assistance anytime ("On · masked text only" or "Off · offline rules"). Replay the full guided tour from Product Tour in the sidebar.',
    placement: 'right',
  },
];

const BRIEFORA_FULL_TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to Briefora',
    content:
      'Turn messy client messages into clear, quote-backed briefs. Free, no login required, and encrypted privately on your device.',
    placement: 'center',
  },
  {
    target: '#tour-nav-chat',
    title: 'New Chat',
    content:
      'Paste text, use voice dictation, or attach a file (.txt, .pdf, .docx, .eml, .mbox, .json) to split a client request into Confirmed, Unclear, and Missing points.',
    placement: 'right',
  },
  {
    target: '#tour-nav-history',
    title: 'Chat History',
    content:
      'Every independent chat stays saved locally on this device. Search past chats and attach or copy them into any project whenever you like.',
    placement: 'right',
  },
  {
    target: '#tour-nav-new-project',
    title: 'New Project',
    content:
      'Start a dedicated workspace with just Project Name and Client Name (optional revision & billing defaults stay tucked away). Each project gets its own encryption key.',
    placement: 'right',
  },
  {
    target: '#tour-nav-projects',
    title: 'All Projects',
    content:
      'Switch between client workspaces, open Home for live Quote Check scores, or permanently delete a project whenever you need.',
    placement: 'right',
  },
  {
    target: '#tour-nav-client-link',
    title: 'Client Link',
    content:
      'Send clients a simple, no-login question form link or downloadable QR poster so they can answer open doubts right from their phone.',
    placement: 'right',
  },
  {
    target: '#tour-nav-share',
    title: 'Share & Import',
    content:
      'Back up or move an encrypted project to another browser or device using a private backup file and link. Anyone with both items can read the project.',
    placement: 'right',
  },
  {
    target: '#tour-nav-settings',
    title: 'Settings & Data Control',
    content:
      'Set your default billing rate, writing style preferences, studio branding for PDF/DOCX/Ticket Pack exports, or permanently delete all local data.',
    placement: 'right',
  },
  {
    target: '#tour-theme-toggle',
    title: 'Light, Dark & System Theme',
    content:
      'Switch effortlessly between Light and Dark modes. Official Briefora logos, favicons, the live confidence dial, and this tour adapt automatically.',
    placement: 'right',
  },
  {
    target: '#tour-ai-toggle',
    title: 'Optional AI Assistance',
    content:
      'Turn AI on ("On · masked text only") with automatic fallback and a 5-second offline escape button, or keep it off ("Off · offline rules") to run 100% offline.',
    placement: 'right',
  },
  {
    target: '#tour-nav-tour',
    title: 'Replay Anytime',
    content:
      'Click Product Tour right below Welcome Page whenever you want a walkthrough — on phones, the menu opens automatically as each feature is highlighted.',
    placement: 'right',
  },
];

const TOOLS_TOUR_TARGETS = new Set([
  '#tour-nav-client-link',
  '#tour-nav-share',
  '#tour-nav-settings',
  '#tour-nav-tour',
]);

const SIDEBAR_TOUR_TARGETS = new Set([
  '#tour-nav-chat',
  '#tour-nav-history',
  '#tour-nav-new-project',
  '#tour-nav-projects',
  '#tour-nav-client-link',
  '#tour-nav-share',
  '#tour-nav-settings',
  '#tour-theme-toggle',
  '#tour-ai-toggle',
  '#tour-nav-tour',
]);

/**
 * Briefora Root Shell styled with Astryx Design (`brieforaTheme` extending Neutral).
 * Governing spec: BP §8.2, §19.1, §20.1, §20.2; Fig 2, Fig 7, Fig 9, Fig 10; docs/ui-brief.md.
 */
export function App() {
  const {
    store,
    state,
    setScreen,
    setAiEnabled,
    setLatestAnalysis,
    enterProject,
    exitToGlobal,
    startWorkspace,
    refreshProjects,
    refreshActiveProject,
    changeUiLanguage,
  } = useBrieforaAppState();

  const isPhone = useMediaQuery('(max-width: 639px)', false);
  const isTablet = useMediaQuery('(min-width: 640px) and (max-width: 1024px)', false);
  const isDesktop = !isPhone && !isTablet;
  const {
    mode: themeMode,
    resolvedMode: resolvedThemeMode,
    setMode: setThemeMode,
  } = useThemeMode();
  const { preset: themePreset, setPreset: setThemePreset } = useThemePreset();
  const tour = useTour(PRODUCT_TOUR_STORAGE_KEY);
  const [tourMode, setTourMode] = useState<'welcome' | 'full'>('welcome');
  const autoTourCheckedRef = useRef(false);

  const [isStartingWorkspace, setIsStartingWorkspace] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSideNavCollapsed, setIsSideNavCollapsed] = useState(false);
  const [projectsViewMode, setProjectsViewMode] = useState<'list' | 'create'>('list');
  const [chatSessionNonce, setChatSessionNonce] = useState(0);
  const [pendingFollowUpPrompt, setPendingFollowUpPrompt] = useState<{
    text: string;
    nonce: number;
  } | null>(null);
  const [workspaceNotice, setWorkspaceNotice] = useState<string | null>(null);
  const [pendingChatToAssign, setPendingChatToAssign] = useState<{
    sourceProjectId: string;
    requestId: string;
    preview: string;
  } | null>(null);
  const [currentHash, setCurrentHash] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.hash : '',
  );
  const decidedByRequestRef = useRef<Map<string, Set<string>>>(new Map());
  const [resolvedClaimsByRequest, setResolvedClaimsByRequest] = useState<
    Record<string, ReadonlySet<string>>
  >({});
  const [visitedWorkflowByProject, setVisitedWorkflowByProject] = useState<
    Record<string, AppScreen[]>
  >({});

  const activeProjectId = state.activeProject?.id ?? null;
  useEffect(() => {
    if (!activeProjectId || !state.isInsideProject) return;
    const s = state.screen;
    if (
      s !== 'request' &&
      s !== 'review' &&
      s !== 'brief' &&
      s !== 'client_link' &&
      s !== 'changes'
    ) {
      return;
    }
    setVisitedWorkflowByProject((prev) => {
      const existing = prev[activeProjectId] ?? [];
      if (existing.includes(s)) return prev;
      return { ...prev, [activeProjectId]: [...existing, s] };
    });
  }, [activeProjectId, state.isInsideProject, state.screen]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleHashSync = () => {
      setCurrentHash(window.location.hash);
    };
    window.addEventListener('hashchange', handleHashSync);
    return () => {
      window.removeEventListener('hashchange', handleHashSync);
    };
  }, []);

  const handleGetStarted = useCallback(() => {
    setIsStartingWorkspace(true);
    void startWorkspace().finally(() => {
      setIsStartingWorkspace(false);
    });
  }, [startWorkspace]);

  const handleNavigate = useCallback(
    (screen: AppScreen) => {
      setWorkspaceNotice(null);
      setScreen(screen);
      setIsMobileMenuOpen(false);
    },
    [setScreen],
  );

  const handleParseFile = useCallback(
    async (
      file: File,
      options?: { clientNames?: string[]; freelancerNames?: string[] },
    ): Promise<{ text: string; sourceType: 'pasted' | 'whatsapp' | 'pdf' | 'docx' }> => {
      const imported = await parseUploadedRequestFile(file, {
        ...(options?.clientNames && options.clientNames.length > 0
          ? { clientNames: options.clientNames }
          : {}),
        ...(options?.freelancerNames && options.freelancerNames.length > 0
          ? { freelancerNames: options.freelancerNames }
          : {}),
      });
      const sourceType =
        imported.sourceType === 'whatsapp'
          ? 'whatsapp'
          : imported.sourceType === 'pdf'
            ? 'pdf'
            : imported.sourceType === 'docx'
              ? 'docx'
              : 'pasted';
      return {
        text: imported.plainText,
        sourceType,
      };
    },
    [],
  );

  const handleResolveClaim = useCallback(
    (claimId: string) => {
      const requestId = state.latestAnalysis?.requestId;
      if (!requestId) {
        return;
      }

      let decidedSet = decidedByRequestRef.current.get(requestId);
      if (!decidedSet) {
        decidedSet = new Set<string>();
        decidedByRequestRef.current.set(requestId, decidedSet);
      }
      decidedSet.add(claimId);

      setResolvedClaimsByRequest((prev) => {
        const existing = prev[requestId];
        if (existing?.has(claimId)) {
          return prev;
        }
        const next = new Set(existing);
        next.add(claimId);
        return { ...prev, [requestId]: next };
      });
    },
    [state.latestAnalysis?.requestId],
  );

  const handleOverrideLabel = useCallback(
    (claimId: string, nextLabel: ClaimLabel) => {
      const analysis = state.latestAnalysis;
      const activeProject = state.isInsideProject ? state.activeProject : state.generalProject;
      if (!analysis || !activeProject) {
        return;
      }

      const target = analysis.claims.find((claim) => claim.id === claimId);
      if (!target) {
        return;
      }

      const hasVerifiedQuote =
        target.match_type !== 'none' &&
        target.quote.trim().length > 0 &&
        target.span_start >= 0 &&
        target.span_end > target.span_start;
      if (nextLabel === 'Confirmed' && !hasVerifiedQuote) {
        return;
      }

      let decidedSet = decidedByRequestRef.current.get(analysis.requestId);
      if (!decidedSet) {
        decidedSet = new Set<string>();
        decidedByRequestRef.current.set(analysis.requestId, decidedSet);
      }
      decidedSet.add(claimId);

      const updatedClaims = analysis.claims.map((claim) =>
        claim.id === claimId ? { ...claim, label: nextLabel } : claim,
      );

      const briefEligibleClaims: VerifiedCoreClaim[] = updatedClaims
        .filter((claim) => claim.gate !== 'manual_decision' || decidedSet.has(claim.id))
        .map((claim) => ({
          point: claim.point,
          label: claim.label,
          quote: claim.quote,
          reason: claim.reason,
          ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
          span_start: claim.span_start,
          span_end: claim.span_end,
          match_type: claim.match_type,
        }));

      const core = createDefaultAnalysisCorePort();
      const composed = core.composeBrief(briefEligibleClaims, {
        projectTitle: activeProject.name,
        clientLabel: activeProject.client_label,
      });
      const { checklist, questions } = core.buildChecklistAndQuestions(
        briefEligibleClaims,
        activeProject.language,
      );
      const readiness = core.assessQuoteReadiness(checklist);

      setLatestAnalysis({
        ...analysis,
        claims: updatedClaims,
        brief: {
          ...composed,
          checklist,
          questions,
          readiness,
        },
      });
    },
    [
      state.latestAnalysis,
      state.isInsideProject,
      state.activeProject,
      state.generalProject,
      setLatestAnalysis,
    ],
  );

  const handleExportBrief = useCallback(
    async (
      format: BriefExportFormat,
      brief: ComposedBriefView,
      options?: Partial<ExportDocumentOptions>,
    ) => {
      const exported = await exportBriefDocument(format, brief, undefined, options);
      downloadFileInBrowser(exported.filename, exported.content, exported.mimeType);
    },
    [],
  );

  const handleCopyText = useCallback(async (text: string) => {
    await copyTextToClipboard(text);
  }, []);

  const handleOpenClientLink = useCallback((url: string) => {
    if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }, []);

  const handleAnalyzeReplyWithAi = useCallback(
    (formattedPrompt: string) => {
      const trimmed = formattedPrompt.trim();
      if (trimmed.length === 0) {
        return;
      }
      setWorkspaceNotice(null);
      setPendingFollowUpPrompt((prev) => ({
        text: trimmed,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      setChatSessionNonce((prev) => prev + 1);
      setScreen('request');
      setIsMobileMenuOpen(false);
    },
    [setScreen],
  );

  const handleProjectImported = useCallback(
    async (projectId: string) => {
      await refreshProjects();
      await enterProject(projectId, 'project_home');
    },
    [refreshProjects, enterProject],
  );

  // Desktop keyboard shortcuts (modifier-based for WCAG 2.1.4 compliance).
  useHotkeys([
    {
      keys: 'alt+shift+c',
      isDisabled: !isDesktop || state.screen === 'landing',
      onPress: () => {
        if (typeof document === 'undefined') {
          return;
        }
        const copyButton = document.querySelector<HTMLButtonElement>(
          'button[aria-label*="Copy brief" i], main button',
        );
        if (copyButton && /copy/i.test(copyButton.textContent)) {
          copyButton.click();
        }
      },
    },
    {
      keys: 'alt+arrowdown',
      isDisabled: !isDesktop || state.screen === 'landing',
      onPress: () => {
        focusNextFocusableItem();
      },
    },
    {
      keys: 'alt+shift+f',
      isDisabled: !isDesktop || state.screen !== 'review',
      onPress: () => {
        focusLabelFilterControl();
      },
    },
  ]);

  const isStandaloneClientForm = (() => {
    const trimmed = currentHash.trim();
    const fragment = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
    return fragment.startsWith('q=');
  })();

  const isStandaloneReviewOrBrief =
    !state.isInsideProject &&
    (state.screen === 'review' || state.screen === 'brief') &&
    state.latestAnalysis !== null &&
    state.generalProject !== null;
  const viewingProject = state.isInsideProject ? state.activeProject : state.generalProject;
  const availability = isStandaloneReviewOrBrief
    ? { available: true }
    : getScreenAvailability(state.screen, state.isInsideProject ? state.activeProject : null);
  const activeRequestId = state.latestAnalysis?.requestId ?? null;
  const activeResolvedClaimIds =
    activeRequestId !== null
      ? (resolvedClaimsByRequest[activeRequestId] ?? EMPTY_RESOLVED_CLAIM_IDS)
      : EMPTY_RESOLVED_CLAIM_IDS;

  const networkStatusIndicator = (
    <HStack gap={1.5} vAlign="center" role="status" aria-live="polite" className="shrink-0">
      <Icon
        icon={state.isOnline ? 'check' : 'warning'}
        color={state.isOnline ? 'success' : 'warning'}
        size="sm"
      />
      <Text type="supporting" color="secondary" textWrap="nowrap">
        {state.isOnline ? 'Online' : 'Offline — local rules active'}
      </Text>
    </HStack>
  );

  const sideNavCollapsible = {
    isCollapsed: isSideNavCollapsed,
    onCollapsedChange: setIsSideNavCollapsed,
    hasButton: false,
    buttonLabel: isSideNavCollapsed ? 'Expand sidebar' : 'Collapse sidebar',
  };

  const renderCleanSideNavFooter = (includeThemeToggle: boolean) => (
    <VStack gap={3} padding={3} width="100%">
      <Divider />
      {includeThemeToggle ? (
        <div id="tour-theme-toggle" className="w-full">
          <HStack hAlign="between" vAlign="center" gap={2} width="100%">
            <Text type="supporting" color="secondary">
              Theme
            </Text>
            <ThemeToggle mode={themeMode} onChange={setThemeMode} compact size="sm" />
          </HStack>
        </div>
      ) : null}
      <div id="tour-ai-toggle" className="w-full">
        {renderAiSwitch('sm')}
      </div>
    </VStack>
  );

  const handleStartNewChat = useCallback(() => {
    setWorkspaceNotice(null);
    setPendingFollowUpPrompt(null);
    setChatSessionNonce((prev) => prev + 1);
    setScreen('request');
    setIsMobileMenuOpen(false);
  }, [setScreen]);

  const handleStartIndependentChat = useCallback(() => {
    setWorkspaceNotice(null);
    setPendingFollowUpPrompt(null);
    setChatSessionNonce((prev) => prev + 1);
    exitToGlobal('request');
    setIsMobileMenuOpen(false);
  }, [exitToGlobal]);

  const handleOpenIndependentHistory = useCallback(() => {
    setWorkspaceNotice(null);
    exitToGlobal('chat_history');
    setIsMobileMenuOpen(false);
  }, [exitToGlobal]);

  useEffect(() => {
    if (workspaceNotice === null) {
      return;
    }
    const timer = window.setTimeout(() => {
      setWorkspaceNotice(null);
    }, NOTICE_AUTO_DISMISS_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [workspaceNotice]);

  const { start: startTour } = tour;
  const handleReplayTour = useCallback(() => {
    setIsMobileMenuOpen(false);
    setIsSideNavCollapsed(false);
    setTourMode('full');
    window.setTimeout(() => {
      startTour();
    }, 120);
  }, [startTour]);

  useEffect(() => {
    if (autoTourCheckedRef.current || state.loading || state.screen === 'landing') {
      return;
    }
    autoTourCheckedRef.current = true;
    // Detect existing vs new user purely from local data: seen flag OR saved local projects.
    if (tour.seen()) {
      return;
    }
    if (state.projects.length > 0) {
      tour.markSeen();
      return;
    }
    const timer = window.setTimeout(() => {
      setTourMode('welcome');
      tour.start();
    }, 550);
    return () => {
      window.clearTimeout(timer);
    };
  }, [state.loading, state.screen, state.projects.length, tour]);

  const activeTourSteps =
    tourMode === 'full' ? BRIEFORA_FULL_TOUR_STEPS : BRIEFORA_WELCOME_TOUR_STEPS;
  const activeTourTarget = tour.open ? activeTourSteps[tour.index]?.target : undefined;
  const isToolsTourActive =
    tour.open && activeTourTarget !== undefined && TOOLS_TOUR_TARGETS.has(activeTourTarget);

  useEffect(() => {
    if (!tour.open) {
      return;
    }
    const needsSidebar =
      activeTourTarget !== undefined && SIDEBAR_TOUR_TARGETS.has(activeTourTarget);
    if (isPhone) {
      setIsMobileMenuOpen(needsSidebar);
    } else if (needsSidebar) {
      setIsSideNavCollapsed(false);
    }
    return undefined;
  }, [tour.open, activeTourTarget, isPhone]);

  const handleGoLanding = useCallback(() => {
    setWorkspaceNotice(null);
    setScreen('landing');
    setIsMobileMenuOpen(false);
  }, [setScreen]);

  const handleOpenProjectsList = useCallback(() => {
    setWorkspaceNotice(null);
    setPendingChatToAssign(null);
    setProjectsViewMode('list');
    exitToGlobal('projects');
    setIsMobileMenuOpen(false);
  }, [exitToGlobal]);

  const handleOpenNewProject = useCallback(() => {
    setWorkspaceNotice(null);
    setProjectsViewMode('create');
    exitToGlobal('projects');
    setIsMobileMenuOpen(false);
  }, [exitToGlobal]);

  const handleOpenProjectHome = useCallback(
    (projectId: string) => {
      setWorkspaceNotice(null);
      void enterProject(projectId, 'project_home');
      setIsMobileMenuOpen(false);
    },
    [enterProject],
  );

  const handleOpenProjectScreen = useCallback(
    (projectId: string, nextScreen: AppScreen) => {
      setWorkspaceNotice(null);
      if (nextScreen === 'request') {
        setChatSessionNonce((n) => n + 1);
      }
      void enterProject(projectId, nextScreen);
      setIsMobileMenuOpen(false);
    },
    [enterProject],
  );

  const handleCopyChatToProject = useCallback(
    async (sourceProjectId: string, requestId: string, targetProjectId: string) => {
      await copyChatToProject(store, { sourceProjectId, requestId, targetProjectId });
      const targetName =
        state.projects.find((p) => p.id === targetProjectId)?.name ?? 'selected project';
      setWorkspaceNotice(`Copied chat into "${targetName}".`);
    },
    [store, state.projects],
  );

  const handleCopyAnalysisToProject = useCallback(
    async (analysis: AnalyzeRequestResult, targetProjectId: string) => {
      const sourceProjectId = viewingProject?.id;
      if (!sourceProjectId) {
        return;
      }
      await handleCopyChatToProject(sourceProjectId, analysis.requestId, targetProjectId);
    },
    [viewingProject, handleCopyChatToProject],
  );

  const handleQueueChatForNewProject = useCallback(
    (sourceProjectId: string, requestId: string, previewText: string) => {
      const clean = previewText.replace(/\s+/g, ' ').trim();
      const shortPreview = clean.length > 90 ? `${clean.slice(0, 87)}…` : clean;
      setPendingChatToAssign({ sourceProjectId, requestId, preview: shortPreview });
      setProjectsViewMode('create');
      exitToGlobal('projects');
      setIsMobileMenuOpen(false);
    },
    [exitToGlobal],
  );

  const handleProjectCreated = useCallback(
    (created: { id: string; name: string }) => {
      const pending = pendingChatToAssign;
      setPendingChatToAssign(null);
      setProjectsViewMode('list');
      if (pending) {
        void copyChatToProject(store, {
          sourceProjectId: pending.sourceProjectId,
          requestId: pending.requestId,
          targetProjectId: created.id,
        })
          .then(() => {
            setWorkspaceNotice(`Created "${created.name}" and added your chat to it.`);
            void enterProject(created.id, 'project_home');
          })
          .catch(() => {
            setWorkspaceNotice(`Created "${created.name}".`);
            void enterProject(created.id, 'project_home');
          });
      } else {
        setWorkspaceNotice(`Created "${created.name}".`);
        void enterProject(created.id, 'project_home');
      }
    },
    [pendingChatToAssign, store, enterProject],
  );

  const buildProjectSwitcherItems = (): DropdownMenuOption[] => {
    const others = state.projects.filter((p) => p.id !== state.activeProjectId);
    const items: DropdownMenuOption[] = [
      {
        id: 'all-projects',
        label: 'All Projects',
        icon: <Icon icon="viewColumns" size="sm" />,
        onClick: handleOpenProjectsList,
      },
      {
        id: 'new-project',
        label: 'New Project',
        icon: <Icon icon={PlusIcon} size="sm" />,
        onClick: handleOpenNewProject,
      },
    ];
    if (others.length > 0) {
      items.push({ type: 'divider' });
      for (const proj of others) {
        items.push({
          id: proj.id,
          label: proj.name,
          description: proj.client_label,
          onClick: () => {
            handleOpenProjectHome(proj.id);
          },
        });
      }
    }
    items.push({ type: 'divider' });
    items.push({
      id: 'exit-to-independent-chat',
      label: 'Exit to Independent Chat',
      icon: <Icon icon="upload" size="sm" />,
      onClick: handleStartIndependentChat,
    });
    return items;
  };

  const renderMobileSideNavItems = () => (
    <VStack gap={2} width="100%">
      {state.isInsideProject && state.activeProject !== null ? (
        <VStack gap={1.5} width="100%">
          <SideNavItem
            label="All Projects"
            icon={<Icon icon="chevronLeft" size="sm" />}
            onClick={handleOpenProjectsList}
          />
          <DropdownMenu
            button={{
              label: state.activeProject.name,
              variant: 'secondary',
              size: 'sm',
              icon: <Icon icon="viewColumns" size="sm" />,
              width: '100%',
            }}
            placement="below"
            alignment="start"
            presentation="adaptive"
            items={buildProjectSwitcherItems()}
          />
          <Collapsible
            defaultIsOpen
            trigger={
              <Text type="supporting" weight="semibold" color="secondary">
                {state.activeProject.name}
              </Text>
            }
          >
            <VStack gap={0.5} width="100%">
              {WORKSPACE_SCREENS.map((screenId) => (
                <SideNavItem
                  key={screenId}
                  label={getNavScreenLabel(screenId)}
                  icon={renderScreenIcon(screenId, 16)}
                  isSelected={state.screen === screenId}
                  onClick={() => {
                    handleNavigate(screenId);
                  }}
                />
              ))}
            </VStack>
          </Collapsible>
        </VStack>
      ) : (
        <>
          <Collapsible
            defaultIsOpen
            trigger={
              <Text type="supporting" weight="semibold" color="secondary">
                Chats
              </Text>
            }
          >
            <VStack gap={0.5} width="100%">
              <div id="tour-nav-chat" className="w-full">
                <SideNavItem
                  label="New Chat"
                  icon={<Icon icon={PlusIcon} size="sm" />}
                  isSelected={state.screen === 'request'}
                  onClick={handleStartIndependentChat}
                />
              </div>
              <div id="tour-nav-history" className="w-full">
                <SideNavItem
                  label="Chat History"
                  icon={<Icon icon="clock" size="sm" />}
                  isSelected={state.screen === 'chat_history'}
                  onClick={handleOpenIndependentHistory}
                />
              </div>
            </VStack>
          </Collapsible>

          <Collapsible
            defaultIsOpen
            trigger={
              <Text type="supporting" weight="semibold" color="secondary">
                Projects
              </Text>
            }
          >
            <VStack gap={0.5} width="100%">
              <div id="tour-nav-new-project" className="w-full">
                <SideNavItem
                  label="New Project"
                  icon={<Icon icon={PlusIcon} size="sm" />}
                  isSelected={state.screen === 'projects' && projectsViewMode === 'create'}
                  onClick={handleOpenNewProject}
                />
              </div>
              <div id="tour-nav-projects" className="w-full">
                <SideNavItem
                  label="All Projects"
                  icon={<Icon icon="viewColumns" size="sm" />}
                  isSelected={state.screen === 'projects' && projectsViewMode === 'list'}
                  endContent={
                    state.projects.length > 0 ? (
                      <Badge label={state.projects.length} variant="neutral" />
                    ) : undefined
                  }
                  onClick={handleOpenProjectsList}
                />
              </div>
            </VStack>
          </Collapsible>
        </>
      )}

      <Collapsible
        key={isToolsTourActive ? 'mobile-tools-tour-open' : 'mobile-tools-default'}
        defaultIsOpen={isToolsTourActive}
        trigger={
          <Text type="supporting" weight="semibold" color="secondary">
            Tools &amp; Settings
          </Text>
        }
      >
        <VStack gap={0.5} width="100%">
          {(state.isInsideProject && state.activeProject !== null
            ? PROJECT_UTILITY_SCREENS
            : UTILITY_SCREENS
          ).map((screenId) => {
            const tourTargetId =
              screenId === 'client_link'
                ? 'tour-nav-client-link'
                : screenId === 'share'
                  ? 'tour-nav-share'
                  : screenId === 'settings'
                    ? 'tour-nav-settings'
                    : undefined;
            const item = (
              <SideNavItem
                key={screenId}
                label={getNavScreenLabel(screenId)}
                icon={renderScreenIcon(screenId, 16)}
                isSelected={state.screen === screenId}
                onClick={() => {
                  handleNavigate(screenId);
                }}
              />
            );
            return tourTargetId ? (
              <div key={screenId} id={tourTargetId} className="w-full">
                {item}
              </div>
            ) : (
              item
            );
          })}
          {!(state.isInsideProject && state.activeProject !== null) ? (
            <div id="tour-nav-tour" className="w-full">
              <SideNavItem
                label="Product Tour"
                icon={<Icon icon={TourCompassIcon} size="sm" />}
                onClick={handleReplayTour}
              />
            </div>
          ) : null}
        </VStack>
      </Collapsible>
    </VStack>
  );

  const renderSideNavItems = () => (
    <>
      {state.isInsideProject && state.activeProject !== null ? (
        <SideNavSection title="Project">
          <SideNavItem
            label="All Projects"
            icon={<Icon icon="chevronLeft" size="sm" />}
            onClick={handleOpenProjectsList}
          />
          {!isSideNavCollapsed ? (
            <VStack paddingInline={2} paddingBlock={1} width="100%">
              <DropdownMenu
                button={{
                  label: state.activeProject.name,
                  variant: 'secondary',
                  size: 'sm',
                  icon: <Icon icon="viewColumns" size="sm" />,
                  width: '100%',
                }}
                placement="below"
                alignment="start"
                items={buildProjectSwitcherItems()}
              />
            </VStack>
          ) : null}
          {WORKSPACE_SCREENS.map((screenId) => (
            <SideNavItem
              key={screenId}
              label={getNavScreenLabel(screenId)}
              icon={renderScreenIcon(screenId, 16)}
              isSelected={state.screen === screenId}
              onClick={() => {
                handleNavigate(screenId);
              }}
            />
          ))}
        </SideNavSection>
      ) : (
        <>
          <SideNavSection title="Chats">
            <div id="tour-nav-chat" className="w-full">
              <SideNavItem
                label="New Chat"
                icon={<Icon icon={PlusIcon} size="sm" />}
                isSelected={state.screen === 'request'}
                onClick={handleStartIndependentChat}
              />
            </div>
            <div id="tour-nav-history" className="w-full">
              <SideNavItem
                label="Chat History"
                icon={<Icon icon="clock" size="sm" />}
                isSelected={state.screen === 'chat_history'}
                onClick={handleOpenIndependentHistory}
              />
            </div>
          </SideNavSection>

          <SideNavSection title="Projects">
            <div id="tour-nav-new-project" className="w-full">
              <SideNavItem
                label="New Project"
                icon={<Icon icon={PlusIcon} size="sm" />}
                isSelected={state.screen === 'projects' && projectsViewMode === 'create'}
                onClick={handleOpenNewProject}
              />
            </div>
            <div id="tour-nav-projects" className="w-full">
              <SideNavItem
                label="All Projects"
                icon={<FolderKanban size={16} aria-hidden="true" />}
                isSelected={state.screen === 'projects' && projectsViewMode === 'list'}
                endContent={
                  state.projects.length > 0 ? (
                    <Badge label={state.projects.length} variant="neutral" />
                  ) : undefined
                }
                onClick={handleOpenProjectsList}
              />
            </div>
          </SideNavSection>
        </>
      )}

      <SideNavSection title="Tools & Settings">
        {(state.isInsideProject && state.activeProject !== null
          ? PROJECT_UTILITY_SCREENS
          : UTILITY_SCREENS
        ).map((screenId) => {
          const tourTargetId =
            screenId === 'client_link'
              ? 'tour-nav-client-link'
              : screenId === 'share'
                ? 'tour-nav-share'
                : screenId === 'settings'
                  ? 'tour-nav-settings'
                  : undefined;
          const item = (
            <SideNavItem
              key={screenId}
              label={getNavScreenLabel(screenId)}
              icon={renderScreenIcon(screenId, 16)}
              isSelected={state.screen === screenId}
              onClick={() => {
                handleNavigate(screenId);
              }}
            />
          );
          return tourTargetId ? (
            <div key={screenId} id={tourTargetId} className="w-full">
              {item}
            </div>
          ) : (
            item
          );
        })}
        {!(state.isInsideProject && state.activeProject !== null) ? (
          <div id="tour-nav-tour" className="w-full">
            <SideNavItem
              label="Product Tour"
              icon={<Icon icon={TourCompassIcon} size="sm" />}
              onClick={handleReplayTour}
            />
          </div>
        ) : null}
      </SideNavSection>
    </>
  );

  const renderActiveScreen = () => {
    if (state.loading) {
      return (
        <Section variant="transparent" padding={4} aria-label="Loading workspace">
          <VStack gap={4} maxWidth={720} width="100%" className="mx-auto">
            <VStack gap={2} hAlign="center" width="100%" role="status">
              <BrieforaSymbol size={36} alt="" />
              <Text type="supporting" color="secondary">
                Loading workspace…
              </Text>
            </VStack>
            <Skeleton height={32} width="45%" radius={2} index={0} />
            <Skeleton height={18} width="70%" radius={2} index={1} />
            <Skeleton height={120} width="100%" radius={2} index={2} />
            <Skeleton height={96} width="100%" radius={2} index={3} />
          </VStack>
        </Section>
      );
    }

    if (!availability.available) {
      return (
        <Section variant="transparent" padding={4} aria-label="Project required">
          <Card padding={6} maxWidth={640} className="mx-auto">
            <VStack gap={3} hAlign="start">
              <Heading level={2}>Project Required</Heading>
              <Text as="p" role="status" color="secondary">
                {availability.reason}
              </Text>
              <Button
                label="Go to Projects"
                variant="primary"
                onClick={() => {
                  handleNavigate('projects');
                }}
              />
            </VStack>
          </Card>
        </Section>
      );
    }

    if (state.screen === 'projects') {
      return (
        <ProjectsScreen
          store={store}
          activeProjectId={state.activeProjectId}
          mode={projectsViewMode}
          onModeChange={(nextMode) => {
            if (nextMode === 'list') {
              setPendingChatToAssign(null);
            }
            setProjectsViewMode(nextMode);
          }}
          pendingChatBanner={
            pendingChatToAssign
              ? `Your chat ("${pendingChatToAssign.preview}") will be copied into the new project automatically once created.`
              : null
          }
          onSelectProject={(id) => {
            handleOpenProjectHome(id);
          }}
          onOpenProjectChat={(id) => {
            handleOpenProjectScreen(id, 'request');
          }}
          onOpenProjectShare={(id) => {
            handleOpenProjectScreen(id, 'share');
          }}
          onProjectCreated={handleProjectCreated}
          onProjectsChanged={() => {
            void refreshProjects();
          }}
        />
      );
    }

    if (state.screen === 'project_home' && state.activeProject !== null) {
      return (
        <ProjectHomeScreen
          key={state.activeProject.id}
          store={store}
          project={state.activeProject}
          activeAnalysis={state.latestAnalysis}
          onOpenChat={handleStartNewChat}
          onOpenChatHistory={() => {
            setScreen('chat_history');
          }}
          onOpenReview={(analysis) => {
            if (analysis) {
              setLatestAnalysis(analysis);
            }
            setScreen('review');
          }}
          onOpenBrief={(analysis) => {
            if (analysis) {
              setLatestAnalysis(analysis);
            }
            setScreen('brief');
          }}
          onOpenChanges={() => {
            setScreen('changes');
          }}
          onOpenClientLink={() => {
            setScreen('client_link');
          }}
          onNewProject={handleOpenNewProject}
        />
      );
    }

    if (state.screen === 'chat_history' && viewingProject !== null) {
      return (
        <ChatHistoryScreen
          key={viewingProject.id}
          store={store}
          project={viewingProject}
          scope={state.isInsideProject ? 'project' : 'general'}
          availableProjects={state.projects}
          onStartNewChat={handleStartNewChat}
          onOpenReview={(analysis) => {
            setLatestAnalysis(analysis);
            setScreen('review');
          }}
          onOpenBrief={(analysis) => {
            setLatestAnalysis(analysis);
            setScreen('brief');
          }}
          onAddToProject={async (req: DecryptedRequest, targetProjectId: string) => {
            await handleCopyChatToProject(viewingProject.id, req.id, targetProjectId);
          }}
          onCreateProjectForChat={(req: DecryptedRequest) => {
            handleQueueChatForNewProject(
              viewingProject.id,
              req.id,
              req.original_text ?? req.masked_text,
            );
          }}
        />
      );
    }

    if (state.screen === 'request' && viewingProject !== null) {
      return (
        <RequestScreen
          key={`${viewingProject.id}-${String(chatSessionNonce)}`}
          store={store}
          project={viewingProject}
          isStandalone={!state.isInsideProject}
          availableProjects={state.projects}
          aiEnabled={state.aiEnabled}
          {...(pendingFollowUpPrompt
            ? {
                initialPromptText: pendingFollowUpPrompt.text,
                autoAnalyzeNonce: pendingFollowUpPrompt.nonce,
              }
            : {})}
          onToggleAi={setAiEnabled}
          onParseFile={handleParseFile}
          onAnalysisComplete={(result) => {
            setLatestAnalysis(result);
          }}
          onOpenReview={() => {
            setScreen('review');
          }}
          onOpenBrief={() => {
            setScreen('brief');
          }}
          onAddAnalysisToProject={handleCopyAnalysisToProject}
          onCreateProjectFromChat={(analysis) => {
            handleQueueChatForNewProject(
              viewingProject.id,
              analysis.requestId,
              analysis.originalText || analysis.maskedText,
            );
          }}
        />
      );
    }

    if (state.screen === 'review' && viewingProject !== null) {
      return (
        <ReviewScreen
          key={viewingProject.id}
          project={viewingProject}
          analysis={state.latestAnalysis}
          resolvedClaimIds={activeResolvedClaimIds}
          onResolveClaim={handleResolveClaim}
          onOverrideLabel={handleOverrideLabel}
          onOpenChat={handleStartNewChat}
          onProceedToBrief={() => {
            setScreen('brief');
          }}
        />
      );
    }

    if (state.screen === 'brief' && viewingProject !== null) {
      return (
        <BriefScreen
          key={viewingProject.id}
          store={store}
          project={viewingProject}
          analysis={state.latestAnalysis}
          onExportBrief={handleExportBrief}
          onCopyText={handleCopyText}
          onOpenClientLink={handleOpenClientLink}
          onAnalyzeReplyWithAi={handleAnalyzeReplyWithAi}
          onOpenChat={handleStartNewChat}
        />
      );
    }

    if (state.screen === 'changes' && state.activeProject !== null) {
      return (
        <ChangesScreen
          key={state.activeProject.id}
          store={store}
          project={state.activeProject}
          aiEnabled={state.aiEnabled && state.isOnline}
          onProjectUpdated={() => {
            void refreshActiveProject();
          }}
        />
      );
    }

    if (state.screen === 'client_link') {
      return (
        <ClientLinkScreen
          store={store}
          project={state.activeProject}
          initialHash={currentHash}
          isStandalone={isStandaloneClientForm}
          analysis={state.latestAnalysis}
          onReplyApplied={() => {
            void (async () => {
              await refreshActiveProject();
              if (state.activeProject) {
                const history = await loadProjectHistory(store, state.activeProject.id);
                const latestReq = history.requests[0];
                if (latestReq) {
                  const claims = history.claimsByRequest[latestReq.id] ?? [];
                  const snap = history.snapshots[0] ?? null;
                  setLatestAnalysis(
                    reconstructAnalysisResult(state.activeProject, latestReq, claims, snap),
                  );
                }
              }
            })();
          }}
          onAnalyzeReplyWithAi={handleAnalyzeReplyWithAi}
          onNotify={(message, kind) => {
            setWorkspaceNotice(kind === 'success' ? message : null);
          }}
          uiLanguage={state.uiLanguage}
        />
      );
    }

    if (state.screen === 'share') {
      return (
        <ShareImportScreen
          store={store}
          project={state.activeProject}
          initialHash={currentHash}
          onProjectImported={(projectId) => {
            void handleProjectImported(projectId);
          }}
          uiLanguage={state.uiLanguage}
        />
      );
    }

    return (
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
        themePreset={themePreset}
        onThemePresetChange={setThemePreset}
        onAllDataDeleted={() => {
          window.location.replace(window.location.pathname || '/');
        }}
      />
    );
  };

  const isChatView = state.screen === 'request' && viewingProject !== null;

  const mainWorkspaceContent = isChatView ? (
    <VStack
      height="100%"
      width="100%"
      className="h-full max-h-full max-w-full min-h-0 flex-1 overflow-hidden"
    >
      {state.error !== null ? (
        <VStack paddingInline={3} paddingBlockStart={2} width="100%" className="shrink-0">
          <Banner status="error" role="alert" title={state.error} />
        </VStack>
      ) : null}
      {workspaceNotice !== null ? (
        <VStack paddingInline={3} paddingBlockStart={2} width="100%" className="shrink-0">
          <Banner
            status="success"
            role="status"
            title={workspaceNotice}
            onDismiss={() => {
              setWorkspaceNotice(null);
            }}
          />
        </VStack>
      ) : null}
      <Suspense
        fallback={
          <Section variant="transparent" padding={4} aria-label="Loading screen">
            <VStack gap={3} width="100%">
              <VStack gap={1.5} hAlign="center" paddingBlock={2} width="100%" role="status">
                <BrieforaSymbol size={32} alt="Briefora" />
                <Text type="supporting" color="secondary">
                  Loading screen…
                </Text>
              </VStack>
              <Skeleton width={220} height={28} />
              <Skeleton width="100%" height={140} />
            </VStack>
          </Section>
        }
      >
        {renderActiveScreen()}
      </Suspense>
    </VStack>
  ) : (
    <VStack
      gap={4}
      padding={isPhone ? 3 : 4}
      width="100%"
      className="max-w-full overflow-x-clip transition-opacity duration-150 ease-out motion-reduce:transition-none"
    >
      {state.error !== null ? <Banner status="error" role="alert" title={state.error} /> : null}
      {workspaceNotice !== null ? (
        <Banner
          status="success"
          role="status"
          title={workspaceNotice}
          onDismiss={() => {
            setWorkspaceNotice(null);
          }}
        />
      ) : null}

      {!state.isOnline ? (
        <Banner
          status="warning"
          role="status"
          title="Offline mode"
          description="Local rules, quotes, briefs, and change orders work without a network. AI features are unavailable."
        />
      ) : null}

      {availability.available &&
      state.isInsideProject &&
      state.activeProject !== null &&
      (state.screen === 'project_home' ||
        state.screen === 'chat_history' ||
        state.screen === 'review' ||
        state.screen === 'brief' ||
        state.screen === 'client_link' ||
        state.screen === 'changes') ? (
        <WorkflowGuideBar
          currentScreen={state.screen}
          hasAnalysis={state.latestAnalysis !== null}
          questionCount={state.latestAnalysis?.brief.questions.length ?? 0}
          completedScreens={visitedWorkflowByProject[state.activeProject.id] ?? []}
          onNavigate={handleNavigate}
          onStartChat={handleStartNewChat}
        />
      ) : null}

      {isStandaloneReviewOrBrief ? (
        <Banner
          status="info"
          collapsible={false}
          title="Independent chat"
          description="This chat is not inside a project yet. Open Chat History to add it to any project anytime."
        />
      ) : null}

      <Suspense
        fallback={
          <VStack gap={3} width="100%" aria-label="Loading screen">
            <VStack gap={1.5} hAlign="center" paddingBlock={2} width="100%" role="status">
              <BrieforaSymbol size={32} alt="Briefora" />
              <Text type="supporting" color="secondary">
                Loading screen…
              </Text>
            </VStack>
            <Skeleton width={220} height={28} />
            <Skeleton width="100%" height={140} />
          </VStack>
        }
      >
        {renderActiveScreen()}
      </Suspense>
    </VStack>
  );

  const aiSwitchStyle: CSSProperties =
    resolvedThemeMode === 'dark'
      ? ({
          // Scope clear OFF/ON contrast to the sidebar switch (Astryx reads --color-border-emphasized for OFF track).
          '--color-border-emphasized': '#334155',
          '--color-accent': '#F8FAFC',
          '--color-background-surface': state.aiEnabled ? '#0C0E12' : '#CBD5E1',
        } as CSSProperties)
      : ({
          '--color-border-emphasized': '#CBD5E1',
          '--color-accent': '#111827',
          '--color-background-surface': '#FFFFFF',
        } as CSSProperties);

  const renderAiSwitch = (size: 'sm' | 'md' = 'sm') => (
    <div style={aiSwitchStyle} className="w-full" data-ai-state={state.aiEnabled ? 'on' : 'off'}>
      <Switch
        label="AI assistance"
        description={state.aiEnabled ? 'On · masked text only' : 'Off · offline rules'}
        labelPosition="start"
        labelSpacing="spread"
        width="100%"
        size={size}
        value={state.aiEnabled}
        onChange={setAiEnabled}
      />
    </div>
  );

  const renderShell = () => {
    const renderPhoneBottomNav = () => (
      <LayoutFooter height={82} padding={0} label="Primary navigation" role="navigation">
        <div className="briefora-phone-nav-pill">
          {(
            [
              {
                screen: 'projects',
                label: 'Projects',
                icon: 'viewColumns',
              },
              {
                screen: 'request',
                label: 'Request',
                icon: 'send',
              },
              {
                screen: 'brief',
                label: 'Brief',
                icon: 'copy',
              },
              {
                screen: 'changes',
                label: 'Changes',
                icon: 'arrowsUpDown',
              },
              {
                screen: 'settings',
                label: 'Settings',
                icon: 'wrench',
              },
            ] as const
          ).map((item) => {
            const selected = state.screen === item.screen;
            return (
              <span
                key={item.screen}
                className={`briefora-phone-nav-slot${selected ? ' is-selected' : ''}`}
              >
                <button
                  type="button"
                  className={`briefora-phone-nav-btn${selected ? ' is-selected' : ''}`}
                  aria-current={selected ? 'page' : undefined}
                  aria-label={item.label}
                  onClick={() => {
                    handleNavigate(item.screen);
                  }}
                >
                  <span className="briefora-phone-nav-icon" aria-hidden="true">
                    {item.screen === 'request' ? (
                      <Send size={20} strokeWidth={selected ? 2.25 : 1.85} />
                    ) : (
                      renderScreenIcon(item.screen, 20)
                    )}
                  </span>
                  <span className="briefora-phone-nav-label" aria-hidden="true">
                    {item.label}
                  </span>
                </button>
              </span>
            );
          })}
        </div>
      </LayoutFooter>
    );

    // Landing screen: clean full-width editorial overview with minimal top bar and ThemeToggle.
    if (state.screen === 'landing') {
      return (
        <AppShell
          height="auto"
          variant="surface"
          mobileNav={false}
          topNav={
            <TopNav
              label="Briefora header"
              heading={
                <button
                  type="button"
                  aria-label="Briefora home"
                  onClick={handleGoLanding}
                  className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <BrieforaCombinationLogo height={26} />
                </button>
              }
              endContent={
                <HStack gap={isPhone ? 2 : 3} vAlign="center" className="shrink-0">
                  {!isPhone ? networkStatusIndicator : null}
                  <ThemeToggle
                    mode={themeMode}
                    onChange={setThemeMode}
                    compact={isPhone}
                    size="sm"
                  />
                </HStack>
              }
            />
          }
        >
          <Layout
            height="auto"
            content={
              <LayoutContent isScrollable={false} padding={0}>
                {state.error !== null ? (
                  <VStack
                    paddingInline={4}
                    paddingBlockStart={4}
                    maxWidth={960}
                    width="100%"
                    className="mx-auto"
                  >
                    <Banner status="error" role="alert" title={state.error} />
                  </VStack>
                ) : null}
                <LandingScreen onGetStarted={handleGetStarted} isStarting={isStartingWorkspace} />
              </LayoutContent>
            }
          />
        </AppShell>
      );
    }

    // Phone layout (< 640px): single column with a collapsible Astryx SideNav panel (no clipped bottom tabs).
    if (isPhone) {
      return (
        <AppShell
          height="fill"
          variant="section"
          mobileNav={
            <MobileNav
              isOpen={isMobileMenuOpen}
              onOpenChange={setIsMobileMenuOpen}
              side="start"
              width={280}
              header={
                <button
                  type="button"
                  aria-label="Go to Briefora landing page"
                  onClick={handleGoLanding}
                  className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <BrieforaCombinationLogo height={24} />
                </button>
              }
              label="Workspace navigation"
            >
              <SideNav aria-label="Mobile navigation" footer={renderCleanSideNavFooter(true)}>
                {renderMobileSideNavItems()}
              </SideNav>
            </MobileNav>
          }
          topNav={
            <TopNav
              label="Workspace header"
              startContent={
                <Button
                  label="Open menu"
                  variant="ghost"
                  size="sm"
                  icon={<Icon icon="menu" size="sm" />}
                  isIconOnly
                  onClick={() => {
                    setIsMobileMenuOpen(true);
                  }}
                />
              }
              heading={
                <VStack gap={0.5} hAlign="start" className="min-w-0">
                  <button
                    type="button"
                    aria-label="Go to Briefora landing page"
                    onClick={handleGoLanding}
                    className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2"
                  >
                    <BrieforaCombinationLogo height={26} />
                  </button>
                  <Text type="supporting" color="secondary" maxLines={1}>
                    {state.isInsideProject && state.activeProject
                      ? state.activeProject.name
                      : 'Independent Chats'}
                  </Text>
                </VStack>
              }
              endContent={
                <ThemeToggle mode={themeMode} onChange={setThemeMode} compact size="sm" />
              }
            />
          }
        >
          <Layout
            height="fill"
            footer={renderPhoneBottomNav()}
            content={
              <LayoutContent
                padding={0}
                isScrollable={!isChatView}
                className="max-w-full overflow-x-clip"
              >
                {mainWorkspaceContent}
              </LayoutContent>
            }
          />
        </AppShell>
      );
    }

    // Tablet layout (640–1024px): collapsible SideNav rail on the left, active screen on the right.
    if (isTablet) {
      return (
        <AppShell
          height="fill"
          variant="section"
          mobileNav={false}
          topNav={
            <TopNav
              label="Workspace header"
              heading={
                <button
                  type="button"
                  aria-label="Go to Briefora landing page"
                  onClick={handleGoLanding}
                  className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <BrieforaCombinationLogo height={24} />
                </button>
              }
              startContent={
                <SideNavCollapseButton
                  collapsible={sideNavCollapsible}
                  label={isSideNavCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                  size="sm"
                />
              }
              endContent={
                <HStack gap={3} vAlign="center" className="shrink-0">
                  {networkStatusIndicator}
                  <div id="tour-theme-toggle" className="inline-flex">
                    <ThemeToggle mode={themeMode} onChange={setThemeMode} size="sm" />
                  </div>
                </HStack>
              }
            />
          }
          sideNav={
            <SideNav
              aria-label="Navigation and projects"
              collapsible={sideNavCollapsible}
              footer={isSideNavCollapsed ? undefined : renderCleanSideNavFooter(false)}
            >
              {renderSideNavItems()}
            </SideNav>
          }
        >
          <Layout
            height="fill"
            content={
              <LayoutContent padding={0} isScrollable={!isChatView}>
                {mainWorkspaceContent}
              </LayoutContent>
            }
          />
        </AppShell>
      );
    }

    // Desktop layout (> 1024px): collapsible & resizable SideNav + active workspace with shortcuts.
    return (
      <AppShell
        height="fill"
        variant="elevated"
        mobileNav={false}
        sideNav={
          <SideNav
            aria-label="Primary navigation"
            collapsible={sideNavCollapsible}
            resizable={{
              defaultWidth: 260,
              minWidth: 200,
              maxWidth: 360,
              autoSaveId: 'briefora-desktop-sidenav',
            }}
            header={
              isSideNavCollapsed ? (
                <HStack hAlign="center" width="100%">
                  <button
                    type="button"
                    aria-label="Go to Briefora landing page"
                    onClick={handleGoLanding}
                    className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2"
                  >
                    <BrieforaSymbol size={26} />
                  </button>
                </HStack>
              ) : (
                <HStack hAlign="between" vAlign="start" gap={2} width="100%" paddingInline={1}>
                  <VStack gap={1} className="min-w-0 flex-1">
                    <button
                      type="button"
                      aria-label="Go to Briefora landing page"
                      onClick={handleGoLanding}
                      className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      <BrieforaCombinationLogo height={22} />
                    </button>
                    <Text type="supporting" color="secondary" maxLines={1}>
                      {state.isInsideProject && state.activeProject
                        ? `${state.activeProject.name} (${state.activeProject.client_label})`
                        : 'Independent Chats'}
                    </Text>
                  </VStack>
                  <SideNavCollapseButton
                    collapsible={sideNavCollapsible}
                    label="Collapse sidebar"
                    size="sm"
                  />
                </HStack>
              )
            }
            topContent={
              isSideNavCollapsed ? (
                <HStack hAlign="center" width="100%">
                  <SideNavCollapseButton
                    collapsible={sideNavCollapsible}
                    label="Expand sidebar"
                    size="sm"
                  />
                </HStack>
              ) : undefined
            }
            footer={isSideNavCollapsed ? undefined : renderCleanSideNavFooter(true)}
          >
            {renderSideNavItems()}
          </SideNav>
        }
      >
        <Layout
          height="fill"
          content={
            <LayoutContent padding={0} isScrollable={!isChatView}>
              {mainWorkspaceContent}
            </LayoutContent>
          }
        />
      </AppShell>
    );
  };

  // Standalone client form (#q=...): full-viewport white Light page with zero AppShell/SideNav clutter.
  if (isStandaloneClientForm) {
    return (
      <MotionConfig reducedMotion="user">
        <Theme theme={BRIEFORA_THEME_PRESETS.default} mode="light">
          <div
            data-color-scheme="light"
            data-theme="light"
            style={{
              minHeight: '100dvh',
              width: '100%',
              backgroundColor: '#FFFFFF',
              color: '#111827',
            }}
          >
            <Suspense
              fallback={
                <VStack
                  gap={3}
                  padding={6}
                  maxWidth={720}
                  width="100%"
                  className="mx-auto"
                  aria-label="Loading client form"
                >
                  <VStack gap={1.5} hAlign="center" paddingBlock={2} width="100%" role="status">
                    <img
                      src="/assets/brand/briefora_combination_transparent.png"
                      width={4968}
                      height={1044}
                      alt="Briefora"
                      style={{ height: 28, width: 'auto' }}
                    />
                    <Text type="supporting" color="secondary">
                      Loading client form…
                    </Text>
                  </VStack>
                  <Skeleton width="60%" height={28} />
                  <Skeleton width="100%" height={180} />
                </VStack>
              }
            >
              <ClientLinkScreen
                store={store}
                project={state.activeProject}
                initialHash={currentHash}
                isStandalone
                uiLanguage={state.uiLanguage}
              />
            </Suspense>
          </div>
        </Theme>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <Theme theme={BRIEFORA_THEME_PRESETS[themePreset]} mode={themeMode}>
        {renderShell()}
        <Tour
          steps={activeTourSteps}
          open={tour.open}
          onOpenChange={(nextOpen) => {
            tour.setOpen(nextOpen);
            if (!nextOpen && isPhone) {
              setIsMobileMenuOpen(false);
            }
          }}
          index={tour.index}
          onIndexChange={tour.setIndex}
          onFinish={() => {
            tour.markSeen();
            if (isPhone) {
              setIsMobileMenuOpen(false);
            }
          }}
          onSkip={() => {
            tour.markSeen();
            if (isPhone) {
              setIsMobileMenuOpen(false);
            }
          }}
          dark={resolvedThemeMode === 'dark'}
        />
      </Theme>
    </MotionConfig>
  );
}
