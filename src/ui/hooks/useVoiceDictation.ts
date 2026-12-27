import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { UseSpeechRecognitionReturn } from '@astryxdesign/core/Chat';

/**
 * Reliable single-stream Web Speech API dictation hook returning Astryx's exact
 * `UseSpeechRecognitionReturn` contract for `<ChatDictationButton>` + `<VoiceBeam>`.
 *
 * Fixes proven defects in Astryx's bundled `useChatDictation` + `useSpeechRecognition`:
 * - Eliminates double `getUserMedia` / double `AudioContext` microphone contention (1 stream max).
 * - Eliminates 120 fps React re-render thrashing (`volumeRef` updates per frame; bars throttled to ~12 fps).
 * - Removes the 60-frame noise-floor calibration that swallowed opening speech.
 * - Removes the `avgVolume >= 0.15` ALL-CAPS transform.
 * - Rebuilds transcripts deterministically from `event.results` with Android duplicate-chunk guards.
 * - Auto-restarts transparently on Chrome's unexpected `onend` pauses while the user is still dictating.
 * - Flushes pending interim text on stop/end/submit so words are never lost.
 * - Maps empty `SpeechRecognitionErrorEvent.message` codes to clear user-facing errors.
 *
 * Privacy: runs entirely on the browser's Web Speech API; no raw audio touches Briefora's proxy.
 */

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike | undefined;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onnomatch: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function formatSpeechErrorMessage(
  errorCode: string,
  lang: string,
  rawMessage?: string,
): string | null {
  if (errorCode === 'aborted') {
    return null;
  }
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. Allow microphone access in your browser settings and try again.';
    case 'audio-capture':
      return 'No microphone was found, or it is currently in use by another app.';
    case 'network':
      return 'Voice dictation needs a stable internet connection in this browser (network error).';
    case 'no-speech':
      return 'No speech detected. Speak clearly closer to the microphone and try again.';
    case 'language-not-supported':
      return `Speech recognition is not supported for ${lang} in this browser. Try switching dictation language.`;
    default: {
      const trimmed = rawMessage?.trim() ?? '';
      return trimmed.length > 0 ? trimmed : `Voice input error (${errorCode}).`;
    }
  }
}

export function joinSpeechSegments(parts: readonly string[]): string {
  return parts
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isMobileSpeechEnv(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) {
    return true;
  }
  // iPadOS 13+ reports Macintosh UA with multi-touch points.
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
}

/**
 * Deduplicates consecutive identical AND cumulative-prefix finalized segments emitted by
 * mobile browsers (e.g. Android Chrome emitting ["need", "need a", "need a website"] as
 * separate `isFinal: true` entries in the same `event.results` list).
 */
export function extractSessionTranscript(results: SpeechRecognitionEventLike['results']): {
  finalText: string;
  interimText: string;
} {
  const finalParts: string[] = [];
  const interimParts: string[] = [];

  for (let i = 0; i < results.length; i++) {
    const res = results[i];
    if (!res) {
      continue;
    }
    const text = (res[0]?.transcript ?? '').trim();
    if (text.length === 0) {
      continue;
    }
    if (res.isFinal) {
      const norm = text.toLowerCase();
      const prev = finalParts[finalParts.length - 1];
      if (prev !== undefined) {
        const prevNorm = prev.toLowerCase();
        if (norm === prevNorm) {
          continue;
        }
        // Android Chrome cumulative-final bug: replace shorter prefix with full phrase.
        if (norm.startsWith(prevNorm) && norm.length > prevNorm.length) {
          finalParts[finalParts.length - 1] = text;
          continue;
        }
        // Ignore stale shorter prefix emitted after a longer final entry.
        if (prevNorm.startsWith(norm) && prevNorm.length > norm.length) {
          continue;
        }
      }
      finalParts.push(text);
    } else {
      interimParts.push(text);
    }
  }

  return {
    finalText: joinSpeechSegments(finalParts),
    interimText: joinSpeechSegments(interimParts),
  };
}

interface MeterHandle {
  cleanup: () => void;
}

const ZERO_BANDS = [0, 0, 0, 0, 0];
const BAND_UPDATE_INTERVAL_MS = 80;
const AUTO_RESTART_DELAY_DESKTOP_MS = 180;
const AUTO_RESTART_DELAY_MOBILE_MS = 320;
const MAX_CONSECUTIVE_RESTARTS = 30;
const MAX_FATAL_ERRORS = new Set([
  'not-allowed',
  'service-not-allowed',
  'audio-capture',
  'language-not-supported',
]);

