# 64 — Stage 3b: implementation plan

Status: **PLAN, not started.** 7 Dec 2026. Implements the cloud half of docs/63 (D6, owner decisions O1–O6, T1–T5).
Stage 3b **starts only on the owner's explicit authorisation**, after the gates in §2.

## 1. What 3b delivers, and what it does not

**3b delivers**: everything the cloud needs to judge a signed change by docs/63 §4.7. That is:
- the shared Ed25519 message code;
- the push Edge Function;
- the local tables that will hold the evidence;
- all of it rehearsed on TEST.

**After 3b, nothing in the factory behaves differently:**
- every domain stays `LEASE`;
- no PC signs anything yet;
- `push_leased_record` is unchanged;
- `CLOUD_ACCOUNTS_SWITCH_READY` stays `false`.

| In 3b | Later (docs/62 split) |
|---|---|
| Ed25519 v2 message, signing and verifying module (shared, tested) | 3c: PCs generate, store (password wrap plus DPAPI), register and renew keys; sign queued changes; send checkpoints |
| Cloud: permission history, signing keys and retirement, chains, checkpoints, decision functions, flags, widened reasons, written drop reason, online save, shadow-signed event pushes, HMAC issuance stopped | 3d: cash and claim voucher screens move to the online save; permission guard in shadow |
| Push Edge Function (verify, then call service-role SQL) | 3e: enrolment and number blocks (cloud-issued cash voucher numbers, T7) |
| Local 137: conflicts table rebuilt (note, new reasons), outbox evidence columns, flag copies | 3f: Conflicts, Flagged changes and access screens |
| TEST rehearsals for 055–058 and the Edge Function | Switching any domain to `PERSON`, enforcing row 5 (T8), anything on Production: separately authorised stages |

## 2. Gates before starting

| # | Gate | State |
|---|---|---|
| G1 | Owner decisions O1–O6, T1–T5 | **Done** (7 Dec 2026, docs/63) |
| G2 | T2 Electron Ed25519 spike | **Passed** (docs/63 §10.6) |
| G3 | Documentation corrections (docs/57, 58, 61, 62 point to docs/63) | **Done**, committed with this plan on `feat/stage3-write-path-foundation` |
| G4 | Stage 3a (`feat/stage3-write-path-foundation`) reviewed and merged by PR | Open |
| G5 | NEVER TWICE fix (`fix/ledger-archive-never-twice-crlf`, `c62ac33`) reviewed and merged by PR | Open |
| G6 | **Owner authorises Stage 3b implementation** | Open |
| G7 | **Owner authorises deploying the push Edge Function to TEST** (needed at step 6 only, not to start) | Open |
| G8 | Supabase CLI (or dashboard) access for Edge Function deployment on this machine | Check at step 6. Not checked yet. |

## 3. Where the work happens
- **Branch and worktree:**
  - branch `feat/stage3b-signed-write-path`, from the merge commit of G4 and G5;
  - new worktree `C:/Projects/777-stage3b`.
  - The existing worktrees and stashes are not touched.
- **One commit per step below.** Each step's tests are green before the next step starts.
- **TEST only:** `sadaqjntyvwsoxovlkyb`. Each migration is applied separately, by SQL Editor paste with read-only checks
  in between, exactly as 054 was.

## 4. Steps

### Step 1 — Vocabulary and the v2 message (no database)
- `@erp/domain`:
  - `CONFLICT_REASON` widened: `UNPROVEN_TIMING`, `CHAIN_BROKEN`, `ONLINE_REQUIRED`, `KEY_EXPIRED`;
  - `CHANGE_FLAG` (`PROVEN_BEFORE_REMOVAL`, `SIGNED_LATE`, `CLOCK_IMPLAUSIBLE`);
  - `KEY_RETIREMENT` (routine and security kinds);
  - `ONLINE_ONLY_RECORD_TYPES = [CASH_VOUCHER]`.
- `packages/sync/src/recordSignatureV2.ts`:
  - builds the docs/63 §4.2 message and enforces one line per field;
  - signs and verifies with Ed25519 (`node:crypto`);
  - computes `link_hash`;
  - parses registration answers strictly (R25).
