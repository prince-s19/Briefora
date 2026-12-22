import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { createAiHandler, type ProxyLogEntry } from '../../api/ai';
import { createConfidenceHandler } from '../../api/confidence';

/**
 * Property test (AGENTS.md §7, BP §11.3, §18):
 * Run the edge proxies with a random marker string in the request or upstream response body.
 * Assert the marker never appears in any log output.
 */
describe('no-body-logging property (AGENTS.md §7, BP §11.3, §18)', () => {
  const markerArb = fc
    .tuple(fc.uuid(), fc.string({ minLength: 4, maxLength: 24 }))
    .map(([id, suffix]) => `MARKER_${id}_${suffix}`);

  it('/api/ai never logs request or response body markers across success and error paths', async () => {
    await fc.assert(
      fc.asyncProperty(
        markerArb,
        fc.constantFrom<'review' | 'scope' | 'reply'>('review', 'scope', 'reply'),
        fc.constantFrom<
          | 'gemini_ok'
          | 'groq_fallback'
          | 'both_fail'
          | 'bad_json'
          | 'bad_schema'
          | 'too_large'
          | 'unconfigured'
        >(
          'gemini_ok',
          'groq_fallback',
          'both_fail',
          'bad_json',
          'bad_schema',
          'too_large',
          'unconfigured',
        ),
        async (marker, task, scenario) => {
          const logs: ProxyLogEntry[] = [];
          const consoleSpies = [
            vi.spyOn(console, 'log').mockImplementation(() => undefined),
            vi.spyOn(console, 'info').mockImplementation(() => undefined),
            vi.spyOn(console, 'warn').mockImplementation(() => undefined),
            vi.spyOn(console, 'error').mockImplementation(() => undefined),
          ];

          try {
            const fetchMock: typeof globalThis.fetch = (url) => {
              const target =
                typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
              if (target.includes('generativelanguage.googleapis.com')) {
                if (scenario === 'gemini_ok') {
                  const output =
                    task === 'review'
                      ? {
                          points: [
                            {
                              point: `Point ${marker}`,
                              label: 'Confirmed',
                              quote: marker,
                              reason: `Reason ${marker}`,
                            },
                          ],
                        }
                      : task === 'scope'
                        ? { verdict: 'in_scope', quote: marker, reason: `Reason ${marker}` }
                        : { reply: `Reply ${marker}` };
                  return Promise.resolve(
                    new Response(
                      JSON.stringify({
                        candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }],
                      }),
                      { status: 200 },
                    ),
                  );
                }
                return Promise.resolve(
                  new Response(`Gemini upstream error containing ${marker}`, { status: 500 }),
                );
              }

              if (scenario === 'groq_fallback') {
                const output =
                  task === 'review'
                    ? {
                        points: [
                          {
                            point: `Point ${marker}`,
                            label: 'Unclear',
                            quote: marker,
                            reason: `Reason ${marker}`,
                          },
                        ],
                      }
                    : task === 'scope'
                      ? { verdict: 'ambiguous', quote: marker, reason: `Reason ${marker}` }
                      : { reply: `Reply ${marker}` };
                return Promise.resolve(
                  new Response(
                    JSON.stringify({
                      choices: [{ message: { content: JSON.stringify(output) } }],
                    }),
                    { status: 200 },
                  ),
                );
              }

              return Promise.resolve(
                new Response(`Groq upstream failure ${marker}`, { status: 502 }),
              );
            };

            const env =
              scenario === 'unconfigured'
                ? {}
                : { GEMINI_API_KEY: 'gem-key', GROQ_API_KEY: 'groq-key' };

            const handler = createAiHandler({
              env,
              fetch: fetchMock,
              logger: (entry) => logs.push(entry),
            });

            let rawBody: string;
            if (scenario === 'bad_json') {
              rawBody = `{"task": "${marker}", broken`;
            } else if (scenario === 'bad_schema') {
              rawBody = JSON.stringify({ task: marker, text: marker, language: marker });
            } else if (scenario === 'too_large') {
              rawBody = JSON.stringify({
                task,
                text: `${marker}${'a'.repeat(40_100)}`,
                language: 'en',
              });
            } else {
              rawBody = JSON.stringify(
                task === 'scope'
                  ? {
                      task,
                      text: `Client says ${marker}`,
                      snapshot: `Snapshot ${marker}`,
                      language: 'en',
                      projectMemory: [`Memory ${marker}`],
                    }
                  : {
                      task,
                      text: `Client says ${marker}`,
                      language: 'en',
                      projectMemory: [`Memory ${marker}`],
                    },
              );
            }

            await handler(
              new Request('https://briefora.test/api/ai', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: rawBody,
              }),
            );

            expect(logs.length).toBeGreaterThanOrEqual(1);
            for (const entry of logs) {
              expect(JSON.stringify(entry)).not.toContain(marker);
            }
            for (const spy of consoleSpies) {
              for (const call of spy.mock.calls) {
                expect(JSON.stringify(call)).not.toContain(marker);
              }
            }
          } finally {
            for (const spy of consoleSpies) {
              spy.mockRestore();
            }
          }
        },
      ),
      { numRuns: 50 },
    );
  });

  it('/api/confidence never logs request or response body markers across success and error paths', async () => {
    await fc.assert(
      fc.asyncProperty(
        markerArb,
        fc.constantFrom<
          'ok' | 'upstream_err' | 'bad_json' | 'bad_schema' | 'too_large' | 'unconfigured'
        >('ok', 'upstream_err', 'bad_json', 'bad_schema', 'too_large', 'unconfigured'),
        async (marker, scenario) => {
          const logs: ProxyLogEntry[] = [];
          const consoleSpies = [
            vi.spyOn(console, 'log').mockImplementation(() => undefined),
            vi.spyOn(console, 'info').mockImplementation(() => undefined),
            vi.spyOn(console, 'warn').mockImplementation(() => undefined),
            vi.spyOn(console, 'error').mockImplementation(() => undefined),
          ];

          try {
            const fetchMock: typeof globalThis.fetch = () => {
              if (scenario === 'ok') {
                return Promise.resolve(
                  new Response(JSON.stringify({ score: 0.75, note: marker }), { status: 200 }),
                );
              }
              return Promise.resolve(
                new Response(`Confidence upstream error ${marker}`, { status: 500 }),
              );
            };

            const env =
              scenario === 'unconfigured'
                ? {}
                : {
                    LAYA_API_URL: 'https://api.laya.studio/v1/systemone',
                    LAYA_API_KEY: 'laya-key',
                  };

            const handler = createConfidenceHandler({
              env,
              fetch: fetchMock,
              logger: (entry) => logs.push(entry),
            });

            let rawBody: string;
            if (scenario === 'bad_json') {
              rawBody = `{"point": "${marker}", invalid`;
            } else if (scenario === 'bad_schema') {
              rawBody = JSON.stringify({
                point: marker,
                label: 'InvalidLabel',
                quote: marker,
                text: marker,
              });
            } else if (scenario === 'too_large') {
              rawBody = JSON.stringify({
                point: marker,
                label: 'Confirmed',
                quote: marker,
                text: `${marker}${'a'.repeat(40_100)}`,
              });
            } else {
              rawBody = JSON.stringify({
                point: `Point ${marker}`,
                label: 'Confirmed',
                quote: marker,
                text: `Full text ${marker}`,
              });
            }

            await handler(
              new Request('https://briefora.test/api/confidence', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: rawBody,
              }),
            );

            expect(logs.length).toBeGreaterThanOrEqual(1);
            for (const entry of logs) {
              expect(JSON.stringify(entry)).not.toContain(marker);
            }
            for (const spy of consoleSpies) {
              for (const call of spy.mock.calls) {
                expect(JSON.stringify(call)).not.toContain(marker);
              }
            }
          } finally {
            for (const spy of consoleSpies) {
              spy.mockRestore();
            }
          }
        },
      ),
      { numRuns: 50 },
    );
  });
});
