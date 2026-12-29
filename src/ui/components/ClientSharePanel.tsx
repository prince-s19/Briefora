import { useEffect, useId, useMemo, useState, type SyntheticEvent } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { InfoTip } from '@astryxdesign/core/InfoTip';
import { List, ListItem } from '@astryxdesign/core/List';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { copyTextToClipboard } from '@/services/runtime';
import {
  applyClientReply,
  CLIENT_LINK_PRIVACY_WARNING,
  downloadBlobAsFile,
  formatClientReplyForAiAnalysis,
  generateQrDataUrl,
  renderQrPosterPng,
  reopenClientLink,
  sharePosterOrLink,
  shareViaEmailWithPoster,
  shareViaWhatsAppWithPoster,
  type BrieforaStore,
  type DecryptedProject,
} from '@/services/share';
import type { UiLanguage } from '@/shared/schemas';
import { pluralize } from '@/ui/components/BentoKit';

/**
 * Reusable client form sharing, live QR poster, re-open editing, and reply-analysis panel.
 * Governing spec: BP §7 (F19, F20), §13.2, §13.3, §20.1; Fig 7, Fig 10.
 * Layer rule (Fig 10): imports services only — zero `@/infra/*` or `@/core/*` imports.
 */

export interface ClientShareLinkInfo {
  url: string;
  questionCount: number;
  revision?: number;
  privacyWarning?: string;
  createdAtIso?: string;
}

export interface AppliedReplyAnswerSummary {
  question: string;
  answer: string;
  slot?: string;
}

export interface ClientSharePanelProps {
  store: BrieforaStore | null;
  project: DecryptedProject | null;
  initialLink?: ClientShareLinkInfo | null;
  projectTitle?: string;
  clientName?: string;
  freelancerName?: string;
  companyName?: string;
  createdAtLabel?: string;
  uiLanguage?: UiLanguage;
  onLinkUpdated?: (link: {
    url: string;
    questionCount: number;
    revision: number;
    privacyWarning: string;
  }) => void;
  onReplyApplied?: (info: {
    snapshotVersion: number;
    appliedAnswersCount: number;
    formattedPrompt: string;
  }) => void;
  onAnalyzeReplyWithAi?: (formattedPrompt: string) => void;
  onNotify?: (message: string, kind: 'success' | 'error') => void;
}

function WhatsAppLogoIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path d="M12.04 2C6.51 2 2.02 6.49 2.02 12.02c0 1.77.46 3.5 1.34 5.02L2 22l5.12-1.34a10.01 10.01 0 0 0 4.92 1.29h.01c5.53 0 10.02-4.49 10.02-10.02C22.07 6.49 17.57 2 12.04 2zm5.82 14.12c-.24.68-1.42 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.37-.14-.19-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.27-.29.58-.36.77-.36.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.15.07.14.12.31.02.5-.1.19-.15.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.59.17.29.75 1.24 1.61 2 1.11.99 2.04 1.3 2.33 1.44.29.15.46.12.63-.07.17-.2.73-.85.92-1.14.2-.29.39-.24.66-.14.27.1 1.7.8 1.99.95.29.14.48.22.56.34.07.12.07.7-.17 1.38z" />
    </svg>
  );
}

function EmailLogoIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-4 w-4 shrink-0"
      aria-hidden="true"
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

