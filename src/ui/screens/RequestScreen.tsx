import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BorderBeam } from 'border-beam';
import { VoiceBeam } from 'voice-glow';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import {
  ChatComposer,
  ChatComposerDrawer,
  ChatDictationButton,
  ChatLayout,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  ChatMessageMetadata,
  ChatSendButton,
  ChatToolCalls,
  useChatLayoutContext,
  useChatStreamScroll,
  type ChatToolCallItem,
} from '@astryxdesign/core/Chat';
import { validateClientRequestText } from '@/core';
import { useVoiceDictation } from '@/ui/hooks/useVoiceDictation';
import { BrieforaSymbol } from '@/ui/components/BrieforaBrand';
import { EditPromptBubble } from '@/components/ui/edit-prompt-bubble';
import { Citation } from '@astryxdesign/core/Citation';
import { Divider } from '@astryxdesign/core/Divider';
import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import {
  analyzeRequest,
  NoActionableDetailsError,
  type AnalyzeRequestResult,
} from '@/services/analysis';
import type { switchProject } from '@/services/project';
import { PlusIcon } from '@/ui/components/NavIcons';

type BrieforaStore = Parameters<typeof analyzeRequest>[0];
type DecryptedProject = NonNullable<Awaited<ReturnType<typeof switchProject>>>;
type ParsedUiSourceType = 'pasted' | 'whatsapp' | 'pdf' | 'docx';
type ServiceSourceType = 'paste' | 'whatsapp' | 'pdf' | 'docx';

export interface RequestScreenProps {
  store: BrieforaStore;
  project: DecryptedProject;
  isStandalone?: boolean;
  availableProjects?: DecryptedProject[];
  aiEnabled: boolean;
  onToggleAi: (enabled: boolean) => void;
  onParseFile?: (
    file: File,
    options?: { clientNames?: string[]; freelancerNames?: string[] },
  ) => Promise<{ text: string; sourceType: ParsedUiSourceType }>;
  onAnalysisComplete: (result: AnalyzeRequestResult) => void;
  onOpenReview?: () => void;
  onOpenBrief?: () => void;
  onAddAnalysisToProject?: (
    analysis: AnalyzeRequestResult,
    targetProjectId: string,
  ) => Promise<void>;
  onCreateProjectFromChat?: (analysis: AnalyzeRequestResult) => void;
  initialPromptText?: string;
  autoAnalyzeNonce?: number;
}

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  timestamp: string;
  text: string;
  versions?: string[];
  activeVersionIndex?: number;
  attachedFileName?: string;
  sourceType?: ServiceSourceType;
  analysis?: AnalyzeRequestResult;
  toolCalls?: ChatToolCallItem[];
  isPending?: boolean;
  isAiRun?: boolean;
  switchedOffline?: boolean;
  error?: string;
  needsConfirmation?: boolean;
  confirmationInput?: string;
}

const STARTER_PROMPTS = [
  {
    id: 'bakery-en',
    label: 'Bakery website',
    summary: 'English sample · budget, pages, relative date',
    text: "Need a modern website quickly for my bakery. Homepage and contact page at least. Logo coming next week from my cousin. Budget 15k, half now. Must work on phones. Let's launch before Diwali.",
  },
  {
    id: 'tanglish-shop',
    label: 'Tanglish request',
    summary: 'Mixed Tamil/English spelling variants',
    text: 'Enaku oru modern website venum quickly. Home page and contact page confirm. Logo next week anupren. Budget INR 20000, 50% advance.',
  },
  {
    id: 'hinglish-app',
    label: 'Hinglish request',
    summary: 'Mixed Hindi/English scope & deadline',
    text: 'Hume simple landing page aur WhatsApp button chahiye. Deadline ASAP hai. Budget 12000 INR total.',
  },
] as const;

const SPEECH_LANG_MAP: Record<DecryptedProject['language'], string> = {
  en: 'en-IN',
  ta: 'ta-IN',
  tanglish: 'en-IN',
  hi: 'hi-IN',
  hinglish: 'en-IN',
};

function detectSpeechLanguage(text: string, projectLanguage: DecryptedProject['language']): string {
  if (/[\u0B80-\u0BFF]/.test(text)) {
    return 'ta-IN';
  }
  if (/[\u0900-\u097F]/.test(text)) {
    return 'hi-IN';
  }
  if (projectLanguage === 'ta') {
    return 'ta-IN';
  }
  if (projectLanguage === 'hi') {
    return 'hi-IN';
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    const navLang = navigator.language.toLowerCase();
    if (navLang.startsWith('ta')) return 'ta-IN';
    if (navLang.startsWith('hi')) return 'hi-IN';
    if (navLang.startsWith('en-us')) return 'en-US';
    if (navLang.startsWith('en-gb')) return 'en-GB';
  }
  return SPEECH_LANG_MAP[projectLanguage];
}

function toServiceSourceType(sourceType: ParsedUiSourceType): ServiceSourceType {
  return sourceType === 'pasted' ? 'paste' : sourceType;
}

function splitCommaNames(raw: string): string[] {
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function formatTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function pluralizeWord(count: number, singular: string, plural = `${singular}s`): string {
  return `${String(count)} ${count === 1 ? singular : plural}`;
}

function getDisplayProjectName(name: string): string {
  return name.trim().toLowerCase() === 'general chats' ? 'Independent Chats' : name;
}

function useResolvedEffectTheme(): 'light' | 'dark' {
  const readTheme = (): 'light' | 'dark' => {
    if (typeof document === 'undefined') {
      return 'light';
    }
    const attr =
      document.documentElement.getAttribute('data-theme') ??
      document.documentElement.getAttribute('data-color-scheme');
    if (attr === 'dark' || attr === 'light') {
      return attr;
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  };

  const [theme, setTheme] = useState<'light' | 'dark'>(readTheme);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return undefined;
    }
    const observer = new MutationObserver(() => {
      setTheme(readTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-color-scheme'],
    });
    const media =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    const handleMedia = () => {
      setTheme(readTheme());
    };
    media?.addEventListener('change', handleMedia);
    return () => {
      observer.disconnect();
      media?.removeEventListener('change', handleMedia);
    };
  }, []);

  return theme;
}

