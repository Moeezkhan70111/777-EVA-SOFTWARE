# 63 — D6 offline authorisation: final design (Stage 3b input)

Status: **FINAL DESIGN, not built.** Written 7 Dec 2026 from the code at `4a433b6` (Stage 3a, branch
`feat/stage3-write-path-foundation`, base `800057b`). It supersedes the D6 section of docs/62, docs/57 §10.1–10.2, and
the HMAC choice of docs/57 §17 U1 and docs/58 U1, where they differ. Those documents carry pointers here (section 8.4).
Nothing here is applied, migrated or deployed. The implementation plan is docs/64.

## Decision register

| # | Decision | Status (owner, 7 Dec 2026) | Where it is implemented |
|---|---|---|---|
| O1 | A change permitted at the key's version but **not witnessed** by a cloud checkpoint before the person's access was removed | **APPROVED: STRICT.** Classified `UNPROVEN_TIMING`, kept with its evidence, never applied automatically, visible to administrators only, redone online by an administrator under their own identity, current permissions and key (linked to the original), dropped only by an administrator with a written reason. Nothing settles automatically. | 4.7 rows 8–9, 4.9, 6 |
| O2 | Person still authorised, change signed with a key past its signing life, not witnessed before then | **APPROVED: ACCEPT AND FLAG `SIGNED_LATE`.** Never applies to a person whose access was removed (that stays O1). | 4.7 row 11, 4.8 |
| O3 | Operations that must be online | **APPROVED: cash vouchers, payments and receipts are online-only.** Scanning, production and dispatch stay offline-capable under the D6 evidence rules. | 4.10 |
| O4 | Signing life of a key | **APPROVED: 24 hours, a cloud setting, never more than 7 days.** O1 decides revoked-person changes whatever the key's expiry. | 4.1.5 |
| O5 | TPM-bound keys | **APPROVED: DEFERRED.** First establish whether PC1–PC3 have TPM 2.0 and whether the app can use it reliably. | 4.1.7, 10.3 |
| O6 | Signature scheme | **APPROVED: Ed25519.** Private keys sign on the PC; the cloud holds and verifies public keys only. HMAC is no longer the Stage 3b scheme. | 4.1, 4.6 |

Technical choices T1–T5 were **approved as recommended** (owner, 7 Dec 2026); T6–T8 remain recommendations (section
10.4). Approving T1 does not authorise deploying anything.

## 1. Executive recommendation

**D6 is conditionally satisfied (section 10).** All three parts of D6 hold for every change the cloud *witnessed*
before the person's access was removed. A change made and kept entirely offline across the removal cannot be told
apart from one forged afterwards. No clock, DPAPI, TPM or signature scheme on that PC changes this; only a witness
outside the PC can. Under O1 such a change is never applied automatically. It is kept for an administrator's
accountable decision.

The architecture:
1. **Ed25519 signing keys per person per PC (O6).**
   - The private key is made on the PC, never leaves it, and is stored encrypted.
   - The cloud registers the public key with the person's cloud-recorded permission version, a 24-hour signing life
     (O4) and a 7-day hard expiry.
   - Any change to a person's access replaces or revokes their keys.
2. **A signed hash chain per key:** every signed change carries a counter and the hash of the previous signed message.
3. **Cloud-witnessed checkpoints.** Whenever online, the PC sends its chain head. The cloud records it with its own
   receipt time. That proves the witnessed chain existed by then, and nothing more.
4. **One decision table (section 4.7), using cloud facts only:**
   - The PC never chooses the permission version it is judged by.
   - A signature never proves a creation time.
   - Key expiry never overrides O1.
5. **Money is online-only (O3):** cash vouchers, which carry every payment and receipt.
6. **The administrators' review (4.9):**
   - It holds every refused change.
   - A redo is a **new change** by the administrator, never retroactive acceptance of the original.
   - A drop needs a written reason.

## 2. Current implementation (traced in code)

| What | Where | Finding |
|---|---|---|
| Signature | `packages/sync/src/recordSignature.ts`; cloud `record_signature_message`, `verify_record_signature` (051) | **HMAC-SHA256** with a secret the cloud generates and **keeps** (`person_session_keys.secret`). The message covers change id, type, record, base revision, body hash, person, device and a **PC-stamped permission version**. There is no key id, counter, previous-link, algorithm or time. **Nothing signs a push yet.** Replaced by O6 (8.4). |
| Session key | 051 `issue_person_session_key`, called by every sign-in path through `issue_person_token` | Lives 7 days. **The secret is returned to the PC in the sign-in answer and kept by the cloud.** Under HMAC, anyone who can read the cloud table can forge any person's signature. |
| Key revocation | 051 `revoke_person_session_keys` trigger | **Only** when the status becomes REVOKED or REJECTED, or the password changes. **Removing a role or a screen revokes no key.** |
| Verifying a key | 051 `verify_record_signature` | Returns VALID for revoked or expired keys too, with flags. The policy was left to Stage 3. |
| Permission version | 047 `raise_permission_version`, `raise_holders_permission_version`; 048 `admin_change_access` | Rises on every change to effective permissions, under one lock (048). **No history of what each version allowed.** `account_events` (020, append-only, `logged_at`) records admin actions, not the resulting permissions. |
| docs/57 §10.2 | doc | "Stamped version older than current: accept and flag." **Forgeable:** the PC chooses the stamp. Superseded. |
| docs/57 §10.1 | doc | "Verification accepts any issued, undeleted key." **Contradicts** docs/62. Superseded by 4.7. |
| docs/62 D6 | doc | Binds the version to the key (kept here). **Insufficient:** a key kept after removal can append new changes after the last thing the cloud saw. Superseded. |
| Offline sign-in | `apps/desktop/src/main/cloudAccounts.ts` `offlineSignIn`, `OFFLINE_DAYS = 7` | The 7-day window is measured with the **PC's clock** against a local `confirmed_online_at`. Turning the clock back extends it. Local only; the cloud never relies on it. |
| Key storage on the PC | `sessionStore.ts` (Electron safeStorage, i.e. DPAPI) | The session key is read from sign-in answers (`accountsClient.ts`) but **not stored yet**. Stage 3c. |
| Outbox | `local-schema.sql` `sync_outbox`, `sync_record_revisions` (134) | `created_at` is local time. No signature, key or chain columns. |
| Refusals and retries | 054 `accept_change_once`, `record_conflict_once`; local 136 | Idempotent by change id, append-only (proven on TEST, 32/32). Four reasons. **No place for an accepted-but-flagged change.** `record_conflict_resolutions.note` **may be blank**. Local 136 has **no note column**. |
| Money (O3) | `packages/data/src/database/cash.ts`, `claimVouchers.ts`; `apps/desktop/src/main/ipc/cash.ts`, `claimVouchers.ts`; cloud record type `CASH_VOUCHER` (028, ACCOUNTS lease, 050 permissions `cash-voucher-form`) | **Every payment and receipt is a `cash_vouchers` row** (`receipt_amount` or `payment_amount`). **Claim vouchers (`voucher_kind = 'CLAIM'`, 127) travel inside the same `CASH_VOUCHER` record.** Section 4.10. |

