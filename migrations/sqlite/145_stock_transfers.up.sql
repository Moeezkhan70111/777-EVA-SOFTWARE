-- 145: Stock Transfer between the factory and its showroom (owner, 17 Dec 2026, docs/65 phase 3).
--
-- A TRANSFER IS A DOCUMENT OVER ORDINARY CARTON MOVEMENTS. Sending, editing, cancelling, receiving and settling
-- each record movements on carton_stock_events, the one table the carton figure moves by, worked out by
-- @erp/domain stockTransfer.ts. Cartons pass through TRANSIT (local 144), so every carton is somewhere at every
-- moment. The total of all places changes only by an extra received (up) or a short written off (down).
--
-- carton_stock_events LEARNS TWO TYPES, TRANSFER_OUT and TRANSFER_IN, and three places. A transfer movement
-- names its place (WAREHOUSE, SHOWROOM or TRANSIT), its transfer, its line and its step. Every other movement
-- is still the store's, WAREHOUSE, and names no transfer. A step happens once per line and place: the unique
-- index below makes a second send, reversal, receipt, extra or settlement of one line impossible in the database.
--
-- THE MOVEMENTS ARE THE RECORD OF WHAT HAPPENED AFTER SENDING. What was received, by whom and when, and how a
-- short was settled, are read from the transfer's movements and kept nowhere else. stock_transfers is the
-- sender's document only: its lines, its revision, and whether it was cancelled. Each movement names its
-- transfer's direction and revision too, so the cloud can keep each transfer's steps in order (cloud 064).
--
-- AN EDIT NEVER OVERWRITES. The transfer's revision goes up, the lines of the old revision stay as they were
-- with their send and its reversal, and the new revision's lines are sent afresh. A cancel reverses the current
-- revision. Neither is possible once the transfer is received.
--
-- SQLite cannot alter a CHECK, so carton_stock_events is rebuilt as 103 did. Every row is copied as it is.
-- Nothing refers to it. Its capture trigger goes with the old table and is put back when the database opens
-- (installCaptureTriggers, on every boot).
--
-- (No semicolons in comments: the migration runner splits statements on them.)

CREATE TABLE IF NOT EXISTS stock_transfers (
  id TEXT PRIMARY KEY,
  transfer_number INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('TO_SHOWROOM', 'TO_FACTORY')),
  status TEXT NOT NULL CHECK (status IN ('SENT', 'CANCELLED')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  business_date TEXT NOT NULL CHECK (length(business_date) = 10),
  remarks TEXT,
  sent_by TEXT NOT NULL CHECK (length(trim(sent_by)) > 0),
  sent_at TEXT NOT NULL,
  workstation_code TEXT,
  -- The factory store whose cartons this transfer moves: set when the store is first touched (the send of a
  -- transfer to the showroom, the receipt of a return), so a reversal or a settlement back puts cartons there.
  store_location_id TEXT,
  edited_by TEXT,
  edited_at TEXT,
  cancelled_by TEXT,
  cancelled_at TEXT,
  cancel_reason TEXT,
  origin_device_id TEXT,
  CHECK (status <> 'CANCELLED' OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND length(trim(coalesce(cancel_reason, ''))) > 0))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_transfers_number ON stock_transfers(transfer_number);

CREATE TABLE IF NOT EXISTS stock_transfer_lines (
  id TEXT PRIMARY KEY,
  transfer_id TEXT NOT NULL REFERENCES stock_transfers(id),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  line_no INTEGER NOT NULL CHECK (line_no > 0),
  product_variant_id TEXT NOT NULL REFERENCES product_variants(id),
  article TEXT NOT NULL,
  size TEXT NOT NULL,
  color TEXT NOT NULL,
  cartons_sent INTEGER NOT NULL CHECK (cartons_sent > 0),
  UNIQUE (transfer_id, revision, line_no),
  UNIQUE (transfer_id, revision, product_variant_id)
);

CREATE INDEX IF NOT EXISTS idx_stock_transfer_lines_variant ON stock_transfer_lines(product_variant_id);

