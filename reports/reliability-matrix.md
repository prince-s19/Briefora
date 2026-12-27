# Stage 3 Reliability Matrix (Section 9A.3)

Automated evidence: [`tests/unit/reliability-matrix.test.ts`](../tests/unit/reliability-matrix.test.ts)  
Latest run: `npx vitest run tests/unit/reliability-matrix.test.ts` — **1 passed (1), 22 passed (22) in 474ms** (exit `0`).

> All outcomes below are measured directly against real `src/core/`, `src/services/`, and `src/infra/` functions in Node with `fake-indexeddb`. No mocked core logic was used.

## 1. Bad Input

| ID    | Case                                            | Expected                                                 | Actual                                                                                                                                                                         | Status | Evidence                                          |
| ----- | ----------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ------------------------------------------------- |
| RM-01 | Empty paste (`""`)                              | Zero crash; no Confirmed claims; readiness `not_ready`   | 0 segments; all template slots labelled `Missing`; `readiness.status === 'not_ready'`                                                                                          | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-01`) |
| RM-02 | Whitespace-only paste                           | Zero crash; zero Confirmed claims                        | 0 segments; zero `Confirmed` claims                                                                                                                                            | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-02`) |
| RM-03 | Request text > 20,000 chars (`20,001`)          | Rejected by schema validation                            | `AiRequestSchema.safeParse(...)` returns `success: false`                                                                                                                      | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-03`) |
| RM-04 | Binary bytes in intake & renamed `.txt`         | Reject binary payload with zero partial import           | `parseIntakeInput` rejects with `binary_input` (`messages: []`); `parseRequestInput` rejects binary on both `.xyz` and renamed `.txt` with `IntakeImportError('binary_input')` | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-04`) |
| RM-05 | Corrupted Slack JSON export                     | Refused cleanly with zero partial import                 | `parseSlackExport` returns `ok: false`, `code: 'invalid_json'`, `messages: []`                                                                                                 | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-05`) |
| RM-06 | Truncated `.eml` (headers only, no body)        | Handled safely without crash                             | `parseEml` returns `ok: true` with 1 normalized message (`subject: 'Scope tweak'`, `text: ''`); does not crash or invent body text                                             | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-06`) |
| RM-07 | Corrupt `.mbox` separator                       | Refused cleanly with zero partial import                 | `parseMbox` returns `ok: false`, `code: 'corrupt_separator'`, `messages: []`                                                                                                   | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-07`) |
| RM-08 | Emoji + mixed-script EN/TA/HI text              | No crash; exact segment offsets; quoted Confirmed claims | `segments.length >= 3`; every `mixed.slice(start, end) === text`; every Confirmed claim has non-empty quote                                                                    | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-08`) |
| RM-09 | Single very long line (10,000 chars, no spaces) | Completes fast without crash or hang                     | Completed in `< 2,000ms` (test suite total 474ms); 1 segment of length `10,000`                                                                                                | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-09`) |

## 2. Empty States

| ID    | Case                                       | Expected                                              | Actual                                                                                   | Status | Evidence                                          |
| ----- | ------------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------ | ------------------------------------------------- |
| RM-10 | Zero projects                              | Returns `[]` without throwing                         | `listProjects(store)` returned `[]`                                                      | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-10`) |
| RM-11 | Project with no requests                   | Returns `[]` for requests and claims                  | `listRequests` and `listClaims` returned `[]`                                            | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-11`) |
| RM-12 | Project with no snapshots                  | `getLatestSnapshot` returns `null`; list returns `[]` | `null` and `[]` returned                                                                 | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-12`) |
| RM-13 | Project with no change orders              | Returns `[]` without throwing                         | `listChangeRequests` returned `[]`                                                       | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-13`) |
| RM-14 | Empty scope-agent trace list               | Returns `[]` for project with no runs                 | `listEncryptedTraces` returned `[]`                                                      | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-14`) |
| RM-15 | Empty audit chain & minimal Ticket Pack v1 | Audit verifies intact (`length: 0`); CSV has headers  | `verifyAuditChain([])` returned `{ ok: true, length: 0 }`; CSV includes exact v1 headers | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-15`) |

## 3. Repeated Attempts

| ID    | Case                                 | Expected                                                 | Actual                                                                                 | Status | Evidence                                          |
| ----- | ------------------------------------ | -------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------ | ------------------------------------------------- |
| RM-16 | Duplicate request paste              | Stored as distinct encrypted rows without clobbering     | Two distinct `requestId`s created; `listRequests` length `2`                           | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-16`) |
| RM-17 | Duplicate share-bundle import        | Creates fresh isolated project IDs without overwriting   | Three distinct project IDs present after original + 2 imports                          | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-17`) |
| RM-18 | Opening same `#q=` client link twice | Decodes identically with zero mutation                   | Both `decodeClientLink` calls returned `ok: true` with deeply equal payloads           | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-18`) |
| RM-19 | Retry after AI HTTP 502 failure      | First call reports `unavailable`; retry succeeds cleanly | Attempt 1 returned `ok: false, code: 'upstream_failed'`; attempt 2 returned `ok: true` | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-19`) |

## 4. Failure Modes

| ID    | Case                                                      | Expected                                              | Actual                                                                                       | Status | Evidence                                          |
| ----- | --------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------- |
| RM-20 | Both AI providers down (HTTP 502)                         | Falls back to rule-only analysis with `aiUsed: false` | `aiUsed === false`, `aiFallbackStatus === 'unavailable'`, rule-based claims persisted        | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-20`) |
| RM-21 | Confidence scorer down (HTTP 502)                         | Returns `score: null` (unscored) without crashing     | `requestConfidenceScore` returned `{ ok: false, status: 'unavailable', score: null }`        | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-21`) |
| RM-22 | Corrupt/orphaned DB row (no key) & invalid request schema | Orphaned row skipped safely; invalid schema rejected  | `listProjects` returned only the valid project; `AiRequestSchema.safeParse` returned `false` | PASS   | `tests/unit/reliability-matrix.test.ts` (`RM-22`) |

## Open Follow-Up Observations

None. The RM-04 `.txt` binary guard gap was fixed in `src/infra/parsers.ts` (lazy `isBinaryPayload` check rejecting binary `.txt` inputs with `IntakeImportError('binary_input')`) and verified in `RM-04`.
