# Briefora Round 3 Stage 2 Implementation Plan

**Status:** Drafted for Stage 2 execution (`I-1`, `I-2`, `I-3`).  
**Scope authority:** Submitted Round 2 Report PDF (23 December 2026, Section 14), recorded in [docs/decisions.md](../decisions.md) §5.1.  
**Related schemas & fixtures:**

- Ticket export pack schema: [ticket-pack-v1.schema.json](../schemas/ticket-pack-v1.schema.json)
- Policy decision table cases: `tests/policy/cases.json` (30 deterministic cases)
- Synthetic intake fixtures: `tests/fixtures/intake/`

> **Non-negotiable boundaries carried forward from `AGENTS.md`:**
> No login/accounts, no automatic outbound client sending, no unverified `Confirmed` claims, no AI-set numbers, on-device PII masking before any external AI call, AES-256-GCM per-project encryption with crypto-shredding, and strict Fig 10 layer separation.

---

## 1. Architecture Overview

Stage 2 implements three independent, testable vertical modules on top of the existing Briefora core and encrypted storage foundation:

| Initiative                                   | Functions | Objective                                                                                                                                                    | Core modules (pure TS)                                                                                          | Service modules                                              |
| -------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **I-1** Governed change orders & audit log   | F28–F30   | Enforce legal state transitions, dual-approver limits, frozen approved text hashes, and a SHA-256 tamper-evident audit chain                                 | `src/core/audit-chain.ts`, `src/core/change-order-fsm.ts`                                                       | `src/services/governed-changes.ts`                           |
| **I-2** Scope agent runs & policy gate       | F31–F32   | Execute a 5-step scoped pipeline with explicit per-step tool allowlists, hard 6-tool budget, deterministic policy decision table, replayable trace           | `src/core/scope-policy.ts`, `src/core/scope-agent.ts`                                                           | `src/services/scope-agent.ts`                                |
| **I-3** Multi-channel intake & ticket export | F33–F35   | Parse Slack JSON exports, `.eml`, and `.mbox` into normalized messages with noise stripping and PII masking; export validated Ticket Pack v1 JSON & Jira CSV | `src/core/intake/types.ts`, `src/core/intake/slack.ts`, `src/core/intake/email.ts`, `src/core/ticket-export.ts` | Wired via intake/export services in follow-up integration PR |

### High-level flow

```mermaid
flowchart LR
  subgraph Intake["I-3: Intake (F33-F34)"]
    SL["Slack JSON export"]
    EML[".eml / .mbox"]
    NORM["NormalizedIntakeMessage[]"]
    MASK["maskPersonalData (F04)"]
  end

  subgraph Agent["I-2: Scope Agent (F31-F32)"]
    RUN["5-step pipeline\nintake -> extraction -> verifier -> risk -> pricing"]
    ALLOW["Tool allowlist\n+ 6-call budget"]
    POL["evaluateScopePolicy\n4-rule table"]
    TRACE["Encrypted trace log"]
  end

  subgraph Gov["I-1: Governed Change Orders (F28-F30)"]
    FSM["change-order-fsm\n7 states"]
    CHAIN["SHA-256 audit chain\n+ frozen text hash"]
  end

  subgraph Export["I-3: Ticket Export (F35)"]
    PACK["Ticket Export Pack v1\nJSON + Jira CSV"]
  end

  SL --> NORM
  EML --> NORM
  NORM --> MASK --> RUN
  ALLOW -. guards .-> RUN
  RUN --> POL
  RUN --> TRACE
  POL --> FSM
  FSM --> CHAIN
  FSM --> PACK
  CHAIN --> PACK
  NORM -. sourceMessageRefs .-> PACK
```

---

## 2. Encrypted Storage Additions (Dexie / AES-256-GCM)

Existing `src/infra/store.ts` tables remain untouched during Stage 2 parallel builds. When integrated in the Stage 2 wiring pass, all new persisted text fields MUST follow BP §15.1–§15.2 (Fig 8, Fig 9):

- Separate `keyring` table holds non-extractable AES-256-GCM `CryptoKey` per `project_id`.
- Every write generates a fresh random 96-bit IV via `encryptField` / `encryptJson` in `src/infra/crypto.ts`.
- Only `id`, `project_id`, `sequence`, timestamps, enums, and numeric metadata remain plain.
- `deleteProject(projectId)` shreds the key first, then deletes rows from the new tables too.

