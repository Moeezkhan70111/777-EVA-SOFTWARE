-- Undo local 137: claim lines no longer name their own customer.

ALTER TABLE cash_voucher_claim_items DROP COLUMN party_id;
