-- Undo local 138: bills no longer name the delivery they were made from, and receiving sessions no longer keep their
-- own lines (the STORE_ENTRY events they came from are untouched).

DROP INDEX IF EXISTS idx_purchase_vouchers_one_live_bill_per_source;

ALTER TABLE purchase_vouchers DROP COLUMN source_id;

ALTER TABLE purchase_vouchers DROP COLUMN source_kind;

DROP INDEX IF EXISTS idx_rm_receipt_lines_session;

DROP TABLE IF EXISTS raw_material_receipt_lines;