| Proposed Table (v2 schema migration) | Plain columns (indexed)                                                                              | Encrypted columns (`EncryptedPayload`)                                                                                          |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `governedChangeOrders`               | `id`, `project_id`, `state`, `amount`, `hours`, `rate`, `created_at`, `updated_at`                   | `body_enc` (change-order text + approver notes), `approved_text_enc`, `approved_text_hash_enc`, `approvers_enc`, `evidence_enc` |
| `auditChainEntries`                  | `id`, `project_id`, `sequence`, `event_type`, `prev_hash`, `entry_hash`, `created_at`                | `payload_enc` (serialized event detail, refusal reasons, actor labels)                                                          |
| `scopeAgentRuns`                     | `id`, `project_id`, `policy_rule`, `policy_decision`, `tool_calls_used`, `stop_reason`, `created_at` | `trace_enc` (step trace array with outputs), `input_summary_enc`, `verdict_enc`                                                 |
| `intakeImports`                      | `id`, `project_id`, `channel`, `message_count`, `created_at`                                         | `messages_enc` (normalized masked/original messages), `source_meta_enc` (filenames, thread ids)                                 |

**Stage 2 isolation rule:** During parallel build, `src/services/governed-changes.ts` and `src/services/scope-agent.ts` expose encrypted repository ports backed by `src/infra/crypto.ts` (and testable with `fake-indexeddb`) without editing `src/infra/store.ts`. Integration into `BrieforaDexieDB` v2 happens in a single coordinator-approved migration step after all three units pass.

---

## 3. Exact Function Contracts (F28–F35)

### F28 — Governed Change Order FSM (`src/core/change-order-fsm.ts`)

- **States:** `"draft" | "pending_approval" | "approved" | "sent_to_client" | "accepted" | "rejected" | "withdrawn"`.
- **Allowed transitions ONLY:**
  - `draft -> pending_approval` (submit; requires submitter name)
  - `pending_approval -> approved` (approve; enforces limit & distinct approver rules)
  - `pending_approval -> draft` (return with non-empty note)
  - `approved -> sent_to_client` (manual mark-sent only; app never sends)
  - `sent_to_client -> accepted` (requires client reply evidence reference)
  - `sent_to_client -> rejected` (requires client reply evidence reference)
  - `draft -> withdrawn`
- **Governance invariants:**
  - When `amount > approvalLimit`, approval requires **2 distinct named approvers**, neither equal to the submitter.
  - Submitter may never approve their own change order at any amount.
  - At transition to `approved`, `approvedTextHash` (SHA-256 hex) is frozen on the record.
  - Exposed constant: `"Single-device approvers are named locally and are not identity-verified."`
- **Illegal transitions:** Never mutate input state. Return `{ ok: false, state, refusalRecord }` so the service appends the refusal to the audit chain.

### F29 — `appendAuditEntry` (`src/core/audit-chain.ts`)

- Computes `entryHash = SHA-256(canonicalJson({ sequence, prevHash, timestamp, eventType, payload }))`.
- Genesis `prevHash`: `"0".repeat(64)`.
- Pure async helper using `globalThis.crypto.subtle.digest("SHA-256", ...)`.
- Returns the immutable entry `{ sequence, prevHash, entryHash, timestamp, eventType, payload }`.

### F30 — `verifyAuditChain` & text/export helpers (`src/core/audit-chain.ts`)

- `verifyAuditChain(entries)`: Recomputes hashes sequentially from `sequence = 1` and genesis `prevHash`.
  - Valid: `{ ok: true, length: number, headHash: string }`
  - Broken: `{ ok: false, brokenSequence: number, reason: string }`
- `hashTextSha256(text)`: Lowercase 64-char hex SHA-256 digest of UTF-8 text.
- `verifyApprovedTextHash(text, expectedHash)`: Detects any byte/character mutation to frozen approved text.
- `exportAuditChainBundle(entries, meta?)`: Produces a self-contained offline JSON bundle with entries, `headHash`, and schema metadata.
- `verifyExportedAuditChainOffline(bundle)`: Validates structure and hash chain with zero network calls.