function createInitialToolCalls(useAi: boolean): ChatToolCallItem[] {
  return [
    {
      key: 'mask',
      name: 'Hiding private contact details',
      status: 'running',
      target: 'On your device before anything is sent',
    },
    {
      key: 'segment',
      name: 'Reading sentences & languages',
      status: 'pending',
      target: 'Splitting points and detecting language',
    },
    {
      key: 'extract',
      name: useAi ? 'Checking requirements with AI' : 'Checking requirements offline',
      status: 'pending',
      target: useAi ? 'Using masked text only' : 'Using offline rules on your device',
    },
    {
      key: 'verify',
      name: 'Matching every point to an exact quote',
      status: 'pending',
      target: 'Dropping or downgrading unsupported claims',
    },
    {
      key: 'brief',
      name: 'Building your brief & checklist',
      status: 'pending',
      target: 'Preparing deliverables and client questions',
    },
  ];
}

function createRunningAiToolCalls(switchedOffline: boolean): ChatToolCallItem[] {
  return [
    {
      key: 'mask',
      name: 'Hiding private contact details',
      status: 'complete',
      target: 'Private details protected on device',
    },
    {
      key: 'segment',
      name: 'Reading sentences & languages',
      status: 'complete',
      target: 'Sentences ready for checking',
    },
    {
      key: 'extract',
      name: switchedOffline ? 'Checking requirements offline' : 'Checking requirements with AI',
      status: 'running',
      target: switchedOffline
        ? 'Switched to offline rules on your device'
        : 'Waiting for AI response (masked text only)',
    },
    {
      key: 'verify',
      name: 'Matching every point to an exact quote',
      status: 'pending',
      target: 'Dropping or downgrading unsupported claims',
    },
    {
      key: 'brief',
      name: 'Building your brief & checklist',
      status: 'pending',
      target: 'Preparing deliverables and client questions',
    },
  ];
}

function createCompletedToolCalls(result: AnalyzeRequestResult): ChatToolCallItem[] {
  const confirmed = result.claims.filter((c) => c.label === 'Confirmed').length;
  const unclear = result.claims.filter((c) => c.label === 'Unclear').length;
  const missing = result.claims.filter((c) => c.label === 'Missing').length;
  const maskedChanged = result.maskedText !== result.originalText;
  return [
    {
      key: 'mask',
      name: 'Hiding private contact details',
      status: 'complete',
      target: maskedChanged
        ? 'Private details hidden before check'
        : 'No private contact details found',
    },
    {
      key: 'segment',
      name: 'Reading sentences & languages',
      status: 'complete',
      target: `${pluralizeWord(result.claims.length, 'point')} mapped`,
    },
    {
      key: 'extract',
      name: result.aiUsed ? 'Checking requirements with AI' : 'Checking requirements offline',
      status: 'complete',
      target: result.aiUsed ? 'Verified AI response format' : 'Checked locally on your device',
    },
    {
      key: 'verify',
      name: 'Matching every point to an exact quote',
      status: 'complete',
      target: `${String(confirmed)} confirmed · ${String(unclear)} unclear · ${String(missing)} missing (${String(result.dropLog.length)} adjusted)`,
    },
    {
      key: 'brief',
      name: 'Building your brief & checklist',
      status: 'complete',
      target: `${pluralizeWord(result.brief.questions.length, 'ranked question')} ready`,
    },
  ];
}

interface ChatMessageStreamProps {
  turns: ChatTurn[];
  isStreaming: boolean;
  elapsedSeconds: number;
  currentProjectId: string;
  isStandalone: boolean;
  availableProjects: DecryptedProject[];
  onFallbackOffline?: () => void;
  onOpenReview?: () => void;
  onOpenBrief?: () => void;
  onAddAnalysisToProject?: (
    analysis: AnalyzeRequestResult,
    targetProjectId: string,
  ) => Promise<void>;
  onCreateProjectFromChat?: (analysis: AnalyzeRequestResult) => void;
  onEditPrompt?: (turnId: string, newText: string) => void;
  onContinueWithoutDetails?: (input: string, assistantTurnId: string) => void;
  onSelectPromptVersion?: (turnId: string, versionIndex: number) => void;
}

/**
 * Scroll-managed message stream consuming `useChatLayoutContext` and `useChatStreamScroll`.
 */
