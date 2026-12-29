import { useEffect, useId, useState, type SyntheticEvent } from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  DownloadCloud,
  KeyRound,
  Lock,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { AutoDismissBanner } from '@/ui/components/AutoDismissBanner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { FileInput } from '@astryxdesign/core/FileInput';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { createTranslator } from '@/i18n';
import { copyTextToClipboard } from '@/services/runtime';
import {
  exportShareBundle,
  importShareBundle,
  SHARE_EXPORT_WARNING,
  type BrieforaStore,
  type DecryptedProject,
  type EncryptedPayload,
  type ExportShareBundleResult,
} from '@/services/share';
import type { UiLanguage } from '@/shared/schemas';
import { BentoPageHeader, BentoSectionCard, pluralize } from '@/ui/components/BentoKit';

export interface ShareImportScreenProps {
  store: BrieforaStore;
  project: DecryptedProject | null;
  initialHash: string;
  onProjectImported: (projectId: string) => void;
  uiLanguage?: UiLanguage;
}

function extractShareHashInput(rawHash: string): string {
  const trimmed = rawHash.trim();
  if (trimmed.includes('#share=') || trimmed.startsWith('share=')) {
    return trimmed;
  }
  return '';
}

function parseEncryptedBundleJson(rawJson: string): EncryptedPayload | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  if (
    typeof record.iv !== 'string' ||
    record.iv.trim().length === 0 ||
    typeof record.ciphertext !== 'string' ||
    record.ciphertext.trim().length === 0
  ) {
    return null;
  }
  return {
    iv: record.iv,
    ciphertext: record.ciphertext,
  };
}

function getExportBaseUrl(): string {
  if (typeof window !== 'undefined' && typeof window.location !== 'undefined') {
    return `${window.location.origin}${window.location.pathname}`;
  }
  return 'https://briefora.app/import';
}

/**
 * Encrypted Share Export & Import Screen (Bento redesign).
 * Zero-server AES-256-GCM project transfer using `#share=` fragment keys.
 *
 * Governing spec: docs/ui-redesign-brief.md; BP §7 (F26), §13.3, §15, §20.1; Fig 9, Fig 10.
 */
