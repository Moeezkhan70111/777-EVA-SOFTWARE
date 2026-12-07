# 62 — Stage 3a: the write path's foundation

Stage 3a of docs/57 (§6.1, §13, §14) and docs/58 §7. Base: `800057b` (Stage 2 merged). Built on cloud 047–053 and
local 134–135, which stay as written. **Nothing in 3a changes who may write: every domain stays `LEASE`, leases decide,
`CLOUD_ACCOUNTS_SWITCH_READY` stays `false`.**

## What 3a adds

| Where | What | Used by |
|---|---|---|
| Cloud 054 | `accepted_changes`: one row per accepted change, keyed by change id, with the first answer (`result`). Append-only. `unique (aggregate_type, record_id, revision)`. | 3b `push_record` |
| Cloud 054 | `record_conflicts`: one row per refused change (`REVISION_CONFLICT`, `NOT_PERMITTED`, `BAD_SIGNATURE`, `NAME_TAKEN`) with both bodies, person, computer, permission version. Append-only. | 3b, the inbox |
| Cloud 054 | `record_conflict_resolutions`: settled once (`REDONE` with the new change id, or `DROPPED`). Append-only. A conflict is open while it has no row here. | 3d/3f |
| Cloud 054 | `accept_change_once()`, `record_conflict_once()`: idempotent by change id. A retry gets the first answer back (`duplicate: true`). A change id reused for another record is refused (`CHANGE_ID_REUSED`). A change is never both accepted and refused. Owner-only: no client role may call them. | 3b |
| Cloud 054 | `domain_leases.mode` `LEASE`/`PERSON`, default `LEASE`. Nothing sets `PERSON`; nothing reads it yet. `current_leases()` is unchanged. | Stage 6 |
| Local 136 | `record_conflicts`: this computer's copy of the cloud's conflicts, keyed by the cloud's id. Empty. | 3b/3c fill it, 3f shows it |
| `@erp/data` | `recordConflicts.ts`, the table's only writer: `saveReceivedRecordConflict` (same conflict again: nothing changes; a different one under a held id: refused), `resolveRecordConflict` (once), `openRecordConflictsFor(person)` (the inbox), `openRecordConflicts()` (admin). Guard triggers installed on every opening: never deleted, only settled, once. | 3b–3f |
| `@erp/domain` | `CONFLICT_REASON`, `CONFLICT_RESOLUTION`, `DOMAIN_WRITE_MODE`, `isChangeId`. A test holds them equal to 054's and 136's checks. | all |

The local guards are triggers installed at opening (like the capture triggers) because the migration runner splits
statements on semicolons and a trigger body cannot be split.

## Not built, on purpose (later sub-stages)

`push_record` and signature/permission enforcement on pushes (3b); signing queued changes, DPAPI key storage, person
stamping (3c); `save_sent_document`, the permission guard in shadow, U11, U12 (3d); enrolment and number blocks (3e);
the Conflicts, access and linking screens (3f). Nothing calls the 054 helpers or writes local 136 yet.

## Rollback

- **Cloud 054 down** refuses, changing nothing, while any accepted change, conflict or resolution exists, or any domain
  is not `LEASE`. Otherwise it removes everything 054 made. Rehearsed: the fingerprint after down equals the one before 054.
- **Local 136 down** drops the local copy only. The cloud keeps every conflict.

## D6: trustworthy timing evidence for offline changes (requirements for 3b, not built)

> **Superseded 7 Dec 2026 by docs/63**, the final D6 design (owner decisions O1–O6, T1–T5).
>
> The mechanism below is **not sufficient**. A key kept after the removal can append new changes after the last thing
> the cloud saw, so binding the version to the key, a grace period, a counter and a chain together still cannot tell
> them apart. docs/63 adds cloud-witnessed checkpoints and decides:
> - **O1 Strict:** unwitnessed changes by a revoked person go to administrators as `UNPROVEN_TIMING`, never applied;
> - **O2:** `SIGNED_LATE` for people still authorised;
> - **O3:** cash vouchers online-only;
> - **O4:** 24-hour signing life;
> - **O5:** TPM deferred;
> - **O6:** Ed25519.
>
> The text below is kept as the history of the analysis.

