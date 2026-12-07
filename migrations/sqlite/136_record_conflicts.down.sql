-- Undo 136: this computer forgets its copy of the conflicts. The cloud keeps every one (cloud 054, append-only), so
-- nothing is lost there. Its guard triggers go with the table.

DROP TABLE IF EXISTS record_conflicts;
