import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type SyntheticEvent,
} from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Activity,
  Briefcase,
  CheckCircle2,
  Coins,
  FileText,
  FolderKanban,
  Globe,
  HardDrive,
  Languages,
  Lock,
  Maximize2,
  Minimize2,
  Palette,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Stamp,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { useImperativeAlertDialog } from '@astryxdesign/core/AlertDialog';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { AutoDismissBanner } from '@/ui/components/AutoDismissBanner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { useImperativeDialog } from '@astryxdesign/core/Dialog';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { InfoTip } from '@astryxdesign/core/InfoTip';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
  BentoPageHeader,
  BentoSectionCard,
  BentoStatTile,
  BentoTabs,
  pluralize,
  type BentoTabItem,
} from '@/ui/components/BentoKit';
import { BrieforaSymbol } from '@/ui/components/BrieforaBrand';
import { ThemePresetToggle, type ThemePreset } from '@/ui/components/ThemeToggle';
import { revisionPolicy } from '@/services/change';
import {
  clearCoBrandingConfig,
  MAX_STUDIO_LOGO_BYTES,
  MAX_STUDIO_NAME_LENGTH,
  readCoBrandingConfig,
  validateStudioLogoFile,
  writeCoBrandingConfig,
  type CoBrandingConfig,
} from '@/services/co-branding';
import { deleteAllLocalData, updateProject } from '@/services/project';
import type { BrieforaStore, DecryptedProject, DeviceStyleProfileRow } from '@/services/runtime';
import {
  getStyleProfile,
  respondToStyleProposal,
  updateStyleProfile,
  type StyleUpdateProposal,
} from '@/services/style';
import {
  StyleProfileSchema,
  SupportedLanguageSchema,
  UiLanguageSchema,
  type StyleProfile,
  type SupportedLanguage,
  type UiLanguage,
} from '@/shared/schemas';
import { getPendingStyleProposals } from '@/ui/state/app-state';

/**
 * Settings Screen — Calm 5-tab Bento workspace for appearance, project rates & revision policy
 * (F25), device-wide StyleProfile (F22), studio co-branding, and crypto-shredded local data wipe.
 * Governing spec: BP §7 (F01, F22, F25), §8.2, §12, §12.2, §12.3, §20.1, §20.2; Fig 8, Fig 9;
 * docs/ui-redesign-brief.md.
 */

export interface SettingsScreenProps {
  store: BrieforaStore;
  project: DecryptedProject | null;
  uiLanguage: UiLanguage;
  onUiLanguageChange: (lang: UiLanguage) => void;
  onProjectUpdated: () => void;
  onOpenShareExport: () => void;
  themePreset?: ThemePreset;
  onThemePresetChange?: (preset: ThemePreset) => void;
  onAllDataDeleted?: () => void;
}

type SettingsTab = 'appearance' | 'project' | 'style' | 'cobranding' | 'danger';

const UI_LANGUAGE_LABELS: Record<UiLanguage, string> = {
  en: 'English',
  ta: 'Tamil',
  hi: 'Hindi',
};

const PROJECT_LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English',
  ta: 'Tamil',
  tanglish: 'Tanglish',
  hi: 'Hindi',
  hinglish: 'Hinglish',
};

function formatStyleFieldLabel(field: string): string {
  switch (field) {
    case 'reply_length':
      return 'Reply length';
    case 'tone':
      return 'Tone';
    default:
      return field.replace(/_/g, ' ');
  }
}

const UI_LANGUAGE_OPTIONS = UiLanguageSchema.options.map((lang) => ({
  value: lang,
  label: UI_LANGUAGE_LABELS[lang],
}));

const PROJECT_LANGUAGE_OPTIONS = SupportedLanguageSchema.options.map((lang) => ({
  value: lang,
  label: PROJECT_LANGUAGE_LABELS[lang],
}));

const TONE_OPTIONS = [
  { value: 'formal', label: 'Formal' },
  { value: 'friendly', label: 'Friendly' },
  { value: 'short', label: 'Short' },
];

const REPLY_LENGTH_OPTIONS = [
  { value: 'short', label: 'Short' },
  { value: 'medium', label: 'Medium' },
  { value: 'detailed', label: 'Detailed' },
];

const ROUNDING_OPTIONS = [
  { value: 'none', label: 'Exact (no rounding)' },
  { value: '100', label: 'Nearest 100' },
  { value: '500', label: 'Nearest 500' },
];