### F31 — `runScopeAgent` & `replayScopeRun` (`src/core/scope-agent.ts`)

- **Fixed step order:** `"intake" -> "extraction" -> "verifier" -> "risk" -> "pricing"`.
- **Per-step tool allowlist:** Only read/local analysis tools approved for that step are permitted. **Zero outbound or client-send tools exist.**
  - Any call outside the step allowlist is refused, recorded with `status: "refused"`, sets `toolRefused = true`, and stops the run immediately.
- **Hard step/tool budget:** Maximum `6` total tool calls across a run.
  - Attempting a 7th tool call refuses execution, sets `stopReason: "budget_exhausted"`, records the refusal in trace, and stops the run immediately.
- **Pricing integrity:** Amount is computed strictly in deterministic code: `hours * hourlyRate + extraRoundFee`. No model output sets any price, date, or commitment.
- **Trace record shape (one per executed/attempted step):**
  ```ts
  {
    step: 'intake' | 'extraction' | 'verifier' | 'risk' | 'pricing';
    toolName: string;
    inputHash: string; // SHA-256 hex or injected sync hash
    output: unknown;
    status: 'ok' | 'refused' | 'stopped';
    toolCallsUsed: number;
    durationMs: number;
  }
  ```
- **`replayScopeRun(storedRun)`:** Re-evaluates stored step outputs deterministically (no model/network calls) and returns `{ verdict, amount, policyDecision, identical: boolean }`.

### F32 — `evaluateScopePolicy` (`src/core/scope-policy.ts`)

Pure deterministic decision table evaluated in **EXACT priority order**:

1. `toolRefused || budgetExhausted` → `{ decision: "stop", rule: 1, reason }`
2. `risk === "high" || droppedConfirmedCount > 0` → `{ decision: "escalate_manager", rule: 2, reason }`
3. `risk === "medium" || amount > autoDraftLimit` → `{ decision: "approval_queue", rule: 3, reason }`
4. `risk === "low" && droppedConfirmedCount === 0 && amount <= autoDraftLimit` → `{ decision: "auto_draft", rule: 4, reason }`

Also exports `formatConfidenceWithThreshold(score, threshold)` returning the score, active threshold, and explicit label `"uncalibrated until WP-6 dual human labelling"`.

### F33 — `parseSlackExport` (`src/core/intake/slack.ts`)

- Input: JSON string or parsed unknown representing a Slack export array of messages with `channel`, `user`, `ts`, `text`, optional `thread_ts`.
- Explicitly strips/ignores `reactions`, `files`, and `edited` history.
- Outputs `NormalizedIntakeMessage[]` with `channel: "slack"`, `sender: user`, `timestamp: ts`, `threadId: thread_ts`.
- Malformed JSON or invalid schema returns a typed error result with **zero partial messages**.

### F34 — `parseEml` & `parseMbox` (`src/core/intake/email.ts`)

- `parseEml(raw)`:
  - Extracts headers `From`, `Date`, `Subject`, `Message-ID`.
  - Decodes `quoted-printable` and `base64` `Content-Transfer-Encoding`.
  - For `multipart/*`, selects `text/plain` part, skips HTML layout parsing, and records attachment filenames only (never parses binary payloads).
  - Strips reply lines starting with `>`.
- `parseMbox(raw)`:
  - Splits strictly on valid leading/inter-message mbox `"From "` envelope separators.
  - Parses each entry via `parseEml`.
  - Corrupt or missing separators refuse the entire archive with a typed error and **zero partial messages**.
- Unknown/binary formats refuse cleanly with zero partial import.

### F35 — Ticket Export Pack (`src/core/ticket-export.ts`)

- `buildTicketExportPack(input)`: Constructs and validates a Ticket Export Pack v1 matching [ticket-pack-v1.schema.json](../schemas/ticket-pack-v1.schema.json) (mirrored in Zod):
  - Required fields: `packVersion` (`"1"`), `maskedProjectLabel`, `changeOrderId`, `state`, `approvedText`, `amount`, `hours`, `rate`, `approvers[]`, `auditChainHead`, `sourceMessageRefs[]`.
