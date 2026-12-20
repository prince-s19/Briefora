import { useCallback, useEffect, useId, useState, type SyntheticEvent } from 'react';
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
 * Governing spec: BP §7 (F01, F22, F25), §8.2, §12, §12.2, §12.3, §20.1; Fig 8; AGENTS.md §2.9.
 * TODO(ui-brief): awaiting user instructions (neutral unstyled semantic HTML only).
 */

export interface SettingsScreenProps {
  store: BrieforaStore;
  project: DecryptedProject | null;
  uiLanguage: UiLanguage;
  onUiLanguageChange: (lang: UiLanguage) => void;
  onProjectUpdated: () => void;
  onOpenShareExport: () => void;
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

export function SettingsScreen({
  store,
  project,
  uiLanguage,
  onUiLanguageChange,
  onProjectUpdated,
  onOpenShareExport,
}: SettingsScreenProps) {
  const sectionId = useId();
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Project settings fields
  const [hourlyRate, setHourlyRate] = useState('0');
  const [currency, setCurrency] = useState('INR');
  const [projectLanguage, setProjectLanguage] = useState<SupportedLanguage>('en');
  const [revisionRounds, setRevisionRounds] = useState('2');
  const [extraRoundFee, setExtraRoundFee] = useState('0');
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
    setHourlyRate(String(project.hourly_rate));
    setCurrency(project.currency);
    setProjectLanguage(project.language);
    setRevisionRounds(String(project.revision_rounds));
    setExtraRoundFee(String(project.extra_round_fee));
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

    const parsedRate = Number(hourlyRate);
    const parsedRounds = Number(revisionRounds);
    const parsedExtraFee = Number(extraRoundFee);

    if (!Number.isFinite(parsedRate) || parsedRate < 0) {
      setErrorMessage('Hourly rate must be a non-negative number.');
      return;
    }
    if (!Number.isInteger(parsedRounds) || parsedRounds < 0) {
      setErrorMessage('Included revision rounds must be a non-negative whole number.');
      return;
    }
    if (!Number.isFinite(parsedExtraFee) || parsedExtraFee < 0) {
      setErrorMessage('Extra-round fee must be a non-negative number.');
      return;
    }

    setSavingProject(true);
    try {
      await updateProject(store, project.id, {
        hourlyRate: parsedRate,
        currency: currency.trim() || 'INR',
        language: projectLanguage,
        revisionRounds: parsedRounds,
        extraRoundFee: parsedExtraFee,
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

  const parsedRoundsPreview = Math.max(0, Math.floor(Number(revisionRounds) || 0));
  const parsedFeePreview = Math.max(0, Number(extraRoundFee) || 0);
  const policyPreview = revisionPolicy(
    parsedRoundsPreview,
    parsedFeePreview,
    currency.trim() || 'INR',
    projectLanguage,
  );
  const pendingProposals = profile ? getPendingStyleProposals(profile) : [];

  return (
    <section aria-labelledby={`${sectionId}-heading`}>
      {/* TODO(ui-brief): awaiting user instructions */}
      <h2 id={`${sectionId}-heading`}>Settings</h2>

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

      <section aria-labelledby={`${sectionId}-project-heading`}>
        <h3 id={`${sectionId}-project-heading`}>Active Project Settings (Rate &amp; Revisions)</h3>
        {!project ? (
          <p role="status">No active project selected. Open or create a project first.</p>
        ) : (
          <>
            <p>
              Editing settings for <strong>{project.name}</strong> ({project.client_label}).
            </p>
            <form
              onSubmit={(e) => {
                void handleSaveProjectSettings(e);
              }}
            >
              <div>
                <label htmlFor={`${sectionId}-hourly-rate`}>Hourly rate</label>
                <input
                  id={`${sectionId}-hourly-rate`}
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
                <label htmlFor={`${sectionId}-currency`}>Currency</label>
                <input
                  id={`${sectionId}-currency`}
                  type="text"
                  required
                  value={currency}
                  onChange={(e) => {
                    setCurrency(e.target.value);
                  }}
                />
              </div>

              <div>
                <label htmlFor={`${sectionId}-project-lang`}>Project input/output language</label>
                <select
                  id={`${sectionId}-project-lang`}
                  value={projectLanguage}
                  onChange={(e) => {
                    const parsed = SupportedLanguageSchema.safeParse(e.target.value);
                    if (parsed.success) {
                      setProjectLanguage(parsed.data);
                    }
                  }}
                >
                  {SupportedLanguageSchema.options.map((lang) => (
                    <option key={lang} value={lang}>
                      {PROJECT_LANGUAGE_LABELS[lang]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor={`${sectionId}-rev-rounds`}>Included revision rounds</label>
                <input
                  id={`${sectionId}-rev-rounds`}
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={revisionRounds}
                  onChange={(e) => {
                    setRevisionRounds(e.target.value);
                  }}
                />
              </div>

              <div>
                <label htmlFor={`${sectionId}-extra-fee`}>Extra revision round fee</label>
                <input
                  id={`${sectionId}-extra-fee`}
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={extraRoundFee}
                  onChange={(e) => {
                    setExtraRoundFee(e.target.value);
                  }}
                />
              </div>

              <p aria-live="polite">
                <strong>Standard revision text (F25):</strong> {policyPreview}
              </p>

              <div>
                <button type="submit" disabled={savingProject}>
                  {savingProject ? 'Saving project settings...' : 'Save project settings'}
                </button>
                <button type="button" onClick={onOpenShareExport}>
                  Open share export / import
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      <section aria-labelledby={`${sectionId}-style-heading`}>
        <h3 id={`${sectionId}-style-heading`}>Device-Wide Style &amp; Language Preferences</h3>
        <p>
          These preferences apply only to reply tone and formatting on this device. They carry no
          facts from any project.
        </p>

        <form
          onSubmit={(e) => {
            void handleSaveStyleSettings(e);
          }}
        >
          <div>
            <label htmlFor={`${sectionId}-ui-lang`}>Interface language</label>
            <select
              id={`${sectionId}-ui-lang`}
              value={uiLanguage}
              onChange={(e) => {
                const parsed = UiLanguageSchema.safeParse(e.target.value);
                if (parsed.success) {
                  onUiLanguageChange(parsed.data);
                }
              }}
            >
              {UiLanguageSchema.options.map((lang) => (
                <option key={lang} value={lang}>
                  {UI_LANGUAGE_LABELS[lang]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={`${sectionId}-tone`}>Default reply tone</label>
            <select
              id={`${sectionId}-tone`}
              value={tone}
              onChange={(e) => {
                const parsed = StyleProfileSchema.shape.tone.safeParse(e.target.value);
                if (parsed.success) {
                  setTone(parsed.data);
                }
              }}
            >
              <option value="formal">Formal</option>
              <option value="friendly">Friendly</option>
              <option value="short">Short</option>
            </select>
          </div>

          <div>
            <label htmlFor={`${sectionId}-reply-length`}>Default reply length</label>
            <select
              id={`${sectionId}-reply-length`}
              value={replyLength}
              onChange={(e) => {
                const parsed = StyleProfileSchema.shape.reply_length.safeParse(e.target.value);
                if (parsed.success) {
                  setReplyLength(parsed.data);
                }
              }}
            >
              <option value="short">Short</option>
              <option value="medium">Medium</option>
              <option value="detailed">Detailed</option>
            </select>
          </div>

          <div>
            <label htmlFor={`${sectionId}-rounding`}>Amount display rounding</label>
            <select
              id={`${sectionId}-rounding`}
              value={rounding}
              onChange={(e) => {
                const parsed = StyleProfileSchema.shape.rounding.safeParse(e.target.value);
                if (parsed.success) {
                  setRounding(parsed.data);
                }
              }}
            >
              <option value="none">Exact (no rounding)</option>
              <option value="100">Nearest 100</option>
              <option value="500">Nearest 500</option>
            </select>
          </div>

          <div>
            <label htmlFor={`${sectionId}-revision-text`}>Default revision note</label>
            <textarea
              id={`${sectionId}-revision-text`}
              maxLength={500}
              rows={3}
              value={revisionText}
              onChange={(e) => {
                setRevisionText(e.target.value);
              }}
            />
          </div>

          <button type="submit" disabled={savingStyle}>
            {savingStyle ? 'Saving preferences...' : 'Save style preferences'}
          </button>
        </form>
      </section>

      <section aria-labelledby={`${sectionId}-proposals-heading`}>
        <h3 id={`${sectionId}-proposals-heading`}>Style Update Proposals</h3>
        <p>
          Changes to your style profile are never applied silently. Proposals appear after 5 or more
          edits in the same direction for your explicit approval.
        </p>

        {profile && (
          <p>
            Edit signals recorded — shorter: {String(profile.edit_signals.shorter)}, longer:{' '}
            {String(profile.edit_signals.longer)}, more formal:{' '}
            {String(profile.edit_signals.more_formal)}, more friendly:{' '}
            {String(profile.edit_signals.more_friendly)} (total edits:{' '}
            {String(profile.edit_signals.total_edits)}).
          </p>
        )}

        {pendingProposals.length === 0 ? (
          <p role="status">No pending style proposals.</p>
        ) : (
          <ul>
            {pendingProposals.map((proposal) => (
              <li key={proposal.direction}>
                <p>{proposal.reason}</p>
                <div>
                  <button
                    type="button"
                    disabled={resolvingProposal}
                    onClick={() => {
                      void handleProposalDecision(proposal, true);
                    }}
                  >
                    Approve ({proposal.field}: {proposal.suggestedValue})
                  </button>
                  <button
                    type="button"
                    disabled={resolvingProposal}
                    onClick={() => {
                      void handleProposalDecision(proposal, false);
                    }}
                  >
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
