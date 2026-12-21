-- 143: showroom bills to ledger parties (owner, 20 Dec 2026, docs/65 phase 5).
--
-- A PARTY MAY BUY AT THE SHOWROOM once PC1 ticks it Showroom allowed (parties.showroom_allowed, written where PARTIES is
-- held, travelling with the party record). The showroom's bill then names it (showroom_bills.party_id). Such a bill is
-- ON CREDIT: it goes on the party's one ledger as a sale, with a Showroom badge, and takes no money at the counter. A
-- walk-in bill names no party, as before, and is paid on the spot.
--
-- Older computers drop the two new columns when they receive a row (version-tolerant sync, local 132). party_id has no
-- REFERENCES so that undo can drop it: the data layer checks it names a Showroom-allowed party when the bill is saved.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE parties ADD COLUMN showroom_allowed INTEGER NOT NULL DEFAULT 0 CHECK (showroom_allowed IN (0, 1));

ALTER TABLE showroom_bills ADD COLUMN party_id TEXT;

CREATE INDEX IF NOT EXISTS idx_showroom_bills_party ON showroom_bills(party_id) WHERE party_id IS NOT NULL;
