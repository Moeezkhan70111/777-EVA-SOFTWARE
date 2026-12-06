-- Stage 3a of user-owned responsibilities (docs/57 section 6.1 and 13, docs/58 Stage 3, docs/62): this computer's copy
-- of the conflicts the cloud kept (cloud 054 record_conflicts), the foundation of each person's Conflicts inbox.
--
--   record_conflicts   one row per conflict, keyed by the cloud's id. Written only from what the cloud sends
--                      (database/recordConflicts.ts, the one writer). Never deleted, and never edited except to
--                      record how it was settled, once. Those two rules are triggers the app installs every time it
--                      opens (installConflictGuards), because the migration runner splits statements on semicolons
--                      and a trigger body cannot be split.
--
-- Nothing fills it yet: the cloud keeps no conflict until Stage 3b's push_record, and nothing reads it to decide a
-- write. Leases still decide. Empty on every computer after this runs.
-- (No semicolons in comments: the migration runner splits statements on them.)

CREATE TABLE IF NOT EXISTS record_conflicts (
  conflict_id INTEGER PRIMARY KEY CHECK (conflict_id > 0),
  change_id TEXT NOT NULL UNIQUE CHECK (length(change_id) = 36),
  aggregate_type TEXT NOT NULL CHECK (trim(aggregate_type) <> ''),
  record_id TEXT NOT NULL CHECK (trim(record_id) <> ''),
  reason TEXT NOT NULL CHECK (reason IN ('REVISION_CONFLICT', 'NOT_PERMITTED', 'BAD_SIGNATURE', 'NAME_TAKEN')),
  base_revision INTEGER NOT NULL CHECK (base_revision >= 0),
  current_revision INTEGER CHECK (current_revision IS NULL OR current_revision >= 0),
  attempted_body_json TEXT NOT NULL CHECK (json_valid(attempted_body_json)),
  current_body_json TEXT CHECK (current_body_json IS NULL OR json_valid(current_body_json)),
  person_id TEXT,
  device_id TEXT NOT NULL CHECK (trim(device_id) <> ''),
  permission_version INTEGER CHECK (permission_version IS NULL OR permission_version >= 1),
  detail TEXT CHECK (detail IS NULL OR length(detail) <= 500),
  detected_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  resolution TEXT CHECK (resolution IS NULL OR resolution IN ('REDONE', 'DROPPED')),
  resolved_by_person TEXT,
  redo_change_id TEXT,
  resolved_at TEXT,
  CHECK ((resolution IS NULL) = (resolved_by_person IS NULL) AND (resolution IS NULL) = (resolved_at IS NULL)),
  CHECK (CASE WHEN resolution = 'REDONE' THEN redo_change_id IS NOT NULL ELSE redo_change_id IS NULL END)
);

CREATE INDEX IF NOT EXISTS idx_record_conflicts_inbox ON record_conflicts(person_id, resolution, conflict_id);

CREATE INDEX IF NOT EXISTS idx_record_conflicts_record ON record_conflicts(aggregate_type, record_id);
