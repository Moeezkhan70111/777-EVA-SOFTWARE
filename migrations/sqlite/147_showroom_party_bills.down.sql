-- Undo 147. It fails, changing nothing, while any showroom bill names a party, so no ledger sale is dropped.
-- (No semicolons in comments.)

CREATE TEMP TABLE undo_143_party_bills (left_count INTEGER NOT NULL CHECK (left_count = 0));
INSERT INTO undo_143_party_bills SELECT COUNT(*) FROM showroom_bills WHERE party_id IS NOT NULL;
DROP TABLE undo_143_party_bills;

DROP INDEX IF EXISTS idx_showroom_bills_party;
ALTER TABLE showroom_bills DROP COLUMN party_id;
ALTER TABLE parties DROP COLUMN showroom_allowed;
