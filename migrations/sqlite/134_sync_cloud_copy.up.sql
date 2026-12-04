-- Stage 1 of user-owned responsibilities (docs/57 section 6.1 and 13, docs/58 Stage 1, docs/60): each leased record
-- learns what the CLOUD holds of it, beside what this computer last queued or applied.
--
--   cloud_revision    the revision the cloud is known to hold: written when a revision from another computer is
--                     applied here, and when the cloud accepts this computer's own revision. Null when not known yet
--                     (a revision of it is still waiting in the outbox).
--   cloud_body_state  what is known of that revision's body (packages/data/src/database/cloudCopy.ts):
--                     UNKNOWN (not kept), PRESENT (whole, in cloud_body_json), DELETED (the only state meaning
--                     deletion), INCOMPLETE (from a newer release, missing parts this release cannot hold).
--   cloud_body_json   the body, for PRESENT and INCOMPLETE only.
--
-- Nothing reads these to decide anything yet. Leases still decide who may write, the writer still numbers its
-- revisions, and a refused revision is still a dead letter. Restoring a refused change from this copy is Stage 3.
--
-- Backfill: a record with nothing of it still unsent was last agreed with the cloud at its revision, and its body is not
-- known (UNKNOWN, never DELETED). One with a revision still in the outbox is left unknown, and is learned when that
-- revision is accepted. The unsent records are read ONCE, through the outbox's status index, into one key per record
-- (type and id joined by a colon, which no record type contains), so each record is a single indexed lookup. Not a
-- per-record outbox scan (the outbox keeps every sent event, so it is large), and not a two-column IN, which SQLite
-- checks against a plain list (scripts/bench-migration-134.mjs, docs/60).
--
-- RELEASE ORDER (docs/60): no build without this file may open a database this has run on. 0.6.25 (local 133) ships
-- first, or both ship in one release.
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE sync_record_revisions ADD COLUMN cloud_revision INTEGER CHECK (cloud_revision IS NULL OR cloud_revision > 0);

ALTER TABLE sync_record_revisions ADD COLUMN cloud_body_state TEXT NOT NULL DEFAULT 'UNKNOWN'
  CHECK (cloud_body_state IN ('UNKNOWN', 'PRESENT', 'DELETED', 'INCOMPLETE'));

ALTER TABLE sync_record_revisions ADD COLUMN cloud_body_json TEXT;

UPDATE sync_record_revisions
   SET cloud_revision = revision
 WHERE aggregate_type || ':' || record_id NOT IN (
   SELECT aggregate_type || ':' || aggregate_id FROM sync_outbox
    WHERE status IN ('PENDING', 'IN_FLIGHT', 'FAILED', 'DEAD_LETTER')
 );
