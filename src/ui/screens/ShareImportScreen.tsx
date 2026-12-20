import { useEffect, useId, useState, type ChangeEvent, type SyntheticEvent } from 'react';
import { createTranslator } from '@/i18n';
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

/* TODO(ui-brief): awaiting user instructions (AGENTS.md §2.9) */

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
    if (typeof navigator === 'undefined' || typeof navigator.clipboard.writeText !== 'function') {
      setCopyStatus(tr('common.copyUnavailable'));
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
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

  const handleBundleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setImportError(null);
    try {
      const text = await file.text();
      setBundleJsonInput(text);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : String(error));
    }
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
    <section aria-labelledby={`${baseId}-title`}>
      {/* TODO(ui-brief): awaiting user instructions */}
      <header>
        <h2 id={`${baseId}-title`}>{tr('shareImport.title')}</h2>
      </header>

      <aside aria-labelledby={`${baseId}-warning-heading`}>
        <h3 id={`${baseId}-warning-heading`}>{tr('shareImport.warningHeading')}</h3>
        <p>{SHARE_EXPORT_WARNING}</p>
      </aside>

      <section aria-labelledby={`${baseId}-export-heading`}>
        <h3 id={`${baseId}-export-heading`}>{tr('shareImport.exportSectionTitle')}</h3>
        {project ? (
          <div>
            <p>{tr('shareImport.exportingProject', { name: project.name })}</p>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => {
                void handleExport();
              }}
            >
              {tr('shareImport.exportButton')}
            </button>
          </div>
        ) : (
          <p>{tr('shareImport.exportNoProject')}</p>
        )}

        {exportError ? <p role="alert">{exportError}</p> : null}

        {exportResult ? (
          <div>
            <p role="status">{tr('shareImport.exportReady')}</p>
            <p>{exportResult.warning}</p>
            <div>
              <label htmlFor={`${baseId}-export-link`}>{tr('shareImport.exportLinkLabel')}</label>
              <input
                id={`${baseId}-export-link`}
                type="text"
                readOnly
                value={exportResult.shareUrl}
              />
              <button
                type="button"
                onClick={() => {
                  void handleCopyText(exportResult.shareUrl);
                }}
              >
                {tr('shareImport.copyShareLink')}
              </button>
            </div>

            <div>
              <label htmlFor={`${baseId}-export-bundle`}>
                {tr('shareImport.exportBundleLabel')}
              </label>
              <textarea id={`${baseId}-export-bundle`} readOnly rows={5} value={exportBundleJson} />
              <button
                type="button"
                onClick={() => {
                  void handleCopyText(exportBundleJson);
                }}
              >
                {tr('shareImport.copyBundleJson')}
              </button>
              <button type="button" onClick={handleDownloadBundle}>
                {tr('shareImport.downloadBundle')}
              </button>
            </div>
            {copyStatus ? <p role="status">{copyStatus}</p> : null}
          </div>
        ) : null}
      </section>

      <section aria-labelledby={`${baseId}-import-heading`}>
        <h3 id={`${baseId}-import-heading`}>{tr('shareImport.importSectionTitle')}</h3>
        <form
          onSubmit={(event) => {
            void handleImport(event);
          }}
        >
          <div>
            <label htmlFor={`${baseId}-import-hash`}>{tr('shareImport.importHashLabel')}</label>
            <input
              id={`${baseId}-import-hash`}
              type="text"
              value={shareHashInput}
              onChange={(event) => {
                setShareHashInput(event.target.value);
              }}
              placeholder="#share=..."
            />
          </div>

          <div>
            <label htmlFor={`${baseId}-import-file`}>
              {tr('shareImport.importBundleFileLabel')}
            </label>
            <input
              id={`${baseId}-import-file`}
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                void handleBundleFileChange(event);
              }}
            />
          </div>

          <div>
            <label htmlFor={`${baseId}-import-bundle`}>
              {tr('shareImport.importBundleTextLabel')}
            </label>
            <textarea
              id={`${baseId}-import-bundle`}
              rows={5}
              value={bundleJsonInput}
              onChange={(event) => {
                setBundleJsonInput(event.target.value);
              }}
              placeholder='{"iv":"...","ciphertext":"..."}'
            />
          </div>

          <button type="submit" disabled={isImporting}>
            {tr('shareImport.importButton')}
          </button>
        </form>

        {importError ? <p role="alert">{importError}</p> : null}
        {importStatus ? <p role="status">{importStatus}</p> : null}
      </section>
    </section>
  );
}