interface DeleteAllDataDialogContentProps {
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

function DeleteAllDataDialogContent({ onConfirm, onCancel }: DeleteAllDataDialogContentProps) {
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await onConfirm();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VStack gap={4} padding={4}>
      <VStack gap={1}>
        <Heading level={3}>Delete all local data?</Heading>
        <Text type="supporting" color="secondary">
          This permanently removes all Briefora data stored in this browser. It cannot be recovered.
        </Text>
      </VStack>

      <div className="briefora-danger-dialog-card">
        <VStack gap={1.5}>
          <p className="briefora-danger-dialog-title">The following will be wiped permanently:</p>
          <p className="briefora-danger-dialog-item">
            • All projects, chats, briefs, and scope snapshots
          </p>
          <p className="briefora-danger-dialog-item">
            • All change orders, audit history, and scope traces
          </p>
          <p className="briefora-danger-dialog-item">
            • Every per-project encryption key (deleted first so saved text can never be unlocked)
          </p>
          <p className="briefora-danger-dialog-item">
            • Saved preferences, studio co-branding, and tour status
          </p>
        </VStack>
      </div>

      <CheckboxInput
        label="I understand this cannot be undone or recovered."
        value={confirmed}
        onChange={setConfirmed}
      />

      <HStack gap={2} hAlign="end" wrap="wrap">
        <button
          type="button"
          className="briefora-danger-cancel-btn"
          disabled={submitting}
          onClick={onCancel}
        >
          Cancel
        </button>
        <button
          type="button"
          className="briefora-danger-btn"
          disabled={!confirmed || submitting}
          onClick={() => {
            void handleConfirm();
          }}
        >
          {submitting ? 'Deleting all data...' : 'Delete my data permanently'}
        </button>
      </HStack>
    </VStack>
  );
}