function ChatMessageStream({
  turns,
  isStreaming,
  elapsedSeconds,
  currentProjectId,
  isStandalone,
  availableProjects,
  onFallbackOffline,
  onOpenReview,
  onOpenBrief,
  onAddAnalysisToProject,
  onCreateProjectFromChat,
  onEditPrompt,
  onContinueWithoutDetails,
  onSelectPromptVersion,
}: ChatMessageStreamProps) {
  const layoutContext = useChatLayoutContext();
  const fallbackScrollRef = useRef<HTMLElement | null>(null);
  const { scrollIfLocked } = useChatStreamScroll({
    scrollRef: layoutContext?.scrollContainerRef ?? fallbackScrollRef,
    enabled: layoutContext !== null,
  });

  useEffect(() => {
    scrollIfLocked();
  }, [turns, isStreaming, scrollIfLocked]);

  return (
    <ChatMessageList align="top" isStreaming={isStreaming} gap={5}>
      {turns.map((turn) => {
        if (turn.role === 'user') {
          return (
            <ChatMessage key={turn.id} sender="user">
              <ChatMessageBubble
                name="You"
                metadata={<ChatMessageMetadata timestamp={turn.timestamp} />}
              >
                <VStack gap={2}>
                  {turn.attachedFileName !== undefined ? (
                    <HStack gap={2} vAlign="center">
                      <Icon icon="upload" size="xsm" />
                      <Text type="supporting" weight="semibold">
                        {turn.attachedFileName}
                      </Text>
                    </HStack>
                  ) : null}
                  <EditPromptBubble
                    text={turn.text}
                    versions={turn.versions}
                    activeVersionIndex={turn.activeVersionIndex}
                    disabled={isStreaming}
                    onSelectVersion={
                      onSelectPromptVersion
                        ? (idx) => {
                            onSelectPromptVersion(turn.id, idx);
                          }
                        : undefined
                    }
                    onSaveAndResend={(newText) => {
                      onEditPrompt?.(turn.id, newText);
                    }}
                  />
                </VStack>
              </ChatMessageBubble>
            </ChatMessage>
          );
        }

        const confirmedClaims =
          turn.analysis?.claims.filter((c) => c.label === 'Confirmed' && c.quote.trim() !== '') ??
          [];
        const unclearClaims =
          turn.analysis?.claims.filter((c) => c.label === 'Unclear' && c.quote.trim() !== '') ?? [];
        const citedClaims = [...confirmedClaims, ...unclearClaims].slice(0, 6);
        const confirmedCount =
          turn.analysis?.claims.filter((c) => c.label === 'Confirmed').length ?? 0;
        const unclearCount = turn.analysis?.claims.filter((c) => c.label === 'Unclear').length ?? 0;
        const missingCount = turn.analysis?.claims.filter((c) => c.label === 'Missing').length ?? 0;

        return (
          <ChatMessage
            key={turn.id}
            sender="assistant"
            name="Briefora"
            avatar={<BrieforaSymbol size={24} alt="" />}
            metadata={
              <ChatMessageMetadata
                timestamp={turn.timestamp}
                status={turn.error ? 'error' : turn.isPending ? 'sending' : 'sent'}
              />
            }
          >
            <VStack gap={3} width="100%">
              {turn.toolCalls && turn.toolCalls.length > 0 ? (
                <ChatToolCalls
                  calls={
                    turn.isPending && elapsedSeconds > 0
                      ? turn.toolCalls.map((tc) =>
                          tc.status === 'running'
                            ? { ...tc, duration: `${String(elapsedSeconds)}s` }
                            : tc,
                        )
                      : turn.toolCalls
                  }
                  label={
                    turn.isPending
                      ? elapsedSeconds > 0
                        ? `Checking your client request… (${String(elapsedSeconds)}s)`
                        : 'Checking your client request…'
                      : 'How we checked every quote'
                  }
                  defaultIsExpanded={turn.isPending === true}
                />
              ) : null}

              {turn.error !== undefined ? (
                <Banner status="error" role="alert" title={turn.error} />
              ) : null}

              {turn.needsConfirmation ? (
                <VStack gap={2} role="status" aria-live="polite">
                  <Text>
                    No actionable details were found. Continue to create a brief with clarification
                    questions, or edit the request in the composer below.
                  </Text>
                  <Button
                    label="Continue with clarification questions"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (turn.confirmationInput !== undefined) {
                        onContinueWithoutDetails?.(turn.confirmationInput, turn.id);
                      }
                    }}
                  />
                </VStack>
              ) : null}

              {turn.analysis !== undefined ? (
                <ChatMessageBubble variant="ghost" width="100%">
                  <VStack gap={3} width="100%">
                    <Text as="p" textWrap="pretty">
                      {turn.text}
                    </Text>

                    <HStack gap={2} wrap="wrap" vAlign="center">
                      <Token
                        size="sm"
                        color="green"
                        icon={<Icon icon="check" size="xsm" />}
                        label="Confirmed"
                      />
                      <Badge label={confirmedCount} variant="neutral" />
                      <Token
                        size="sm"
                        color="yellow"
                        icon={<Icon icon="warning" size="xsm" />}
                        label="Unclear"
                      />
                      <Badge label={unclearCount} variant="neutral" />
                      <Token
                        size="sm"
                        color="red"
                        icon={<Icon icon="error" size="xsm" />}
                        label="Missing"
                      />
                      <Badge label={missingCount} variant="neutral" />
                    </HStack>

                    {citedClaims.length > 0 ? (
                      <VStack gap={2} width="100%">
                        <Text type="supporting" color="secondary" weight="semibold">
                          Verified quote citations
                        </Text>
                        <VStack gap={2} width="100%">
                          {citedClaims.map((claim, index) => (
                            <HStack key={claim.id} gap={2} vAlign="start" wrap="wrap">
                              <Citation
                                number={index + 1}
                                variant="number"
                                source={{ title: claim.point }}
                              />
                              <VStack gap={1} className="min-w-0 flex-1">
                                <Text weight="medium">{claim.point}</Text>
                                <Citation
                                  number={index + 1}
                                  variant="label"
                                  source={{
                                    title: claim.quote,
                                    icon: (
                                      <Icon
                                        icon={claim.label === 'Confirmed' ? 'check' : 'warning'}
                                        size="xsm"
                                        color={claim.label === 'Confirmed' ? 'success' : 'warning'}
                                      />
                                    ),
                                  }}
                                />
                              </VStack>
                            </HStack>
                          ))}
                        </VStack>
                      </VStack>
                    ) : null}

                    {turn.switchedOffline ? (
                      <Banner
                        status="info"
                        role="status"
                        title="Switched to offline checking — every point was checked locally on your device."
                      />
                    ) : turn.analysis.aiNotice ? (
                      <Banner status="info" role="status" title={turn.analysis.aiNotice} />
                    ) : null}

                    <Divider />

                    <HStack gap={2} wrap="wrap" vAlign="center">
                      {onOpenReview ? (
                        <Button
                          label="Open full Review"
                          variant="primary"
                          size="sm"
                          icon={<Icon icon="search" size="sm" />}
                          onClick={onOpenReview}
                        />
                      ) : null}
                      {onOpenBrief ? (
                        <Button
                          label="Open Brief"
                          variant="secondary"
                          size="sm"
                          icon={<Icon icon="copy" size="sm" />}
                          onClick={onOpenBrief}
                        />
                      ) : null}
                      {(() => {
                        const targets = availableProjects.filter((p) => p.id !== currentProjectId);
                        const canCopyToOtherProject = Boolean(
                          onAddAnalysisToProject && targets.length > 0,
                        );
                        const canCreateNewProject = Boolean(
                          onCreateProjectFromChat && isStandalone,
                        );
                        if (!canCopyToOtherProject && !canCreateNewProject) {
                          return null;
                        }
                        const items: DropdownMenuOption[] = canCopyToOtherProject
                          ? targets.map((target) => ({
                              id: target.id,
                              label: target.name,
                              description: target.client_label,
                              icon: <Icon icon="viewColumns" size="sm" />,
                              onClick: () => {
                                if (turn.analysis && onAddAnalysisToProject) {
                                  void onAddAnalysisToProject(turn.analysis, target.id);
                                }
                              },
                            }))
                          : [];
                        if (canCreateNewProject && onCreateProjectFromChat) {
                          if (items.length > 0) {
                            items.push({ type: 'divider' });
                          }
                          items.push({
                            id: 'new-project',
                            label: 'New Project',
                            description: 'Create a project and file this chat there',
                            icon: <Icon icon={PlusIcon} size="sm" />,
                            onClick: () => {
                              if (turn.analysis) {
                                onCreateProjectFromChat(turn.analysis);
                              }
                            },
                          });
                        }
                        return (
                          <DropdownMenu
                            button={{
                              label: isStandalone ? 'Add to project' : 'Copy to project',
                              variant: 'secondary',
                              size: 'sm',
                              icon: <Icon icon={PlusIcon} size="sm" />,
                            }}
                            placement="above"
                            alignment="start"
                            presentation="adaptive"
                            items={items}
                          />
                        );
                      })()}
                    </HStack>
                  </VStack>
                </ChatMessageBubble>
              ) : turn.isPending ? (
                <HStack gap={2} vAlign="center" wrap="wrap" role="status" aria-live="polite">
                  <Spinner size="sm" aria-label="Checking client request" />
                  <Text type="supporting" color="secondary">
                    {turn.switchedOffline
                      ? 'Switching to offline checking on your device…'
                      : turn.isAiRun
                        ? elapsedSeconds >= 5
                          ? `AI is taking longer than usual (${String(elapsedSeconds)}s). You can keep waiting or check offline.`
                          : `Hiding private details and checking requirements with AI… (${String(elapsedSeconds)}s)`
                        : `Checking requirements offline on your device… (${String(elapsedSeconds)}s)`}
                  </Text>
                  {turn.isAiRun &&
                  !turn.switchedOffline &&
                  elapsedSeconds >= 5 &&
                  onFallbackOffline ? (
                    <Button
                      label="Stop & check offline instead"
                      variant="secondary"
                      size="sm"
                      onClick={onFallbackOffline}
                    />
                  ) : null}
                </HStack>
              ) : null}
            </VStack>
          </ChatMessage>
        );
      })}
    </ChatMessageList>
  );
}