**Owner's policy (6 Dec 2026):** a legitimate offline change made while the person held the permission may be
**accepted and flagged** if their access was removed before it synced. A change that was never authorised is
**refused**. A bad or missing signature is **refused**. A revision conflict is **recorded** for resolution. **The client
must not be trusted to invent or manipulate evidence of when an offline change was made.**

### What cannot be trusted
Everything the computer writes: its clock, a "made at" time, the permission version it stamps, and the order it claims.
Someone controlling the computer's Windows account holds the person's session key (docs/57 §10.1) and can sign anything,
with any time. A signature proves *who* (which person's key on which computer), never *when*.

### What can be trusted
Facts the cloud itself recorded, with its own clock, at the moment they happened:
1. **Key issue:** `person_session_keys.issued_at`, `expires_at` (051, issue + 7 days).
2. **Access changes:** every change raises `people.permission_version` (047), recorded at the cloud's time.
3. **Receipt:** the cloud's time when a push arrives.
4. **Order of receipt:** the sequence in which the cloud receives one key's changes.

### Recommended mechanism (3b)
1. **The version comes from the key, not the change.** Record the person's `permission_version` on the key when it is
   issued (new column `person_session_keys.permission_version`). A change signed with key K is judged at **K's
   version**, whatever version it stamps. A stamp that differs from K's is refused as `BAD_SIGNATURE`. A computer cannot
   claim an older version than the one it was issued, because a new key is issued at every online sign-in.
2. **What the person could do at that version:** add `person_permission_history (person_id, permission_version,
   effective_permissions, at)`, written in the same transaction that raises the version (048's single lock). Then "held
   the permission at K's version" is a lookup, not a reconstruction.
3. **The window is the cloud's.** Accept-and-flag only if the cloud **receives** the change before K's `expires_at`
   (plus a small fixed grace for a push in flight, proposed 1 hour). After that, refuse `NOT_PERMITTED`. This bounds
   the exposure from a revoked person's offline computer to at most 7 days after their last online sign-in. It does
   not let the client choose the window.
4. **The order is the cloud's.** Each change carries a per-key counter and the hash of the previous change signed with
   the same key. The cloud refuses a gap, a repeat or a rewind (`BAD_SIGNATURE`). So nothing can be slipped in "before"
   changes already received.
5. **The decision, as data:**

   | At receipt | Result |
   |---|---|
   | Bad, unknown or missing signature, stamp ≠ key's version, chain broken | Refused `BAD_SIGNATURE` |
   | Person holds the permission now | Accepted |
   | Person does not hold it now, did at K's version, received before K's expiry + grace | **Accepted and flagged** "made after access was removed", listed for an admin (D7) |
   | Did not hold it at K's version | Refused `NOT_PERMITTED` (never authorised) |
   | Did at K's version, but received after expiry + grace | Refused `NOT_PERMITTED` |
   | Base revision behind the cloud's | Kept as `REVISION_CONFLICT` |

6. **Claimed times are kept for people, never for decisions.** A change's "made at" is stored and shown, and flagged if
   it falls outside [K.issued_at, receipt], but it never makes a change acceptable.

### The honest limit that remains
Within one key's 7-day window, a computer controlled by someone else can still produce changes that are accepted and
flagged. That is exactly the window the owner's policy accepts, and every one of those changes is flagged for an
administrator, never silent. Shortening the window (a shorter key life) is a setting, not a redesign.

## Verification (6 Dec 2026, worktree `C:/Projects/777-stage3-write-path`)

- PGlite (same migration order as TEST, through 053, then 054): rehearsal 32/32 twice; 054 run twice gives the same
  fingerprint; 054 down returns the exact pre-054 fingerprint; reapply returns the exact post-054 fingerprint; down
  refuses, changing nothing, with an accepted change, a conflict, or a `PERSON` domain present.
- TEST package (`stage3a-test-package/`, not committed): C0 preflight stops unless TEST is exactly FP-B. Not run on
  TEST: that needs its own authorisation.
