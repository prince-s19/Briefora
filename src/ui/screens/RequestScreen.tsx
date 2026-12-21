import { useEffect, useId, useState, type SubmitEvent } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { FileInput } from '@astryxdesign/core/FileInput';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading, Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { analyzeRequest, type AnalyzeRequestResult } from '@/services/analysis';
import type { switchProject } from '@/services/project';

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
 * Accessible Astryx Request input screen (paste, WhatsApp .txt, PDF/DOCX upload,
 * AI toggle, offline indicator).
 * Governing spec: BP §7 (F03-F10), §8.2, §19, §20.1, §20.2; Fig 2, Fig 3, Fig 10; docs/ui-brief.md.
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
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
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

  async function handleFileSelection(files: File | File[] | null) {
    const file = Array.isArray(files) ? (files[0] ?? null) : files;
    if (!file) {
      setSelectedFile(null);
      setPendingBinaryFile(null);
      setStatusMessage(null);
      return;
    }

    setSelectedFile(file);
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
      <VStack gap={5}>
        <HStack justify="between" align="center" wrap="wrap" gap={2}>
          <Heading level={2} id="request-screen-heading">
            Client Request Input — {project.name}
          </Heading>
          <Token
            size="sm"
            color={isOnline ? 'green' : 'orange'}
            icon={<Icon icon={isOnline ? 'check' : 'warning'} size="xsm" />}
            label={isOnline ? 'Online' : 'Offline'}
          />
        </HStack>

        <Banner
          status={isOnline ? (aiEnabled ? 'info' : 'warning') : 'warning'}
          role="status"
          aria-live="polite"
          title={
            !isOnline
              ? 'Offline mode active'
              : aiEnabled
                ? 'AI review enabled (masked text only)'
                : 'Local rule-only mode'
          }
          description={
            !isOnline
              ? 'Offline mode active: analysis runs locally on your device without AI or network calls.'
              : aiEnabled
                ? 'Phone numbers, emails, accounts, and IDs are masked on device before any AI call.'
                : 'AI review is disabled: analysis runs locally in rule-only mode.'
          }
        />

        <Card>
          <form onSubmit={(event) => void handleSubmit(event)} noValidate>
            <FormLayout>
              <CheckboxInput
                id={aiToggleId}
                label="Use AI review when online (masked text only leaves device)"
                value={aiEnabled}
                isDisabled={busy}
                onChange={onToggleAi}
              />

              <TextArea
                id={textareaId}
                label="Paste client request (chat, email, or WhatsApp export)"
                rows={10}
                value={requestText}
                isDisabled={busy}
                placeholder="Paste a client email, chat messages, or exported WhatsApp conversation..."
                status={
                  errorMessage !== null ? { type: 'error', message: errorMessage } : undefined
                }
                aria-describedby={errorMessage !== null ? errorId : undefined}
                onChange={(nextValue) => {
                  setRequestText(nextValue);
                  if (nextValue.trim().length > 0 && pendingBinaryFile !== null) {
                    setPendingBinaryFile(null);
                  }
                  if (nextValue.length === 0) {
                    setSourceType(undefined);
                  }
                }}
              />

              <FileInput
                id={fileInputId}
                label="Or upload a request file (.txt, .pdf, .docx)"
                description="Document parsing runs on your device. PDF and DOCX parsers load only when needed."
                accept=".txt,.pdf,.docx"
                mode="dropzone"
                value={selectedFile}
                isDisabled={busy}
                isLoading={isParsingFile}
                onChange={(files) => {
                  void handleFileSelection(files);
                }}
              />

              {pendingBinaryFile !== null ? (
                <Card variant="muted" padding={3}>
                  <HStack justify="between" align="center" wrap="wrap" gap={2}>
                    <Text>
                      Selected file: <Text weight="semibold">{pendingBinaryFile.name}</Text>
                    </Text>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      isDisabled={busy}
                      label="Clear file"
                      onClick={() => {
                        setSelectedFile(null);
                        setPendingBinaryFile(null);
                        setStatusMessage(null);
                      }}
                    />
                  </HStack>
                </Card>
              ) : null}

              <Card variant="muted" padding={3}>
                <Collapsible
                  defaultIsOpen={false}
                  trigger="Optional WhatsApp sender names (to separate client and freelancer messages)"
                >
                  <FormLayout>
                    <Grid columns={{ minWidth: 220, max: 2 }} gap={3}>
                      <TextInput
                        id={clientNamesId}
                        label="Client sender name(s), comma-separated"
                        value={clientNamesRaw}
                        isDisabled={busy}
                        onChange={setClientNamesRaw}
                        placeholder="e.g. Meera, Client"
                      />
                      <TextInput
                        id={freelancerNamesId}
                        label="Your sender name(s), comma-separated"
                        value={freelancerNamesRaw}
                        isDisabled={busy}
                        onChange={setFreelancerNamesRaw}
                        placeholder="e.g. Arjun, You"
                      />
                    </Grid>
                  </FormLayout>
                </Collapsible>
              </Card>

              {statusMessage !== null ? (
                <Banner status="info" role="status" aria-live="polite" title={statusMessage} />
              ) : null}

              {errorMessage !== null ? (
                <Banner status="error" role="alert" id={errorId} title={errorMessage} />
              ) : null}

              <HStack>
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={isAnalyzing}
                  isDisabled={busy}
                  label={
                    isAnalyzing
                      ? 'Analyzing request...'
                      : isParsingFile
                        ? 'Reading file...'
                        : 'Analyze request'
                  }
                />
              </HStack>
            </FormLayout>
          </form>
        </Card>
      </VStack>
    </section>
  );
}
