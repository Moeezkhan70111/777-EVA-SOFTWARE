-- 142: the showroom's gatepass and cash bill (owner, 17 Dec 2026, docs/65 phase 4 step 4.2).
--
-- GATEPASS, THEN BILL, as at the factory. The gatepass (SHRMGP-0000001) takes its cartons out of the showroom's stock
-- as it is saved. The bill (SHRMBILL-00001) is made from one gatepass, its lines the gatepass's lines priced, and moves
-- no stock. It touches no ledger: the customer pays cash. A gatepass has at most one live (SAVED) bill: the partial
-- unique index below. A gatepass with a live bill cannot be cancelled (showroomBills.ts checks it).
--
-- THE SAME SHAPE AS THE FACTORY'S (owner, 17 Dec 2026). A gatepass line is one colour of an article and size, with
-- what the showroom held when it was made. A bill line is one article and size, its cartons the gatepass's, at a rate
-- per pair (NORMAL or B-TYPE) less a less per pair, in paisa. The bill keeps what it came to at the rates (gross),
-- the less taken off, and its net. No party and no ledger: the customer pays cash.
--
-- A CANCEL NEVER DELETES. A gatepass or bill is marked cancelled with who, when and why. A cancelled gatepass's lines
-- go back to the showroom by SHOWROOM_GATEPASS_CANCEL movements, and the unique index on the events makes a second issue
-- or a second cancel of one line impossible in the database. A cancelled bill moves nothing: its gatepass may be billed
-- again.
--
-- carton_stock_events LEARNS TWO TYPES, SHOWROOM_GATEPASS_ISSUE and SHOWROOM_GATEPASS_CANCEL, always at the showroom,
-- each naming its gatepass and line. SQLite cannot alter a CHECK, so the table is rebuilt as 141 did, every row copied as it is. Its
-- capture trigger goes with the old table and is put back when the database opens (installCaptureTriggers).
--
-- (No semicolons in comments: the migration runner splits statements on them.)

CREATE TABLE IF NOT EXISTS showroom_gatepasses (
  id TEXT PRIMARY KEY,
  gatepass_number INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SAVED', 'CANCELLED')),
  business_date TEXT NOT NULL CHECK (length(business_date) = 10),
  customer_name TEXT,
  customer_phone TEXT,
  total_cartons INTEGER NOT NULL CHECK (total_cartons > 0),
  remarks TEXT,
  created_by TEXT NOT NULL CHECK (length(trim(created_by)) > 0),
  created_at TEXT NOT NULL,
  workstation_code TEXT,
  cancelled_by TEXT,
  cancelled_at TEXT,
  cancel_reason TEXT,
  origin_device_id TEXT,
  CHECK (status <> 'CANCELLED' OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND length(trim(coalesce(cancel_reason, ''))) > 0))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_showroom_gatepasses_number ON showroom_gatepasses(gatepass_number);

CREATE INDEX IF NOT EXISTS idx_showroom_gatepasses_date ON showroom_gatepasses(business_date);

CREATE TABLE IF NOT EXISTS showroom_gatepass_lines (
  id TEXT PRIMARY KEY,
  gatepass_id TEXT NOT NULL REFERENCES showroom_gatepasses(id),
  line_no INTEGER NOT NULL CHECK (line_no > 0),
  product_variant_id TEXT NOT NULL REFERENCES product_variants(id),
  article TEXT NOT NULL,
  size TEXT NOT NULL,
  color TEXT NOT NULL,
  cartons INTEGER NOT NULL CHECK (cartons > 0),
  -- What the showroom held of it just before the gatepass took it, as a factory gatepass line keeps.
  store_quantity_at_creation INTEGER NOT NULL CHECK (store_quantity_at_creation >= cartons),
  UNIQUE (gatepass_id, line_no),
  UNIQUE (gatepass_id, product_variant_id)
);

