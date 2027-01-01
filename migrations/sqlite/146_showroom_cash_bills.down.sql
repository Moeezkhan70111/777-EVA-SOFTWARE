-- Undo 146. It fails, changing nothing, while any showroom sale movement exists (the 145 table refuses its type),
-- so no carton a showroom cash bill took is ever dropped from the figure. (No semicolons in comments.)

CREATE TABLE carton_stock_events_without_showroom_sales (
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

INSERT INTO carton_stock_events_without_showroom_sales (
  id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_by, created_at,
  origin_device_id, replicated_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason, sale_voucher_id,
  transfer_id, transfer_line_id, transfer_step, transfer_direction, transfer_revision
)
SELECT
  id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_by, created_at,
  origin_device_id, replicated_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason, sale_voucher_id,
  transfer_id, transfer_line_id, transfer_step, transfer_direction, transfer_revision
FROM carton_stock_events
ORDER BY rowid;

DROP TABLE carton_stock_events;

ALTER TABLE carton_stock_events_without_showroom_sales RENAME TO carton_stock_events;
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

DROP TABLE IF EXISTS showroom_day_closings;

DROP TABLE IF EXISTS showroom_payment_confirmations;

DROP TABLE IF EXISTS showroom_bill_payments;

DROP TABLE IF EXISTS showroom_bill_items;

DROP TABLE IF EXISTS showroom_bill_lines;

DROP TABLE IF EXISTS showroom_bills;
