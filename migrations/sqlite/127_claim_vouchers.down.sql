-- Undo 127: claims and their lines go, and cash vouchers forget their kind. A claim is a voucher like any other, so
-- its party line goes with it and the customer's balance no longer counts it.

DELETE FROM cash_voucher_lines WHERE voucher_id IN (SELECT id FROM cash_vouchers WHERE voucher_kind = 'CLAIM');

DELETE FROM cash_vouchers WHERE voucher_kind = 'CLAIM';

DROP TABLE IF EXISTS cash_voucher_claim_items;

ALTER TABLE cash_vouchers DROP COLUMN voucher_kind;
