import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Theme } from '@astryxdesign/core/theme';
import { defaultThemeSlug, themes } from '@/astryx-themes';
import { createDefaultAnalysisCorePort, type VerifiedCoreClaim } from '@/services/analysis';
import {
  copyTextToClipboard,
  downloadFileInBrowser,
  exportBriefDocument,
  parseUploadedRequestFile,
} from '@/services/runtime';
import type { ClaimLabel } from '@/shared/schemas';
import {
  BriefScreen,
  type BriefExportFormat,
  type ComposedBriefView,
} from '@/ui/screens/BriefScreen';
import { ChangesScreen } from '@/ui/screens/ChangesScreen';
import { ClientLinkScreen } from '@/ui/screens/ClientLinkScreen';
import { ProjectsScreen } from '@/ui/screens/ProjectsScreen';
import { RequestScreen } from '@/ui/screens/RequestScreen';
import { ReviewScreen } from '@/ui/screens/ReviewScreen';
import { SettingsScreen } from '@/ui/screens/SettingsScreen';
import { ShareImportScreen } from '@/ui/screens/ShareImportScreen';
import {
  APP_SCREENS,
  SCREEN_LABELS,
  getScreenAvailability,
  useBrieforaAppState,
} from '@/ui/state/app-state';

const EMPTY_RESOLVED_CLAIM_IDS: ReadonlySet<string> = new Set();

/**
 * Briefora Root Shell (neutral semantic HTML pending `Q-001` / `docs/ui-brief.md`).
 * Governing spec: BP §8.2, §19, §20.1; Fig 2, Fig 7, Fig 9, Fig 10; AGENTS.md §2.9.
 * TODO(ui-brief): awaiting user instructions for theme, typography, colours, layout, icons, copy, and motion.
 */
export function App() {
  const headingId = useId();
  const {
    store,
    state,
    setScreen,
    setAiEnabled,
    setLatestAnalysis,
    selectProject,
    refreshProjects,
    refreshActiveProject,
    changeUiLanguage,
  } = useBrieforaAppState();

  const [currentHash, setCurrentHash] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.hash : '',
  );
  const decidedByRequestRef = useRef<Map<string, Set<string>>>(new Map());
  const [resolvedClaimsByRequest, setResolvedClaimsByRequest] = useState<
    Record<string, ReadonlySet<string>>
  >({});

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

  const handleParseFile = useCallback(
    async (
      file: File,
    ): Promise<{ text: string; sourceType: 'pasted' | 'whatsapp' | 'pdf' | 'docx' }> => {
      const imported = await parseUploadedRequestFile(file);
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
      const activeProject = state.activeProject;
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
    [state.latestAnalysis, state.activeProject, setLatestAnalysis],
  );

  const handleExportBrief = useCallback(
    async (format: BriefExportFormat, brief: ComposedBriefView) => {
      const exported = await exportBriefDocument(format, brief);
      downloadFileInBrowser(exported.filename, exported.content, exported.mimeType);
    },
    [],
  );

  const handleCopyText = useCallback(async (text: string) => {
    await copyTextToClipboard(text);
  }, []);

  const handleOpenClientLink = useCallback(
    (url: string) => {
      const hashIndex = url.indexOf('#');
      const fragment = hashIndex >= 0 ? url.slice(hashIndex) : '';
      if (typeof window !== 'undefined' && fragment.startsWith('#')) {
        window.location.hash = fragment;
      }
      setCurrentHash(fragment);
      setScreen('client_link');
    },
    [setScreen],
  );

  const handleProjectImported = useCallback(
    async (projectId: string) => {
      await refreshProjects();
      await selectProject(projectId);
    },
    [refreshProjects, selectProject],
  );

  const availability = getScreenAvailability(state.screen, state.activeProject);
  const activeRequestId = state.latestAnalysis?.requestId ?? null;
  const activeResolvedClaimIds =
    activeRequestId !== null
      ? (resolvedClaimsByRequest[activeRequestId] ?? EMPTY_RESOLVED_CLAIM_IDS)
      : EMPTY_RESOLVED_CLAIM_IDS;

  return (
    <Theme theme={themes[defaultThemeSlug]}>
      <div>
        {/* TODO(ui-brief): awaiting full UI brief answers in ASK_USER.md Q-001 */}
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
          ) : state.screen === 'request' && state.activeProject !== null ? (
            <RequestScreen
              store={store}
              project={state.activeProject}
              aiEnabled={state.aiEnabled}
              onToggleAi={setAiEnabled}
              onParseFile={handleParseFile}
              onAnalysisComplete={(result) => {
                setLatestAnalysis(result);
                setScreen('review');
              }}
            />
          ) : state.screen === 'review' && state.activeProject !== null ? (
            <ReviewScreen
              project={state.activeProject}
              analysis={state.latestAnalysis}
              resolvedClaimIds={activeResolvedClaimIds}
              onResolveClaim={handleResolveClaim}
              onOverrideLabel={handleOverrideLabel}
              onProceedToBrief={() => {
                setScreen('brief');
              }}
            />
          ) : state.screen === 'brief' && state.activeProject !== null ? (
            <BriefScreen
              store={store}
              project={state.activeProject}
              analysis={state.latestAnalysis}
              onExportBrief={handleExportBrief}
              onCopyText={handleCopyText}
              onOpenClientLink={handleOpenClientLink}
            />
          ) : state.screen === 'changes' && state.activeProject !== null ? (
            <ChangesScreen
              store={store}
              project={state.activeProject}
              aiEnabled={state.aiEnabled && state.isOnline}
              onProjectUpdated={() => {
                void refreshActiveProject();
              }}
            />
          ) : state.screen === 'client_link' ? (
            <ClientLinkScreen
              store={store}
              project={state.activeProject}
              initialHash={currentHash}
              onReplyApplied={() => {
                void refreshActiveProject();
              }}
              uiLanguage={state.uiLanguage}
            />
          ) : state.screen === 'share' ? (
            <ShareImportScreen
              store={store}
              project={state.activeProject}
              initialHash={currentHash}
              onProjectImported={(projectId) => {
                void handleProjectImported(projectId);
              }}
              uiLanguage={state.uiLanguage}
            />
          ) : (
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
          )}
        </main>
      </div>
    </Theme>
  );
}
