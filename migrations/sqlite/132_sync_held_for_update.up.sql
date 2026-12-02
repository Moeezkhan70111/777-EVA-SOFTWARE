-- CHANGES KEPT UNTIL THIS COMPUTER IS UPDATED (owner, 2 Dec 2026: "i want so that even if my pc1 is on bigger version, the
-- common changes like stock, customer balances and all should be same").
--
--   sync_held_for_update   ON THIS COMPUTER ONLY: an arrival written by a newer release than this one, kept exactly as
--                          it came. Either it was applied in every part this release has (a cash voucher's lines and
--                          amounts) and something newer was left out (a part or a column this release does not have),
--                          or this release cannot read it at all (a kind of record or movement it does not know). Each
--                          time this database's latest migration changes (an update) they are replayed (held_schema
--                          says which it was held under), so they apply whole. A replay never writes
--                          over a newer change of the same record. Never travels.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

CREATE TABLE IF NOT EXISTS sync_held_for_update (
  dedupe_key TEXT PRIMARY KEY,
  seq INTEGER NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  envelope_json TEXT NOT NULL,
  reason TEXT NOT NULL,
  applied_in_part INTEGER NOT NULL CHECK (applied_in_part IN (0, 1)),
  held_schema TEXT NOT NULL,
  held_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sync_held_for_update_seq ON sync_held_for_update(seq);
