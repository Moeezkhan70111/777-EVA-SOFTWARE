-- STORE SCAN REVERSALS (owner, 15 Dec 2026: edit and delete of the store's scanned Move In and Move Out receipts, on
-- any date).
--
-- A scan is never rewritten or deleted. It is taken back by a new scan event that undoes it: a STORE_EXIT for a packet
-- scanned in, a STORE_ENTRY for one scanned out, written now, in no session, carrying the machine program stamp of the
-- scan it undoes (so the program's consumption follows, LINE_CONSUMED_SQL). reverses_event_id names the scan it takes
-- back. Every reader that counts scans leaves out a scan that has been taken back and the event that took it back
-- (database/scanReversalSql.ts), and the daily report counts the taking back on the day it was done, on the scan's own
-- side, so an earlier day's report stays as it was.
--
-- The unique index makes taking back the same scan twice impossible, whatever two screens do at once.
-- Scan events stay on the store computer (they do not travel), so there is no cloud migration.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE raw_material_qr_events ADD COLUMN reverses_event_id TEXT REFERENCES raw_material_qr_events(id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_raw_material_qr_events_reverses ON raw_material_qr_events(reverses_event_id) WHERE reverses_event_id IS NOT NULL;
