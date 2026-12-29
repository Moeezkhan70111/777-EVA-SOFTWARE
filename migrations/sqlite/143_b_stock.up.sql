-- B MAAL HAS ITS OWN STOCK (owner, 29 Dec 2026: "B HAS SEPERATE STOCK. IN CARTON STOCK", "remove the color concept
-- completely from B product. it just have article and qty", per article + size, and a B bill may take it below zero).
--
-- B maal's figure is per article + size, with no colour. Its movements sit on the same append-only table as every
-- carton movement, so they travel, apply once and reconcile the same way, but they never move a colour's figure: the
-- B figure of an article + size is the sum of its B movements (bStock.ts in @erp/data). product_variant_id on a B
-- movement only names the article + size (any colour of it), as a bill line does.
--
--   B_ADJUST_IN    B maal recorded in, with a reason and who (Carton Stock, B Maal, Add B)    +cartons
--   B_ADJUST_OUT   B maal taken out to correct the count, with a reason and who                -cartons
--   B_BILL_ISSUE   a B bill takes its B maal out when saved or a line grows                     -cartons
--   B_BILL_RETURN  it gives back what it stops billing: a line shrinks or goes, or the bill     +cartons
--                  is deleted
--
-- sale_voucher_id is new: the bill a B bill movement belongs to. Required on both bill types, null on everything else.
-- A bill's B maal out is always the sum of its own movements, so an edit moves only the difference.
--
-- They travel under the CARTON_STOCK lease as every carton movement does. The cloud must know them first (cloud
-- migration 070), or it refuses them.
--
-- SQLite cannot alter a CHECK, so the table is rebuilt, as 103 did. Nothing refers to it. The capture trigger goes
-- with the old table and is put back when the database opens (installCaptureTriggers, on every boot).
--
-- (No semicolons in comments: the migration runner splits statements on them.)

CREATE TABLE carton_stock_events_new (
  id TEXT PRIMARY KEY,
  product_variant_id TEXT NOT NULL REFERENCES product_variants(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('MANUAL_PRODUCE', 'GATEPASS_ISSUE', 'GATEPASS_CANCEL', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT', 'B_ADJUST_IN', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'B_BILL_RETURN')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  balance_delta INTEGER NOT NULL,
  location_type TEXT NOT NULL CHECK (location_type = 'WAREHOUSE'),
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
  CHECK (balance_delta = CASE WHEN event_type IN ('GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT', 'B_ADJUST_OUT', 'B_BILL_ISSUE') THEN -quantity ELSE quantity END),
  CHECK (event_type NOT IN ('MANUAL_PRODUCE', 'MANUAL_PRODUCTION_VOID') OR manual_production_entry_id IS NOT NULL),
  CHECK (event_type NOT IN ('GATEPASS_ISSUE', 'GATEPASS_CANCEL') OR (gatepass_id IS NOT NULL AND gatepass_line_id IS NOT NULL)),
  CHECK (event_type NOT IN ('CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT', 'B_ADJUST_IN', 'B_ADJUST_OUT') OR (reason IS NOT NULL AND length(trim(reason)) > 0 AND created_by IS NOT NULL)),
  CHECK (event_type NOT IN ('B_BILL_ISSUE', 'B_BILL_RETURN') OR (sale_voucher_id IS NOT NULL AND length(trim(sale_voucher_id)) > 0))
);

INSERT INTO carton_stock_events_new (
  id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_by, created_at,
  origin_device_id, replicated_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason
)
SELECT
  id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_by, created_at,
  origin_device_id, replicated_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason
FROM carton_stock_events;

DROP TABLE carton_stock_events;

ALTER TABLE carton_stock_events_new RENAME TO carton_stock_events;

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_variant ON carton_stock_events(product_variant_id);

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_gatepass ON carton_stock_events(gatepass_id) WHERE gatepass_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_sale_voucher ON carton_stock_events(sale_voucher_id) WHERE sale_voucher_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carton_stock_events_entry_once
  ON carton_stock_events(manual_production_entry_id, event_type) WHERE manual_production_entry_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carton_stock_events_line_once
  ON carton_stock_events(gatepass_line_id, location_id, event_type) WHERE gatepass_line_id IS NOT NULL;
