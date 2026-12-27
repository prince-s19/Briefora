import { describe, expect, it } from 'vitest';
import { FORBIDDEN_PATTERNS, runSecretScan, scanContent } from '../../scripts/check-secrets.mjs';

/**
 * WP-11: Proves the secret scanner catches planted fake keys for every forbidden pattern
 * and does not flag clean application code.
 */
describe('check-secrets scanner (WP-11)', () => {
  const plantedSamples: { label: string; sample: string }[] = [
    { label: 'VITE_GEMINI prefix', sample: 'const x = import.meta.env.VITE_GEMINI_KEY;' },
    { label: 'VITE_GROQ prefix', sample: 'const x = import.meta.env.VITE_GROQ_KEY;' },
    { label: 'VITE_LAYA prefix', sample: 'const x = import.meta.env.VITE_LAYA_KEY;' },
    { label: 'VITE_JEV prefix', sample: 'const x = import.meta.env.VITE_JEV_KEY;' },
    { label: 'VITE_UPSTASH prefix', sample: 'const x = import.meta.env.VITE_UPSTASH_TOKEN;' },
    { label: 'VITE_KV_REST prefix', sample: 'const x = import.meta.env.VITE_KV_REST_TOKEN;' },
    { label: 'GEMINI_API_KEY', sample: 'const k = process.env.GEMINI_API_KEY;' },
    { label: 'GROQ_API_KEY', sample: 'const k = process.env.GROQ_API_KEY;' },
    { label: 'LAYA_API_KEY', sample: 'const k = process.env.LAYA_API_KEY;' },
    { label: 'JEV_API_KEY', sample: 'const k = process.env.JEV_API_KEY;' },
    {
      label: 'UPSTASH_REDIS_REST_TOKEN',
      sample: 'const k = process.env.UPSTASH_REDIS_REST_TOKEN;',
    },
    { label: 'KV_REST_API_TOKEN', sample: 'const k = process.env.KV_REST_API_TOKEN;' },
    { label: 'Gemini key format', sample: `const k = "AIza${'A'.repeat(35)}";` },
    { label: 'Groq key format', sample: `const k = "gsk_${'b'.repeat(24)}";` },
    { label: 'Laya key format', sample: `const k = "lsk_live_${'c'.repeat(20)}";` },
    {
      label: 'Upstash REST token format',
      sample: `const hdr = "Bearer AX${'d'.repeat(34)}==";`,
    },
  ];

  it('catches every planted fake secret pattern', () => {
    expect(FORBIDDEN_PATTERNS.length).toBeGreaterThanOrEqual(11);
    for (const { label, sample } of plantedSamples) {
      const findings = scanContent(`fake-${label}.ts`, sample);
      expect(findings.length, `expected scanner to flag ${label}`).toBeGreaterThan(0);
    }
  });

  it('does not flag normal client code', () => {
    const clean = [
      'export function maskPhone(text: string): string { return text.replace(/\\d{10}/g, "[PHONE]"); }',
      'const res = await fetch("/api/ai", { method: "POST", body: JSON.stringify({ task: "review" }) });',
      'const label = "Confirmed"; // Verified quote required',
    ].join('\n');
    expect(scanContent('clean.ts', clean)).toEqual([]);
  });

  it('passes against src/ and index.html in this repository', () => {
    expect(runSecretScan(['src'], ['index.html'])).toEqual([]);
  });
});
