-- A CLAIM IN WORDS (owner, 3 Dec 2026: "it is not necessary that claim is always of pairs. sometimes it just requires a
-- manual description").
--
--   cash_voucher_claim_items.description   what was claimed, in the person's own words, on a line that names no
--                                          article. Empty on an article line (every line made so far).
--
-- A described line has no article size, an empty article and size, one "pair" at the amount and no less, so the
-- table's own checks (rate above 0, amount = (rate - less) x pairs) hold for it unchanged.
--
-- A child of the CASH_VOUCHER record, so it travels inside it. A computer on an older release writes the line without
-- its description and keeps the arrival until it is updated, then writes it whole (local 132). No cloud change.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE cash_voucher_claim_items ADD COLUMN description TEXT NOT NULL DEFAULT '';