CREATE INDEX IF NOT EXISTS idx_showroom_gatepass_lines_variant ON showroom_gatepass_lines(product_variant_id);

CREATE TABLE IF NOT EXISTS showroom_bills (
  id TEXT PRIMARY KEY,
  bill_number INTEGER NOT NULL,
  gatepass_id TEXT NOT NULL REFERENCES showroom_gatepasses(id),
  status TEXT NOT NULL CHECK (status IN ('SAVED', 'CANCELLED')),
  business_date TEXT NOT NULL CHECK (length(business_date) = 10),
  customer_name TEXT,
  customer_phone TEXT,
  book_no TEXT,
  total_pairs INTEGER NOT NULL CHECK (total_pairs > 0),
  gross_paisa INTEGER NOT NULL CHECK (gross_paisa > 0),
  less_paisa INTEGER NOT NULL CHECK (less_paisa >= 0),
  net_paisa INTEGER NOT NULL CHECK (net_paisa >= 0 AND net_paisa = gross_paisa - less_paisa),
  remarks TEXT,
  created_by TEXT NOT NULL CHECK (length(trim(created_by)) > 0),
  created_at TEXT NOT NULL,
  workstation_code TEXT,
  cancelled_by TEXT,
  cancelled_at TEXT,
  cancel_reason TEXT,
  origin_device_id TEXT,
  CHECK (status <> 'CANCELLED' OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND length(trim(coalesce(cancel_reason, ''))) > 0))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_showroom_bills_number ON showroom_bills(bill_number);

CREATE INDEX IF NOT EXISTS idx_showroom_bills_date ON showroom_bills(business_date);

CREATE UNIQUE INDEX IF NOT EXISTS idx_showroom_bills_live_per_gatepass ON showroom_bills(gatepass_id) WHERE status = 'SAVED';

CREATE TABLE IF NOT EXISTS showroom_bill_lines (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL REFERENCES showroom_bills(id),
  line_no INTEGER NOT NULL CHECK (line_no > 0),
  -- The variant the line is priced under (any colour of its article and size), as a factory bill line.
  product_variant_id TEXT NOT NULL REFERENCES product_variants(id),
  article TEXT NOT NULL,
  size TEXT NOT NULL,
  price_type TEXT NOT NULL CHECK (price_type IN ('NORMAL', 'B_TYPE')),
  cartons INTEGER NOT NULL CHECK (cartons > 0),
  pair_rate_paisa INTEGER NOT NULL CHECK (pair_rate_paisa > 0),
  less_per_pair_paisa INTEGER NOT NULL CHECK (less_per_pair_paisa >= 0 AND less_per_pair_paisa <= pair_rate_paisa),
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  net_paisa INTEGER NOT NULL CHECK (net_paisa >= 0 AND net_paisa <= amount_paisa),
  CHECK (price_type = 'NORMAL' OR less_per_pair_paisa = 0),
  UNIQUE (bill_id, line_no),
  UNIQUE (bill_id, article, size)
);

CREATE INDEX IF NOT EXISTS idx_showroom_bill_lines_variant ON showroom_bill_lines(product_variant_id);

