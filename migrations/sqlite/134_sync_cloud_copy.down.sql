-- Undo 134: forget what the cloud is known to hold of each record.

ALTER TABLE sync_record_revisions DROP COLUMN cloud_body_json;

ALTER TABLE sync_record_revisions DROP COLUMN cloud_body_state;

ALTER TABLE sync_record_revisions DROP COLUMN cloud_revision;