- `validateTicketPackV1(pack)`: Validates unknown input against the v1 Zod schema.
- `formatTicketPackJiraCsv(pack)`: Produces RFC-4180 escaped CSV with headers `Summary,Description,Issue Type,Labels,Amount`.
  - `Amount` is formatted safely as text.
  - Cells starting with `=`, `+`, `-`, `@`, tab, or CR are neutralized against CSV formula injection.
  - Manual import into live Jira UI is documented as **NOT VERIFIED** until executed by a human.

---

## 4. Layer Compliance (Fig 10)

| Layer           | Stage 2 files                                                                                                | Allowed imports                                                                          | Forbidden imports                                                                        |
| --------------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `src/core/`     | `audit-chain.ts`, `change-order-fsm.ts`, `scope-policy.ts`, `scope-agent.ts`, `ticket-export.ts`, `intake/*` | Pure TS, `zod`, other `src/core/*` (`mask.ts`), `globalThis.crypto.subtle`               | React/DOM, `fetch`/network, Dexie/IndexedDB, `src/infra/*`, `src/services/*`, `src/ui/*` |
| `src/services/` | `governed-changes.ts`, `scope-agent.ts`                                                                      | `src/core/*`, `src/infra/crypto.ts`, `src/shared/schemas.ts`, injectable port interfaces | React/DOM, `src/ui/*`                                                                    |
| `src/infra/`    | Future Dexie v2 migration (post-Stage 2 wiring)                                                              | `dexie`, `src/infra/crypto.ts`, `src/shared/schemas.ts`                                  | `src/ui/*`, `src/services/*`                                                             |
| `src/ui/`       | Future screens (requires `docs/ui-brief.md` sign-off before visual work)                                     | `src/services/*`, `src/shared/schemas.ts`                                                | Direct `src/core/*` or `src/infra/*` imports                                             |

---

## 5. Sequencing

1. **Fixtures & specs (`@planner`):** Create this plan, `docs/schemas/ticket-pack-v1.schema.json`, `tests/policy/cases.json`, and synthetic fixtures under `tests/fixtures/intake/`.
2. **Parallel module implementation (no edits to existing files):**
   - `@governed-co`: `audit-chain.ts`, `change-order-fsm.ts`, `services/governed-changes.ts`, `i1-governed-changes.test.ts`.
   - `@scope-agent`: `scope-policy.ts`, `scope-agent.ts`, `services/scope-agent.ts`, `i2-scope-agent.test.ts`.
   - `@intake-export`: `intake/types.ts`, `intake/slack.ts`, `intake/email.ts`, `ticket-export.ts`, `i3-intake-export.test.ts`.
3. **Verification:** Each agent runs its own targeted Vitest suite, then coordinator runs full `typecheck`, `lint`, `test`, `secret-scan`, and `docs-links` checks.
4. **Future integration (separate approved PR):** Wire v2 Dexie tables in `src/infra/store.ts`, integrate services into `src/services/runtime.ts`, and add UI screens matching the approved `docs/ui-brief.md`.

---

## 6. Risks & Mitigations

| Risk                                                                     | Impact                                                      | Mitigation                                                                                                                            |
| ------------------------------------------------------------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Single-device approver names are not cryptographically identity-verified | Users could misread dual approval as enterprise IAM         | Expose mandatory disclaimer constant on F28 records and future UI; do not add Round 2/3 login                                         |
| Canonical JSON mismatch breaks audit-chain verification across runtimes  | False-positive tamper alerts                                | Sort object keys recursively before `JSON.stringify`; test offline round-trip in A5                                                   |
| Uncalibrated confidence scores treated as authoritative                  | Misleading UI or policy decisions                           | Label output explicitly as `"uncalibrated until WP-6 dual human labelling"`                                                           |
| Malicious Slack/email content or CSV formula injection                   | Prompt injection or spreadsheet exploit on Jira CSV export  | Wrap all intake text as data, mask PII via F04 before any model call, ignore HTML/binary attachments, neutralize CSV formula prefixes |
| Partial import on malformed Slack/MBOX files                             | Corrupted project state                                     | All-or-nothing validation: return typed error with zero partial messages on failure                                                   |
| Live Jira CSV UI import untested                                         | Minor column/encoding mismatch in third-party Jira instance | Explicitly report live Jira UI import as **NOT VERIFIED** in PR/docs                                                                  |
| Bundle size growth (`631.95 KB` gz baseline)                             | Performance regression                                      | Pure TS core modules are lightweight; keep any heavy parsers lazy-loaded and verify build output                                      |

