-- Undo local 141: a completed day counts only as itself again. The days and their marks are untouched.

ALTER TABLE production_days DROP COLUMN counts_for_date;
