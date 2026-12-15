-- Undo local 139: scan events no longer name a scan they take back. The events themselves are untouched.

DROP INDEX IF EXISTS idx_raw_material_qr_events_reverses;

ALTER TABLE raw_material_qr_events DROP COLUMN reverses_event_id;