## 3. Threat model and trust boundaries

### 3.1 The times involved

| Time | Produced by | Trust |
|---|---|---|
| Change creation (Save pressed) | PC clock | **Client-controlled.** Shown, flagged if implausible, never decides. |
| Signature creation | PC | **Client-controlled.** A private-key holder can sign at any moment. |
| Local database commit | PC SQLite | **Client-controlled.** Editable directly. |
| The PC's last known permission version | PC copy of PERSON | **Client-controlled.** Never used. The version is the **key's**, recorded by the cloud at registration. |
| Permission removal or key revocation (R) | Cloud `now()`, under the 048 lock | **Trusted** |
| Key registration, signing limit, hard expiry | Cloud `now()` | **Trusted** |
| Checkpoint receipt (W) | Cloud `now()` | **Trusted.** Proves the chain up to that head existed **by** W. Says nothing earlier. |
| Push receipt and verification | Cloud `now()` | **Trusted.** Proves existence by then. |

**The asymmetry everything rests on:** the cloud can prove a change existed **by** a time it witnessed. Nothing can
prove a change existed **before** a time the cloud did not witness. A valid signature proves *which key* signed, never
*when*.

### 3.2 Boundaries
- **Trusted:**
  - the cloud database, its functions and clock;
  - the push Edge Function (server-side, section 4.6);
  - administrators acting through audited functions.
