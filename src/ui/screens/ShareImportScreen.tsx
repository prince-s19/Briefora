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
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { FileInput } from '@astryxdesign/core/FileInput';
import { HStack } from '@astryxdesign/core/HStack';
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
import { BentoPageHeader, BentoSectionCard } from '@/ui/components/BentoKit';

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
        tr('shareImport.importSuccess', {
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
        Share &amp; Import
      </div>

      <BentoPageHeader
        eyebrow="Zero-Server Transfer"
        title="Share & Import"
        subtitle="Move or back up encrypted projects across devices with client-side #share= links — no server storage, no login required."
        badge={project ? <Badge label={project.name} variant="info" /> : undefined}
      />

      <div className="bento-grid-2">
        {/* Left: Export / Back Up Project (Blue) */}
        <BentoSectionCard
          tone="blue"
          title="Export / Back Up Project"
          description={
            project
              ? tr('shareImport.exportingProject', { name: project.name })
              : 'Select an active project to generate an encrypted backup and share link.'
          }
          icon={<UploadCloud size={18} aria-hidden="true" />}
          headerRight={project ? <Badge label="AES-256-GCM" variant="info" /> : undefined}
        >
          <aside aria-label={tr('shareImport.warningHeading')}>
            <Banner
              status="warning"
              title="Anyone with this link can read the project"
              description={SHARE_EXPORT_WARNING}
              collapsible={false}
            />
          </aside>

          {project ? (
            <HStack gap={2} wrap="wrap">
              <Button
                variant="primary"
                icon={<KeyRound size={16} aria-hidden="true" />}
                label="Create Encrypted Share Link"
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
                  title={tr('shareImport.exportReady')}
                  description={exportResult.warning}
                  collapsible={false}
                />

                <VStack gap={2}>
                  <TextInput
                    label={tr('shareImport.exportLinkLabel')}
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
                    label={tr('shareImport.exportBundleLabel')}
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

        {/* Right: Import Project from Link (Green) */}
        <BentoSectionCard
          tone="green"
          title="Import Project from Link"
          description="Paste a #share= link and upload or paste its encrypted JSON bundle to restore a project on this device."
          icon={<DownloadCloud size={18} aria-hidden="true" />}
          headerRight={<Badge label="Local Only" variant="success" />}
        >
          <form
            onSubmit={(event) => {
              void handleImport(event);
            }}
          >
            <VStack gap={3}>
              <TextInput
                label={tr('shareImport.importHashLabel')}
                value={shareHashInput}
                width="100%"
                onChange={setShareHashInput}
                placeholder="#share=..."
              />

              <FileInput
                label={tr('shareImport.importBundleFileLabel')}
                accept=".json,application/json"
                value={bundleFile}
                width="100%"
                onChange={handleBundleFileSelect}
              />

              <TextArea
                label={tr('shareImport.importBundleTextLabel')}
                rows={5}
                width="100%"
                value={bundleJsonInput}
                onChange={setBundleJsonInput}
                placeholder='{"iv":"...","ciphertext":"..."}'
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

          {importError ? (
            <Banner status="error" role="alert" title={importError} collapsible={false} />
          ) : null}
          {importStatus ? (
            <Banner status="success" role="status" title={importStatus} collapsible={false} />
          ) : null}
        </BentoSectionCard>
      </div>

      {/* How zero-server encrypted transfer protects your project */}
      <div className="bento-grid-3">
        <div className="bento-card bento-tone-blue">
          <div className="bento-action-top">
            <span className="bento-icon-chip">
              <Lock size={17} aria-hidden="true" />
            </span>
            <span className="bento-pill">URL Fragment</span>
          </div>
          <div className="bento-action-title">Key stays after #</div>
          <div className="bento-action-desc">
            Browsers never send the #share= fragment to any server — only the recipient opens it
            locally.
          </div>
        </div>

        <div className="bento-card bento-tone-green">
          <div className="bento-action-top">
            <span className="bento-icon-chip">
              <ShieldCheck size={17} aria-hidden="true" />
            </span>
            <span className="bento-pill">Encrypted</span>
          </div>
          <div className="bento-action-title">AES-256-GCM bundle</div>
          <div className="bento-action-desc">
            A fresh random key encrypts your project rows and creates an independent key on import.
          </div>
        </div>

        <div className="bento-card bento-tone-amber">
          <div className="bento-action-top">
            <span className="bento-icon-chip">
              <AlertTriangle size={17} aria-hidden="true" />
            </span>
            <span className="bento-pill">Warning</span>
          </div>
          <div className="bento-action-title">Share links carefully</div>
          <div className="bento-action-desc">
            Anyone holding both the encrypted bundle and the #share= link can read the full project.
          </div>
        </div>
      </div>
    </section>
  );
}
