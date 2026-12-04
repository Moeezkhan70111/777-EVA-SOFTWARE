# 60. Stage 1, the sync foundation (local 134)

Stage 1 of user-owned responsibilities (docs/57, docs/58 Stage 1). It prepares the foundation and changes no behaviour:
computer leases still decide who may write, the writer still numbers its revisions, a refused revision is still a dead
letter, and no person-based permission is active. No cloud migration.

## What it adds

| Part | Where |
|---|---|
| Each leased record keeps what the cloud holds of it: `cloud_revision`, `cloud_body_state`, `cloud_body_json` | local 134, `packages/data/src/database/cloudCopy.ts` |
| The body state is one of UNKNOWN (not kept), PRESENT (whole), DELETED (the only state meaning deletion), INCOMPLETE (from a newer release, missing parts this release cannot hold: never the cloud's whole record) | `cloudCopy.ts` |
| The copy is recorded when another computer's revision is applied here, and when the cloud accepts this computer's own (not on SUPERSEDED). Recording only updates an existing row, and only forward. | `leasedRecordContracts.ts`, `drain.ts` |
| A failure recording the copy never cuts a push short: the event stays sent, the copy stays behind, and the pass logs a warning | `drain.ts`, `cloudSyncPass.ts` |
| Account revisions (always from the cloud) keep `cloud_revision` equal to the revision held; their body is not kept (UNKNOWN) | `accounts.ts` |
| Every queued revision carries a change id and a base revision: 0 for a new record, null when the cloud revision is not known, otherwise the cloud revision. Kept in the outbox only: the cloud is sent exactly what it was before. | `masterRecords.ts` |
| U11: creating a work section needs Settings or Raw Material Setup; one material's pack needs Stock | `apps/desktop/src/main/ipc/rawMaterials.ts` |

## Deferred to Stage 3 (docs/58 §7: push_record, conflicts inbox)

These need the cloud to assign revisions, or they would change behaviour under leases, so they are not in Stage 1:

- **One pending change per record**, shown on screen as "not yet sent". Today the outbox can hold several revisions of
  one record, as before.
- **Restoring a refused change from the cloud copy**, and the Conflicts inbox. Today a refused revision is a dead
  letter and the local row keeps the change, as before.
- The cloud assigning revision numbers and checking the base revision.

Before any of these reads the cloud copy, it must treat only PRESENT as a whole record: UNKNOWN and INCOMPLETE are not.

## Release order (required)

The app refuses to open a database migrated past the newest migration it ships
(`ensureDatabaseIsNotNewerThanThisBuild`). So:

1. **0.6.25** (local 133, the claim-voucher description lines) ships first, built without 134. Or 133 and 134 ship
   together in one release.
2. Stage 1 (local 134) ships only in a build that also contains 133.
3. After a PC has opened a build with 134, every later build must contain 134. A 0.6.25 hotfix built from a branch
   without 134 would refuse to start on that PC.

No PC receives 134 before such a build exists. A missing 133 is applied later even after 134 (the runner applies
every file not yet recorded), but the refusal above makes "134 first, then a build without it" unsafe.

## Migration 134's backfill, measured

`scripts/bench-migration-134.mjs` builds a synthetic database in the temp folder (never a PC's, never a copy of one),
migrated the way the app migrates, and times the backfill with its query plan. SQLite 3.53.4 (Node 24), this laptop,
4 December 2026.

| sync_record_revisions | sync_outbox (unsent) | Backfill before the review (per-record outbox scan) | Backfill now |
|---|---|---|---|
| 2,000 | 20,000 (20) | 27,887 ms | 5 ms |
| 4,000 | 40,000 (40) | 115,660 ms | 12 ms |
| 50,000 | 500,000 (500) | not run (about 4 hours by its growth) | 193 ms |
| 100,000 | 1,000,000 (1,000) | not run | 409 ms |
| 200,000 | 2,000,000 (10,000) | not run | 986 ms |

Both give the same result where both ran. The first form scanned the whole outbox once per record (`CORRELATED SCALAR
SUBQUERY` / `SCAN o`): the outbox has no index on type and id, and it keeps every sent event. A two-column `NOT IN` was
tried next and was still superlinear (266 s at 200,000 / 2,000,000), because SQLite checks a row-value list without an
index. The form now in 134 reads the unsent rows once through `idx_sync_outbox_status_available_at` into one key per
record (type, a colon, id: no type contains a colon, so keys cannot collide), and each record is one indexed lookup.

On the Electron build's own runtime (Electron 43.3.0, SQLite 3.53.1), the same synthetic benchmark ran the backfill in
449 ms at 500,000 `sync_record_revisions` rows and 5,000,000 `sync_outbox` rows. This is a synthetic benchmark, not a
measurement of any PC's database: the real size of any PC's tables was not measured, and was left alone on purpose.
