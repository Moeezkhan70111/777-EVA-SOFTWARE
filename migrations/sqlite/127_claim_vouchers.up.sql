-- A CUSTOMER'S CLAIM VOUCHER (owner, 28 Nov 2026: "make claim voucher. make it in the style of cash voucher ... i select
-- article how many pairs and it calculates the claim", (rate - less) x pairs, money only, customers only).
--
--   cash_vouchers.voucher_kind   CASH for money that moved (every voucher made so far), CLAIM for a customer's claim.
--                                A claim is credited like a receipt: its party line holds the claim in
--                                receipt_amount_paisa, so the balance list, the ledger, the credit limit and the
--                                opening figures count it without a change. Cash vouchers and claims share one
--                                voucher book: voucher_number stays unique across both.
--   cash_voucher_claim_items     a claim's lines: the article in one size, the pairs, the pair rate and the less per
--                                pair as they were when the claim was made, and (rate - less) x pairs, all in paisa.
--
-- A child of the CASH_VOUCHER record, so it travels inside it, written where the accounts are (PC1). No cloud change.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

ALTER TABLE cash_vouchers ADD COLUMN voucher_kind TEXT NOT NULL DEFAULT 'CASH' CHECK (voucher_kind IN ('CASH', 'CLAIM'));

CREATE TABLE IF NOT EXISTS cash_voucher_claim_items (
  id TEXT PRIMARY KEY,
  voucher_id TEXT NOT NULL REFERENCES cash_vouchers(id) ON DELETE CASCADE,
  article_size_id TEXT REFERENCES article_sizes(id),
  article TEXT NOT NULL,
  size TEXT NOT NULL,
  pairs INTEGER NOT NULL,
  rate_paisa INTEGER NOT NULL,
  less_paisa INTEGER NOT NULL DEFAULT 0,
  amount_paisa INTEGER NOT NULL,
  position INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  CHECK (pairs > 0),
  CHECK (rate_paisa > 0),
  CHECK (less_paisa >= 0 AND less_paisa < rate_paisa),
  CHECK (amount_paisa = (rate_paisa - less_paisa) * pairs)
);

CREATE INDEX IF NOT EXISTS idx_cash_voucher_claim_items_voucher ON cash_voucher_claim_items(voucher_id, position);

