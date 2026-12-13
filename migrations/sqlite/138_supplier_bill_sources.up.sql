-- PENDING SUPPLIER BILLS (owner, 13 Dec 2026: "there you can see the sessions done by store of suppliers. I click on the
-- session to open that session in purchase bill ... the purchase bill would be automatically made and I will just add
-- the pricing").
--
-- 1. raw_material_receipt_lines: what a receiving session brought in, one row per packet received for the FIRST time
--    (its label was GENERATED, never in the store before). A packet coming home from a section or a machine program is
--    also scanned into a receiving session, but it was already bought, so it is never a line. The row is written with
--    the STORE_ENTRY event that received the packet (appendRawMaterialQrEvent), in the same transaction, and keeps the
--    event's id. The quantity is the event's, in the unit the material is stocked in, which is the unit a purchase bill
--    line is in. Name and unit travel as text, as a hand voucher line's do.
--
--    The session with its lines is one record, RAW_MATERIAL_RECEIVING_SESSION, written by the store computer under the
--    RAW_MATERIAL_STORE lease (cloud 060), so the accounts computer can see it. Session numbers come from each
--    computer's own block (numberRange.ts), so a session from the store never takes a number another computer used.
--
-- 2. purchase_vouchers.source_kind and source_id: the session or store hand voucher (SIV-) a bill was made from. At
--    most one live bill per source (the unique index), so a delivery is never billed twice. A bill deleted is no longer
--    live, and its delivery can be billed again. Bills made by hand before this have no source. A computer on an older
--    release writes an arriving bill without its source and keeps the arrival until it is updated (local 132).
--
-- Lines are filled in for every session already here, so a session still open when this is installed is complete when
-- it travels. A session already closed is not sent: only sessions changed from now on are (the owner chose exact
-- sessions knowing only new ones show).
--
-- (No semicolons in comments: the migration runner splits statements on them.)

CREATE TABLE IF NOT EXISTS raw_material_receipt_lines (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES raw_material_receiving_sessions(id),
  qr_id TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES inventory_items(id),
  item_name TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0),
  unit_code TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rm_receipt_lines_session ON raw_material_receipt_lines(session_id);

INSERT OR IGNORE INTO raw_material_receipt_lines (id, session_id, qr_id, item_id, item_name, quantity, unit_code, received_at)
SELECT e.id, e.session_id, e.qr_id, e.item_id, e.item_display_name, e.quantity, COALESCE(u.code, ''), e.event_ts_local
  FROM raw_material_qr_events e
  JOIN raw_material_receiving_sessions s ON s.id = e.session_id
  JOIN inventory_items i ON i.id = e.item_id
  LEFT JOIN inventory_units u ON u.id = e.unit_id
 WHERE e.event_type = 'STORE_ENTRY'
   AND e.previous_status = 'GENERATED'
   AND e.quantity > 0;

ALTER TABLE purchase_vouchers ADD COLUMN source_kind TEXT CHECK (source_kind IS NULL OR source_kind IN ('RECEIVING_SESSION', 'HAND_VOUCHER'));

ALTER TABLE purchase_vouchers ADD COLUMN source_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_vouchers_one_live_bill_per_source
  ON purchase_vouchers(source_kind, source_id)
  WHERE source_id IS NOT NULL AND deleted_at IS NULL;