export function SettingsScreen({
  store,
  project,
  uiLanguage,
  onUiLanguageChange,
  onProjectUpdated,
  onOpenShareExport,
  themePreset = 'default',
  onThemePresetChange,
  onAllDataDeleted,
}: SettingsScreenProps) {
  const sectionId = useId();
  const reduceMotion = useReducedMotion();
  const alertDialog = useImperativeAlertDialog();
  const deleteDataDialog = useImperativeDialog({ purpose: 'form', width: 460 });

  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Project settings fields
  const [hourlyRate, setHourlyRate] = useState<number>(0);
  const [currency, setCurrency] = useState('INR');
  const [projectLanguage, setProjectLanguage] = useState<SupportedLanguage>('en');
  const [revisionRounds, setRevisionRounds] = useState<number>(2);
  const [extraRoundFee, setExtraRoundFee] = useState<number>(0);
  const [savingProject, setSavingProject] = useState(false);

  // Device-wide StyleProfile fields (never linked to a project)
  const [profile, setProfile] = useState<DeviceStyleProfileRow | null>(null);
  const [tone, setTone] = useState<StyleProfile['tone']>('friendly');
  const [replyLength, setReplyLength] = useState<StyleProfile['reply_length']>('medium');
  const [rounding, setRounding] = useState<StyleProfile['rounding']>('none');
  const [revisionText, setRevisionText] = useState('');
  const [savingStyle, setSavingStyle] = useState(false);
  const [resolvingProposal, setResolvingProposal] = useState(false);

  // Device-wide Studio Co-Branding (#12 — localStorage only, never linked to a project)
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [coBranding, setCoBranding] = useState<CoBrandingConfig>(() => readCoBrandingConfig());
  const [coBrandStatus, setCoBrandStatus] = useState<string | null>(null);
  const [coBrandError, setCoBrandError] = useState<string | null>(null);

  useEffect(() => {
    if (!project) {
      return;
    }
    setHourlyRate(project.hourly_rate);
    setCurrency(project.currency);
    setProjectLanguage(project.language);
    setRevisionRounds(project.revision_rounds);
    setExtraRoundFee(project.extra_round_fee);
  }, [project]);

  const loadStyleProfile = useCallback(async () => {
    try {
      const loaded = await getStyleProfile(store);
      setProfile(loaded);
      setTone(loaded.tone);
      setReplyLength(loaded.reply_length);
      setRounding(loaded.rounding);
      setRevisionText(loaded.revision_text);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load device settings.');
    }
  }, [store]);

  useEffect(() => {
    void loadStyleProfile();
  }, [loadStyleProfile]);

  const handleSaveProjectSettings = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!project) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);

    if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
      setErrorMessage('Hourly rate must be a non-negative number.');
      return;
    }
    if (!Number.isInteger(revisionRounds) || revisionRounds < 0) {
      setErrorMessage('Included revision rounds must be a non-negative whole number.');
      return;
    }
    if (!Number.isFinite(extraRoundFee) || extraRoundFee < 0) {
      setErrorMessage('Extra-round fee must be a non-negative number.');
      return;
    }

    setSavingProject(true);
    try {
      await updateProject(store, project.id, {
        hourlyRate,
        currency: currency.trim() || 'INR',
        language: projectLanguage,
        revisionRounds,
        extraRoundFee,
      });
      setStatusMessage(`Saved settings for project "${project.name}".`);
      onProjectUpdated();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not update project settings.');
    } finally {
      setSavingProject(false);
    }
  };

  const handleSaveStyleSettings = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    setSavingStyle(true);

    try {
      const updated = await updateStyleProfile(store, {
        tone,
        reply_length: replyLength,
        rounding,
        language: uiLanguage,
        revision_text: revisionText.slice(0, 500),
      });
      setProfile(updated);
      setStatusMessage('Saved device-wide style preferences.');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not save style profile.');
    } finally {
      setSavingStyle(false);
    }
  };

  const handleProposalDecision = async (proposal: StyleUpdateProposal, accept: boolean) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setResolvingProposal(true);

    try {
      const updated = await respondToStyleProposal(store, proposal, accept);
      setProfile(updated);
      setTone(updated.tone);
      setReplyLength(updated.reply_length);
      setStatusMessage(
        accept
          ? `Approved proposal: updated ${proposal.field} to "${proposal.suggestedValue}".`
          : `Rejected proposal for ${proposal.field}; your existing setting was kept.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not process style proposal.');
    } finally {
      setResolvingProposal(false);
    }
  };

  const handleLogoFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setCoBrandError(null);
    setCoBrandStatus(null);
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const validation = validateStudioLogoFile({
      type: file.type,
      size: file.size,
      name: file.name,
    });
    if (!validation.ok) {
      setCoBrandError(validation.error);
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        setCoBrandError('Unable to read the selected PNG logo.');
        return;
      }
      setCoBranding((prev) => ({ ...prev, logoDataUrl: result }));
      setCoBrandStatus('Logo loaded. Click "Save co-branding" to apply it on exported documents.');
    };
    reader.onerror = () => {
      setCoBrandError('Failed to read the selected PNG file.');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveCoBranding = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCoBrandError(null);
    setCoBrandStatus(null);
    try {
      const saved = writeCoBrandingConfig(coBranding);
      setCoBranding(saved);
      setCoBrandStatus('Saved studio co-branding preferences locally on this device.');
    } catch (err) {
      setCoBrandError(err instanceof Error ? err.message : 'Could not save co-branding settings.');
    }
  };

  const handleClearLogo = () => {
    alertDialog.show({
      title: 'Clear studio logo?',
      description: 'This removes the uploaded PNG logo from your co-branding settings.',
      cancelLabel: 'Cancel',
      actionLabel: 'Clear logo',
      actionVariant: 'destructive',
      onAction: () => {
        setCoBrandError(null);
        setCoBrandStatus(null);
        setCoBranding((prev) => ({ studioName: prev.studioName, enabled: prev.enabled }));
        if (logoInputRef.current) {
          logoInputRef.current.value = '';
        }
        alertDialog.hide();
      },
    });
  };

  const handleClearAllCoBranding = () => {
    alertDialog.show({
      title: 'Clear studio co-branding?',
      description:
        'This removes your saved studio name and PNG logo from this device. Your projects are not affected.',
      cancelLabel: 'Cancel',
      actionLabel: 'Clear co-branding',
      actionVariant: 'destructive',
      onAction: () => {
        setCoBrandError(null);
        setCoBrandStatus(null);
        clearCoBrandingConfig();
        setCoBranding({ studioName: '', enabled: false });
        if (logoInputRef.current) {
          logoInputRef.current.value = '';
        }
        setCoBrandStatus('Cleared local studio co-branding settings.');
        alertDialog.hide();
      },
    });
  };

  const handleDeleteAllLocalData = () => {
    deleteDataDialog.show(
      <DeleteAllDataDialogContent
        onCancel={() => {
          deleteDataDialog.hide();
        }}
        onConfirm={async () => {
          setErrorMessage(null);
          setStatusMessage(null);
          try {
            await deleteAllLocalData(store);
            deleteDataDialog.hide();
            setStatusMessage('All local data has been permanently deleted from this device.');
            onAllDataDeleted?.();
          } catch (err) {
            deleteDataDialog.hide();
            setErrorMessage(
              err instanceof Error ? err.message : 'Failed to delete local data. Please try again.',
            );
          }
        }}
      />,
      { 'aria-label': 'Delete all local data', purpose: 'form', width: 460 },
    );
  };

  const parsedRoundsPreview = Math.max(
    0,
    Math.floor(Number.isFinite(revisionRounds) ? revisionRounds : 0),
  );
  const parsedFeePreview = Math.max(0, Number.isFinite(extraRoundFee) ? extraRoundFee : 0);
  const policyPreview = revisionPolicy(
    parsedRoundsPreview,
    parsedFeePreview,
    currency.trim() || 'INR',
    projectLanguage,
  );
  const pendingProposals = profile ? getPendingStyleProposals(profile) : [];

  const tabs: readonly BentoTabItem<SettingsTab>[] = [
    { id: 'appearance', label: 'Appearance', icon: <Palette size={15} aria-hidden="true" /> },
    { id: 'project', label: 'Project Rates', icon: <Coins size={15} aria-hidden="true" /> },
    {
      id: 'style',
      label: 'AI Style',
      icon: <Sparkles size={15} aria-hidden="true" />,
      count: pendingProposals.length > 0 ? pendingProposals.length : undefined,
    },
    { id: 'cobranding', label: 'Co-Branding', icon: <Stamp size={15} aria-hidden="true" /> },
    { id: 'danger', label: 'Delete Data', icon: <Trash2 size={15} aria-hidden="true" /> },
  ];

  const panelMotionProps = reduceMotion
    ? {}
    : {
        initial: { opacity: 0, y: 6 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.16 },
      };

  const themePresetLabel = themePreset === 'butter' ? 'Butter Warm' : 'Default Soft';

  return (
    <section className="bento-page" aria-label="Settings">
      <BentoPageHeader
        eyebrow="Workspace Preferences"
        title="Settings"
        subtitle="Manage appearance, project rates, AI preferences, report branding, and local privacy."
        badge={
          project ? (
            <span className="bento-tone-green bento-pill" style={{ gap: 6 }}>
              <FolderKanban size={12} aria-hidden="true" />
              <span>{project.name}</span>
            </span>
          ) : undefined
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

      <BentoTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={setActiveTab}
        ariaLabel="Settings sections"
      />

      {activeTab === 'appearance' ? (
        <motion.div
          key="appearance"
          role="tabpanel"
          aria-label="Appearance"
          className="flex flex-col gap-5"
          {...panelMotionProps}
        >
          <div className="bento-grid-2">
            <BentoSectionCard
              tone="blue"
              title="UI Language"
              description="Choose the language used for buttons, labels, and navigation across the app."
              icon={<Languages size={18} aria-hidden="true" />}
            >
              <Selector
                id={`${sectionId}-ui-lang`}
                label="Interface language"
                options={UI_LANGUAGE_OPTIONS}
                value={uiLanguage}
                onChange={(value) => {
                  const parsed = UiLanguageSchema.safeParse(value);
                  if (parsed.success) {
                    onUiLanguageChange(parsed.data);
                  }
                }}
              />
              <Text type="supporting" color="secondary">
                Input and output language for a specific project can be changed under Project Rates.
              </Text>
            </BentoSectionCard>

            <BentoSectionCard
              tone="violet"
              title="Color Theme Preset"
              description="Default uses soft slate and indigo tints. Switch to Butter for a warm cream palette."
              icon={<Palette size={18} aria-hidden="true" />}
              headerRight={<span className="bento-pill">{themePresetLabel}</span>}
            >
              {onThemePresetChange ? (
                <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
                  <Text type="supporting" color="secondary">
                    Stored only on this device. Works alongside Light, Dark, and System mode.
                  </Text>
                  <ThemePresetToggle
                    preset={themePreset}
                    onChange={onThemePresetChange}
                    size="md"
                  />
                </HStack>
              ) : (
                <Text type="supporting" color="secondary">
                  Active preset: <Text weight="semibold">{themePresetLabel}</Text>. Theme preset
                  switching is managed from the top bar in this view.
                </Text>
              )}
            </BentoSectionCard>
          </div>

          <BentoSectionCard
            tone="neutral"
            title="Saved Locally on This Device"
            description="Briefora has no login and no cloud account. Your preferences and encrypted projects stay only in this browser."
            icon={<HardDrive size={18} aria-hidden="true" />}
          >
            <div className="bento-grid-3">
              <BentoStatTile
                tone="green"
                label="Project Storage"
                value="On-Device"
                hint="Locked per project on this device, no login"
                infoTip="Each project is encrypted in your browser with its own non-extractable key. Keys and encrypted project data are stored separately."
                icon={<ShieldCheck size={16} aria-hidden="true" />}
              />
              <BentoStatTile
                tone="blue"
                label="Interface Language"
                value={uiLanguage.toUpperCase()}
                hint={UI_LANGUAGE_LABELS[uiLanguage]}
                icon={<Globe size={16} aria-hidden="true" />}
              />
              <BentoStatTile
                tone={coBranding.enabled ? 'violet' : 'neutral'}
                label="Studio Branding"
                value={coBranding.enabled ? 'Enabled' : 'Off'}
                hint={coBranding.studioName.trim() || 'Briefora default only'}
                icon={<Stamp size={16} aria-hidden="true" />}
              />
            </div>

            <Card variant="muted" padding={3}>
              <VStack gap={2}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Lock size={15} aria-hidden="true" />
                  <Text type="supporting" color="secondary">
                    Device preferences store only UI language, theme preset, reply style, and
                    optional studio branding — never client names, quotes, or facts from any
                    project.
                  </Text>
                </HStack>
                <Collapsible
                  defaultIsOpen={false}
                  trigger={
                    <Text type="supporting" weight="semibold" color="secondary">
                      Technical privacy details
                    </Text>
                  }
                >
                  <Text type="supporting" color="secondary">
                    Each project is encrypted on this device with AES-256-GCM through Web Crypto,
                    using a fresh random 96-bit IV on every save and a non-extractable key stored in
                    a separate IndexedDB table from encrypted project records. Device preferences
                    and style counters are never linked to a project.
                  </Text>
                </Collapsible>
              </VStack>
            </Card>
          </BentoSectionCard>
        </motion.div>
      ) : null}

      {activeTab === 'project' ? (
        <motion.div
          key="project"
          role="tabpanel"
          aria-label="Project Rates"
          className="flex flex-col gap-5"
          {...panelMotionProps}
        >
          {!project ? (
            <BentoSectionCard
              tone="neutral"
              title="Active Project Settings (Rate & Revisions)"
              description="Open or create a project to configure its hourly rate, currency, language, and revision policy."
              icon={<Coins size={18} aria-hidden="true" />}
            >
              <EmptyState
                isCompact
                icon={<BrieforaSymbol size={28} alt="" />}
                title="No active project selected"
                description="Open or create a project first to edit rate and revision settings."
              />
            </BentoSectionCard>
          ) : (
            <BentoSectionCard
              tone="green"
              title="Active Project Settings (Rate & Revisions)"
              description={`Editing rates and revision policy for ${project.name} (${project.client_label}).`}
              icon={<Coins size={18} aria-hidden="true" />}
              headerRight={
                <span className="bento-pill">
                  {currency.trim() || 'INR'}{' '}
                  {String(Number.isFinite(hourlyRate) && hourlyRate >= 0 ? hourlyRate : 0)}/hr
                </span>
              }
            >
              <form
                onSubmit={(e) => {
                  void handleSaveProjectSettings(e);
                }}
              >
                <FormLayout>
                  <Grid columns={{ minWidth: 180, max: 3 }} gap={3}>
                    <NumberInput
                      id={`${sectionId}-hourly-rate`}
                      label="Hourly rate"
                      min={0}
                      step={1}
                      isRequired
                      value={hourlyRate}
                      onChange={setHourlyRate}
                    />
                    <TextInput
                      id={`${sectionId}-currency`}
                      label="Currency"
                      isRequired
                      value={currency}
                      onChange={setCurrency}
                    />
                    <Selector
                      id={`${sectionId}-project-lang`}
                      label="Project input/output language"
                      options={PROJECT_LANGUAGE_OPTIONS}
                      value={projectLanguage}
                      onChange={(value) => {
                        const parsed = SupportedLanguageSchema.safeParse(value);
                        if (parsed.success) {
                          setProjectLanguage(parsed.data);
                        }
                      }}
                    />
                  </Grid>

                  <Grid columns={{ minWidth: 200, max: 2 }} gap={3}>
                    <NumberInput
                      id={`${sectionId}-rev-rounds`}
                      label="Included revision rounds"
                      min={0}
                      step={1}
                      isIntegerOnly
                      isRequired
                      value={revisionRounds}
                      onChange={setRevisionRounds}
                    />
                    <NumberInput
                      id={`${sectionId}-extra-fee`}
                      label="Extra revision round fee"
                      min={0}
                      step={1}
                      isRequired
                      value={extraRoundFee}
                      onChange={setExtraRoundFee}
                    />
                  </Grid>

                  <div className="bento-card bento-tone-blue" style={{ padding: '14px 16px' }}>
                    <HStack gap={2} vAlign="center">
                      <span className="bento-icon-chip" aria-hidden="true">
                        <FileText size={16} />
                      </span>
                      <Text type="label" weight="semibold">
                        Live Revision Policy Preview
                      </Text>
                      <InfoTip
                        content="Generated directly from your numbers above using fixed rules — never guessed by AI."
                        label="About live revision policy preview"
                        size="sm"
                      />
                    </HStack>
                    <Text aria-live="polite">
                      <Text weight="semibold">Standard revision text: </Text>
                      {policyPreview}
                    </Text>
                  </div>

                  <HStack gap={2} wrap="wrap">
                    <Button
                      type="submit"
                      variant="primary"
                      isLoading={savingProject}
                      isDisabled={savingProject}
                      label={savingProject ? 'Saving project settings...' : 'Save project settings'}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      icon={<Share2 size={15} aria-hidden="true" />}
                      label="Open backup & transfer"
                      onClick={onOpenShareExport}
                    />
                  </HStack>
                </FormLayout>
              </form>
            </BentoSectionCard>
          )}
        </motion.div>
      ) : null}

      {activeTab === 'style' ? (
        <motion.div
          key="style"
          role="tabpanel"
          aria-label="AI Style"
          className="flex flex-col gap-5"
          {...panelMotionProps}
        >
          <BentoSectionCard
            tone="blue"
            title="Device-Wide Style Preferences"
            description="These preferences apply only to reply tone and formatting on this device. They carry no facts from any project."
            icon={<SlidersHorizontal size={18} aria-hidden="true" />}
          >
            <form
              onSubmit={(e) => {
                void handleSaveStyleSettings(e);
              }}
            >
              <FormLayout>
                <Grid columns={{ minWidth: 190, max: 3 }} gap={3}>
                  <Selector
                    id={`${sectionId}-tone`}
                    label="Default reply tone"
                    options={TONE_OPTIONS}
                    value={tone}
                    onChange={(value) => {
                      const parsed = StyleProfileSchema.shape.tone.safeParse(value);
                      if (parsed.success) {
                        setTone(parsed.data);
                      }
                    }}
                  />
                  <Selector
                    id={`${sectionId}-reply-length`}
                    label="Default reply length"
                    options={REPLY_LENGTH_OPTIONS}
                    value={replyLength}
                    onChange={(value) => {
                      const parsed = StyleProfileSchema.shape.reply_length.safeParse(value);
                      if (parsed.success) {
                        setReplyLength(parsed.data);
                      }
                    }}
                  />
                  <Selector
                    id={`${sectionId}-rounding`}
                    label="Amount display rounding"
                    options={ROUNDING_OPTIONS}
                    value={rounding}
                    onChange={(value) => {
                      const parsed = StyleProfileSchema.shape.rounding.safeParse(value);
                      if (parsed.success) {
                        setRounding(parsed.data);
                      }
                    }}
                  />
                </Grid>

                <TextArea
                  id={`${sectionId}-revision-text`}
                  label="Default revision note"
                  maxLength={500}
                  htmlMaxLength={500}
                  rows={3}
                  value={revisionText}
                  onChange={setRevisionText}
                />

                <HStack>
                  <Button
                    type="submit"
                    variant="primary"
                    isLoading={savingStyle}
                    isDisabled={savingStyle}
                    label={savingStyle ? 'Saving preferences...' : 'Save style preferences'}
                  />
                </HStack>
              </FormLayout>
            </form>
          </BentoSectionCard>

          <BentoSectionCard
            tone="neutral"
            title="Writing Style Counters"
            description="Writing style learned locally from your edits — never sent across projects."
            icon={<Activity size={18} aria-hidden="true" />}
            headerRight={
              <HStack gap={2} vAlign="center">
                {profile !== null ? (
                  <span className="bento-pill">
                    {pluralize(profile.edit_signals.total_edits, 'edit')}
                  </span>
                ) : null}
                <InfoTip
                  content="Tracks only simple direction counts (shorter, longer, more formal, or friendlier) from your manual edits. No client names, quotes, or project text are ever saved here."
                  label="About writing style counters"
                  size="sm"
                />
              </HStack>
            }
          >
            {profile === null ? (
              <VStack gap={2} aria-label="Loading style signals">
                <Skeleton height={84} width="100%" radius={2} index={0} />
              </VStack>
            ) : (
              <VStack gap={3}>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  <BentoStatTile
                    tone="blue"
                    label="Shorter"
                    value={profile.edit_signals.shorter}
                    hint="Trimmed edits"
                    icon={<Minimize2 size={16} aria-hidden="true" />}
                  />
                  <BentoStatTile
                    tone="violet"
                    label="Longer"
                    value={profile.edit_signals.longer}
                    hint="Expanded edits"
                    icon={<Maximize2 size={16} aria-hidden="true" />}
                  />
                  <BentoStatTile
                    tone="neutral"
                    label="More Formal"
                    value={profile.edit_signals.more_formal}
                    hint="Formal phrasing"
                    icon={<Briefcase size={16} aria-hidden="true" />}
                  />
                  <BentoStatTile
                    tone="green"
                    label="More Friendly"
                    value={profile.edit_signals.more_friendly}
                    hint="Warmer tone"
                    icon={<Smile size={16} aria-hidden="true" />}
                  />
                  <BentoStatTile
                    tone="amber"
                    label="Total Edits"
                    value={profile.edit_signals.total_edits}
                    hint="Recorded locally"
                    icon={<Activity size={16} aria-hidden="true" />}
                  />
                </div>
                <Text type="supporting" color="secondary">
                  {pluralize(profile.edit_signals.total_edits, 'manual edit')} counted on this
                  device. Suggestions stay device-wide and carry no project facts.
                </Text>
              </VStack>
            )}
          </BentoSectionCard>

          <BentoSectionCard
            tone={pendingProposals.length > 0 ? 'amber' : 'neutral'}
            title="Pending Style Proposals"
            description="Changes to your style profile are never applied silently. Proposals appear after 5 or more edits in the same direction for your explicit approval."
            icon={<Sparkles size={18} aria-hidden="true" />}
            headerRight={
              <Badge
                label={
                  pendingProposals.length > 0
                    ? pluralize(pendingProposals.length, 'proposal')
                    : '0 proposals'
                }
                variant={pendingProposals.length > 0 ? 'warning' : 'neutral'}
              />
            }
          >
            {pendingProposals.length === 0 ? (
              <EmptyState
                isCompact
                title="No pending style proposals"
                description="Keep editing drafts and proposals will appear here when a consistent preference is detected."
              />
            ) : (
              <div className="flex flex-col gap-3">
                {pendingProposals.map((proposal) => (
                  <div
                    key={proposal.direction}
                    className="bento-card bento-tone-amber"
                    style={{ padding: '16px 18px' }}
                  >
                    <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
                      <VStack gap={1}>
                        <HStack gap={2} vAlign="center" wrap="wrap">
                          <span className="bento-pill">
                            {formatStyleFieldLabel(proposal.field)} → {proposal.suggestedValue}
                          </span>
                          <Text type="label" weight="semibold">
                            Proposed update
                          </Text>
                        </HStack>
                        <Text type="supporting">{proposal.reason}</Text>
                      </VStack>

                      <HStack gap={2} wrap="wrap">
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          icon={<CheckCircle2 size={14} aria-hidden="true" />}
                          isDisabled={resolvingProposal}
                          label={`Approve (${formatStyleFieldLabel(proposal.field)}: ${proposal.suggestedValue})`}
                          onClick={() => {
                            void handleProposalDecision(proposal, true);
                          }}
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          icon={<XCircle size={14} aria-hidden="true" />}
                          isDisabled={resolvingProposal}
                          label="Reject"
                          onClick={() => {
                            void handleProposalDecision(proposal, false);
                          }}
                        />
                      </HStack>
                    </HStack>
                  </div>
                ))}
              </div>
            )}
          </BentoSectionCard>
        </motion.div>
      ) : null}

      {activeTab === 'cobranding' ? (
        <motion.div
          key="cobranding"
          role="tabpanel"
          aria-label="Co-Branding"
          className="flex flex-col gap-5"
          {...panelMotionProps}
        >
          <BentoSectionCard
            tone="violet"
            title="Studio Co-Branding (Local Only)"
            description="Stored locally on this device only — never linked to a project or sent to a server."
            icon={<Stamp size={18} aria-hidden="true" />}
            headerRight={
              <span className="bento-pill">{coBranding.enabled ? 'Enabled' : 'Disabled'}</span>
            }
          >
            {coBrandError ? (
              <Banner status="error" role="alert" title={coBrandError} collapsible={false} />
            ) : null}
            {coBrandStatus ? (
              <Banner status="success" role="status" title={coBrandStatus} collapsible={false} />
            ) : null}

            <form onSubmit={handleSaveCoBranding}>
              <FormLayout>
                <Switch
                  id={`${sectionId}-cobrand-enabled`}
                  label="Enable studio co-branding on exported documents"
                  description='Displays your studio name alongside "Verified with Briefora".'
                  labelSpacing="spread"
                  width="100%"
                  value={coBranding.enabled}
                  onChange={(enabled) => {
                    setCoBranding((prev) => ({ ...prev, enabled }));
                  }}
                />

                <TextInput
                  id={`${sectionId}-cobrand-name`}
                  label="Studio name"
                  width="100%"
                  placeholder="e.g. Northwind Design Studio"
                  value={coBranding.studioName}
                  onChange={(studioName) => {
                    setCoBranding((prev) => ({
                      ...prev,
                      studioName: studioName.slice(0, MAX_STUDIO_NAME_LENGTH),
                    }));
                  }}
                />

                <VStack gap={2}>
                  <Text type="label" weight="medium">
                    Optional PNG logo (max {String(Math.round(MAX_STUDIO_LOGO_BYTES / 1024))} KB)
                  </Text>
                  <input
                    ref={logoInputRef}
                    id={`${sectionId}-cobrand-logo`}
                    type="file"
                    accept="image/png"
                    aria-label="Upload studio PNG logo"
                    onChange={handleLogoFileChange}
                    className="sr-only"
                  />
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      icon={<Upload size={14} aria-hidden="true" />}
                      label="Upload PNG logo"
                      onClick={() => {
                        logoInputRef.current?.click();
                      }}
                    />
                    {coBranding.logoDataUrl ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        label="Clear logo"
                        onClick={handleClearLogo}
                      />
                    ) : null}
                  </HStack>

                  {coBranding.logoDataUrl ? (
                    <Card variant="muted" padding={3} aria-label="Studio logo preview">
                      <HStack gap={3} vAlign="center" wrap="wrap">
                        <img
                          src={coBranding.logoDataUrl}
                          alt="Studio co-branding logo preview"
                          className="max-h-12 max-w-[180px] object-contain"
                        />
                        <Text type="supporting" color="secondary">
                          PNG logo ready (printed cleanly alongside &ldquo;Verified with
                          Briefora&rdquo;).
                        </Text>
                      </HStack>
                    </Card>
                  ) : (
                    <Text type="supporting" color="secondary">
                      No PNG logo selected.
                    </Text>
                  )}
                </VStack>

                <HStack gap={2} wrap="wrap">
                  <Button type="submit" variant="primary" label="Save co-branding" />
                  <Button
                    type="button"
                    variant="secondary"
                    label="Clear"
                    onClick={handleClearAllCoBranding}
                  />
                </HStack>
              </FormLayout>
            </form>
          </BentoSectionCard>
        </motion.div>
      ) : null}

      {activeTab === 'danger' ? (
        <motion.div
          key="danger"
          role="tabpanel"
          aria-label="Delete Data"
          className="flex flex-col gap-5"
          {...panelMotionProps}
        >
          <BentoSectionCard
            tone="red"
            title="Permanent Deletion & Privacy"
            description="When you confirm deletion, Briefora destroys every project's unlock key first, then clears all saved projects, preferences, and branding from this browser."
            icon={<ShieldAlert size={18} aria-hidden="true" />}
          >
            <VStack gap={3}>
              <Text type="supporting">
                This affects only this browser on this device. Any backup links or exported files
                you already created remain wherever you saved or sent them.
              </Text>
              <Collapsible
                defaultIsOpen={false}
                trigger={
                  <Text type="supporting" weight="semibold" color="secondary">
                    Technical privacy details
                  </Text>
                }
              >
                <Text type="supporting" color="secondary">
                  Each project is encrypted locally with its own non-extractable AES-256-GCM key
                  stored separately from encrypted rows. Deletion uses crypto-shredding: keys are
                  removed first so any leftover encrypted bytes cannot be decrypted, followed by
                  clearing all IndexedDB tables, device preferences, and studio co-branding.
                </Text>
              </Collapsible>
            </VStack>
          </BentoSectionCard>

          <div className="briefora-danger-card">
            <VStack gap={3}>
              <VStack gap={1}>
                <h3 className="briefora-danger-card-title" id={`${sectionId}-danger-heading`}>
                  Delete my data
                </h3>
                <p className="briefora-danger-card-body">
                  Permanently wipe every project, chat, brief, snapshot, change order, encryption
                  key, co-branding logo, and saved setting stored locally on this device. Once
                  deleted, your data cannot be recovered.
                </p>
              </VStack>
              <HStack gap={2} wrap="wrap">
                <button
                  type="button"
                  className="briefora-danger-btn"
                  onClick={handleDeleteAllLocalData}
                >
                  Delete my data
                </button>
              </HStack>
            </VStack>
          </div>
        </motion.div>
      ) : null}

      {alertDialog.element}
      {deleteDataDialog.element}
    </section>
  );
}
