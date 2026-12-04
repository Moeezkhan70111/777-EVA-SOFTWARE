-- Undo 133: claim lines lose their description.

ALTER TABLE cash_voucher_claim_items DROP COLUMN description;
