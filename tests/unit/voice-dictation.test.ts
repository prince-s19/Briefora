import { describe, expect, it } from 'vitest';
import {
  extractSessionTranscript,
  formatSpeechErrorMessage,
  joinSpeechSegments,
} from '@/ui/hooks/useVoiceDictation';

describe('useVoiceDictation helpers', () => {
  it('joins speech segments cleanly with single spaces', () => {
    expect(joinSpeechSegments(['  Need a bakery  ', '', '   website   ', 'quickly  '])).toBe(
      'Need a bakery website quickly',
    );
  });

  it('separates final and interim results and deduplicates repeated Android final chunks', () => {
    const mockResults = {
      length: 4,
      0: { isFinal: true, length: 1, 0: { transcript: 'Need a website' } },
      1: { isFinal: true, length: 1, 0: { transcript: 'need a website' } },
      2: { isFinal: true, length: 1, 0: { transcript: 'for my bakery.' } },
      3: { isFinal: false, length: 1, 0: { transcript: 'Budget 15k' } },
    };

    expect(extractSessionTranscript(mockResults)).toEqual({
      finalText: 'Need a website for my bakery.',
      interimText: 'Budget 15k',
    });
  });

  it('collapses Android Chrome cumulative-prefix final chunks cleanly', () => {
    const androidResults = {
      length: 5,
      0: { isFinal: true, length: 1, 0: { transcript: 'need' } },
      1: { isFinal: true, length: 1, 0: { transcript: 'need a' } },
      2: { isFinal: true, length: 1, 0: { transcript: 'need a bakery website' } },
      3: { isFinal: true, length: 1, 0: { transcript: 'need a' } },
      4: { isFinal: true, length: 1, 0: { transcript: 'budget 15k total' } },
    };

    expect(extractSessionTranscript(androidResults)).toEqual({
      finalText: 'need a bakery website budget 15k total',
      interimText: '',
    });
  });

  it('maps empty Chrome error messages to explicit user-facing messages and suppresses aborted', () => {
    expect(formatSpeechErrorMessage('aborted', 'en-IN', '')).toBeNull();
    expect(formatSpeechErrorMessage('not-allowed', 'en-IN', '')).toMatch(/permission was denied/i);
    expect(formatSpeechErrorMessage('audio-capture', 'en-IN', '')).toMatch(/microphone/i);
    expect(formatSpeechErrorMessage('network', 'en-IN', '')).toMatch(/internet connection/i);
    expect(formatSpeechErrorMessage('language-not-supported', 'ta-IN', '')).toMatch(/ta-IN/);
    expect(formatSpeechErrorMessage('unknown-err', 'en-IN', '')).toBe(
      'Voice input error (unknown-err).',
    );
  });
});