- **Untrusted:** everything on a PC. That covers:
  - the clock, SQLite and the outbox;
  - private keys (protected by DPAPI and the person's password, T3);
  - the app code, which can be patched.
- **Attacker:** a person whose access is removed, or anyone controlling a PC where that person signed in recently.
- **What O6 removes:** the cloud no longer holds any signing secret. Someone with database access, a leaked backup or
  a cloud operator **cannot forge a person's signature**. Signatures are verifiable by anyone, later, from public keys.

## 4. Architecture

### 4.1 Signing keys (Ed25519, O6)

**4.1.1 Generation.**
- At every **online** sign-in, and at automatic renewal (4.1.5), the Electron **main process** generates an Ed25519 key
  pair.
- The private key never reaches the renderer, the cloud or the logs (R9).
- Library: Node `crypto` (T2, approved; the spike passed, 10.6).

**4.1.2 Local storage.**
- The private key (PKCS#8) is encrypted with safeStorage (DPAPI, current Windows user) and kept per person per PC.
- **Password wrap (T3, approved):** first wrap it with a key derived from the person's password (scrypt). Then another
  person using the same Windows account cannot sign as them without their password, even by copying the file.
- The key is unwrapped at sign-in and held in main-process memory only for the session.
- It is erased on sign-out, on a revocation learned from the cloud, and on detected restore (7).

**4.1.3 Registration.** In the same online call as the sign-in (or renewal), the PC sends:
- the public key (32 bytes);
- the algorithm `ed25519`;
- **proof of possession:** an Ed25519 signature over a registration message (format tag, a cloud-issued nonce, person,
  device, public key).

The cloud checks the proof and that the caller is that device's login, then writes a row:

| Column | Meaning |
|---|---|
| `key_id` | The key's id |
| `algorithm` | `ed25519` |
| `public_key` | The 32-byte public key |
| `person_id`, `device_id` | Who and where |
| `permission_version` | The person's **current cloud** version |
| `registered_at` | Cloud time of registration |
| `sign_until` | `registered_at` + the signing life (24 h, O4) |
| `expires_at` | `registered_at` + 7 days, the hard cap |
| `retired_at`, `retired_reason` | When and why it stopped |
| `superseded_by` | The key that replaced it |

The cloud **never receives private material**. Public keys are kept forever (they are not secret), so any signature
stays verifiable.

**4.1.4 Retirement reasons.** There are two kinds, and they are treated differently:

| Kind | Reasons | When | Effect on a change not witnessed before `retired_at` |
|---|---|---|---|
| **Routine** | `SUPERSEDED` (renewed); `PERMISSIONS_CHANGED` (version rose, but this change's permission is still held) | Renewal, or any version rise | Judged by O2: if the person is still authorised, `SIGNED_LATE` |
| **Security** | `REVOKED`, `REJECTED`, `CREDENTIAL_CHANGED` (password changed or reset), `DEVICE_RETIRED`, `ADMIN_REVOKED_KEY` | Status change, credential change, device retired, an administrator's explicit action | Judged by O1: `UNPROVEN_TIMING` |

**4.1.5 Life, renewal, clock and offline behaviour (O4).**
- **Signing life:** `sign_until` = registration + **24 h**.
  - It is a cloud setting, so lowering it needs no migration.
  - The cloud refuses to register a key with more than 7 days.
- **Hard expiry:** `expires_at` = registration + 7 days. Never longer, matching offline sign-in (D1).
- **Renewal:** while online, the PC renews about 2 hours before `sign_until`, through the person's live token. A new
  key pair is made; the old key is retired `SUPERSEDED`; the chain starts again under the new key. Any version rise
  retires the person's live keys (`PERMISSIONS_CHANGED`, or a security reason); online PCs renew at once.
- **Offline (corrected 7 Dec 2026):** the PC **keeps signing** with its current key while offline, up to
  `expires_at` by its own clock. This is the 7-day offline window of D1. Stopping at 24 hours would halt the factory
  after one day offline, contrary to D1 and R5.
  - Changes signed after `sign_until` that the cloud did not see before it come back `SIGNED_LATE` (O2) while the
    person is still authorised. That is exactly the case O2 was approved for.
  - Past `expires_at` (by its clock), the PC stops signing, and the person must sign in online to work.
- **Clock turned back:** the PC may keep signing past the real `expires_at`. The cloud does not care what the PC
  believed. A change is inside the signing life only if a **checkpoint received before `sign_until`** covers it.
  Otherwise it is late:
  - person still authorised: `SIGNED_LATE` (O2);
  - access removed: `UNPROVEN_TIMING` (O1);
  - received after `expires_at`: `KEY_EXPIRED` review (T5).
- **O1 is decisive:** key validity never makes a revoked person's unwitnessed change acceptable.

**4.1.6 Revocation.**
- Every function that raises `permission_version` (047/048 triggers, `admin_change_access`, the role-edit trigger)
  also retires the person's live keys in the same transaction, under the 048 lock.
- Status and credential changes use security reasons (widening 051's trigger).
- `R` for a change is the earliest of these after the key was registered:
  - the `effective_from` of the first permission version that lacks the change's permission;
  - the key's security retirement.

**4.1.7 TPM (O5, deferred).**
- Windows' TPM key storage (Platform Crypto Provider) offers RSA and ECDSA P-256, **not Ed25519**. Binding keys to a
  TPM later therefore means a second algorithm (`ecdsa-p256`) for TPM-backed PCs.
- The signature format carries an **algorithm field from v2**, so this needs no format change.
- **Limits while deferred:**
  - Someone controlling the Windows account, or a local administrator, can copy a private key file. With T3 they also
    need the person's password.
  - A copy is caught only by device binding and by a fork when both copies push (scenario 5).

### 4.2 Signature format v2

Ed25519 over the UTF-8 text of these lines, joined by `\n`:

```
777-record-signature-v2
<algorithm>            ed25519
<key_id>
<change_id>            UUID, made once per change
<aggregate_type>
<record_id>
<base_revision>        0 for new, empty for an event with no revision
<body_sha256>          SHA-256 of the body text exactly as sent
<person_id>
<device_id>
<counter>              1, 2, 3 ... per key
<prev_hash>            SHA-256 of the previous message under this key, or of "<key_id>" for counter 1
<claimed_at>           PC time, ISO-8601 UTC, informational
```

- **No permission version** is signed or sent as a claim. The cloud uses the key's.
- Every field is one line of at most 200 characters; line breaks are refused (as in 051's checker).
- `link_hash` = SHA-256 of the message text. It becomes the next change's `prev_hash`.

### 4.3 Chains
- Signing and writing the outbox row happen in **one SQLite transaction** (counter, prev_hash, signature, link_hash),
  so a crash cannot leave a gap.
- The cloud keeps, per key, the highest accepted counter and its `link_hash`. Each push must continue it exactly:
  - **Gap** (counter skips): refused.
  - **Rewind** (a counter already used, with different content): refused.
  - **Fork** (two different messages for one counter, or a pushed chain that does not reach a checkpointed head):
    refused.
  - **Replay** (the exact same message and change id): idempotent, the stored answer is returned (054).

### 4.4 Cloud-witnessed checkpoints
- `checkpoint_chain_head(key_id, counter, link_hash, signature)`:
  - the head is signed with the same key, so the checkpoint itself is attributable;
  - only the key's own device login may call it;
  - it is idempotent.
- **When:** on every doorbell or heartbeat while online, right after each signed change when online, and before each
  push batch.
- Cloud `change_checkpoints (key_id, counter, link_hash, device_id, received_at)`: append-only.
  - A second, different head for the same (key, counter) is a **fork**: recorded and refused.
  - A head whose counter is below an earlier checkpoint's **rewinds** the chain: refused.
- **What it proves:** every change at or below the checkpointed counter whose chain reaches that `link_hash` existed
  by `received_at`. That rests on SHA-256 and Ed25519 plus the cloud's clock. Nothing else.
- **What it does not prove:** when anything was made; that its content is honest; anything about changes after the
  head.
- **Every push is also a checkpoint** for the changes it carries.

### 4.5 Permission history
- `person_permission_history (person_id, permission_version, effective_permissions, is_admin, status, effective_from)`:
  append-only.
- It is written in the **same transaction and lock** that raises `permission_version`, with one row per existing
  person when first applied.
- "Did the person hold P at version v" and "when did they first lose P after v" are lookups.
- The PC's copy of PERSON is never consulted by the cloud.

### 4.6 Cloud verification path
- Postgres on Supabase cannot verify Ed25519 with pgcrypto. The approved choice (T1) is a **push Edge Function**:
  1. It receives the device's call (device JWT).
  2. It loads the public key by `key_id` with the service role, held server-side only.
  3. It verifies the Ed25519 signature with WebCrypto.
  4. It calls `push_record_verified(...)`, a SQL function **granted to the service role only**, which makes every other
     decision (4.7) in **one transaction**.
- Verifying outside the transaction is safe: a key's public key and algorithm never change after registration, and
  the SQL function re-reads the key's retirement state, permission history and checkpoints under its lock.
- No client role can call `push_record_verified`. A client that bypasses the Edge Function gets nothing.
- The PC still works offline. The function matters only when the PC pushes.

### 4.7 The final cloud decision table

Rows are checked **in order**; the first match decides.

**Terms:**
- "Authorised now": the person is ACTIVE and holds the change's permission (050 `record_type_permissions`) at their
  current version.
- "Permitted at the key's version": they held it at `key.permission_version`.
- "Witnessed before T": some checkpoint (or earlier push) received before T covers the change.

| # | Situation | Outcome | Record applied? | Original kept? | Who sees / resolves | New change id needed? |
|---|---|---|---|---|---|---|
| 1 | Same change id already decided (retry, lost reply) | The **stored answer** returned, `duplicate: true` (054) | As before | Yes (unchanged) | As before | No |
| 2 | Change id already used for a **different** record | **Rejected** `CHANGE_ID_REUSED`. The first record stands. | No | The first is; the second body is **not stored** (its id is taken). The refusal goes into the device's push log. | Administrators (push log) | Yes |
| 3 | **Invalid signature**: unknown key, key not this person or device, unsupported algorithm, signature does not verify against the **registered public key**, malformed fields | **Rejected** `BAD_SIGNATURE` | No | Yes (`record_conflicts`; person recorded as claimed, in `detail`) | Administrators only; drop with reason | Yes, if redone |
| 4 | **Broken chain**: gap, rewind, fork, a chain that contradicts a checkpoint, a key already marked forked | **Rejected** `CHAIN_BROKEN`; the device is flagged | No | Yes | Administrators only | Yes |
| 5 | **Online-only type** (`CASH_VOUCHER`, 4.10) arriving through the offline queue | **Rejected** `ONLINE_REQUIRED` (once enforcement is on, 4.10) | No | Yes | The person and administrators; redone online | Yes |
| 6 | **Permission absent at the key's version** (never authorised) | **Rejected** `NOT_PERMITTED` | No | Yes | Administrators (and the person, if still active) | Yes |
| 7 | Authority lost (not authorised now, or the key has a security retirement), and **witnessed before R** | **Accepted and flagged** `PROVEN_BEFORE_REMOVAL`, then row 10 | Yes, if row 10 passes | Yes | Administrators: acknowledge, or cancel by a new change | No |
| 8 | Authority lost, **not witnessed before R** | **Administrator review** `UNPROVEN_TIMING` (O1). Never applied. | **No** | Yes, with evidence: last checkpoint before R, R, retirement reason | **Administrators only**; redo (new change) or drop with reason | Yes (redo) |
| 9 | **Checkpoint evidence missing** in the row 7 or 8 situation | Same as 8: `UNPROVEN_TIMING` | No | Yes | Administrators only | Yes |
| 10 | Passed rows 1–7 or 11–13, but the **base revision is behind** the cloud's | **Rejected** `REVISION_CONFLICT` | No | Yes, with both bodies | The person and administrators; redo on the latest | Yes |
| 11 | Authorised now, witnessed before `sign_until` (and before any routine retirement) | **Accepted** | Yes | Yes (`accepted_changes`) | Normal | No |
| 12 | Authorised now, **not** witnessed before `sign_until` or a routine retirement, received **before `expires_at`** | **Accepted and flagged** `SIGNED_LATE` (O2) | Yes | Yes | Administrators: acknowledge, or cancel by a new change | No |
| 13 | Authorised now, not witnessed before `sign_until`, received **after `expires_at`** | **Administrator review** `KEY_EXPIRED` (T5) | No | Yes | Administrators; redo or drop with reason | Yes |
| 14 | **Administrator redo** of any reviewed conflict | A **new change** by the administrator, online, with their key and their current permissions, going through this table (normally row 11). The resolution row is `REDONE`, linking the new change id. | The **new** change only | The original is kept forever, still refused | Administrators | Yes (always) |
| 15 | **Administrator drop** | Resolution `DROPPED`, written reason required (4.9) | No | Yes | Administrators | No |

Notes:
- **Contradictory checkpoint evidence** (a head the pushed chain does not reach, or two heads for one counter) is
  row 4, never row 9.
- **A claimed time** outside [key registered, receipt] adds a `CLOCK_IMPLAUSIBLE` flag to any accepted change. It never
  changes an outcome.
- **Rows 7, 8 and 9 come before row 10**, so a revoked person's unwitnessed change is reported as `UNPROVEN_TIMING`
  even if it also conflicts. The revision check runs on everything that would be applied.
- **Lost and later regained:** a person who is authorised now and was at the key's version takes row 11 or 12, even
  if they lost the permission for a while in between. An administrator re-granted it.

### 4.8 How outcomes are stored and shown
- **Accepted:** `accepted_changes` (054), `result` holding the answer.
- **Flags:** `accepted_change_flags (change_id, flag, evidence jsonb, flagged_at)` and
  `accepted_change_flag_reviews (change_id, flag, reviewed_by_person, outcome ACKNOWLEDGED, note, reviewed_at)`.
  Both are append-only, in the 054 style.
  - Flags: `PROVEN_BEFORE_REMOVAL`, `SIGNED_LATE`, `CLOCK_IMPLAUSIBLE`.
  - `SIGNED_LATE` evidence: key id, `registered_at`, `sign_until`, `expires_at`, the last checkpoint before
    `sign_until` (or none), receipt time, claimed time.
- **Presentation (3f):**
  - Administrators see a "Flagged changes" list (newest first, filter by flag, person, PC), each linking to the
    document.
  - The document itself shows a non-colour marker with text, e.g. "Signed late: made offline after this person's
    signing key lapsed" (R18).
  - Acknowledging records who checked it.
  - Cancelling the document is an ordinary new change by an administrator.
- **Refused:** `record_conflicts` (054) with reasons widened (8.1):
  - the original four: `REVISION_CONFLICT`, `NOT_PERMITTED`, `BAD_SIGNATURE`, `NAME_TAKEN`;
  - new: `UNPROVEN_TIMING`, `CHAIN_BROKEN`, `ONLINE_REQUIRED`, `KEY_EXPIRED`.

### 4.9 The administrators' review (O1) and resolution
- **Kept whole:**
  - the attempted body and the record's body at the cloud;
  - the person, the PC and the key;
  - the key's version;
  - the evidence (last checkpoint before R, R, retirement reason).

  It is append-only, never edited or deleted (054, proven on TEST).
- **Who sees what:**
  - `UNPROVEN_TIMING`, `BAD_SIGNATURE`, `CHAIN_BROKEN` and `KEY_EXPIRED`: administrators only.
  - `REVISION_CONFLICT`, `ONLINE_REQUIRED` and `NOT_PERMITTED`: also the person who made it, while they are active.
- **Redo (`REDONE`):**
  - The administrator opens the original and makes the same or a corrected change **online**.
  - It gets a new change id and is signed with the administrator's own key.
  - It is checked against the administrator's current permissions and the record's current revision, through 4.7.
  - Only after the new change is accepted, `resolve_record_conflict` writes the resolution:
    `resolved_by_person` = the administrator, `redo_change_id` = the new change.
  - The new change's acting person is the **administrator**. The revoked person appears only as the author of the
    refused original. Nothing re-attributes the redo or marks the original as accepted.
- **Drop (`DROPPED`):** an administrator, online, with a **written reason** (enforcement below). The original stays.
- **Nothing settles itself:** no timer, sync, migration or rule writes a resolution.
- **Enforcing the written reason.** 054 today: `note` may be null, at most 500 characters. Local 136 has no note
  column. Future enforcement, in three layers:
  1. **Cloud migration (055):** a check on `record_conflict_resolutions`. When `outcome = 'DROPPED'`, `note` must be
     non-null with a trimmed length of 10 to 500 characters. When `REDONE`, `note` stays optional.
     - The table is empty on TEST and absent on Production, so the check validates at once.
     - 055's down removes only this check.
     - 054 itself is **not** edited: it stays as rehearsed on TEST.
  2. **API:** `resolve_record_conflict` (administrator-only, online, under its own lock) refuses a drop with a missing
     or short reason. It returns a refusal code (`DROP_REASON_REQUIRED`) with a message that says what to write.
  3. **Local (137):** the local `record_conflicts` gains `resolution_note`. SQLite cannot change a CHECK in place, so
     137 **rebuilds** the table (copy, swap, recreate indexes and the guards installed at opening) with:
     - DROPPED requires a note of 10–500 trimmed characters;
     - the widened reason list.

     The table is empty everywhere (nothing fills it before 3b).
  4. **The domain constants** (`CONFLICT_REASON`, `CONFLICT_RESOLUTION`) and their equality test follow 055 and 137.

### 4.10 Online-only money operations (O3)

**What O3 covers: the cloud record type `CASH_VOUCHER`.** Every payment and receipt in the ERP is a cash voucher.

| Entry point | Code | Operation | Online-only |
|---|---|---|---|
| New cash voucher (receipt or payment, any party including contractors) | `ipc/cash.ts` `createCashVoucher` → `database/cash.ts` | create | **Yes** |
| Edit cash voucher | `ipc/cash.ts` `updateCashVoucher` | change | **Yes** |
| Cancel cash voucher | `ipc/cash.ts` `deleteCashVoucher` (marks CANCELLED) | cancel | **Yes** |
| Next voucher number | `ipc/cash.ts` `getNextCashVoucherNumber` | numbering | **Yes**: the cloud gives the number at save (T7) |
| Idempotent create lookup | `ipc/cash.ts` `findCashVoucherByRequest` | read | Reads stay offline |
| Claim voucher (`voucher_kind = 'CLAIM'`, travels inside `CASH_VOUCHER`) | `ipc/claimVouchers.ts` `createClaimVoucher`; cancelled through `deleteCashVoucher` | create / cancel | **Yes** (T4, approved): same record type, so one rule |

**Not covered (stay offline-capable under 4.7):**
- `SALE_VOUCHER`, `PURCHASE_VOUCHER` and `SALE_RETURN` (no payment fields; their totals are documents, not payments);
- `PARTY_CLAIM`, `PARTY_CLAIM_REQUEST` and `PARTY_CLAIM_REJECTION` (ledger deductions, "moves no stock or cash", 039);
- `EMPLOYEE` and salary changes (no payments recorded);
- the ledger archive import (historic, administrator import);
- every stock, carton, QR, production, store and dispatch record.

**How online-only works:**
1. The screen checks the cloud is reachable and shows a clear "Needs the internet" state otherwise (R12). Nothing is
   queued.
2. Save calls `save_online_record` through the same Edge Function. The change is signed (4.2), checked against
   **current** access (row 11 only, never 7, 8 or 12), given its number, and accepted or refused **before** anything
   is written locally.
3. The local copy is written from the cloud's answer, in one transaction.
4. A lost reply is retried with the same change id (row 1), so it is never saved twice.

**Enforcement order (compatibility):**
- PC1 runs v0.6.26 today and pushes `CASH_VOUCHER` through `push_leased_record`.
- The cloud must keep accepting that until every PC runs a build with the online path.
- Refusing queued `CASH_VOUCHER` (row 5) is switched on later, by a separately authorised step.

### 4.11 Compatibility with LEASE mode
All nine domains stay `LEASE` until a separately authorised stage.
- `push_leased_record` and every lease function stay as they are.
- `push_record_verified` refuses any record whose domain is `LEASE` with `DOMAIN_IN_LEASE_MODE`. Stage 3b can only be
  exercised in a TEST rehearsal that sets a domain to `PERSON` **inside a transaction that is rolled back** (the 054
  rehearsal pattern).
- **Signed stock, carton and QR event pushes** gain signature, key and chain fields as **optional** parameters, as new
  overloads, so old builds keep calling the current signatures.
  - While the domain is `LEASE` they run in **shadow**: the Edge Function verifies, and the verdict is recorded
    (`event_signature_audit`, append-only). The event is never refused for it.
  - Enforcement comes with PERSON mode.
- Checkpoints and key registration work in LEASE mode. They change no write decision.
- `CLOUD_ACCOUNTS_SWITCH_READY` stays `false`. The online sign-in that issues keys is the Stage 2 path, still behind it.

## 5. Alternatives compared (historical rationale kept)

| Approach | Evidence | Forgeable by someone controlling the PC? | Proves "before removal"? | Decision |
|---|---|---|---|---|
| Client timestamp | A claimed time | Yes | No | Informational only |
| Version stamped in the change (docs/57 §10.2) | A claimed version | Yes | No | **Removed** |
| Version bound to the key (docs/62) | The key's registered version | No | No, the key can sign after R | Kept, not enough on its own |
| Short signing life | `sign_until` | Not the bound itself | No, it limits exposure | **Kept: 24 h (O4)** |
| Retire keys on every version rise | Retirement time | No | No for an offline PC | **Kept (4.1.6)** |
| Counter and chain alone | Ordering | It can append new links after the last witnessed one | No | Kept, with checkpoints |
| **Chain plus cloud checkpoints** | Cloud receipt of a head | **No** | **Yes, for witnessed changes** | **Chosen** |
| Server beacons | "Not before T" | It can leave them out | No | Not used |
| TPM-bound keys | Key not exportable | Stops copying, not misuse on the PC | No | **Deferred (O5)** |
| TPM clock or attestation | TPM clock | The clock stops while powered off | **Unsound** | Rejected |
| HMAC, cloud-held secret (051) | Signature | On the PC, same. **At the cloud: anyone who can read the secret can forge any person.** | No | **Rejected (O6)** |
| **Ed25519** | Signature against a registered public key | On the PC, same as HMAC. **At the cloud, no.** | No | **Chosen (O6)** |
| Online-only operations | Live check | No | Not needed | **Money (O3)** |
| A person decides (administrator review) | An audited decision | No | It replaces proof with accountability | **O1** |

## 6. Attack scenarios (all decisions applied)

| # | Scenario | Result | Why |
|---|---|---|---|
| 1a | Authorised offline change; the PC was online for a moment before the removal | **Accepted and flagged** `PROVEN_BEFORE_REMOVAL` (row 7) | Checkpoint before R |
| 1b | Same, but offline from the change until after R | **Administrator review** `UNPROVEN_TIMING` (row 8). Kept. An administrator may redo it under their own name. | No witness. Looks identical to 2. |
| 2 | Access removed, then a new change signed with the kept key | **Administrator review** `UNPROVEN_TIMING`, never applied | Not provable before R. Key validity is irrelevant (O1). |
| 3 | PC clock turned back | No effect on the decision. It may become `SIGNED_LATE` (still authorised) or `UNPROVEN_TIMING` (revoked), plus `CLOCK_IMPLAUSIBLE`. Local offline sign-in is extended, locally only. | Cloud times only |
| 4 | Database restored from an old backup | New changes reuse checkpointed counters, so: **fork, `CHAIN_BROKEN`**. Accepted changes come back as duplicates (row 1). Recovery: online sign-in gives a new key and a new chain. | Chain against witnessed heads |
| 5 | Private key copied to another PC | Pushed from the other PC: **`BAD_SIGNATURE`** (key not this device). Whole PC cloned, both push: **fork, `CHAIN_BROKEN`**, the device flagged. With T3, copying also needs the person's password. | Device binding, chain |
| 6 | Database edited directly after removal | Edits to witnessed changes: **`CHAIN_BROKEN`/`BAD_SIGNATURE`**. New or re-signed unwitnessed changes: **`UNPROVEN_TIMING`**. Unsigned edits: **`BAD_SIGNATURE`**. | Signature and chain |
| 7 | Replay, or change id reused | Identical replay: **stored answer** (row 1). Id reused for another record: **`CHANGE_ID_REUSED`** (row 2). A different message at a used counter: **`CHAIN_BROKEN`**. | 054 (TEST 32/32), chain |
| 8 | Two offline changes on the same revision | The first is accepted. The second is **`REVISION_CONFLICT`**, both bodies kept, redone on the latest. | 054 unique revision, row 10 |
| 9 | Offline past the 24 h signing life | The PC keeps working up to 7 days (its clock). Authorised now, received before `expires_at`: **`SIGNED_LATE`**. Received after `expires_at`, possible only with a cheated clock or a very late push: **`KEY_EXPIRED` review**. Revoked: **`UNPROVEN_TIMING`**. | O2, O4, O1 |
| 10 | Someone with local admin controls the PC | Can use any private key on that PC (T3: only with the person's password), set any time, and rewrite SQLite. **Cannot:** forge checkpoints, sign for people who never signed in there, get a revoked person's unwitnessed change applied, exceed the key's version, or save money offline. While a person **is still authorised**, changes made with their key are accepted as theirs (perhaps `SIGNED_LATE`). | Inherent. Only a witness outside the PC or trusted hardware could do better. |
| 11 | Someone with cloud database or backup access tries to forge a person's change | **Impossible:** no private keys exist at the cloud | O6 |
| 12 | A money voucher made offline | Not possible in the app: the screen needs the internet. A patched client queueing one: **`ONLINE_REQUIRED`** once enforcement is on (4.10). | O3 |

## 7. Failure, recovery and retries

| Situation | Behaviour |
|---|---|
| A push or checkpoint fails (network) | Retried with the same change ids and heads. Idempotent (row 1, checkpoint idempotency). The unwitnessed window grows until a call succeeds. |
| Lost reply after the cloud accepted | Retry gets the stored answer (`duplicate: true`) |
| Crash while signing | Signature and outbox row are one transaction. On the next start the PC checks its chain; a gap means it stops signing with that key and needs an online sign-in. |
| Restore or rollback detected (local counter below the cloud's witnessed counter, learned at the next checkpoint) | The PC erases the key, stops signing, and needs an online sign-in. Unsent changes from the restored copy are pushed and judged by 4.7. |
| Fork | Both kept. Already-accepted changes stand. The rest: `CHAIN_BROKEN`. Device flagged. The key is retired `ADMIN_REVOKED_KEY` when an administrator confirms. |
| Key retired while online | Immediate renewal. Already-signed changes: rows 7, 11 or 12. |
| Signing life passes while offline | The PC keeps signing. Those changes return `SIGNED_LATE` when pushed (person still authorised). At 7 days (its clock) it stops and asks for an online sign-in. |
| Renewal fails (online, but cloud error) | The old key signs until `sign_until`; then as above |
| Edge Function unavailable | Pushes and online money saves wait. Offline work continues (except money). Nothing is accepted without verification. |
| Evidence missing: an old build sends a change without a v2 signature | LEASE domain: lease rules, as today. PERSON domain: `BAD_SIGNATURE`. |
| Evidence contradictory | `CHAIN_BROKEN`, kept with both bodies |
| Cloud clock wrong | Every trusted time depends on it. Operational assumption (managed Postgres, NTP). |
| An administrator's redo is itself refused (e.g. revision moved again) | The conflict stays open. The administrator redoes on the latest. Nothing settles automatically. |

## 8. Stage 3b scope (requirements, not built)

### 8.1 Cloud migration (about 055), TEST first
1. **Permission history:** `person_permission_history`, filled under the 048 lock by every function or trigger that
   raises `permission_version`, with first rows for existing people.
2. **Ed25519 keys:** `person_signing_keys` (4.1.3), `register_signing_key` (proof of possession; device login only;
   life from a cloud setting, capped at 7 days), `renew_signing_key` (person token).
3. **Retirement on every version rise** (4.1.4, 4.1.6). 051's trigger widened to every security reason.
4. **Chain state per key** (highest accepted counter and link hash), and `change_checkpoints` with
   `checkpoint_chain_head` (signed, device-bound, idempotent, fork- and rewind-refusing).
5. **`push_record_verified`:** service role only. Implements 4.7 in one transaction through `accept_change_once` and
   `record_conflict_once`. Refuses LEASE domains (4.11).
6. **`save_online_record`:** service role only. Current-access rule. Cloud number at save (T7).
7. **Flags:** `accepted_change_flags`, `accepted_change_flag_reviews` (append-only).
8. **Reasons:** `record_conflicts` widened to the eight reasons of 4.8.
9. **Written drop reason:** the `record_conflict_resolutions` check and `resolve_record_conflict` (4.9).
10. **Signed event pushes:** stock, carton and QR pushes gain optional signature parameters as new overloads. Shadow
    verdicts go to `event_signature_audit`.
11. **HMAC retirement:**
    - `issue_person_session_key` stops issuing secrets, and sign-in answers stop carrying `sessionKey`.
    - `person_session_keys` and `verify_record_signature` are kept read-only for history, then dropped once confirmed
      unused.
    - 051 is on TEST only; Production has none of 047–054.
12. **Down file:** refuses while any key, checkpoint, flag or new-reason conflict exists, like 054.

### 8.2 Edge Function (T1)
`push` (record, event and online-save routes):
- device JWT in, and Ed25519 verification with WebCrypto;
- the service role server-side only;
- calls the service-role SQL functions;
- no business decisions of its own.

Deploying it needs its own authorisation.

### 8.3 Local (about 137) and app (3c and 3b client)
- **Outbox:** gains `key_id`, `algorithm`, `counter`, `prev_hash`, `link_hash`, `signature`, `claimed_at`. Chain state
  per key. Signing in the same transaction as queuing.
- **`record_conflicts` rebuilt** with `resolution_note` and the new reasons (4.9).
- **Main process:** Ed25519 key generation, storage (password wrap plus DPAPI, T3), registration, renewal, erasure on
  revocation or restore. The renderer never touches keys.
- **Checkpoint calls** on the doorbell or heartbeat path.
- **Money screens:** cash voucher and claim voucher (T4) move to the online save, with a "Needs the internet" state.
  Number from the cloud.
- **Replace `recordSignature.ts` (HMAC)** with the Ed25519 v2 module. Remove HMAC parsing from `accountsClient.ts`.

### 8.4 Documentation corrections (made 7 Dec 2026)
Each earlier passage is kept as history, with a dated pointer to this document.

| Document | Where | Correction |
|---|---|---|
| docs/57 | header | Amendment notice: docs/63 governs signatures, keys, timing and online-only money |
| docs/57 | §3 diagram | The change is signed (key, chain), not stamped with a version. Verification and decision point here. |
| docs/57 | §7 | Cash vouchers (claim vouchers included) need the internet. Offline work continues past 24 hours as `SIGNED_LATE`. |
| docs/57 | §10.1–10.2 | Superseded notice. The stamped-version rule is withdrawn. |
| docs/57 | §13 | 051 replaced by Ed25519 keys, history and checkpoints. Shadow-signed event pushes. New functions. The outbox carries no version. Password-wrapped private key. |
| docs/57 | §17 D6, U1 | D6 refined (O1 Strict). U1 decided as Ed25519. |
| docs/58 | U1, risk 14 | Superseded by Ed25519. The readable-secret risk is removed at the root. |
| docs/61 | built list, "not built" | 051 HMAC to be replaced. D6 decided. Ed25519 private-key storage. |
| docs/62 | D6 section | Superseded notice, with the reason (a kept key can append changes after the last witnessed one) |

### 8.5 Required tests (before any TEST application)
- **Ed25519:** cross-checked between the PC and the Edge Function with published RFC 8032 test vectors. Rejection of a
  wrong key, wrong device, wrong algorithm, and a tampered field (one per field).
- **Proof of possession:** refusal of a registration without it. Cap at 7 days.
- **Chain:** gap, rewind, fork, replay, crash between sign and store, restore detection.
- **Checkpoints:** idempotent, fork, rewind, wrong device, unsigned.
- **Decision table:** every row 1–15 with fixed cloud times, including:
  - rows 7, 8 and 9 for a revoked person (key still within `sign_until`) — **row 8 must hold despite a valid, unexpired
    key**;
  - row 12 versus row 8 for the same evidence and a different authority state;
  - row 13 after 7 days;
  - row 10 ordering after 7, 11 and 12.
- **Permission history:** every path that raises the version writes history and retires keys, under the lock (with
  concurrency, as in 048's tests).
- **Resolution:** redo is a new change by the administrator; the original is unchanged; a drop without, or with a
  short, reason is refused at the API **and** by the constraint; no automatic settlement path exists (static test, like
  `stage3aWritePath.test.ts`).
- **Money:** no cash voucher can be queued offline (the app refuses, and the cloud row 5 once enforced); a lost reply
  is not saved twice; number allocation.
- **LEASE compatibility:**
  - all nine domains stay `LEASE`;
  - `push_leased_record` is byte-for-byte unchanged (fingerprint of its definition);
  - old event-push signatures still work;
  - shadow verification never refuses;
  - `CLOUD_ACCOUNTS_SWITCH_READY` is false.
- **Local 137:** up and down, an empty-table rebuild, guards restored on opening, vocabulary equal to 055.
- **TEST rehearsal pattern (as 054):** apply, rehearse in a raising transaction, roll back to the exact earlier
  fingerprint, reapply to the exact later one.

### 8.6 Dependencies
1. Stage 3a (`4a433b6`) reviewed and merged. It is unpushed today.
2. The NEVER TWICE fix (`c62ac33`) merged, so the data suite is green.
3. T1–T5 decided (done, 10.4), and the T2 spike passed (done, 10.6).
4. Authorisation to deploy an Edge Function to TEST.
5. Production rollout of Stage 2 (047–053) and 054 is a separate plan. Production has none of them.
6. The O5 hardware assessment is **not** a dependency of 3b.

## 9. Owner decisions: records and rationale

All six were approved by the owner on 7 Dec 2026. The rationale below is kept as it was presented.

### O1: STRICT (approved)
- **Rule:** no automatic acceptance without a witness before removal.
- **Kept whole**, with its evidence.
- **Visible to administrators only.**
- **Redone online** by an administrator under their own identity, current permissions and key, linked to the original.
- **Dropped** only by an administrator with a written reason.
- **Nothing settles automatically.**

Rejected alternative, "bounded": accept and flag automatically within the key's life. It would let a revoked person
forge changes for up to the signing life.

### O2: ACCEPT AND FLAG `SIGNED_LATE` (approved)
- **Condition** (all cloud facts): valid Ed25519 signature against the registered key, an intact chain, the person
  authorised now and at the key's version, no security retirement of the key, not witnessed before `sign_until` (or a
  routine retirement), received before `expires_at`.
- **Result:** applied, with a `SIGNED_LATE` flag and evidence (4.8), listed for administrators.
- **It never applies when access was removed.** That is `UNPROVEN_TIMING` (O1). After `expires_at` it is `KEY_EXPIRED`
  review (T5).

Alternatives considered:
- refusing into review: safest, but routine stock work after every long outage would go to review;
- silent acceptance up to 7 days: makes the signing life meaningless.

### O3: ONLINE-ONLY MONEY (approved)
Cash vouchers, payments and receipts. In this system they are all the `CASH_VOUCHER` record (4.10).
- Scanning, production and dispatch stay offline.
- Operational: PC1 needs the internet to save, edit or cancel a voucher. While it is down, vouchers are recorded on
  paper and entered once online.
- Claim vouchers, inside the same record, are online-only too (T4, approved).

### O4: 24 HOURS (approved)
- A cloud setting, never more than 7 days.
- Under O1 it no longer decides revoked-person changes. It limits stale keys (O2) and copied keys.

### O5: TPM DEFERRED (approved)
**Future assessment, per PC (PC1, PC2, PC3), by the owner or with separate authorisation; not done here:**
1. Is a TPM present and enabled? Is it version 2.0, firmware or discrete?
2. Can a standard Windows user, as the app runs, create and use a **non-exportable** key through the Platform Crypto
   Provider without administrator rights?
3. Are ECDSA P-256 keys supported? (Ed25519 is not, 4.1.7.)
4. What happens to keys after a TPM clear, a BIOS or firmware update, or a Windows reinstall? (They are lost: a new
   key is registered.)
5. Is BitLocker or anything else already using the TPM in a way that would conflict?
6. Does signing latency suit a scan rate of several changes a second?

**Deferral limits:** private keys rest under DPAPI and the person's password (T3). Someone controlling the Windows account or holding local
admin can copy them. Copies are caught only by device binding and forks.

### O6: Ed25519 (approved)
- The private key is made and kept on the PC. The cloud holds public keys only.
- Specified in 4.1–4.2 and 4.6, with the migration away from HMAC in 8.1 step 11 and 8.3.
- **Removes the HMAC shared-secret problem:** under 051, the cloud generated and kept every secret and returned it in
  the sign-in answer, so the cloud, its backups, and that network answer could all forge any person. With Ed25519 the
  cloud cannot sign, and every signature can be re-verified by anyone from the public key.
- **Windows implementation options:**
  - Node's built-in `crypto` Ed25519 in the Electron main process (no new dependency, but it must be confirmed in the
    shipped Electron build, which uses BoringSSL: T2);
  - an audited pure-JavaScript Ed25519 library (a new dependency under R22);
  - not Windows CNG or TPM (no Ed25519, 4.1.7).

## 10. Final decision and implementation readiness

### 10.1 Status
- **O1–O6 are all owner-approved** (7 Dec 2026). They are incorporated consistently above.
- No section proposes:
  - bounded acceptance;
  - a PC-chosen permission version;
  - HMAC for Stage 3b;
  - key validity overriding O1.

### 10.2 D6 verdict: CONDITIONALLY SATISFIED
**What the cloud can prove (cryptographically, plus its own clock):**
- which registered key signed a change (Ed25519 against the registered public key);
- that a chain of changes existed by a checkpoint's receipt time, and that nothing was inserted, removed or reordered
  before it;
- what the person was allowed at the key's version, and when that changed (permission history);
- that no one at the cloud forged a signature (no private keys there).

**What remains impossible without a trusted external witness or trusted hardware:**
- proving that a change made and kept fully offline was made **before** a removal;
- proving any creation time at all;
- stopping someone in control of a PC from signing as a person **who is still authorised**, within that person's key
  life on that PC.

**Therefore:**
- D6 part 2 (refuse the never-authorised) and part 3 (no client-asserted timing) hold **completely**.
- Part 1 holds **automatically** for witnessed changes. For unwitnessed ones it holds through an administrator's
  accountable redo (O1).
- **D6 is not fully guaranteed on an ordinary, compromised, offline Windows PC.** This is the strongest guarantee
  achievable there.

### 10.3 Hardware checks remaining
The O5 TPM assessment (section 9, O5) for PC1, PC2 and PC3. It is not required for Stage 3b.

### 10.4 Technical choices
T1–T5 were **approved by the owner as recommended on 7 Dec 2026**. Approving T1 chooses the design. It does not
authorise deploying anything.

| # | Choice | Status | Decision |
|---|---|---|---|
| T1 | Where Ed25519 is verified | **APPROVED** | A **push Edge Function** (WebCrypto) calling service-role-only SQL. Not pgsodium. **Deploying it, even to TEST, still needs separate authorisation.** |
| T2 | Ed25519 on the PC | **APPROVED; spike PASSED 7 Dec 2026** | Node `crypto` in Electron's main process. **No new dependency** (10.6). |
| T3 | Wrap the private key with the person's password as well as DPAPI | **APPROVED** | Yes. Signing needs the person's password at sign-in. Copying the key file is not enough. |
| T4 | Claim vouchers online-only too | **APPROVED** | Yes. `CASH_VOUCHER` is one online-only type, claim vouchers included (4.10). |
| T5 | Authorised now, unwitnessed, received after the 7-day `expires_at` | **APPROVED** | Administrator review, `KEY_EXPIRED` (4.7 row 13) |
| T6 | Checkpoint frequency | Recommended, not yet approved | Every heartbeat and after each change while online. Tiny payload. |
| T7 | Cash voucher numbers when online-only | Recommended, not yet approved | Cloud-allocated at save. Ties into the 3e numbering design. |
| T8 | When to switch on row 5 (refusing queued cash vouchers) | Recommended, not yet approved | After every PC runs the online-path build. Separately authorised. |

### 10.5 Stage 3b readiness
**READY FOR IMPLEMENTATION PLANNING. NOT READY TO IMPLEMENT.**

Blockers:
1. Authorisation to deploy the push Edge Function to TEST (T1 decided, deployment not authorised).
2. Stage 3a merged, and the NEVER TWICE fix merged (8.6).
3. The documentation corrections in 8.4 agreed.

Cleared: the T2 spike passed (10.6). T6–T8 can be settled during implementation planning. T8 is needed only before
refusing queued cash vouchers.

### 10.6 T2 spike result (7 Dec 2026)

**What ran:**
- A throwaway Electron app in the session scratchpad, not in any worktree.
- It ran in the **main process** of Electron **43.3.0**: the version v0.6.26 ships, Node 24.18.1, BoringSSL (reported
  OpenSSL "0.0.0").
- The binary was the one installed in the Stage 1 worktree, executed read-only, with Electron's data folder in the
  scratchpad.
- The Stage 3a worktree has no Electron binary downloaded.

**Results: 24 of 24 checks passed.**

| Area | Checks |
|---|---|
| RFC 8032 §7.1 tests 1–3 | The public key derived from each seed is correct. The signature is byte-identical. It verifies with the raw 32-byte public key. A flipped signature bit is refused. |
| Keys | `generateKeyPairSync('ed25519')` works. The raw public key is 32 bytes. PKCS#8 is 48 bytes, and it reloads and signs again. |
| The v2 message (4.2), with Urdu text in the body | 64-byte signature. Verifies after reload. **Each of the 11 variable fields, tampered alone, is refused.** Another key's public key refuses it. |
| WebCrypto (what the Edge Function uses, T1) | Ed25519 `verify` in the same process accepts the `node:crypto` signature |
| T3 password wrap | scrypt (N=2^15, r=8, p=1) plus AES-256-GCM wraps and unwraps the PKCS#8. A wrong password cannot unwrap it. safeStorage (DPAPI) is available and round-trips the wrapped key. |
| Speed on this PC | About 45,000 signatures and 24,000 verifications per second. scrypt takes about 118 ms, once per sign-in. |

**Cross-check against a second implementation:** plain Node 24.21.0 with OpenSSL 3.5.8:
- signed the same message with the same seed and produced a **byte-identical signature**;
- verified Electron's signature with both `node:crypto` and **WebCrypto**.

So BoringSSL (PC) and OpenSSL/WebCrypto (verifier) agree.

**Not covered (left for implementation):**
- the Deno runtime of a Supabase Edge Function itself (Deno is not installed here; WebCrypto Ed25519 was checked in
  Node instead);
- a packaged installer build;
- the other PCs.

None of these needs Production, PC or lease access.

---
Files inspected:
- docs: `docs/57-user-owned-responsibilities.md` (§5, §7, §10, §17, §19), `docs/62-stage3a-write-path-foundation.md`;
- cloud migrations: `migrations/supabase/020_cloud_accounts.up.sql`, `028_production_to_cash_records.up.sql`,
  `039_party_claim_records.up.sql`, `047_*`, `048_*`, `050_record_type_permissions.up.sql`,
  `051_person_session_keys.up.sql`, `054_*`;
- sync: `packages/sync/src/recordSignature.ts`, `accountsClient.ts`;
- desktop app: `apps/desktop/src/main/cloudAccounts.ts`, `sessionStore.ts`, `ipc/cash.ts`, `ipc/claimVouchers.ts`,
  `ipc/partyClaims.ts`;
- data: `packages/data/src/database/cash.ts`, `claimVouchers.ts`, `partyClaimPosting.ts`;
- local schema and migrations: `packages/data/src/local-schema.sql` (`sync_outbox`, `cash_vouchers`, `sale_vouchers`,
  `purchase_vouchers`), `migrations/sqlite/127_claim_vouchers.up.sql`, `134_*`, `136_record_conflicts.up.sql`.
