-- Undo local 140: Move Out sessions no longer say their kind. The sessions and their scans are untouched.

ALTER TABLE raw_material_issue_sessions DROP COLUMN kind;