function sanitizePosterFilename(title: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${cleaned || 'briefora'}-client-form-qr.png`;
}

function parseQuestionAnswerPoint(
  point: string,
  fallbackQuote: string,
): {
  question: string;
  answer: string;
} {
  const separatorIdx = point.lastIndexOf(' -> ');
  if (separatorIdx >= 0) {
    const question = point.slice(0, separatorIdx).trim();
    const answer = point.slice(separatorIdx + 4).trim() || fallbackQuote.trim();
    return { question: question || 'Client response', answer };
  }
  return { question: point.trim() || 'Client response', answer: fallbackQuote.trim() };
}

function formatDateLabel(isoOrLabel?: string): string | undefined {
  if (!isoOrLabel) {
    return undefined;
  }
  const trimmed = isoOrLabel.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }
  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getBaseUrlForReopen(url: string): string | undefined {
  const hashIdx = url.indexOf('#');
  const candidate = hashIdx >= 0 ? url.slice(0, hashIdx).trim() : url.trim();
  if (/^https?:\/\//i.test(candidate)) {
    return candidate;
  }
  if (typeof window !== 'undefined') {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return undefined;
}

export function ClientSharePanel({
  store,
  project,
  initialLink = null,
  projectTitle,
  clientName,
  freelancerName,
  companyName,
  createdAtLabel,
  onLinkUpdated,
  onReplyApplied,
  onAnalyzeReplyWithAi,
  onNotify,
}: ClientSharePanelProps) {
  const baseId = useId();
  const [activeLink, setActiveLink] = useState<ClientShareLinkInfo | null>(initialLink);
  const [qrDataUrl, setQrDataUrl] = useState<{ url: string; dataUrl: string } | null>(null);
  const [qrError, setQrError] = useState<{ url: string; message: string } | null>(null);

  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [panelStatus, setPanelStatus] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    | 'copy'
    | 'download_poster'
    | 'share_poster'
    | 'share_whatsapp'
    | 'share_email'
    | 'reopen'
    | 'apply_reply'
    | null
  >(null);

  const [replyCodeInput, setReplyCodeInput] = useState<string>('');
  const [appliedAnswers, setAppliedAnswers] = useState<AppliedReplyAnswerSummary[]>([]);
  const [appliedSnapshotVersion, setAppliedSnapshotVersion] = useState<number | null>(null);
  const [formattedFollowUpPrompt, setFormattedFollowUpPrompt] = useState<string | null>(null);

  useEffect(() => {
    setActiveLink(initialLink);
    setPanelStatus(null);
    setPanelError(null);
    setCopiedLink(false);
  }, [initialLink]);

  useEffect(() => {
    if (!copiedLink) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setCopiedLink(false);
    }, 2200);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copiedLink]);

  useEffect(() => {
    if (!activeLink?.url) {
      setQrDataUrl(null);
      setQrError(null);
      return undefined;
    }

    let cancelled = false;
    setQrError(null);

    void generateQrDataUrl(activeLink.url, 240)
      .then((dataUrl) => {
        if (!cancelled) {
          setQrDataUrl({ url: activeLink.url, dataUrl });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setQrDataUrl(null);
          setQrError({
            url: activeLink.url,
            message: err instanceof Error ? err.message : 'Unable to generate QR code.',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeLink?.url]);

  const currentQrDataUrl =
    activeLink && qrDataUrl?.url === activeLink.url ? qrDataUrl.dataUrl : null;
  const currentQrError = activeLink && qrError?.url === activeLink.url ? qrError.message : null;
  const isQrLoading =
    Boolean(activeLink?.url) && currentQrDataUrl === null && currentQrError === null;

  const effectiveProjectTitle = useMemo(
    () => projectTitle?.trim() || project?.name || 'Project Brief',
    [projectTitle, project?.name],
  );
  const effectiveClientName = useMemo(
    () => clientName?.trim() || project?.client_label || 'Client',
    [clientName, project?.client_label],
  );
  const effectiveFreelancerName = useMemo(() => {
    const person = freelancerName?.trim() ?? '';
    const studio = companyName?.trim() ?? '';
    if (person && studio && studio.toLowerCase() !== person.toLowerCase()) {
      return `${person} · ${studio}`;
    }
    return person || studio || undefined;
  }, [freelancerName, companyName]);

  const effectiveCreatedLabel = useMemo(
    () => createdAtLabel?.trim() || formatDateLabel(activeLink?.createdAtIso),
    [createdAtLabel, activeLink?.createdAtIso],
  );

  const reportSuccess = (message: string) => {
    setPanelError(null);
    setPanelStatus(message);
    onNotify?.(message, 'success');
  };

  const reportError = (message: string) => {
    setPanelStatus(null);
    setPanelError(message);
    onNotify?.(message, 'error');
  };

  async function handleCopyLink(): Promise<void> {
    if (!activeLink?.url) return;
    setBusyAction('copy');
    try {
      await copyTextToClipboard(activeLink.url);
      setCopiedLink(true);
      reportSuccess('Client form link copied to clipboard.');
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Unable to copy client link.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDownloadPoster(): Promise<void> {
    if (!activeLink?.url) return;
    setBusyAction('download_poster');
    try {
      const poster = await renderQrPosterPng({
        url: activeLink.url,
        projectName: effectiveProjectTitle,
        clientName: effectiveClientName,
        ...(effectiveFreelancerName ? { freelancerName: effectiveFreelancerName } : {}),
        ...(effectiveCreatedLabel ? { createdAtLabel: effectiveCreatedLabel } : {}),
      });
      const filename = sanitizePosterFilename(effectiveProjectTitle);
      downloadBlobAsFile(poster.blob, filename);
      reportSuccess(`Downloaded QR poster (${filename}).`);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Unable to generate QR poster.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSharePoster(): Promise<void> {
    if (!activeLink?.url) return;
    setBusyAction('share_poster');
    try {
      const poster = await renderQrPosterPng({
        url: activeLink.url,
        projectName: effectiveProjectTitle,
        clientName: effectiveClientName,
        ...(effectiveFreelancerName ? { freelancerName: effectiveFreelancerName } : {}),
        ...(effectiveCreatedLabel ? { createdAtLabel: effectiveCreatedLabel } : {}),
      });
      const filename = sanitizePosterFilename(effectiveProjectTitle);
      const outcome = await sharePosterOrLink({
        blob: poster.blob,
        filename,
        title: `${effectiveProjectTitle} — Clarification Form`,
        text: `Scan this QR code or open the link to confirm a few quick questions for ${effectiveProjectTitle}.`,
        url: activeLink.url,
      });
      if (outcome === 'shared') {
        reportSuccess('QR poster shared.');
      } else if (outcome === 'downloaded') {
        reportSuccess(`Sharing isn't supported here — downloaded ${filename} instead.`);
      }
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Unable to share QR poster.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleShareChannel(channel: 'whatsapp' | 'email'): Promise<void> {
    if (!activeLink?.url) return;
    const actionKey = channel === 'whatsapp' ? 'share_whatsapp' : 'share_email';
    const channelLabel = channel === 'whatsapp' ? 'WhatsApp' : 'Email';
    setBusyAction(actionKey);
    try {
      const filename = sanitizePosterFilename(effectiveProjectTitle);
      const shareFn = channel === 'whatsapp' ? shareViaWhatsAppWithPoster : shareViaEmailWithPoster;
      const result = await shareFn({
        url: activeLink.url,
        projectName: effectiveProjectTitle,
        clientName: effectiveClientName,
        ...(effectiveFreelancerName ? { freelancerName: effectiveFreelancerName } : {}),
        ...(effectiveCreatedLabel ? { createdAtLabel: effectiveCreatedLabel } : {}),
        filename,
      });

      if (result.method === 'native_share') {
        reportSuccess(`Opened share sheet with the QR poster PNG and link for ${channelLabel}.`);
      } else if (result.method === 'download_and_open') {
        if (result.posterCopied) {
          reportSuccess(
            `QR poster PNG downloaded (${result.posterFilename}) and copied to clipboard — press Ctrl+V to attach in ${channelLabel}.`,
          );
        } else {
          reportSuccess(
            `QR poster PNG downloaded (${result.posterFilename}) — attach the downloaded PNG file in ${channelLabel}.`,
          );
        }
      }
    } catch (err) {
      reportError(
        err instanceof Error ? err.message : `Unable to share QR poster via ${channelLabel}.`,
      );
    } finally {
      setBusyAction(null);
    }
  }

  function handleReopenForEditing(): void {
    if (!activeLink?.url) return;
    setBusyAction('reopen');
    try {
      const reopened = reopenClientLink(activeLink.url, getBaseUrlForReopen(activeLink.url));
      const nextInfo: ClientShareLinkInfo = {
        url: reopened.url,
        questionCount: reopened.questionCount,
        revision: reopened.revision,
        privacyWarning: reopened.privacyWarning,
        createdAtIso: reopened.createdAtIso,
      };
      setActiveLink(nextInfo);
      setCopiedLink(false);
      onLinkUpdated?.({
        url: reopened.url,
        questionCount: reopened.questionCount,
        revision: reopened.revision,
        privacyWarning: reopened.privacyWarning,
      });
      reportSuccess('New unlocked link ready — client can edit and resubmit.');
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Unable to reopen client form link.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApplyReply(event: SyntheticEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmed = replyCodeInput.trim();
    if (!store || !project) {
      reportError('Open a project first to apply a client reply code.');
      return;
    }
    if (trimmed.length === 0) {
      reportError('Paste the reply code your client sent back.');
      return;
    }

    setBusyAction('apply_reply');
    try {
      const result = await applyClientReply(store, project.id, trimmed);
      const addedClaims = result.snapshot.claims.slice(-result.appliedAnswersCount);
      const parsedSummaries: AppliedReplyAnswerSummary[] = addedClaims.map((claim) => {
        const pair = parseQuestionAnswerPoint(claim.point, claim.quote);
        return {
          question: pair.question,
          answer: pair.answer,
          ...(claim.slot !== undefined ? { slot: claim.slot } : {}),
        };
      });

      const followUp = formatClientReplyForAiAnalysis(
        effectiveProjectTitle,
        effectiveClientName,
        parsedSummaries,
      );

      setAppliedAnswers(parsedSummaries);
      setAppliedSnapshotVersion(result.snapshot.version);
      setFormattedFollowUpPrompt(followUp);
      setReplyCodeInput('');

      onReplyApplied?.({
        snapshotVersion: result.snapshot.version,
        appliedAnswersCount: result.appliedAnswersCount,
        formattedPrompt: followUp,
      });
      reportSuccess(
        `Applied ${pluralize(result.appliedAnswersCount, 'answer')} into Scope v${String(result.snapshot.version)}.`,
      );
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Unable to apply client reply code.');
    } finally {
      setBusyAction(null);
    }
  }

  const currentRevision = activeLink?.revision ?? 1;

  return (
    <VStack gap={4} width="100%" role="region" aria-labelledby={`${baseId}-heading`}>
      {panelStatus ? (
        <Banner status="success" role="status" title={panelStatus} collapsible={false} />
      ) : null}
      {panelError ? (
        <Banner status="error" role="alert" title={panelError} collapsible={false} />
      ) : null}

      {activeLink ? (
        <Card variant="muted" padding={4} aria-labelledby={`${baseId}-heading`}>
          <VStack gap={4} width="100%">
            <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
              <VStack gap={0.5}>
                <HStack gap={1.5} vAlign="center">
                  <Heading level={4} id={`${baseId}-heading`}>
                    Share Client Question Form
                  </Heading>
                  <InfoTip
                    size="sm"
                    label="How private links work"
                    content="Your questions stay inside the link address after the # symbol. Nothing is saved on our servers."
                  />
                </HStack>
                <Text type="supporting" color="secondary">
                  Share a simple question form with your client · {effectiveProjectTitle} · For{' '}
                  {effectiveClientName}
                  {effectiveFreelancerName ? ` · From ${effectiveFreelancerName}` : ''}
                </Text>
              </VStack>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Badge label={pluralize(activeLink.questionCount, 'question')} variant="neutral" />
                <Badge
                  label={
                    currentRevision > 1
                      ? `Revision ${String(currentRevision)} · Unlocked`
                      : `Revision ${String(currentRevision)}`
                  }
                  variant={currentRevision > 1 ? 'success' : 'info'}
                />
              </HStack>
            </HStack>

            <Banner
              status="warning"
              title="Privacy notice"
              description={activeLink.privacyWarning ?? CLIENT_LINK_PRIVACY_WARNING}
              collapsible={false}
            />

            <HStack gap={4} vAlign="start" wrap="wrap" width="100%">
              <VStack gap={2} hAlign="center" className="shrink-0">
                <div className="flex h-[204px] w-[204px] items-center justify-center rounded-xl border border-strong bg-white p-3 shadow-xs">
                  {isQrLoading ? (
                    <Skeleton width={180} height={180} radius={2} />
                  ) : currentQrDataUrl ? (
                    <img
                      src={currentQrDataUrl}
                      alt={`QR code for ${effectiveProjectTitle} client form`}
                      width={180}
                      height={180}
                      className="block h-[180px] w-[180px] object-contain"
                    />
                  ) : (
                    <Text type="supporting" color="secondary" className="text-center">
                      {currentQrError ?? 'QR unavailable'}
                    </Text>
                  )}
                </div>
                <Text type="supporting" color="secondary" className="text-center">
                  Scan on phone to answer
                </Text>
              </VStack>

              <VStack gap={3} className="min-w-[240px] flex-1">
                <VStack gap={1.5}>
                  <TextInput
                    label="Private link for your client"
                    value={activeLink.url}
                    width="100%"
                    isReadOnly
                  />
                  {activeLink.url.length > 1000 ? (
                    <Text type="supporting" color="secondary">
                      Tip: this link is over 1,000 characters — selecting fewer questions makes the
                      QR code easier for phone cameras to scan.
                    </Text>
                  ) : null}
                  <Collapsible
                    defaultIsOpen={false}
                    trigger={
                      <Text type="supporting" color="secondary" weight="medium">
                        How private links work
                      </Text>
                    }
                  >
                    <div className="pt-2">
                      <Text type="supporting" color="secondary">
                        Your questions are packed inside the link address after the # symbol (
                        <code>#q=</code>). Browsers never send anything after # to a server, so no
                        account or server storage is needed. Anyone who has this link can read the
                        questions inside it.
                      </Text>
                    </div>
                  </Collapsible>
                </VStack>

                <HStack gap={2} wrap="wrap" vAlign="center">
                  <a
                    href={activeLink.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-neutral-900 px-3.5 text-sm font-medium text-white no-underline transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-500 dark:bg-white dark:text-neutral-950"
                  >
                    <Icon icon="externalLink" size="sm" />
                    <span>Open Form in New Tab</span>
                  </a>

                  <Button
                    type="button"
                    variant="secondary"
                    label={copiedLink ? 'Copied!' : 'Copy Link'}
                    icon={<Icon icon={copiedLink ? 'check' : 'copy'} size="sm" />}
                    isLoading={busyAction === 'copy'}
                    isDisabled={busyAction !== null && busyAction !== 'copy'}
                    onClick={() => {
                      void handleCopyLink();
                    }}
                  />
                </HStack>

                <Divider />

                <VStack gap={2}>
                  <Text type="supporting" color="secondary" weight="semibold">
                    Send directly or print poster
                  </Text>
                  <HStack gap={2} wrap="wrap" vAlign="center">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      label="Share via WhatsApp"
                      icon={<WhatsAppLogoIcon />}
                      isLoading={busyAction === 'share_whatsapp'}
                      isDisabled={busyAction !== null && busyAction !== 'share_whatsapp'}
                      onClick={() => {
                        void handleShareChannel('whatsapp');
                      }}
                    />

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      label="Share via Email"
                      icon={<EmailLogoIcon />}
                      isLoading={busyAction === 'share_email'}
                      isDisabled={busyAction !== null && busyAction !== 'share_email'}
                      onClick={() => {
                        void handleShareChannel('email');
                      }}
                    />

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      label="Download QR Poster (PNG)"
                      icon={<Icon icon="upload" size="sm" />}
                      isLoading={busyAction === 'download_poster'}
                      isDisabled={busyAction !== null && busyAction !== 'download_poster'}
                      onClick={() => {
                        void handleDownloadPoster();
                      }}
                    />

                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      label="Share Poster"
                      icon={<Icon icon="externalLink" size="sm" />}
                      isLoading={busyAction === 'share_poster'}
                      isDisabled={busyAction !== null && busyAction !== 'share_poster'}
                      onClick={() => {
                        void handleSharePoster();
                      }}
                    />
                  </HStack>
                </VStack>

                <Divider />

                <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
                  <Text type="supporting" color="secondary">
                    Already submitted? Generate a fresh unlocked revision so your client can edit.
                  </Text>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    label="Re-open Form for Editing"
                    isLoading={busyAction === 'reopen'}
                    isDisabled={busyAction !== null && busyAction !== 'reopen'}
                    onClick={handleReopenForEditing}
                  />
                </HStack>
              </VStack>
            </HStack>
          </VStack>
        </Card>
      ) : (
        <Card variant="muted" padding={3}>
          <Text type="supporting" color="secondary" id={`${baseId}-heading`}>
            Create a client link from the Brief tab to get a live QR code, WhatsApp/Email share
            buttons, and a printable QR poster. You can still paste a client&rsquo;s reply code
            below anytime.
          </Text>
        </Card>
      )}

      <Card padding={4} aria-labelledby={`${baseId}-reply-heading`}>
        <VStack gap={3} width="100%">
          <VStack gap={0.5}>
            <Heading level={4} id={`${baseId}-reply-heading`}>
              Paste the reply code your client sent back
            </Heading>
            <Text type="supporting" color="secondary">
              After your client fills out the form, they get a short reply code to copy and send to
              you. Paste it here to save their answers into your project.
            </Text>
          </VStack>

          {!store || !project ? (
            <Banner
              status="info"
              title="Select or open a project to apply a client reply code."
              collapsible={false}
            />
          ) : null}

          <form
            onSubmit={(event) => {
              void handleApplyReply(event);
            }}
          >
            <VStack gap={3}>
              <TextArea
                label="Reply code from your client"
                placeholder="Paste the code starting with BR1: (or all parts if there is more than one)"
                rows={3}
                width="100%"
                value={replyCodeInput}
                onChange={setReplyCodeInput}
                isDisabled={!store || !project || busyAction === 'apply_reply'}
              />
              <HStack gap={2} wrap="wrap" vAlign="center">
                <Button
                  type="submit"
                  variant="primary"
                  label="Apply Reply"
                  isDisabled={
                    !store || !project || replyCodeInput.trim().length === 0 || busyAction !== null
                  }
                  isLoading={busyAction === 'apply_reply'}
                />
              </HStack>
            </VStack>
          </form>

          {appliedAnswers.length > 0 ? (
            <>
              <Divider />
              <VStack gap={3} width="100%">
                <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                  <Heading level={4}>Applied Answers ({String(appliedAnswers.length)})</Heading>
                  {appliedSnapshotVersion !== null ? (
                    <Badge
                      label={`Snapshot v${String(appliedSnapshotVersion)}`}
                      variant="success"
                    />
                  ) : null}
                </HStack>

                <List hasDividers edge="flush" density="compact">
                  {appliedAnswers.map((item, idx) => (
                    <ListItem
                      key={`${item.question}-${String(idx)}`}
                      align="start"
                      label={
                        <Text weight="medium">
                          {item.slot ? `[${item.slot}] ` : ''}
                          {item.question}
                        </Text>
                      }
                      description={
                        <Text type="supporting" color="primary">
                          Client answer: &ldquo;{item.answer}&rdquo;
                        </Text>
                      }
                    />
                  ))}
                </List>

                {formattedFollowUpPrompt && onAnalyzeReplyWithAi ? (
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Button
                      type="button"
                      variant="primary"
                      icon={<Icon icon="search" size="sm" />}
                      label="Analyse with AI"
                      onClick={() => {
                        onAnalyzeReplyWithAi(formattedFollowUpPrompt);
                      }}
                    />
                    <Text type="supporting" color="secondary">
                      Opens {effectiveProjectTitle}&rsquo;s chat and checks these answers against
                      your brief.
                    </Text>
                  </HStack>
                ) : null}
              </VStack>
            </>
          ) : null}
        </VStack>
      </Card>
    </VStack>
  );
}