CREATE TABLE carton_stock_events_with_transfers (
  id TEXT PRIMARY KEY,
  product_variant_id TEXT NOT NULL REFERENCES product_variants(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('MANUAL_PRODUCE', 'GATEPASS_ISSUE', 'GATEPASS_CANCEL', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT', 'B_ADJUST_IN', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'B_BILL_RETURN', 'TRANSFER_OUT', 'TRANSFER_IN')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  balance_delta INTEGER NOT NULL,
  location_type TEXT NOT NULL CHECK (location_type IN ('WAREHOUSE', 'SHOWROOM', 'TRANSIT')),
  location_id TEXT NOT NULL CHECK (length(trim(location_id)) > 0),
  created_by TEXT,
  created_at TEXT NOT NULL,
  origin_device_id TEXT,
  replicated_at TEXT,
  manual_production_entry_id TEXT,
  gatepass_id TEXT,
  gatepass_line_id TEXT,
  reason TEXT,
  sale_voucher_id TEXT,
  transfer_id TEXT,
  transfer_line_id TEXT,
  transfer_step TEXT CHECK (transfer_step IS NULL OR transfer_step IN ('SEND', 'REVERSE', 'CANCEL', 'RECEIVE', 'EXTRA', 'SETTLE')),
  transfer_direction TEXT CHECK (transfer_direction IS NULL OR transfer_direction IN ('TO_SHOWROOM', 'TO_FACTORY')),
  transfer_revision INTEGER CHECK (transfer_revision IS NULL OR transfer_revision >= 1),
  CHECK (balance_delta = CASE WHEN event_type IN ('GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'TRANSFER_OUT') THEN -quantity ELSE quantity END),
  CHECK (event_type NOT IN ('MANUAL_PRODUCE', 'MANUAL_PRODUCTION_VOID') OR manual_production_entry_id IS NOT NULL),
  CHECK (event_type NOT IN ('GATEPASS_ISSUE', 'GATEPASS_CANCEL') OR (gatepass_id IS NOT NULL AND gatepass_line_id IS NOT NULL)),
  CHECK (event_type NOT IN ('CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT', 'B_ADJUST_IN', 'B_ADJUST_OUT') OR (reason IS NOT NULL AND length(trim(reason)) > 0 AND created_by IS NOT NULL)),
  CHECK (event_type NOT IN ('B_BILL_ISSUE', 'B_BILL_RETURN') OR (sale_voucher_id IS NOT NULL AND length(trim(sale_voucher_id)) > 0)),
  CHECK (
    (event_type IN ('TRANSFER_OUT', 'TRANSFER_IN') AND transfer_id IS NOT NULL AND transfer_line_id IS NOT NULL AND transfer_step IS NOT NULL
      AND transfer_direction IS NOT NULL AND transfer_revision IS NOT NULL)
    OR (event_type NOT IN ('TRANSFER_OUT', 'TRANSFER_IN') AND location_type = 'WAREHOUSE' AND transfer_id IS NULL AND transfer_line_id IS NULL
      AND transfer_step IS NULL AND transfer_direction IS NULL AND transfer_revision IS NULL)
  )
);

INSERT INTO carton_stock_events_with_transfers (
  id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_by, created_at,
  origin_device_id, replicated_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason, sale_voucher_id
)
SELECT
  id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_by, created_at,
  origin_device_id, replicated_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason, sale_voucher_id
FROM carton_stock_events
ORDER BY rowid;

DROP TABLE carton_stock_events;

ALTER TABLE carton_stock_events_with_transfers RENAME TO carton_stock_events;

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_variant ON carton_stock_events(product_variant_id);

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_gatepass ON carton_stock_events(gatepass_id) WHERE gatepass_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_sale_voucher ON carton_stock_events(sale_voucher_id) WHERE sale_voucher_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carton_stock_events_entry_once
  ON carton_stock_events(manual_production_entry_id, event_type) WHERE manual_production_entry_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carton_stock_events_line_once
  ON carton_stock_events(gatepass_line_id, location_id, event_type) WHERE gatepass_line_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_transfer ON carton_stock_events(transfer_id) WHERE transfer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carton_stock_events_transfer_step_once
  ON carton_stock_events(transfer_line_id, transfer_step, location_type) WHERE transfer_line_id IS NOT NULL;