- **Tests:**
  - RFC 8032 vectors 1–3;
  - one tampered-field test per field;
  - wrong key, wrong algorithm;
  - WebCrypto verifies a `node:crypto` signature (the Edge Function's path);
  - the chain helpers: gap, rewind, fork detection.
- `recordSignature.ts` (HMAC) stays for now. It is removed in 3c, when nothing imports it.

### Step 2 — Cloud 055: permission history and signing keys
- `person_permission_history`, with first rows for existing people. Every function or trigger that raises
  `permission_version` writes it in the same transaction and under the 048 lock:
  - 047 `raise_permission_version`, `raise_holders_permission_version`;
  - 048 `admin_change_access`;
  - the status paths.
- `person_signing_keys` (docs/63 §4.1.3), plus:
  - `register_signing_key`: device login only, proof of possession, signing life from a cloud setting capped at 7 days;
  - `renew_signing_key`: person token.
- Retirement on every version rise. 051's trigger widened to the security reasons.
- **HMAC issuance stopped:** `issue_person_token` no longer calls `issue_person_session_key`. `person_session_keys` and
  `verify_record_signature` stay, read-only, until 3c removes their callers.
- **Down:** refuses while any signing key or history row beyond the first rows exists.
- **Problem to solve here:** Postgres cannot check the Ed25519 proof of possession. Options:
  1. registration also goes through the Edge Function, which checks the proof and calls a service-role-only
     `register_signing_key_verified`;
  2. leave the proof to the first signed push.

  **Planned: option 1**, consistent with T1. Step 2 builds the SQL half; step 6 wires the function.

### Step 3 — Cloud 056: chains and checkpoints
- Chain state per key (highest accepted counter, `link_hash`).
- `change_checkpoints`: append-only, fork- and rewind-refusing.
- `checkpoint_chain_head_verified`: service role only. The Edge Function checks the head's signature first.
- **Down:** refuses while any checkpoint exists.

### Step 4 — Cloud 057: the decision functions
- `record_conflicts.reason` widened to eight. `accepted_change_flags` and `accepted_change_flag_reviews`
  (append-only).
- **The written drop reason** (docs/63 §4.9): a check on `record_conflict_resolutions`. DROPPED needs a note of 10–500
  trimmed characters. **054 is not edited.**
- `push_record_verified`: service role only. docs/63 §4.7 rows 1–15 in one transaction, through 054's
  `accept_change_once` and `record_conflict_once`. Refuses `LEASE` domains (`DOMAIN_IN_LEASE_MODE`).
- `save_online_record`: service role only. Current access only. For `ONLINE_ONLY_RECORD_TYPES`. Refuses LEASE domains
  the same way (the online cash path goes live in 3d).
- `resolve_record_conflict`: administrator only, online. REDONE only with an accepted redo change by the same
  administrator. DROPPED only with a reason (`DROP_REASON_REQUIRED`).
- **Down:** refuses while any flag, review, resolution or new-reason conflict exists.

### Step 5 — Cloud 058: signed event pushes, in shadow
- New overloads of `push_stock_event`, `push_carton_stock_event` and the QR pushes, with signature, key and chain
  parameters. The old signatures are unchanged and keep working.
- `event_signature_audit` (append-only): the Edge Function's verdict per event. **Never refuses an event** while the
  domain is `LEASE`.
- A static test proves the old function definitions are byte-identical.

### Step 6 — The push Edge Function (needs G7 to deploy)
- `supabase/functions/push/`: thin routes `record`, `online`, `event`, `checkpoint`, `register`.
  - device JWT in;
  - public key loaded with the service role (a server secret only);
  - WebCrypto Ed25519 verify;
  - then the matching `*_verified` SQL function.
  - **No business decisions in the function.**
- The verify and message code is the step 1 module's logic, kept dependency-free, so it is tested in Node and runs in
  Deno.
- Tests: in Node, the route logic with a fake database. On TEST after deployment, the rehearsal in §6.

### Step 7 — Local 137 and the data layer
- `record_conflicts` **rebuilt**, because SQLite cannot change a CHECK:
  - adds `resolution_note`, with DROPPED requiring 10–500 characters;
  - widens the reasons;
  - guards reinstalled at opening, as 136.
- Outbox and `sync_record_revisions` gain `key_id`, `algorithm`, `counter`, `prev_hash`, `link_hash`, `signature`,
  `claimed_at`, all nullable (nothing signs until 3c).
- A local copy of flags for display (3f).
- `masterCapture` classification for the new tables.
- **Tests:**
  - 137 up and down;
  - a rebuild of an empty table and of a table with rows (rows kept);
  - a database at 136 upgrades through the real runner;
  - the vocabulary is equal to 057.

### Step 8 — Verification and the TEST package
- Full suites:
  - build, domain, application, scanner, data, sync;
  - lint, both typechecks;
  - desktop targeted;
  - the migration chain check (highest 137).
- PGlite rehearsal in the 054 order through 058: each migration twice gives the same fingerprint, each down returns
  the exact earlier fingerprint, and each down refuses when it would lose data.
- A TEST package per migration, as `stage3a-test-package`: preflight, apply, rehearse, roll back, reapply, with hashes.

## 5. Tests that must exist before any TEST application
Every item of docs/63 §8.5. In particular:
- the decision table, rows 1–15, with fixed cloud times;
- **row 8 holding against a valid, unexpired key** (O1 decisive over expiry);
- row 12 against row 8 for the same evidence;
- row 13 after 7 days;
- the redo being a new change by the administrator, with the original untouched;
- a drop refused without a reason, at the API and by the constraint;
- no automatic settlement path (a static test);
- every path that raises the version writes history and retires keys, under concurrency;
- LEASE compatibility:
  - `push_leased_record` and the lease functions are byte-identical;
  - old event-push signatures still work;
  - shadow verification never refuses;
  - all nine domains are `LEASE`.

## 6. TEST rehearsal (after the separate authorisations)
- **Per migration, in order 055 → 058:**
  1. Preflight: the current fingerprint (FP-C after 054).
  2. Apply.
  3. Checks.
  4. Rehearsal: a raising transaction that sets one domain to `PERSON` **inside the transaction only**, which the raise
     rolls back.
  5. Roll back to the exact earlier fingerprint.
  6. Reapply to the exact later fingerprint.
- **Edge Function** (once G7 is given): deploy to TEST, then run an end-to-end rehearsal with a made-up device, person
  and keys, through every route, against the step 4 rows. All of it inside rehearsal transactions, or removed by the
  rehearsal's own refusal.
- **Never:** Production, PC databases, leases, or a domain left in `PERSON`.

## 7. Risks and how the plan meets them
| Risk | Answer |
|---|---|
| Ed25519 in Deno differs from Node | Same WebCrypto API. Step 1 tests WebCrypto in Node. The step 6 rehearsal runs RFC vectors in the deployed function. |
| The Edge Function becomes a second place for business rules | Rule: verification only. Every decision is in the `*_verified` SQL. A static test checks the function has no decision code. |
| The service-role secret leaks from the function | It lives only in the function's server secret (as docs/58 risk 13). No client gets it. The `*_verified` functions grant nothing to client roles. |
| History rows are missed by a path that raises the version | Step 2 tests every path, and a static scan of every `permission_version` write |
| Migrations too large to roll back safely | Four migrations, each with its own down, rehearsal and fingerprint |
| Old builds break | Overloads, nullable columns, LEASE refusal in the new functions, `push_leased_record` byte-identical |

## 8. Authorisations this plan needs, one at a time
1. **G6:** start Stage 3b implementation (steps 1–5, 7, 8; local commits only).
2. **G7:** deploy the push Edge Function to TEST (step 6).
3. Apply 055, 056, 057 and 058 to TEST, each after its package is reviewed (§6).
4. Push and PR for the 3b branch.

Nothing in this plan touches Production, PC databases or leases.

## 9. Done when
- All suites are green.
- 055–058 have been rehearsed on TEST with exact fingerprints; the Edge Function has been rehearsed on TEST.
- docs/63 and this plan are updated with the results.
- The PR is open for review.
- Every domain is still `LEASE`, and `CLOUD_ACCOUNTS_SWITCH_READY` is `false`.