/**
 * ChatGPT-style client request workspace built with Astryx Chat, Citation, BorderBeam, and VoiceBeam.
 * Keeps Meta Astryx `useChatDictation` + `ChatDictationButton` for STT while driving `VoiceBeam`'s
 * sound-reactive glow directly from `dictation.volume` (zero duplicate microphone stream).
 *
 * Governing spec: BP §7 (F03-F10), §8.2, §9.1, §10, §19, §20.1, §20.2; Fig 2, Fig 3, Fig 5, Fig 10.
 */
export function RequestScreen({
  store,
  project,
  isStandalone = false,
  availableProjects = [],
  aiEnabled,
  onToggleAi,
  onParseFile,
  onAnalysisComplete,
  onOpenReview,
  onOpenBrief,
  onAddAnalysisToProject,
  onCreateProjectFromChat,
  initialPromptText,
  autoAnalyzeNonce,
}: RequestScreenProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const runIdRef = useRef(0);
  const aiAbortControllerRef = useRef<AbortController | null>(null);
  const switchedOfflineRef = useRef(false);
  const dictationVolumeRef = useRef(0);
  const draftRef = useRef('');
  const preserveDraftAfterSubmitRef = useRef(false);
  const lastAutoAnalyzeNonceRef = useRef<number | undefined>(undefined);
  const lastPrefillTextRef = useRef<string | undefined>(undefined);
  const handleSendMessageRef = useRef<
    (rawValue: string, confirmNoActionableDetails?: boolean) => Promise<void>
  >(() => Promise.resolve());
  const clientNamesId = useId();
  const freelancerNamesId = useId();

  const effectTheme = useResolvedEffectTheme();
  const isPhone = useMediaQuery('(max-width: 639px)', false);
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)', false);

  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [sourceType, setSourceType] = useState<ServiceSourceType | undefined>(undefined);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pendingBinaryFile, setPendingBinaryFile] = useState<File | null>(null);
  const [clientNamesRaw, setClientNamesRaw] = useState('');
  const [freelancerNamesRaw, setFreelancerNamesRaw] = useState('');
  const [isSenderFilterOpen, setIsSenderFilterOpen] = useState(false);
  const [isDrawerCollapsed, setIsDrawerCollapsed] = useState(false);
  const [isComposerFocused, setIsComposerFocused] = useState(false);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