---

## 7. Test Strategy Mapped to Acceptance Criteria

### I-1 — Governed Change Orders & Tamper-Evident Audit Log (`tests/unit/i1-governed-changes.test.ts`)

| ID     | Acceptance Criterion                                             | Test Assertion                                                                                                                              |
| ------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **A1** | Illegal transition `draft -> approved` is refused                | Returns refusal, leaves state `"draft"`, appends refusal record to audit chain                                                              |
| **A2** | Above-limit approval enforces 2 distinct non-submitter approvers | Rejects submitter self-approval and single approver when `amount > approvalLimit`; succeeds with 2 distinct named approvers                 |
| **A3** | Tamper-evident SHA-256 chain detects single-byte edits           | Build 1,000-entry chain (verifies intact); mutate 1 byte in entry 500; `verifyAuditChain` returns `{ ok: false, brokenSequence: 500, ... }` |
| **A4** | Frozen approved text detects post-approval mutation              | Alter 1 character of approved text; `verifyApprovedTextHash` returns `false` / mismatch                                                     |
| **A5** | Offline export bundle verifies with zero network calls           | `exportAuditChainBundle` + `verifyExportedAuditChainOffline` passes in a second context with no network                                     |
| **A6** | Zero plain-text change-order content in IndexedDB                | Dump raw `fake-indexeddb` tables; assert zero plaintext change-order strings appear                                                         |

### I-2 — Scope Agent Runs & Policy Gate (`tests/unit/i2-scope-agent.test.ts`)

| ID     | Acceptance Criterion               | Test Assertion                                                                                          |
| ------ | ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **B1** | Step trace completeness            | Exactly 1 trace record per executed step with `inputHash`, `output`, `status`, `durationMs`             |
| **B2** | Out-of-allowlist tool refusal      | Disallowed tool is refused, logged with `status: "refused"`, stops run at that step                     |
| **B3** | Hard 6-tool budget enforcement     | 7th tool call is refused; run stops with `stopReason: "budget_exhausted"`                               |
| **B4** | Deterministic 30-case policy table | Load `tests/policy/cases.json`; assert all 30/30 cases match both `expectedDecision` and `expectedRule` |
| **B5** | Deterministic replay               | `replayScopeRun(storedRun)` reproduces `verdict`, `amount`, `policyDecision` with `identical: true`     |
| **B6** | Zero outbound network requests     | Spy on `globalThis.fetch`; confirm 0 calls during run and replay                                        |

### I-3 — Multi-Channel Intake & Ticket Export (`tests/unit/i3-intake-export.test.ts`)

| ID     | Acceptance Criterion                                | Test Assertion                                                                                                                                                                                                 |
| ------ | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **C1** | Slack JSON export parsing                           | Parse `slack-sample-1.json`, `slack-sample-2.json`, `slack-sample-3.json`; preserve `channel`, `user`, `ts`, `thread_ts`, `text`; ignore `reactions`, `files`, `edited`                                        |
| **C2** | Email `.eml` & `.mbox` parsing & corruption refusal | Parse `email-sample-1..3.eml` (7bit, quoted-printable, multipart base64 + HTML ignore + attachment filename only) and `email-archive-5.mbox` (5 msgs); refuse `email-archive-corrupt.mbox` with 0 partial msgs |
| **C3** | Unknown binary format refusal                       | Refuse `unknown-format.xyz` cleanly with typed error and 0 partial import                                                                                                                                      |
| **C4** | Ticket Export Pack v1 & Jira CSV                    | Validate pack against Zod & `docs/schemas/ticket-pack-v1.schema.json`; verify CSV headers, RFC-4180 escaping, formula neutralization; mark live Jira UI import **NOT VERIFIED**                                |
| **C5** | PII masking property test                           | `fast-check` property test proving phone numbers and email addresses across Slack, `.eml`, and `.mbox` inputs are masked by `maskPersonalData` before any model call                                           |
