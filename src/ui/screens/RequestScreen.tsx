import { useEffect, useId, useState, type ChangeEvent, type SubmitEvent } from 'react';
import { analyzeRequest, type AnalyzeRequestResult } from '@/services/analysis';
import type { switchProject } from '@/services/project';

/* TODO(ui-brief): awaiting user instructions (AGENTS.md §2.9) */

type BrieforaStore = Parameters<typeof analyzeRequest>[0];
type DecryptedProject = NonNullable<Awaited<ReturnType<typeof switchProject>>>;
type ParsedUiSourceType = 'pasted' | 'whatsapp' | 'pdf' | 'docx';
type ServiceSourceType = 'paste' | 'whatsapp' | 'pdf' | 'docx';

export interface RequestScreenProps {
  store: BrieforaStore;
  project: DecryptedProject;
  aiEnabled: boolean;
  onToggleAi: (enabled: boolean) => void;
  onParseFile?: (file: File) => Promise<{ text: string; sourceType: ParsedUiSourceType }>;
  onAnalysisComplete: (result: AnalyzeRequestResult) => void;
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

/**
 * Neutral accessible Request input screen (paste, WhatsApp .txt, PDF/DOCX upload, AI toggle, offline indicator).
 * Governing spec: BP §7 (F03-F10), §8.2, §19, §20.1; Fig 2, Fig 3, Fig 10; AGENTS.md §2.9, §2.10.
 */
export function RequestScreen({
  store,
  project,
  aiEnabled,
  onToggleAi,
  onParseFile,
  onAnalysisComplete,
}: RequestScreenProps) {
  const textareaId = useId();
  const fileInputId = useId();
  const aiToggleId = useId();
  const clientNamesId = useId();
  const freelancerNamesId = useId();
  const errorId = useId();

  const [requestText, setRequestText] = useState('');
  const [sourceType, setSourceType] = useState<ServiceSourceType | undefined>(undefined);
  const [pendingBinaryFile, setPendingBinaryFile] = useState<File | null>(null);
  const [clientNamesRaw, setClientNamesRaw] = useState('');
  const [freelancerNamesRaw, setFreelancerNamesRaw] = useState('');
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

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

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    setErrorMessage(null);
    setStatusMessage(`Reading file "${file.name}"...`);
    setIsParsingFile(true);

    try {
      if (onParseFile) {
        const parsed = await onParseFile(file);
        setRequestText(parsed.text);
        setSourceType(toServiceSourceType(parsed.sourceType));
        setPendingBinaryFile(null);
        setStatusMessage(`Loaded "${file.name}" (${parsed.sourceType}).`);
      } else if (file.name.toLowerCase().endsWith('.txt')) {
        const content = await file.text();
        setRequestText(content);
        setSourceType(undefined);
        setPendingBinaryFile(null);
        setStatusMessage(`Loaded "${file.name}".`);
      } else {
        setPendingBinaryFile(file);
        setSourceType(undefined);
        setStatusMessage(`Selected "${file.name}" for document extraction during analysis.`);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to read the selected file.');
      setStatusMessage(null);
    } finally {
      setIsParsingFile(false);
      event.target.value = '';
    }
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedText = requestText.trim();
    if (trimmedText.length === 0 && pendingBinaryFile === null) {
      setErrorMessage('Paste a client request or upload a .txt, .pdf, or .docx file first.');
      return;
    }

    setIsAnalyzing(true);
    setStatusMessage('Masking personal details on device and checking points...');

    try {
      const clientNames = splitCommaNames(clientNamesRaw);
      const freelancerNames = splitCommaNames(freelancerNamesRaw);
      const input =
        pendingBinaryFile !== null && trimmedText.length === 0 ? pendingBinaryFile : requestText;

      const result = await analyzeRequest(store, {
        projectId: project.id,
        input,
        ...(sourceType !== undefined ? { sourceType } : {}),
        ...(clientNames.length > 0 ? { clientNames } : {}),
        ...(freelancerNames.length > 0 ? { freelancerNames } : {}),
        aiEnabled: aiEnabled && isOnline,
      });

      setStatusMessage(
        result.aiNotice ??
          (result.aiUsed
            ? 'Analysis complete using masked text and Quote-or-Drop verification.'
            : 'Analysis complete using local rule-only verification.'),
      );
      onAnalysisComplete(result);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to analyze client request.');
      setStatusMessage(null);
    } finally {
      setIsAnalyzing(false);
    }
  }

  const busy = isAnalyzing || isParsingFile;

  return (
    <section aria-labelledby="request-screen-heading">
      <h2 id="request-screen-heading">Client Request Input — {project.name}</h2>

      <p role="status" aria-live="polite">
        Connection status: {isOnline ? 'Online' : 'Offline'}.{' '}
        {!isOnline
          ? 'Offline mode active: analysis runs locally on your device without AI or network calls.'
          : aiEnabled
            ? 'AI review is enabled: phone numbers, emails, accounts, and IDs are masked on device before any AI call.'
            : 'AI review is disabled: analysis runs locally in rule-only mode.'}
      </p>

      <form onSubmit={(event) => void handleSubmit(event)} noValidate>
        <div>
          <label htmlFor={aiToggleId}>
            <input
              id={aiToggleId}
              type="checkbox"
              checked={aiEnabled}
              disabled={busy}
              onChange={(event) => {
                onToggleAi(event.target.checked);
              }}
            />
            Use AI review when online (masked text only leaves device)
          </label>
        </div>

        <div>
          <label htmlFor={textareaId}>Paste client request (chat, email, or WhatsApp export)</label>
          <br />
          <textarea
            id={textareaId}
            rows={10}
            cols={60}
            value={requestText}
            disabled={busy}
            aria-invalid={errorMessage !== null}
            aria-describedby={errorMessage !== null ? errorId : undefined}
            onChange={(event) => {
              const nextValue = event.target.value;
              setRequestText(nextValue);
              if (nextValue.trim().length > 0 && pendingBinaryFile !== null) {
                setPendingBinaryFile(null);
              }
              if (nextValue.length === 0) {
                setSourceType(undefined);
              }
            }}
          />
        </div>

        <div>
          <label htmlFor={fileInputId}>Or upload a request file (.txt, .pdf, .docx)</label>
          <br />
          <input
            id={fileInputId}
            type="file"
            accept=".txt,.pdf,.docx"
            disabled={busy}
            onChange={(event) => void handleFileChange(event)}
          />
          {pendingBinaryFile !== null ? (
            <p>
              Selected file: <strong>{pendingBinaryFile.name}</strong>{' '}
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPendingBinaryFile(null);
                  setStatusMessage(null);
                }}
              >
                Clear file
              </button>
            </p>
          ) : null}
        </div>

