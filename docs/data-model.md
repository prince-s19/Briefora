# Briefora Data Model & Encryption

Briefora stores **zero user data on any server** and has **no login**. All project records live locally in the user's browser IndexedDB via Dexie 4, encrypted per project with **Web Crypto `AES-256-GCM`**.

Reference diagrams: [`docs/figures/as-built/fig8_data_model_as_built.png`](./figures/as-built/fig8_data_model_as_built.png).

---

## 1. Encryption & Keyring Isolation

Implemented in [`src/infra/crypto.ts`](../src/infra/crypto.ts):

- **Cipher:** `AES-256-GCM` via `globalThis.crypto.subtle`.
- **Per-project keys:** Generated with `extractable: false`, so application scripts cannot export raw key bytes.
- **IV policy:** Every write (`encryptField` / `encryptJson`) generates a **fresh random 96-bit (12-byte) IV** via `crypto.getRandomValues`.
- **Payload shape (`EncryptedPayload`):**
  ```ts
  { iv: string /* base64, 12 bytes */, ciphertext: string /* base64 */ }
  ```
- **Keyring separation:** Every database stores `CryptoKey` objects in a dedicated `keyring` table separate from ciphertext tables.
- **Text-field rule:** Every user-supplied or derived text field is encrypted. Only IDs, foreign keys, sequence numbers, timestamps, enums, and numeric metadata remain plain.
- **Share export (`#share=`):** Uses a fresh exportable random key `K`, placed **after the URL `#` fragment** so it is never sent to any server. Anyone holding both the exported bundle and `#share=` link can read that project.

---

## 2. IndexedDB Databases

Briefora currently maintains **three** isolated Dexie databases in the browser:

### 2.1 `briefora-db` (`BrieforaDexieDB`, [`src/infra/store.ts`](../src/infra/store.ts))

| Table            | Indexes                                         | Plain Columns                                                                                                                                             | Encrypted Columns (`EncryptedPayload`)                  |
| ---------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `keyring`        | `project_id, created_at`                        | `project_id`, `created_at`, `key` (`CryptoKey`, non-extractable)                                                                                          | —                                                       |
| `projects`       | `id, created_at`                                | `id`, `language`, `hourly_rate`, `revision_rounds`, `extra_round_fee`, `created_at`                                                                       | `name_enc`, `client_label_enc`, `currency_enc`          |
| `requests`       | `id, project_id, created_at`                    | `id`, `project_id`, `source_type`, `created_at`                                                                                                           | `masked_text_enc`, `original_text_enc?`                 |
| `claims`         | `id, request_id, project_id, label, created_at` | `id`, `request_id`, `project_id`, `label`, `span_start`, `span_end`, `match_type`, `confidence`, `slot?`, `created_at`                                    | `point_enc`, `reason_enc`, `quote_enc`                  |
| `snapshots`      | `id, project_id, version, created_at`           | `id`, `project_id`, `version`, `source`, `created_at`                                                                                                     | `claims_json_enc`                                       |
| `changeRequests` | `id, project_id, status, created_at`            | `id`, `project_id`, `verdict`, `hours_est`, `amount`, `status`, `paid`, `created_at`                                                                      | `quote_enc`, `item_enc`, `reason_enc`, `order_text_enc` |
| `auditEvents`    | `id, project_id, type, created_at`              | `id`, `project_id`, `type`, `created_at`                                                                                                                  | `detail_enc`                                            |
| `styleProfile`   | `id` (`'device'` singleton)                     | Device-wide preferences (`tone`, `reply_length`, `rounding`, `language`, `revision_text`, `updated_at`, `edit_signals`) — **never linked to any project** | —                                                       |

### 2.2 `briefora-governed-db` (`BrieforaGovernedDexieDB`, [`src/services/governed-changes.ts`](../src/services/governed-changes.ts))

| Table                  | Indexes                                                       | Plain Columns                                                                    | Encrypted Columns (`EncryptedPayload`)                                                                               |
| ---------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `keyring`              | `project_id, created_at`                                      | `project_id`, `created_at`, `key` (`CryptoKey`, non-extractable)                 | —                                                                                                                    |
| `governedChangeOrders` | `id, project_id, state, updated_at`                           | `id`, `project_id`, `state`, `updated_at`                                        | `data_enc` (full `GovernedChangeOrder` JSON: body, approvers, limit, frozen text hash, notes, client reply evidence) |
| `auditChain`           | `pk, project_id, [project_id+sequence], sequence, created_at` | `pk` (`<projectId>:<10-digit sequence>`), `project_id`, `sequence`, `created_at` | `entry_enc` (full `AuditChainEntry` JSON incl. `prevHash`, `entryHash`, `payload`)                                   |

