-- ONE CLAIM VOUCHER, MANY CUSTOMERS (owner, 9 Dec 2026: "make it so that multiple parties claim can be entered in single
-- voucher").
--
--   cash_voucher_claim_items.party_id   the customer a claim line is for. Each customer on the voucher has one
--                                       cash_voucher_lines row holding their part of the claim, so every balance and
--                                       ledger counts it unchanged (they read the lines, not the header).
--
-- Every line made so far is for the voucher's one customer, so it takes the header's party. NULL on a line written by an
-- older release means the same thing, and readers fall back to the header.
--
-- A child of the CASH_VOUCHER record, so it travels inside it. A computer on an older release writes the line without
-- its customer and keeps the arrival until it is updated, then writes it whole (local 132). Its balances are right
-- meanwhile: they come from the lines. No cloud change.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE cash_voucher_claim_items ADD COLUMN party_id TEXT REFERENCES parties(id);

UPDATE cash_voucher_claim_items
   SET party_id = (SELECT cv.party_id FROM cash_vouchers cv WHERE cv.id = cash_voucher_claim_items.voucher_id)
 WHERE party_id IS NULL;