CREATE TABLE carton_stock_events_with_showroom_sales (
  id TEXT PRIMARY KEY,
  product_variant_id TEXT NOT NULL REFERENCES product_variants(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('MANUAL_PRODUCE', 'GATEPASS_ISSUE', 'GATEPASS_CANCEL', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT', 'TRANSFER_OUT', 'TRANSFER_IN', 'SHOWROOM_GATEPASS_ISSUE', 'SHOWROOM_GATEPASS_CANCEL')),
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
  transfer_id TEXT,
  transfer_line_id TEXT,
  transfer_step TEXT CHECK (transfer_step IS NULL OR transfer_step IN ('SEND', 'REVERSE', 'CANCEL', 'RECEIVE', 'EXTRA', 'SETTLE')),
  transfer_direction TEXT CHECK (transfer_direction IS NULL OR transfer_direction IN ('TO_SHOWROOM', 'TO_FACTORY')),
  transfer_revision INTEGER CHECK (transfer_revision IS NULL OR transfer_revision >= 1),
  showroom_gatepass_id TEXT,
  showroom_gatepass_line_id TEXT,
  CHECK (balance_delta = CASE WHEN event_type IN ('GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT', 'TRANSFER_OUT', 'SHOWROOM_GATEPASS_ISSUE') THEN -quantity ELSE quantity END),
  CHECK (event_type NOT IN ('MANUAL_PRODUCE', 'MANUAL_PRODUCTION_VOID') OR manual_production_entry_id IS NOT NULL),
  CHECK (event_type NOT IN ('GATEPASS_ISSUE', 'GATEPASS_CANCEL') OR (gatepass_id IS NOT NULL AND gatepass_line_id IS NOT NULL)),
  CHECK (event_type NOT IN ('CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT') OR (reason IS NOT NULL AND length(trim(reason)) > 0 AND created_by IS NOT NULL)),
  CHECK (
    (event_type IN ('TRANSFER_OUT', 'TRANSFER_IN') AND transfer_id IS NOT NULL AND transfer_line_id IS NOT NULL AND transfer_step IS NOT NULL
      AND transfer_direction IS NOT NULL AND transfer_revision IS NOT NULL AND showroom_gatepass_id IS NULL AND showroom_gatepass_line_id IS NULL)
    OR (event_type IN ('SHOWROOM_GATEPASS_ISSUE', 'SHOWROOM_GATEPASS_CANCEL') AND location_type = 'SHOWROOM'
      AND showroom_gatepass_id IS NOT NULL AND showroom_gatepass_line_id IS NOT NULL AND transfer_id IS NULL AND transfer_line_id IS NULL
      AND transfer_step IS NULL AND transfer_direction IS NULL AND transfer_revision IS NULL)
    OR (event_type NOT IN ('TRANSFER_OUT', 'TRANSFER_IN', 'SHOWROOM_GATEPASS_ISSUE', 'SHOWROOM_GATEPASS_CANCEL') AND location_type = 'WAREHOUSE'
      AND transfer_id IS NULL AND transfer_line_id IS NULL AND transfer_step IS NULL AND transfer_direction IS NULL AND transfer_revision IS NULL
      AND showroom_gatepass_id IS NULL AND showroom_gatepass_line_id IS NULL)
  )
);

INSERT INTO carton_stock_events_with_showroom_sales (
  id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_by, created_at,
  origin_device_id, replicated_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason,
  transfer_id, transfer_line_id, transfer_step, transfer_direction, transfer_revision
)
SELECT
  id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_by, created_at,
  origin_device_id, replicated_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason,
  transfer_id, transfer_line_id, transfer_step, transfer_direction, transfer_revision
FROM carton_stock_events
ORDER BY rowid;

DROP TABLE carton_stock_events;

ALTER TABLE carton_stock_events_with_showroom_sales RENAME TO carton_stock_events;

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_variant ON carton_stock_events(product_variant_id);

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_gatepass ON carton_stock_events(gatepass_id) WHERE gatepass_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carton_stock_events_entry_once
  ON carton_stock_events(manual_production_entry_id, event_type) WHERE manual_production_entry_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carton_stock_events_line_once
  ON carton_stock_events(gatepass_line_id, location_id, event_type) WHERE gatepass_line_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_transfer ON carton_stock_events(transfer_id) WHERE transfer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carton_stock_events_transfer_step_once
  ON carton_stock_events(transfer_line_id, transfer_step, location_type) WHERE transfer_line_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_showroom_gatepass ON carton_stock_events(showroom_gatepass_id) WHERE showroom_gatepass_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carton_stock_events_showroom_line_once
  ON carton_stock_events(showroom_gatepass_line_id, event_type) WHERE showroom_gatepass_line_id IS NOT NULL;