### 2.3 `briefora-scope-traces-db` (`BrieforaScopeTracesDexieDB`, [`src/services/scope-agent.ts`](../src/services/scope-agent.ts))

| Table     | Indexes                          | Plain Columns                                                             | Encrypted Columns (`EncryptedPayload`)                                                         |
| --------- | -------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `keyring` | `project_id, created_at`         | `project_id`, `created_at`, `key` (`CryptoKey`, non-extractable)          | —                                                                                              |
| `traces`  | `pk, project_id, id, created_at` | `pk` (`<projectId>::<runId>`), `id` (`runId`), `project_id`, `created_at` | `payload` (full `ScopeAgentRun` JSON: step traces, tool calls, policy result, pricing summary) |

---

## 3. Crypto-Shredding Permanent Delete Order

Calling `deleteProject(store, projectId)` in [`src/services/project.ts`](../src/services/project.ts) deletes data across all three databases while destroying each encryption key **first** (so remaining ciphertext becomes immediately unreadable even if deletion is interrupted):

1. **`briefora-db` (`store.deleteProject`)**
   1. `keyring.delete(projectId)` **(key destroyed first)**
   2. `claims` rows for `projectId`
   3. `requests` rows for `projectId`
   4. `snapshots` rows for `projectId`
   5. `changeRequests` rows for `projectId`
   6. `auditEvents` rows for `projectId`
   7. `projects.delete(projectId)`
2. **`briefora-governed-db` (`cryptoShredGovernedProjectData`)**
   1. `keyring.delete(projectId)` **(key destroyed first)**
   2. `governedChangeOrders` rows for `projectId`
   3. `auditChain` rows for `projectId`
3. **`briefora-scope-traces-db` (`deleteProjectTraces`)**
   1. `keyring.delete(projectId)` **(key destroyed first)**
   2. `traces` rows for `projectId`

The device-wide `styleProfile` row carries no project facts and is preserved across project deletion.

---

## 4. SHA-256 Tamper-Evident Audit Chain Format (`F29`, `F30`)

Implemented in [`src/core/audit-chain.ts`](../src/core/audit-chain.ts):

- **Genesis `prevHash`:** `'0000000000000000000000000000000000000000000000000000000000000000'` (64 hex zeros).
- **Entry fields (`AuditChainEntry`):**
  ```ts
  {
    sequence: number,       // starts at 1, increments by 1
    id: string,
    projectId: string,
    changeOrderId?: string,
    eventType: string,
    actor: string,
    timestamp: string,      // ISO 8601 UTC
    payload: Record<string, unknown>,
    prevHash: string,       // previous entryHash or GENESIS_HASH
    entryHash: string       // lowercase 64-char SHA-256 hex
  }
  ```
- **Canonical hashing:** `canonicalizeJson` sorts object keys lexicographically and omits `undefined` object properties before computing SHA-256 via `globalThis.crypto.subtle.digest('SHA-256', ...)`.
- **Verification:** `verifyAuditChain(entries)` recomputes every link from `sequence = 1` and returns either `{ ok: true, length, headHash }` or `{ ok: false, brokenSequence, reason }`.
- **Approved text freeze:** `hashTextSha256(text)` and `verifyApprovedTextHash(text, expectedHash)` detect any post-approval edit to change-order text.
- **Offline export bundle (`AuditChainExportBundle`):** Includes `bundleVersion: "1"`, `projectId`, `genesisHash`, `exportedAt`, `entryCount`, `headHash`, and `entries[]`; verified offline by `verifyExportedAuditChainOffline` with zero network calls.

---

## 5. Ticket Export Pack v1 (`F35`)

Authoritative JSON Schema (draft `2020-12`): [`docs/schemas/ticket-pack-v1.schema.json`](./schemas/ticket-pack-v1.schema.json), mirrored in Zod inside [`src/core/ticket-export.ts`](../src/core/ticket-export.ts). Required fields: `packVersion` (`"1"`), `maskedProjectLabel`, `changeOrderId`, `state`, `approvedText`, `amount`, `hours`, `rate`, `approvers[]` (`{ name, role, approvedAt }`), `auditChainHead`, and `sourceMessageRefs[]` (`{ channel, sender, timestamp, refId }`).

---

## 6. Zero-Login Privacy Guarantee

- No user accounts, passwords, session cookies, or remote user databases exist in Briefora.
- Project isolation is enforced by both separate per-project `CryptoKey`s and `project_id`-scoped queries (`tests/property/isolation.property.test.ts`).
- Single-device governed change-order approvers are **named locally and are not identity-verified** (`SINGLE_DEVICE_LIMITATION_NOTE`).
- Device `localStorage` stores only the UI theme preference (`light` | `dark` | `system`) — never project facts or user text.