const AUTO_DISMISS_ERROR_MS = 5000;

  const speechLang = useMemo(
    () => detectSpeechLanguage(draft, project.language),
    [draft, project.language],
  );

  const displayProjectName = useMemo(() => getDisplayProjectName(project.name), [project.name]);

  useEffect(() => {
    if (!voiceError || voiceError.trim().length === 0) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setVoiceError(null);
    }, AUTO_DISMISS_ERROR_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [voiceError]);

  useEffect(() => {
    if (composerError === null) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setComposerError(null);
    }, AUTO_DISMISS_ERROR_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [composerError]);

  useEffect(() => {
    if (!isAnalyzing) {
      return undefined;
    }
    const startedAt = Date.now();
    const interval = window.setInterval(() => {
      setElapsedSeconds(Math.max(1, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => {
      window.clearInterval(interval);
    };
  }, [isAnalyzing]);

  useEffect(() => {
    return () => {
      aiAbortControllerRef.current?.abort();
      aiAbortControllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const workspace = document.querySelector<HTMLElement>(
        'section[aria-label^="Chat workspace"]',
      );
      if (!workspace) {
        return;
      }
      for (const element of Array.from(workspace.querySelectorAll<HTMLElement>('div'))) {
        const style = window.getComputedStyle(element);
        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          element.scrollHeight >= element.clientHeight
        ) {
          element.scrollTo({ top: 0, behavior: 'instant' });
          break;
        }
      }
    }, 120);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  const dictation = useVoiceDictation({
    lang: speechLang,
    getBaseText: () => draftRef.current,
    onTextChange: (nextText) => {
      draftRef.current = nextText;
      setDraft(nextText);
    },
    volumeRef: dictationVolumeRef,
    onError: (msg) => {
      setVoiceError(msg);
    },
  });

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handleOnline = () => {
      setIsOnline(true);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  async function handleFileSelection(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file) {
      return;
    }

    setSelectedFile(file);
    setIsDrawerCollapsed(false);
    setComposerError(null);
    setIsParsingFile(true);

    try {
      if (onParseFile) {
        const clientNames = splitCommaNames(clientNamesRaw);
        const freelancerNames = splitCommaNames(freelancerNamesRaw);
        const parsed = await onParseFile(file, {
          ...(clientNames.length > 0 ? { clientNames } : {}),
          ...(freelancerNames.length > 0 ? { freelancerNames } : {}),
        });
        setDraft((prev) =>
          prev.trim().length > 0 ? `${prev.trim()}\n\n${parsed.text}` : parsed.text,
        );
        setSourceType(toServiceSourceType(parsed.sourceType));
        setPendingBinaryFile(null);
      } else if (file.name.toLowerCase().endsWith('.txt')) {
        const content = await file.text();
        setDraft((prev) => (prev.trim().length > 0 ? `${prev.trim()}\n\n${content}` : content));
        setSourceType(undefined);
        setPendingBinaryFile(null);
      } else {
        setPendingBinaryFile(file);
        setSourceType(undefined);
      }
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : 'Unable to read the selected file.');
    } finally {
      setIsParsingFile(false);
    }
  }

  function clearAttachedFile() {
    setSelectedFile(null);
    setPendingBinaryFile(null);
    setSourceType(undefined);
    setComposerError(null);
  }

  function handleFallbackOffline() {
    if (!aiAbortControllerRef.current || switchedOfflineRef.current) {
      return;
    }
    switchedOfflineRef.current = true;
    setTurns((prev) =>
      prev.map((turn) =>
        turn.isPending
          ? {
              ...turn,
              switchedOffline: true,
              toolCalls: createRunningAiToolCalls(true),
            }
          : turn,
      ),
    );
    aiAbortControllerRef.current.abort();
  }

  function handleStop() {
    runIdRef.current += 1;
    aiAbortControllerRef.current?.abort();
    aiAbortControllerRef.current = null;
    switchedOfflineRef.current = false;
    setIsAnalyzing(false);
    setElapsedSeconds(0);
    setTurns((prev) =>
      prev.map((turn) =>
        turn.isPending
          ? {
              ...turn,
              isPending: false,
              toolCalls: turn.toolCalls?.map((tc) =>
                tc.status === 'running' || tc.status === 'pending'
                  ? { ...tc, status: 'error', errorMessage: 'Cancelled by user' }
                  : tc,
              ),
              error: 'Analysis cancelled.',
            }
          : turn,
      ),
    );
  }

  async function handleSendMessage(
    rawValue: string,
    confirmNoActionableDetails = false,
    retryAssistantTurnId?: string,
  ) {
    setComposerError(null);
    if (dictation.isListening) {
      dictation.stop();
    }
    const combinedValue = rawValue.trim().length > 0 ? rawValue : draftRef.current;
    const trimmed = combinedValue.trim();
    if (trimmed.length === 0 && pendingBinaryFile === null) {
      setComposerError('Paste a client request, dictate by voice, or attach a file.');
      return;
    }
    if (pendingBinaryFile === null) {
      const guard = validateClientRequestText(trimmed);
      if (!guard.isValidRequest) {
        draftRef.current = trimmed;
        setDraft(trimmed);
        setComposerError(
          guard.notice ??
            "This doesn't look like a client request yet. Paste the message your client sent you, or try a sample.",
        );
        return;
      }
    }
    if (isAnalyzing || isParsingFile) {
      return;
    }

    const useAi = aiEnabled && isOnline;
    const currentRunId = runIdRef.current + 1;
    runIdRef.current = currentRunId;
    aiAbortControllerRef.current?.abort();
    const aiAbortController = useAi ? new AbortController() : null;
    aiAbortControllerRef.current = aiAbortController;
    switchedOfflineRef.current = false;

    const userTurnId = `user-${String(currentRunId)}`;
    const assistantTurnId = retryAssistantTurnId ?? `assistant-${String(currentRunId)}`;
    const now = formatTime();
    const attachedName = selectedFile?.name;
    const inputPayload =
      pendingBinaryFile !== null && trimmed.length === 0 ? pendingBinaryFile : combinedValue;
    const sentSourceType = sourceType;
    const clientNames = splitCommaNames(clientNamesRaw);
    const freelancerNames = splitCommaNames(freelancerNamesRaw);

    setDraft('');
    setSelectedFile(null);
    setPendingBinaryFile(null);
    setSourceType(undefined);
    setElapsedSeconds(0);
    setIsAnalyzing(true);

    const userTurn: ChatTurn = {
      id: userTurnId,
      role: 'user',
      timestamp: now,
      text: trimmed.length > 0 ? trimmed : `Attached file: ${attachedName ?? 'document'}`,
      ...(attachedName !== undefined ? { attachedFileName: attachedName } : {}),
      ...(sentSourceType !== undefined ? { sourceType: sentSourceType } : {}),
    };
    const assistantTurn: ChatTurn = {
      id: assistantTurnId,
      role: 'assistant',
      timestamp: now,
      text: '',
      isPending: true,
      isAiRun: useAi,
      toolCalls: createInitialToolCalls(useAi),
    };
    setTurns((prev) => {
      if (retryAssistantTurnId !== undefined) {
        const retryExists = prev.some(
          (turn) => turn.id === retryAssistantTurnId && turn.role === 'assistant',
        );
        if (retryExists) {
          return prev.map((turn) => {
            if (turn.id !== retryAssistantTurnId || turn.role !== 'assistant') {
              return turn;
            }
            const retryTurn = { ...turn };
            delete retryTurn.analysis;
            delete retryTurn.error;
            delete retryTurn.needsConfirmation;
            delete retryTurn.confirmationInput;
            delete retryTurn.switchedOffline;
            return {
              ...retryTurn,
              text: '',
              isPending: true,
              isAiRun: useAi,
              toolCalls: createInitialToolCalls(useAi),
            };
          });
        }
      }
      return [...prev, userTurn, assistantTurn];
    });

    const stepAdvanceTimer = window.setTimeout(() => {
      if (runIdRef.current !== currentRunId || switchedOfflineRef.current) {
        return;
      }
      setTurns((prev) =>
        prev.map((turn) =>
          turn.id === assistantTurnId && turn.isPending
            ? {
                ...turn,
                toolCalls: createRunningAiToolCalls(false),
              }
            : turn,
        ),
      );
    }, 350);

    try {
      const result = await analyzeRequest(store, {
        projectId: project.id,
        input: inputPayload,
        ...(sentSourceType !== undefined ? { sourceType: sentSourceType } : {}),
        ...(clientNames.length > 0 ? { clientNames } : {}),
        ...(freelancerNames.length > 0 ? { freelancerNames } : {}),
        aiEnabled: useAi,
        ...(confirmNoActionableDetails ? { confirmNoActionableDetails: true } : {}),
        ...(aiAbortController !== null
          ? {
              aiOptions: { signal: aiAbortController.signal },
              confidenceOptions: {
                isOnline: () =>
                  !aiAbortController.signal.aborted &&
                  (typeof navigator === 'undefined' ? true : navigator.onLine),
              },
            }
          : {}),
      });

      if (runIdRef.current !== currentRunId) {
        return;
      }

      const wasSwitchedOffline = switchedOfflineRef.current;
      const confirmedCount = result.claims.filter((c) => c.label === 'Confirmed').length;
      const unclearCount = result.claims.filter((c) => c.label === 'Unclear').length;
      const missingCount = result.claims.filter((c) => c.label === 'Missing').length;
      const summary = `Checked ${pluralizeWord(result.claims.length, 'point')} and found ${String(confirmedCount)} confirmed, ${String(unclearCount)} unclear, and ${pluralizeWord(missingCount, 'missing item')}, with ${pluralizeWord(result.brief.questions.length, 'ranked question')} ready.`;

      setTurns((prev) =>
        prev.map((turn) =>
          turn.id === assistantTurnId
            ? {
                ...turn,
                isPending: false,
                switchedOffline: wasSwitchedOffline,
                text: summary,
                analysis: result,
                toolCalls: createCompletedToolCalls(result),
              }
            : turn,
        ),
      );
      onAnalysisComplete(result);
    } catch (err) {
      if (runIdRef.current !== currentRunId) {
        return;
      }
      if (err instanceof NoActionableDetailsError) {
        draftRef.current = combinedValue;
        setDraft(combinedValue);
        setTurns((prev) =>
          prev.map((turn) =>
            turn.id === assistantTurnId
              ? {
                  ...turn,
                  isPending: false,
                  text: '',
                  needsConfirmation: true,
                  confirmationInput: combinedValue,
                  toolCalls: [],
                }
              : turn,
          ),
        );
        return;
      }
      const message = err instanceof Error ? err.message : 'Failed to analyse client request.';
      setTurns((prev) =>
        prev.map((turn) =>
          turn.id === assistantTurnId
            ? {
                ...turn,
                isPending: false,
                error: message,
                toolCalls: turn.toolCalls?.map((tc) =>
                  tc.status === 'running' || tc.status === 'pending'
                    ? { ...tc, status: 'error', errorMessage: message }
                    : tc,
                ),
              }
            : turn,
        ),
      );
    } finally {
      window.clearTimeout(stepAdvanceTimer);
      if (runIdRef.current === currentRunId) {
        aiAbortControllerRef.current = null;
        switchedOfflineRef.current = false;
        setIsAnalyzing(false);
        setElapsedSeconds(0);
      }
    }
  }

  useEffect(() => {
    handleSendMessageRef.current = handleSendMessage;
  });

  useEffect(() => {
    const text = initialPromptText?.trim();
    if (!text) {
      return undefined;
    }

    if (autoAnalyzeNonce !== undefined && autoAnalyzeNonce > 0) {
      if (lastAutoAnalyzeNonceRef.current === autoAnalyzeNonce) {
        return undefined;
      }
      const timer = window.setTimeout(() => {
        if (lastAutoAnalyzeNonceRef.current === autoAnalyzeNonce) {
          return;
        }
        lastAutoAnalyzeNonceRef.current = autoAnalyzeNonce;
        draftRef.current = initialPromptText ?? text;
        setDraft(initialPromptText ?? text);
        void handleSendMessageRef.current(initialPromptText ?? text);
      }, 0);
      return () => {
        window.clearTimeout(timer);
      };
    }

    if (lastPrefillTextRef.current !== text) {
      lastPrefillTextRef.current = text;
      draftRef.current = initialPromptText ?? text;
      setDraft(initialPromptText ?? text);
    }
    return undefined;
  }, [initialPromptText, autoAnalyzeNonce]);

  const showDrawer = selectedFile !== null || isSenderFilterOpen;
  const drawerItemCount =
    (selectedFile !== null ? 1 : 0) +
    (clientNamesRaw.trim().length > 0 || freelancerNamesRaw.trim().length > 0 ? 1 : 0);

  const composerDrawer = showDrawer ? (
    <ChatComposerDrawer
      count={drawerItemCount}
      label="Attachments"
      isCollapsed={isDrawerCollapsed}
      onCollapsedChange={setIsDrawerCollapsed}
    >
      <VStack gap={2} width="100%">
        {selectedFile !== null ? (
          <HStack gap={2} vAlign="center" hAlign="between" width="100%">
            <Token
              size="sm"
              icon={<Icon icon="upload" size="xsm" />}
              label={isParsingFile ? `Reading ${selectedFile.name}…` : selectedFile.name}
            />
            <Button
              label="Remove file"
              size="sm"
              variant="ghost"
              isIconOnly
              icon={<Icon icon="close" size="xsm" />}
              isDisabled={isAnalyzing || isParsingFile}
              onClick={clearAttachedFile}
            />
          </HStack>
        ) : null}

        {isSenderFilterOpen ? (
          <Grid columns={{ minWidth: 180, max: 2 }} gap={2} width="100%">
            <TextInput
              id={clientNamesId}
              label="Client sender(s)"
              size="sm"
              value={clientNamesRaw}
              isDisabled={isAnalyzing || isParsingFile}
              onChange={setClientNamesRaw}
              placeholder="e.g. Meera"
            />
            <TextInput
              id={freelancerNamesId}
              label="Your sender name(s)"
              size="sm"
              value={freelancerNamesRaw}
              isDisabled={isAnalyzing || isParsingFile}
              onChange={setFreelancerNamesRaw}
              placeholder="e.g. Arjun"
            />
          </Grid>
        ) : null}
      </VStack>
    </ChatComposerDrawer>
  ) : undefined;

  const composer = (
    <VStack gap={2} width="100%" className="mx-auto max-w-[680px]">
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.pdf,.docx,.json,.eml,.mbox"
        aria-label="Upload request file (.txt, .pdf, .docx, .json, .eml, or .mbox)"
        className="hidden"
        onChange={(event) => {
          void handleFileSelection(event);
        }}
      />

      <AnimatePresence initial={false}>
        {voiceError !== null && voiceError.trim().length > 0 ? (
          <motion.div
            key="voice-error-banner"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <Banner
              status="warning"
              role="alert"
              title={voiceError}
              isDismissable
              dismissLabel="Dismiss voice error"
              onDismiss={() => {
                setVoiceError(null);
              }}
              collapsible={false}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>

      {dictation.isListening ? (
        <Card variant="muted" padding={2} role="status" aria-live="polite">
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Icon icon="microphone" size="xsm" color="primary" />
            <Text type="supporting" weight="medium">
              {dictation.interimTranscript.trim().length > 0
                ? `Listening: “${dictation.interimTranscript}”`
                : 'Listening… speak your client request'}
            </Text>
          </HStack>
        </Card>
      ) : null}

      <BorderBeam
        size="md"
        colorVariant="colorful"
        strength={
          isAnalyzing
            ? 0.92
            : isComposerFocused || draft.trim().length > 0
              ? effectTheme === 'dark'
                ? 0.8
                : 0.72
              : 0.35
        }
        brightness={effectTheme === 'dark' ? 1.35 : 1.15}
        saturation={effectTheme === 'dark' ? 1.3 : 1.5}
        theme={effectTheme}
        active={
          !prefersReducedMotion &&
          !dictation.isListening &&
          (isAnalyzing || isComposerFocused || draft.trim().length > 0)
        }
        onFocus={() => {
          setIsComposerFocused(true);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setIsComposerFocused(false);
          }
        }}
        className="w-full"
      >
        <VoiceBeam
          look="dither"
          type={isPhone ? 'mobile' : 'default'}
          level={() => dictationVolumeRef.current}
          colorVariant="colorful"
          theme={effectTheme}
          strength={1}
          brightness={effectTheme === 'dark' ? 1.55 : 1.2}
          saturation={effectTheme === 'dark' ? 1.45 : 1.85}
          pixelSize={0.95}
          pixelGlow={effectTheme === 'dark' ? 0.82 : 0.58}
          pixelDome={0.45}
          idle={0.38}
          reach={1.65}
          active={!prefersReducedMotion && dictation.isListening}
          className="w-full"
        >
          <div className="briefora-composer-shell">
            <ChatComposer
              value={draft}
              onChange={(nextDraft) => {
                if (nextDraft.length > 0) {
                  preserveDraftAfterSubmitRef.current = false;
                } else if (preserveDraftAfterSubmitRef.current) {
                  preserveDraftAfterSubmitRef.current = false;
                  return;
                }
                draftRef.current = nextDraft;
                setDraft(nextDraft);
              }}
              onSubmit={(val) => {
                if (!validateClientRequestText(val).isValidRequest) {
                  preserveDraftAfterSubmitRef.current = true;
                }
                void handleSendMessage(val);
              }}
              onStop={handleStop}
              isStopShown={isAnalyzing}
              isDisabled={isParsingFile}
              elevation="none"
              placeholder={
                dictation.isListening
                  ? 'Listening… speak your client request'
                  : 'Paste a client request, attach a file, or dictate…'
              }
              drawer={composerDrawer}
              headerActions={
                <HStack gap={1.5} vAlign="center">
                  <Button
                    label="Attach file (.txt, .pdf, .docx, .eml, .mbox, .json)"
                    variant="ghost"
                    size="sm"
                    isIconOnly
                    isDisabled={isAnalyzing || isParsingFile}
                    icon={<Icon icon="upload" size="sm" />}
                    tooltip="Attach .txt, .pdf, .docx, .eml, .mbox, or .json"
                    onClick={() => {
                      fileInputRef.current?.click();
                    }}
                  />
                  <Button
                    label="WhatsApp sender names"
                    variant={isSenderFilterOpen ? 'secondary' : 'ghost'}
                    size="sm"
                    isIconOnly
                    isDisabled={isAnalyzing || isParsingFile}
                    icon={<Icon icon="funnel" size="sm" />}
                    tooltip="Optional WhatsApp sender names"
                    onClick={() => {
                      setIsSenderFilterOpen((prev) => !prev);
                      setIsDrawerCollapsed(false);
                    }}
                  />
                </HStack>
              }
              headerContext={
                <span className="briefora-composer-project-chip" title={displayProjectName}>
                  {displayProjectName}
                </span>
              }
              footerActions={
                <button
                  type="button"
                  className={`briefora-composer-ai-pill${!isOnline ? ' is-offline' : aiEnabled ? ' is-on' : ' is-off'}`}
                  aria-label={
                    !isOnline
                      ? 'Offline (rule-only mode)'
                      : aiEnabled
                        ? 'AI On (masked). Click to switch to rule-only.'
                        : 'Rule-only mode. Click to enable masked AI.'
                  }
                  onClick={() => {
                    onToggleAi(!aiEnabled);
                  }}
                >
                  <span className="briefora-composer-ai-dot" aria-hidden="true" />
                  <span>
                    {!isOnline
                      ? 'Offline · Rule-only'
                      : aiEnabled
                        ? 'AI On · Masked'
                        : 'Rule-only'}
                  </span>
                </button>
              }
              sendActions={
                <ChatDictationButton
                  dictation={dictation}
                  size="md"
                  isHiddenWhenUnsupported={false}
                  label={
                    !dictation.isSupported
                      ? 'Voice dictation unavailable in this browser'
                      : dictation.isListening
                        ? 'Stop voice dictation'
                        : 'Start voice dictation'
                  }
                />
              }
              sendButton={
                <ChatSendButton
                  size="md"
                  isStopShown={isAnalyzing}
                  isDisabled={
                    !isAnalyzing &&
                    draft.trim().length === 0 &&
                    dictation.interimTranscript.trim().length === 0 &&
                    pendingBinaryFile === null
                  }
                  onStop={handleStop}
                />
              }
            />
          </div>
        </VoiceBeam>
      </BorderBeam>
      <AnimatePresence initial={false}>
        {composerError !== null ? (
          <motion.div
            key="composer-error-banner"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <Banner
              status="error"
              role="alert"
              title={composerError}
              isDismissable
              dismissLabel="Dismiss request error"
              onDismiss={() => {
                setComposerError(null);
              }}
              collapsible={false}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </VStack>
  );

  const emptyState = (
    <VStack
      gap={4}
      hAlign="center"
      maxWidth={680}
      width="100%"
      paddingInline={3}
      className="mx-auto pt-8 sm:pt-12"
    >
      <VStack gap={3} hAlign="center">
        <BrieforaSymbol size={48} alt="Briefora" />
        <Heading level={2} className="text-center">
          What did the client send?
        </Heading>
        <Text
          as="p"
          type="supporting"
          color="secondary"
          textWrap="pretty"
          className="hidden text-center sm:block"
        >
          {isStandalone
            ? 'Start right away — no project needed. Personal details are masked on device, and you can add any chat to a project anytime.'
            : `Scoped strictly to ${displayProjectName}. Paste text, attach a file, or dictate by voice — every Confirmed point needs a verified quote.`}
        </Text>
      </VStack>

      <Grid columns={{ minWidth: 180, max: 3 }} gap={2} width="100%">
        {STARTER_PROMPTS.map((starter) => (
          <Card key={starter.id} padding={3}>
            <VStack gap={1.5} hAlign="start" width="100%">
              <Text weight="semibold">{starter.label}</Text>
              <Text type="supporting" color="secondary" maxLines={2}>
                {starter.summary}
              </Text>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Button
                  label="Try sample"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setComposerError(null);
                    void handleSendMessage(starter.text);
                  }}
                />
                <Button
                  label="Edit"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setDraft(starter.text);
                    setComposerError(null);
                  }}
                />
              </HStack>
            </VStack>
          </Card>
        ))}
      </Grid>
    </VStack>
  );

  return (
    <section
      aria-label={`Chat workspace — ${displayProjectName}`}
      className="relative flex h-full max-h-full min-h-0 w-full flex-1 flex-col overflow-hidden"
    >
      {turns.length > 0 ? (
        <button
          type="button"
          aria-label="Scroll to bottom"
          className="briefora-chat-scroll-control"
          onClick={() => {
            const log = document.querySelector<HTMLElement>('[role="log"]');
            let container: HTMLElement | null = log;
            while (container) {
              if (container.scrollHeight > container.clientHeight + 1) {
                container.scrollTo({ top: container.scrollHeight, behavior: 'smooth' });
                break;
              }
              container = container.parentElement;
            }
            if (!container) {
              window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
            }
          }}
        >
          <Icon icon="chevronDown" size="sm" />
        </button>
      ) : null}
      <ChatLayout
        density="compact"
        composer={composer}
        emptyState={emptyState}
        scrollButton={null}
        className="min-h-0 flex-1"
      >
        {turns.length > 0 ? (
          <ChatMessageStream
            turns={turns}
            isStreaming={isAnalyzing}
            elapsedSeconds={elapsedSeconds}
            currentProjectId={project.id}
            isStandalone={isStandalone}
            availableProjects={availableProjects}
            onFallbackOffline={handleFallbackOffline}
            onOpenReview={onOpenReview}
            onOpenBrief={onOpenBrief}
            onAddAnalysisToProject={onAddAnalysisToProject}
            onCreateProjectFromChat={onCreateProjectFromChat}
            onContinueWithoutDetails={(input, assistantTurnId) => {
              void handleSendMessage(input, true, assistantTurnId);
            }}
            onEditPrompt={(turnId, newText) => {
              setTurns((prev) =>
                prev.map((t) => {
                  if (t.id !== turnId) return t;
                  const nextVersions = [...(t.versions ?? [t.text]), newText];
                  return {
                    ...t,
                    text: newText,
                    versions: nextVersions,
                    activeVersionIndex: nextVersions.length - 1,
                  };
                }),
              );
              void handleSendMessage(newText);
            }}
            onSelectPromptVersion={(turnId, idx) => {
              setTurns((prev) =>
                prev.map((t) => {
                  if (t.id !== turnId || !t.versions || !t.versions[idx]) return t;
                  return {
                    ...t,
                    text: t.versions[idx],
                    activeVersionIndex: idx,
                  };
                }),
              );
            }}
          />
        ) : null}
      </ChatLayout>
    </section>
  );
}