export interface UseVoiceDictationOptions {
  lang: string;
  /** Reads the current composer text so spoken speech appends cleanly. */
  getBaseText: () => string;
  /** Updates the composer text live with finalized + interim speech. */
  onTextChange: (nextText: string) => void;
  /** Optional ref updated at 60 fps for zero-re-render `VoiceBeam` level getters. */
  volumeRef?: RefObject<number>;
  onError?: (message: string | null) => void;
}

export function useVoiceDictation({
  lang,
  getBaseText,
  onTextChange,
  volumeRef,
  onError,
}: UseVoiceDictationOptions): UseSpeechRecognitionReturn {
  const [isSupported, setIsSupported] = useState<boolean>(
    () => getSpeechRecognitionCtor() !== null,
  );
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [volume, setVolume] = useState(0);
  const [bands, setBands] = useState<number[]>(ZERO_BANDS);
  const [rawBands, setRawBands] = useState<number[]>(ZERO_BANDS);
  const [interimTranscript, setInterimTranscript] = useState('');

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wantsListeningRef = useRef(false);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartCountRef = useRef(0);
  const meterRef = useRef<MeterHandle | null>(null);
  const rafRef = useRef<number>(0);
  const lastBandCommitRef = useRef<number>(0);
  const smoothLevelRef = useRef<number>(0);
  const speechPulseTargetRef = useRef<number>(0);
  const activeRunIdRef = useRef<number>(0);
  const isMobileRef = useRef<boolean>(false);

  // Transcript assembly refs for rock-solid live updates across auto-restarts
  const sessionBaseTextRef = useRef('');
  const committedFinalRef = useRef('');
  const currentSessionFinalRef = useRef('');
  const currentSessionInterimRef = useRef('');

  const callbacksRef = useRef({ lang, getBaseText, onTextChange, onError, volumeRef });
  useEffect(() => {
    callbacksRef.current = { lang, getBaseText, onTextChange, onError, volumeRef };
  });

  useEffect(() => {
    isMobileRef.current = isMobileSpeechEnv();
    setIsSupported(getSpeechRecognitionCtor() !== null);
  }, []);

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const stopMeter = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    meterRef.current?.cleanup();
    meterRef.current = null;
    smoothLevelRef.current = 0;
    speechPulseTargetRef.current = 0;
    if (callbacksRef.current.volumeRef) {
      callbacksRef.current.volumeRef.current = 0;
    }
    setVolume(0);
    setBands(ZERO_BANDS);
    setRawBands(ZERO_BANDS);
  }, []);

  /**
   * Synthetic activity pulse for mobile (Android/iOS), where opening a second
   * `getUserMedia` stream steals the OS audio session from `SpeechRecognition`.
   */
  const startMobilePulse = useCallback((runId: number) => {
    if (rafRef.current) {
      return;
    }
    const tick = (now: number) => {
      if (!wantsListeningRef.current || activeRunIdRef.current !== runId) {
        rafRef.current = 0;
        return;
      }
      const wave = 0.5 + 0.5 * Math.sin(now * 0.011);
      const target =
        speechPulseTargetRef.current > 0
          ? 0.35 + speechPulseTargetRef.current * 0.45 * wave
          : 0.14 + 0.08 * wave;
      const prev = smoothLevelRef.current;
      const smoothed = prev + (target - prev) * 0.25;
      smoothLevelRef.current = smoothed;
      // Decay active speech boost gently between result/speech events.
      speechPulseTargetRef.current = Math.max(0, speechPulseTargetRef.current * 0.96);

      if (callbacksRef.current.volumeRef) {
        callbacksRef.current.volumeRef.current = smoothed;
      }
      if (now - lastBandCommitRef.current >= BAND_UPDATE_INTERVAL_MS) {
        lastBandCommitRef.current = now;
        const nextBands = [0.65, 0.9, 1, 0.85, 0.6].map((w, idx) =>
          Math.min(1, smoothed * w * (0.8 + 0.35 * Math.sin(now * 0.014 + idx * 1.3))),
        );
        setVolume(smoothed);
        setBands(nextBands);
        setRawBands(nextBands);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const startMeter = useCallback(
    (runId: number) => {
      // CRITICAL (Android Chrome & iOS Safari): never call getUserMedia while
      // SpeechRecognition is active — mobile OS audio sessions are exclusive and
      // a second mic stream steals audio focus, causing silent/garbled capture.
      if (isMobileRef.current) {
        startMobilePulse(runId);
        return;
      }
      if (meterRef.current || typeof navigator === 'undefined') {
        return;
      }
      const mediaDevices = navigator.mediaDevices as MediaDevices | undefined;
      if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
        return;
      }
      void mediaDevices
        .getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        })
        .then((stream) => {
          if (!wantsListeningRef.current || activeRunIdRef.current !== runId) {
            for (const track of stream.getTracks()) {
              track.stop();
            }
            return;
          }
          const win = window as unknown as {
            AudioContext?: typeof AudioContext;
            webkitAudioContext?: typeof AudioContext;
          };
          const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
          if (!AudioCtx) {
            for (const track of stream.getTracks()) {
              track.stop();
            }
            return;
          }
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') {
            void ctx.resume();
          }
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.65;
          source.connect(analyser);

          const freqData = new Uint8Array(analyser.frequencyBinCount);
          const timeData = new Uint8Array(analyser.frequencyBinCount);

          const tick = (now: number) => {
            if (!wantsListeningRef.current || activeRunIdRef.current !== runId) {
              return;
            }
            analyser.getByteTimeDomainData(timeData);
            analyser.getByteFrequencyData(freqData);

            let sumSq = 0;
            for (let i = 0; i < timeData.length; i++) {
              const centered = ((timeData[i] ?? 128) - 128) / 128;
              sumSq += centered * centered;
            }
            const rms = Math.sqrt(sumSq / timeData.length);
            const boosted = Math.min(1, rms * 3.8);
            const prev = smoothLevelRef.current;
            const smoothed =
              boosted > prev ? prev + (boosted - prev) * 0.45 : prev + (boosted - prev) * 0.16;
            smoothLevelRef.current = smoothed;

            if (callbacksRef.current.volumeRef) {
              callbacksRef.current.volumeRef.current = smoothed;
            }

            if (now - lastBandCommitRef.current >= BAND_UPDATE_INTERVAL_MS) {
              lastBandCommitRef.current = now;
              const splits = [3, 6, 12, 22, freqData.length];
              const nextBands: number[] = [];
              let startIdx = 1;
              for (const endIdx of splits) {
                let bandSum = 0;
                const count = Math.max(1, endIdx - startIdx);
                for (let j = startIdx; j < endIdx; j++) {
                  bandSum += (freqData[j] ?? 0) / 255;
                }
                nextBands.push(Math.min(1, (bandSum / count) * 1.4));
                startIdx = endIdx;
              }
              setVolume(smoothed);
              setBands(nextBands);
              setRawBands(nextBands);
            }

            rafRef.current = requestAnimationFrame(tick);
          };

          meterRef.current = {
            cleanup: () => {
              source.disconnect();
              for (const track of stream.getTracks()) {
                track.stop();
              }
              void ctx.close().catch(() => {
                // Best-effort AudioContext shutdown.
              });
            },
          };
          rafRef.current = requestAnimationFrame(tick);
        })
        .catch(() => {
          // Meter is strictly visual; fall back to lightweight pulse so SpeechRecognition continues uninterrupted.
          if (wantsListeningRef.current && activeRunIdRef.current === runId) {
            startMobilePulse(runId);
          }
        });
    },
    [startMobilePulse],
  );

  const emitCombinedDraft = useCallback((includeInterim: boolean) => {
    const parts = [
      sessionBaseTextRef.current,
      committedFinalRef.current,
      currentSessionFinalRef.current,
    ];
    if (includeInterim) {
      parts.push(currentSessionInterimRef.current);
    }
    callbacksRef.current.onTextChange(joinSpeechSegments(parts));
  }, []);

  const commitSessionText = useCallback(() => {
    const chunk = joinSpeechSegments([
      currentSessionFinalRef.current || currentSessionInterimRef.current,
    ]);
    if (chunk.length > 0) {
      committedFinalRef.current = joinSpeechSegments([committedFinalRef.current, chunk]);
    }
    currentSessionFinalRef.current = '';
    currentSessionInterimRef.current = '';
    setInterimTranscript('');
    emitCombinedDraft(false);
  }, [emitCombinedDraft]);

  const launchRecognition = useCallback(
    (runId: number) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        wantsListeningRef.current = false;
        setIsListening(false);
        callbacksRef.current.onError?.(
          'Voice dictation is not supported in this browser. Try Chrome or Edge, or type directly.',
        );
        return;
      }

      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore stale abort errors.
      }

      const recognition = new Ctor();
      recognition.lang = callbacksRef.current.lang;
      // On Android Chrome & iOS Safari, single-utterance mode (`continuous: false`) paired
      // with automatic restart prevents cumulative-prefix corruption and dropped syllables.
      recognition.continuous = !isMobileRef.current;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        if (activeRunIdRef.current !== runId) {
          return;
        }
        setIsListening(true);
        startMeter(runId);
      };

      recognition.onspeechstart = () => {
        if (activeRunIdRef.current !== runId) {
          return;
        }
        speechPulseTargetRef.current = 1;
        setIsSpeaking(true);
      };

      recognition.onspeechend = () => {
        if (activeRunIdRef.current !== runId) {
          return;
        }
        speechPulseTargetRef.current = 0;
        setIsSpeaking(false);
      };

      recognition.onresult = (event) => {
        if (activeRunIdRef.current !== runId) {
          return;
        }
        restartCountRef.current = 0;
        speechPulseTargetRef.current = 1;
        callbacksRef.current.onError?.(null);

        const { finalText, interimText } = extractSessionTranscript(event.results);
        currentSessionFinalRef.current = finalText;
        currentSessionInterimRef.current = interimText;
        setInterimTranscript(interimText);
        // On mobile, keep live interim words in the Listening banner so we never fight
        // mobile IME/Gboard composition inside the contenteditable box.
        emitCombinedDraft(!isMobileRef.current);
      };

      recognition.onerror = (event) => {
        if (activeRunIdRef.current !== runId) {
          return;
        }
        if (event.error === 'aborted') {
          return;
        }
        // During active continuous dictation, let brief thinking pauses continue silently.
        if (event.error === 'no-speech' && wantsListeningRef.current) {
          return;
        }

        const msg = formatSpeechErrorMessage(event.error, callbacksRef.current.lang, event.message);
        if (msg !== null) {
          callbacksRef.current.onError?.(msg);
        }

        if (MAX_FATAL_ERRORS.has(event.error) || event.error === 'network') {
          wantsListeningRef.current = false;
          clearRestartTimer();
          commitSessionText();
          setIsListening(false);
          setIsSpeaking(false);
          stopMeter();
        }
      };

      recognition.onend = () => {
        if (activeRunIdRef.current !== runId) {
          return;
        }
        commitSessionText();
        setIsSpeaking(false);

        if (wantsListeningRef.current && restartCountRef.current < MAX_CONSECUTIVE_RESTARTS) {
          restartCountRef.current += 1;
          clearRestartTimer();
          const delay = isMobileRef.current
            ? AUTO_RESTART_DELAY_MOBILE_MS
            : AUTO_RESTART_DELAY_DESKTOP_MS;
          restartTimerRef.current = setTimeout(() => {
            if (wantsListeningRef.current && activeRunIdRef.current === runId) {
              launchRecognition(runId);
            }
          }, delay);
          return;
        }

        wantsListeningRef.current = false;
        setIsListening(false);
        stopMeter();
      };

      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch (err) {
        wantsListeningRef.current = false;
        setIsListening(false);
        stopMeter();
        callbacksRef.current.onError?.(
          err instanceof Error && err.message.trim().length > 0
            ? err.message
            : 'Unable to start voice dictation. Check microphone permission and try again.',
        );
      }
    },
    [clearRestartTimer, commitSessionText, emitCombinedDraft, startMeter, stopMeter],
  );

  const start = useCallback(() => {
    clearRestartTimer();
    callbacksRef.current.onError?.(null);

    const runId = activeRunIdRef.current + 1;
    activeRunIdRef.current = runId;
    wantsListeningRef.current = true;
    restartCountRef.current = 0;

    sessionBaseTextRef.current = callbacksRef.current.getBaseText();
    committedFinalRef.current = '';
    currentSessionFinalRef.current = '';
    currentSessionInterimRef.current = '';
    setInterimTranscript('');

    launchRecognition(runId);
  }, [clearRestartTimer, launchRecognition]);

  const stop = useCallback(() => {
    wantsListeningRef.current = false;
    clearRestartTimer();
    commitSessionText();
    setIsListening(false);
    setIsSpeaking(false);
    stopMeter();
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore already-stopped recognition instances.
    }
  }, [clearRestartTimer, commitSessionText, stopMeter]);

  const abort = useCallback(() => {
    wantsListeningRef.current = false;
    activeRunIdRef.current += 1;
    clearRestartTimer();
    currentSessionFinalRef.current = '';
    currentSessionInterimRef.current = '';
    setInterimTranscript('');
    setIsListening(false);
    setIsSpeaking(false);
    stopMeter();
    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore already-aborted instances.
    }
  }, [clearRestartTimer, stopMeter]);

  const toggle = useCallback(() => {
    if (wantsListeningRef.current || isListening) {
      stop();
    } else {
      start();
    }
  }, [isListening, start, stop]);

  useEffect(() => {
    return () => {
      wantsListeningRef.current = false;
      activeRunIdRef.current += 1;
      clearRestartTimer();
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore teardown errors.
      }
      stopMeter();
    };
  }, [clearRestartTimer, stopMeter]);

  return {
    isSupported,
    isListening,
    isSpeaking,
    volume,
    bands,
    rawBands,
    interimTranscript,
    start,
    stop,
    abort,
    toggle,
  };
}