        <details>
          <summary>
            Optional WhatsApp sender names (to separate client and freelancer messages)
          </summary>
          <div>
            <label htmlFor={clientNamesId}>Client sender name(s), comma-separated</label>
            <br />
            <input
              id={clientNamesId}
              type="text"
              value={clientNamesRaw}
              disabled={busy}
              onChange={(event) => {
                setClientNamesRaw(event.target.value);
              }}
            />
          </div>
          <div>
            <label htmlFor={freelancerNamesId}>Your sender name(s), comma-separated</label>
            <br />
            <input
              id={freelancerNamesId}
              type="text"
              value={freelancerNamesRaw}
              disabled={busy}
              onChange={(event) => {
                setFreelancerNamesRaw(event.target.value);
              }}
            />
          </div>
        </details>

        {statusMessage !== null ? (
          <p role="status" aria-live="polite">
            {statusMessage}
          </p>
        ) : null}

        {errorMessage !== null ? (
          <p id={errorId} role="alert">
            {errorMessage}
          </p>
        ) : null}

        <div>
          <button type="submit" disabled={busy}>
            {isAnalyzing
              ? 'Analyzing request...'
              : isParsingFile
                ? 'Reading file...'
                : 'Analyze request'}
          </button>
        </div>
      </form>
    </section>
  );
}