export function ShareImportScreen({
  store,
  project,
  initialHash,
  onProjectImported,
  uiLanguage = 'en',
}: ShareImportScreenProps) {
  const tr = createTranslator(uiLanguage);
  const baseId = useId();

  const [exportResult, setExportResult] = useState<ExportShareBundleResult | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const [shareHashInput, setShareHashInput] = useState<string>(() =>
    extractShareHashInput(initialHash),
  );
  const [bundleFile, setBundleFile] = useState<File | null>(null);
  const [bundleJsonInput, setBundleJsonInput] = useState<string>('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState<boolean>(false);

  useEffect(() => {
    const extracted = extractShareHashInput(initialHash);
    if (extracted.length > 0) {
      setShareHashInput(extracted);
    }
  }, [initialHash]);

  const handleCopyText = async (text: string) => {
    try {
      await copyTextToClipboard(text);
      setCopyStatus(tr('common.copied'));
    } catch {
      setCopyStatus(tr('common.copyUnavailable'));
    }
  };

  const handleExport = async () => {
    setExportError(null);
    setCopyStatus(null);
    if (!project) {
      setExportError(tr('shareImport.exportNoProject'));
      return;
    }
    setIsExporting(true);
    try {
      const result = await exportShareBundle(store, project.id, getExportBaseUrl());
      setExportResult(result);
    } catch (error) {
      setExportResult(null);
      setExportError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadBundle = () => {
    if (!exportResult || !project || typeof document === 'undefined') {
      return;
    }
    const json = JSON.stringify(exportResult.encryptedBundle, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeName = project.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'project';
    link.download = `briefora-share-${safeName}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleBundleFileSelect = (files: File | File[] | null) => {
    const file = Array.isArray(files) ? (files[0] ?? null) : files;
    setBundleFile(file);
    if (!file) {
      return;
    }
    setImportError(null);
    void file
      .text()
      .then((text) => {
        setBundleJsonInput(text);
      })
      .catch((error: unknown) => {
        setImportError(error instanceof Error ? error.message : String(error));
      });
  };

  const handleImport = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setImportError(null);
    setImportStatus(null);

    const trimmedKey = shareHashInput.trim();
    if (trimmedKey.length === 0) {
      setImportError(tr('shareImport.importMissingKeyError'));
      return;
    }

    const trimmedBundle = bundleJsonInput.trim();
    if (trimmedBundle.length === 0) {
      setImportError(tr('shareImport.importMissingBundleError'));
      return;
    }

    const parsedPayload = parseEncryptedBundleJson(trimmedBundle);
    if (!parsedPayload) {
      setImportError(tr('shareImport.importInvalidBundleError'));
      return;
    }

    setIsImporting(true);
    try {
      const imported = await importShareBundle(store, parsedPayload, trimmedKey);
      setImportStatus(
        uiLanguage === 'en'
          ? `Imported "${imported.project.name}" (${pluralize(imported.counts.requests, 'request')}, ${pluralize(imported.counts.claims, 'point')}, ${pluralize(imported.counts.snapshots, 'snapshot')}, ${pluralize(imported.counts.changeRequests, 'change request')}, ${pluralize(imported.counts.auditEvents, 'history event')}).`
          : tr('shareImport.importSuccess', {
              name: imported.project.name,
              requests: imported.counts.requests,
              claims: imported.counts.claims,
              snapshots: imported.counts.snapshots,
              changes: imported.counts.changeRequests,
              events: imported.counts.auditEvents,
            }),
      );
      setBundleJsonInput('');
      setBundleFile(null);
      onProjectImported(imported.project.id);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsImporting(false);
    }
  };

  const exportBundleJson = exportResult
    ? JSON.stringify(exportResult.encryptedBundle, null, 2)
    : '';

  return (
    <section className="bento-page" aria-labelledby={`${baseId}-title`}>
      <div id={`${baseId}-title`} className="sr-only">
        Encrypted Backup &amp; Transfer
      </div>

      <BentoPageHeader
        eyebrow="Device-to-Device Backup"
        title="Encrypted Backup & Transfer"
        subtitle="Move a project safely to another browser or device — no server storage, no login required."
        infoTip="Your project is encrypted in your browser before exporting. Briefora never sees or stores your backup file or unlock link."
        badge={project ? <Badge label={project.name} variant="info" /> : undefined}
      />

      <div className="bento-grid-2">
        {/* Left: Export / Back Up Project (Blue) */}
        <BentoSectionCard
          tone="blue"
          title="Export / Back Up Project"
          description={
            project
              ? `Create an encrypted backup of ${project.name} to move it safely to another browser or device.`
              : 'Select an active project to create an encrypted backup and transfer link.'
          }
          icon={<UploadCloud size={18} aria-hidden="true" />}
          headerRight={project ? <Badge label="Encrypted" variant="info" /> : undefined}
        >
          <aside aria-label={tr('shareImport.warningHeading')}>
            <Banner
              status="warning"
              title="Anyone with both the link and file can read the project"
              description={SHARE_EXPORT_WARNING}
              collapsible={false}
            />
          </aside>

          {project ? (
            <HStack gap={2} wrap="wrap">
              <Button
                variant="primary"
                icon={<KeyRound size={16} aria-hidden="true" />}
                label="Create Encrypted Backup Link"
                isDisabled={isExporting}
                isLoading={isExporting}
                onClick={() => {
                  void handleExport();
                }}
              />
            </HStack>
          ) : (
            <Banner status="info" title={tr('shareImport.exportNoProject')} collapsible={false} />
          )}

          {exportError ? (
            <Banner status="error" role="alert" title={exportError} collapsible={false} />
          ) : null}

          {exportResult ? (
            <Card variant="muted" padding={3}>
              <VStack gap={3}>
                <Banner
                  status="success"
                  role="status"
                  title={
                    uiLanguage === 'en'
                      ? 'Backup created. Send both the unlock link and the backup file to the other device.'
                      : tr('shareImport.exportReady')
                  }
                  description={exportResult.warning}
                  collapsible={false}
                />

                <VStack gap={2}>
                  <TextInput
                    label={
                      uiLanguage === 'en' ? 'Backup unlock link' : tr('shareImport.exportLinkLabel')
                    }
                    isReadOnly
                    width="100%"
                    value={exportResult.shareUrl}
                  />
                  <HStack gap={2} wrap="wrap">
                    <Button
                      variant="secondary"
                      icon={<Copy size={15} aria-hidden="true" />}
                      label="Copy Link"
                      onClick={() => {
                        void handleCopyText(exportResult.shareUrl);
                      }}
                    />
                  </HStack>
                </VStack>

                <VStack gap={2}>
                  <TextArea
                    label={
                      uiLanguage === 'en'
                        ? 'Encrypted backup file (JSON)'
                        : tr('shareImport.exportBundleLabel')
                    }
                    isReadOnly
                    rows={5}
                    width="100%"
                    value={exportBundleJson}
                  />
                  <HStack gap={2} wrap="wrap">
                    <Button
                      variant="secondary"
                      icon={<Copy size={15} aria-hidden="true" />}
                      label={tr('shareImport.copyBundleJson')}
                      onClick={() => {
                        void handleCopyText(exportBundleJson);
                      }}
                    />
                    <Button
                      variant="secondary"
                      icon={<Download size={15} aria-hidden="true" />}
                      label={tr('shareImport.downloadBundle')}
                      onClick={handleDownloadBundle}
                    />
                  </HStack>
                </VStack>

                {copyStatus ? (
                  <Banner status="success" role="status" title={copyStatus} collapsible={false} />
                ) : null}
              </VStack>
            </Card>
          ) : null}
        </BentoSectionCard>

        {/* Right: Import Project from Backup (Green) */}
        <BentoSectionCard
          tone="green"
          title="Restore Project from Backup"
          description="Paste your backup link and upload or paste the matching backup file to restore a project on this device."
          icon={<DownloadCloud size={18} aria-hidden="true" />}
          headerRight={<Badge label="On-Device" variant="success" />}
        >
          <form
            onSubmit={(event) => {
              void handleImport(event);
            }}
          >
            <VStack gap={3}>
              <TextInput
                label={uiLanguage === 'en' ? 'Backup link' : tr('shareImport.importHashLabel')}
                value={shareHashInput}
                width="100%"
                onChange={setShareHashInput}
                placeholder="Paste your backup link"
              />

              <FileInput
                label={
                  uiLanguage === 'en'
                    ? 'Upload backup file (.json)'
                    : tr('shareImport.importBundleFileLabel')
                }
                accept=".json,application/json"
                value={bundleFile}
                width="100%"
                onChange={handleBundleFileSelect}
              />

              <TextArea
                label={
                  uiLanguage === 'en'
                    ? 'Or paste backup file contents'
                    : tr('shareImport.importBundleTextLabel')
                }
                rows={5}
                width="100%"
                value={bundleJsonInput}
                onChange={setBundleJsonInput}
                placeholder="Paste encrypted backup file contents"
              />

              <HStack gap={2} wrap="wrap">
                <Button
                  type="submit"
                  variant="primary"
                  icon={<DownloadCloud size={16} aria-hidden="true" />}
                  label="Import Project"
                  isDisabled={isImporting}
                  isLoading={isImporting}
                />
              </HStack>
            </VStack>
          </form>

          <AutoDismissBanner
            message={importError}
            status="error"
            onDismiss={() => {
              setImportError(null);
            }}
          />
          <AutoDismissBanner
            message={importStatus}
            status="success"
            onDismiss={() => {
              setImportStatus(null);
            }}
          />
        </BentoSectionCard>
      </div>

      {/* Plain-English transfer summary */}
      <div className="bento-grid-3">
        <div className="bento-card bento-tone-blue">
          <div className="bento-action-top">
            <span className="bento-icon-chip">
              <Lock size={17} aria-hidden="true" />
            </span>
            <span className="bento-pill">Link Privacy</span>
          </div>
          <div className="bento-action-title">Unlock key stays off servers</div>
          <div className="bento-action-desc">
            The secret part of your backup link stays in your browser and is never uploaded to any
            server.
          </div>
        </div>

        <div className="bento-card bento-tone-green">
          <div className="bento-action-top">
            <span className="bento-icon-chip">
              <ShieldCheck size={17} aria-hidden="true" />
            </span>
            <span className="bento-pill">Encrypted</span>
          </div>
          <div className="bento-action-title">Locked before leaving</div>
          <div className="bento-action-desc">
            Your project is encrypted right in this browser before you download or copy the backup
            file.
          </div>
        </div>

        <div className="bento-card bento-tone-amber">
          <div className="bento-action-top">
            <span className="bento-icon-chip">
              <AlertTriangle size={17} aria-hidden="true" />
            </span>
            <span className="bento-pill">Warning</span>
          </div>
          <div className="bento-action-title">Share both items carefully</div>
          <div className="bento-action-desc">
            Anyone holding both the backup link and the backup file can read the full project.
          </div>
        </div>
      </div>

      <Card variant="muted" padding={3}>
        <Collapsible
          defaultIsOpen={false}
          trigger={
            <Text type="supporting" weight="semibold" color="secondary">
              How backup encryption works
            </Text>
          }
        >
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              Each backup generates a fresh random AES-256-GCM key and encrypts the project data
              into a JSON bundle containing <code>iv</code> and <code>ciphertext</code>.
            </Text>
            <Text type="supporting" color="secondary">
              The key is placed after the <code>#share=</code> fragment in the URL. Browsers never
              send URL fragments to servers, so decryption happens strictly on the receiving device.
              On import, the project is re-encrypted with a brand-new non-extractable local key.
            </Text>
          </VStack>
        </Collapsible>
      </Card>
    </section>
  );
}
