import { useCallback, useEffect, useId, useState, type SyntheticEvent } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { List, ListItem } from '@astryxdesign/core/List';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ThemePresetToggle, type ThemePreset } from '@/ui/components/ThemeToggle';
import { revisionPolicy } from '@/services/change';
import { updateProject } from '@/services/project';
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
 * Settings Screen — Project rate/language/revision policy (F25), device-wide StyleProfile (F22),
 * and explicit user approval/rejection of style proposals.
 * Governing spec: BP §7 (F01, F22, F25), §8.2, §12, §12.2, §12.3, §20.1, §20.2; Fig 8; docs/ui-brief.md.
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
}

const UI_LANGUAGE_LABELS: Record<UiLanguage, string> = {
  en: 'English (en)',
  ta: 'Tamil (ta)',
  hi: 'Hindi (hi)',
};

const PROJECT_LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: 'English (en)',
  ta: 'Tamil (ta)',
  tanglish: 'Tanglish (tanglish)',
  hi: 'Hindi (hi)',
  hinglish: 'Hinglish (hinglish)',
};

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

export function SettingsScreen({
  store,
  project,
  uiLanguage,
  onUiLanguageChange,
  onProjectUpdated,
  onOpenShareExport,
  themePreset = 'default',
  onThemePresetChange,
}: SettingsScreenProps) {
  const sectionId = useId();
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

  return (
    <section aria-labelledby={`${sectionId}-heading`}>
      <VStack gap={5}>
        <Heading level={2} id={`${sectionId}-heading`}>
          Settings
        </Heading>

        {errorMessage && (
          <Banner status="error" role="alert" aria-live="assertive" title={errorMessage} />
        )}

        {statusMessage && (
          <Banner status="success" role="status" aria-live="polite" title={statusMessage} />
        )}

        {onThemePresetChange ? (
          <section aria-labelledby={`${sectionId}-appearance-heading`}>
            <Card>
              <VStack gap={3}>
                <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
                  <VStack gap={1}>
                    <Heading level={3} id={`${sectionId}-appearance-heading`}>
                      Appearance
                    </Heading>
                    <Text type="supporting" color="secondary">
                      Default uses soft slate and indigo tints. Switch to Butter for a warm cream
                      palette.
                    </Text>
                  </VStack>
                  <ThemePresetToggle
                    preset={themePreset}
                    onChange={onThemePresetChange}
                    size="sm"
                  />
                </HStack>
              </VStack>
            </Card>
          </section>
        ) : null}

        <section aria-labelledby={`${sectionId}-project-heading`}>
          <Card>
            <VStack gap={4}>
              <Heading level={3} id={`${sectionId}-project-heading`}>
                Active Project Settings (Rate &amp; Revisions)
              </Heading>

              {!project ? (
                <EmptyState
                  isCompact
                  title="No active project selected"
                  description="Open or create a project first to edit rate and revision settings."
                />
              ) : (
                <>
                  <Text color="secondary">
                    Editing settings for <Text weight="semibold">{project.name}</Text> (
                    {project.client_label}).
                  </Text>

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

                      <Card variant="muted" padding={3}>
                        <Text aria-live="polite">
                          <Text weight="semibold">Standard revision text (F25): </Text>
                          {policyPreview}
                        </Text>
                      </Card>

                      <HStack gap={2} wrap="wrap">
                        <Button
                          type="submit"
                          variant="primary"
                          isLoading={savingProject}
                          isDisabled={savingProject}
                          label={
                            savingProject ? 'Saving project settings...' : 'Save project settings'
                          }
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          label="Open share export / import"
                          onClick={onOpenShareExport}
                        />
                      </HStack>
                    </FormLayout>
                  </form>
                </>
              )}
            </VStack>
          </Card>
        </section>

        <section aria-labelledby={`${sectionId}-style-heading`}>
          <Card>
            <VStack gap={4}>
              <VStack gap={1}>
                <Heading level={3} id={`${sectionId}-style-heading`}>
                  Device-Wide Style &amp; Language Preferences
                </Heading>
                <Text type="supporting" color="secondary">
                  These preferences apply only to reply tone and formatting on this device. They
                  carry no facts from any project.
                </Text>
              </VStack>

              <form
                onSubmit={(e) => {
                  void handleSaveStyleSettings(e);
                }}
              >
                <FormLayout>
                  <Grid columns={{ minWidth: 200, max: 2 }} gap={3}>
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
                  </Grid>

                  <Grid columns={{ minWidth: 200, max: 2 }} gap={3}>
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
            </VStack>
          </Card>
        </section>

        <section aria-labelledby={`${sectionId}-proposals-heading`}>
          <Card>
            <VStack gap={4}>
              <HStack gap={2} align="center">
                <Heading level={3} id={`${sectionId}-proposals-heading`}>
                  Style Update Proposals
                </Heading>
                <Badge label={pendingProposals.length} />
              </HStack>

              <Text type="supporting" color="secondary">
                Changes to your style profile are never applied silently. Proposals appear after 5
                or more edits in the same direction for your explicit approval.
              </Text>

              {profile === null ? (
                <VStack gap={2} aria-label="Loading style signals">
                  <Skeleton height={36} width="100%" radius={2} index={0} />
                </VStack>
              ) : (
                <Card variant="muted" padding={3}>
                  <HStack gap={3} wrap="wrap" align="center">
                    <HStack gap={1} align="center">
                      <Text type="supporting">Shorter:</Text>
                      <Badge label={profile.edit_signals.shorter} />
                    </HStack>
                    <HStack gap={1} align="center">
                      <Text type="supporting">Longer:</Text>
                      <Badge label={profile.edit_signals.longer} />
                    </HStack>
                    <HStack gap={1} align="center">
                      <Text type="supporting">More formal:</Text>
                      <Badge label={profile.edit_signals.more_formal} />
                    </HStack>
                    <HStack gap={1} align="center">
                      <Text type="supporting">More friendly:</Text>
                      <Badge label={profile.edit_signals.more_friendly} />
                    </HStack>
                    <HStack gap={1} align="center">
                      <Text type="supporting" weight="semibold">
                        Total edits:
                      </Text>
                      <Badge label={profile.edit_signals.total_edits} variant="info" />
                    </HStack>
                  </HStack>
                </Card>
              )}

              {pendingProposals.length === 0 ? (
                <EmptyState
                  isCompact
                  title="No pending style proposals"
                  description="Keep editing drafts and proposals will appear here when a consistent preference is detected."
                />
              ) : (
                <List hasDividers edge="flush">
                  {pendingProposals.map((proposal) => (
                    <ListItem
                      key={proposal.direction}
                      itemKey={proposal.direction}
                      label={proposal.reason}
                      endContent={
                        <HStack gap={2} wrap="wrap">
                          <Button
                            type="button"
                            size="sm"
                            variant="primary"
                            isDisabled={resolvingProposal}
                            label={`Approve (${proposal.field}: ${proposal.suggestedValue})`}
                            onClick={() => {
                              void handleProposalDecision(proposal, true);
                            }}
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            isDisabled={resolvingProposal}
                            label="Reject"
                            onClick={() => {
                              void handleProposalDecision(proposal, false);
                            }}
                          />
                        </HStack>
                      }
                    />
                  ))}
                </List>
              )}
            </VStack>
          </Card>
        </section>
      </VStack>
    </section>
  );
}
