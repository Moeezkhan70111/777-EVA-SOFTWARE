-- 146: the showroom's cash customer bill (owner, 17 Dec 2026, docs/65 phase 4 step 4.2).
--
-- ONE BILL, ONE STEP (owner, 17 Dec 2026: "our current 100% final system design for a walk in cash customer"). The
-- desk picks articles by size and colour, and saving the bill (SHRMBILL-00001) takes those cartons out of the
-- showroom's stock at once. No gatepass. It touches no ledger: the customer pays cash.
--
-- TWO PARTS. An ITEM is one colour of an article and size, with what the showroom held of it just before: what left
-- the stock. A LINE is one article and size, its cartons the sum of its items, at a rate per pair (NORMAL or B-TYPE)
-- less a less per pair, in paisa: what the bill shows. Colours are never on the bill. The bill keeps the less it was
-- given for every line (each line may differ), what it came to at the rates (gross), the less taken off, and its net.
--
-- A CANCEL NEVER DELETES. A bill is marked cancelled with who, when and why, and its items go back to the showroom by
-- SHOWROOM_SALE_CANCEL movements. The unique index on the events makes a second sale or a second cancel of one item
-- impossible in the database.
--
-- carton_stock_events LEARNS TWO TYPES, SHOWROOM_SALE and SHOWROOM_SALE_CANCEL, always at the showroom, each naming
-- its bill and item. SQLite cannot alter a CHECK, so the table is rebuilt as 145 did, every row copied as it is. Its
-- capture trigger goes with the old table and is put back when the database opens (installCaptureTriggers).
--
-- (No semicolons in comments: the migration runner splits statements on them.)

CREATE TABLE IF NOT EXISTS showroom_bills (
  id TEXT PRIMARY KEY,
  bill_number INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SAVED', 'CANCELLED')),
  business_date TEXT NOT NULL CHECK (length(business_date) = 10),
  customer_name TEXT,
  customer_phone TEXT,
  book_no TEXT,
  -- The less per pair typed once for the whole bill, which every line took unless changed on that line.
  bill_less_per_pair_paisa INTEGER NOT NULL CHECK (bill_less_per_pair_paisa >= 0),
  total_cartons INTEGER NOT NULL CHECK (total_cartons > 0),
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
  -- A saved bill's prices may be edited (owner, 17 Dec 2026): its rates and less, never its cartons. Last edit kept here.
  edit_count INTEGER NOT NULL DEFAULT 0 CHECK (edit_count >= 0),
  edited_by TEXT,
  edited_at TEXT,
  origin_device_id TEXT,
  CHECK (edit_count = 0 OR (edited_by IS NOT NULL AND edited_at IS NOT NULL)),
  CHECK (status <> 'CANCELLED' OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND length(trim(coalesce(cancel_reason, ''))) > 0))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_showroom_bills_number ON showroom_bills(bill_number);

CREATE INDEX IF NOT EXISTS idx_showroom_bills_date ON showroom_bills(business_date);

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

CREATE TABLE IF NOT EXISTS showroom_bill_items (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL REFERENCES showroom_bills(id),
  line_id TEXT NOT NULL REFERENCES showroom_bill_lines(id),
  item_no INTEGER NOT NULL CHECK (item_no > 0),
  product_variant_id TEXT NOT NULL REFERENCES product_variants(id),
  article TEXT NOT NULL,
  size TEXT NOT NULL,
  color TEXT NOT NULL,
  cartons INTEGER NOT NULL CHECK (cartons > 0),
  -- What the showroom held of it just before the bill took it.
  store_quantity_at_creation INTEGER NOT NULL CHECK (store_quantity_at_creation >= cartons),
  UNIQUE (bill_id, item_no),
  UNIQUE (bill_id, product_variant_id)
);

CREATE INDEX IF NOT EXISTS idx_showroom_bill_items_variant ON showroom_bill_items(product_variant_id);

-- PAYMENTS (owner, 17-18 Dec 2026). A bill is paid in one or more ways (CASH, BANK, CHEQUE, ONLINE, CARD), at once or later.
-- Each payment keeps the day it was received and the request it came in by, so a press sent twice takes it once. Cash
-- keeps what was handed over: the rest was change. Each mode keeps the details the factory's cash voucher keeps: a bank
-- transfer its bank / account title, a cheque its bank, number and date, an online transfer who sent it, to whom and its
-- reference number. Bank, cheque and online money is UNCONFIRMED until it is confirmed (showroom_payment_confirmations). A cancelled bill's payments are REFUNDED and a wrong one is
-- REVERSED, each with who, when, the day and why, never deleted. What a bill has taken is never more than its net.
CREATE TABLE IF NOT EXISTS showroom_bill_payments (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL REFERENCES showroom_bills(id),
  payment_no INTEGER NOT NULL CHECK (payment_no > 0),
  request_id TEXT NOT NULL CHECK (length(trim(request_id)) > 0),
  method TEXT NOT NULL CHECK (method IN ('CASH', 'BANK', 'CHEQUE', 'ONLINE', 'CARD', 'REST')),
  amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
  tendered_paisa INTEGER CHECK (tendered_paisa IS NULL OR (method = 'CASH' AND tendered_paisa >= amount_paisa)),
  bank_account_title TEXT,
  cheque_number TEXT,
  cheque_date TEXT CHECK (cheque_date IS NULL OR length(cheque_date) = 10),
  online_from TEXT,
  online_to TEXT,
  reference_no TEXT,
  status TEXT NOT NULL CHECK (status IN ('CONFIRMED', 'UNCONFIRMED', 'REFUNDED', 'REVERSED')),
  -- Whether it was money to be checked when it was received (kept when it is later refunded or reversed).
  needs_confirm INTEGER NOT NULL CHECK (needs_confirm IN (0, 1)),
  business_date TEXT NOT NULL CHECK (length(business_date) = 10),
  received_by TEXT NOT NULL CHECK (length(trim(received_by)) > 0),
  received_at TEXT NOT NULL,
  void_by TEXT,
  void_at TEXT,
  void_date TEXT,
  void_reason TEXT,
  UNIQUE (bill_id, payment_no),
  CHECK (needs_confirm = CASE WHEN method IN ('BANK', 'CHEQUE', 'ONLINE') THEN 1 ELSE 0 END),
  CHECK (method <> 'BANK' OR length(trim(coalesce(bank_account_title, ''))) > 0),
  CHECK (method <> 'CHEQUE' OR length(trim(coalesce(cheque_number, ''))) > 0),
  CHECK (method <> 'ONLINE' OR length(trim(coalesce(reference_no, ''))) > 0),
  CHECK (status <> 'CONFIRMED' OR needs_confirm = 0),
  CHECK (status <> 'UNCONFIRMED' OR needs_confirm = 1),
  CHECK ((status IN ('REFUNDED', 'REVERSED')) = (void_by IS NOT NULL AND void_at IS NOT NULL AND length(coalesce(void_date, '')) = 10
    AND length(trim(coalesce(void_reason, ''))) > 0))
);

CREATE INDEX IF NOT EXISTS idx_showroom_bill_payments_bill ON showroom_bill_payments(bill_id);

CREATE INDEX IF NOT EXISTS idx_showroom_bill_payments_request ON showroom_bill_payments(request_id);

CREATE INDEX IF NOT EXISTS idx_showroom_bill_payments_date ON showroom_bill_payments(business_date);

CREATE INDEX IF NOT EXISTS idx_showroom_bill_payments_void ON showroom_bill_payments(void_date) WHERE void_date IS NOT NULL;

-- AN ONLINE PAYMENT CONFIRMED (owner, 18 Dec 2026: "PC1 can confirm too"). Its own row, named by the payment (the same
-- id), so the showroom's computer and the factory's each write only their own record under their own lease: the
-- showroom's (SHOWROOM_PAYMENT_CONFIRM, SHOWROOM_STOCK) or PC1's (OFFICE_PAYMENT_CONFIRM, ACCOUNTS). Confirmed on
-- both, it is one row either way. The bill is never written from the factory.
CREATE TABLE IF NOT EXISTS showroom_payment_confirmations (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL,
  confirmed_site TEXT NOT NULL CHECK (confirmed_site IN ('SHOWROOM', 'FACTORY')),
  confirmed_by TEXT NOT NULL CHECK (length(trim(confirmed_by)) > 0),
  confirmed_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_showroom_payment_confirmations_bill ON showroom_payment_confirmations(bill_id);

-- THE DAY CLOSED (owner, 17-18 Dec 2026). The cash expected is the opening cash plus the cash the payments of the day
-- brought in, less what went back. The difference is counted minus expected: below 0 is short, above 0 is over. The
-- other figures of the methods are kept as they were. A closed day takes no more money in or out. An administrator may
-- reopen it with a reason: the closing stays, marked reopened, and the day may be closed again.
CREATE TABLE IF NOT EXISTS showroom_day_closings (
  id TEXT PRIMARY KEY,
  business_date TEXT NOT NULL CHECK (length(business_date) = 10),
  opening_cash_paisa INTEGER NOT NULL CHECK (opening_cash_paisa >= 0),
  sales_cash_paisa INTEGER NOT NULL,
  expected_cash_paisa INTEGER NOT NULL CHECK (expected_cash_paisa = opening_cash_paisa + sales_cash_paisa),
  counted_cash_paisa INTEGER NOT NULL CHECK (counted_cash_paisa >= 0),
  difference_paisa INTEGER NOT NULL CHECK (difference_paisa = counted_cash_paisa - expected_cash_paisa),
  bank_paisa INTEGER NOT NULL,
  cheque_paisa INTEGER NOT NULL,
  online_paisa INTEGER NOT NULL,
  card_paisa INTEGER NOT NULL,
  unconfirmed_paisa INTEGER NOT NULL CHECK (unconfirmed_paisa >= 0),
  note TEXT,
  closed_by TEXT NOT NULL CHECK (length(trim(closed_by)) > 0),
  closed_at TEXT NOT NULL,
  reopened_by TEXT,
  reopened_at TEXT,
  reopen_reason TEXT,
  origin_device_id TEXT,
  CHECK ((reopened_at IS NULL) = (reopened_by IS NULL) AND (reopened_at IS NULL) = (reopen_reason IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_showroom_day_closings_open ON showroom_day_closings(business_date) WHERE reopened_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_showroom_day_closings_date ON showroom_day_closings(business_date);

CREATE TABLE carton_stock_events_with_showroom_sales (
  id TEXT PRIMARY KEY,
  product_variant_id TEXT NOT NULL REFERENCES product_variants(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('MANUAL_PRODUCE', 'GATEPASS_ISSUE', 'GATEPASS_CANCEL', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT', 'B_ADJUST_IN', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'B_BILL_RETURN', 'TRANSFER_OUT', 'TRANSFER_IN', 'SHOWROOM_SALE', 'SHOWROOM_SALE_CANCEL')),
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
  showroom_bill_id TEXT,
  showroom_bill_item_id TEXT,
  CHECK (balance_delta = CASE WHEN event_type IN ('GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'TRANSFER_OUT', 'SHOWROOM_SALE') THEN -quantity ELSE quantity END),
  CHECK (event_type NOT IN ('MANUAL_PRODUCE', 'MANUAL_PRODUCTION_VOID') OR manual_production_entry_id IS NOT NULL),
  CHECK (event_type NOT IN ('GATEPASS_ISSUE', 'GATEPASS_CANCEL') OR (gatepass_id IS NOT NULL AND gatepass_line_id IS NOT NULL)),
  CHECK (event_type NOT IN ('CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT', 'B_ADJUST_IN', 'B_ADJUST_OUT') OR (reason IS NOT NULL AND length(trim(reason)) > 0 AND created_by IS NOT NULL)),
  CHECK (event_type NOT IN ('B_BILL_ISSUE', 'B_BILL_RETURN') OR (sale_voucher_id IS NOT NULL AND length(trim(sale_voucher_id)) > 0)),
  CHECK (
    (event_type IN ('TRANSFER_OUT', 'TRANSFER_IN') AND transfer_id IS NOT NULL AND transfer_line_id IS NOT NULL AND transfer_step IS NOT NULL
      AND transfer_direction IS NOT NULL AND transfer_revision IS NOT NULL AND showroom_bill_id IS NULL AND showroom_bill_item_id IS NULL)
    OR (event_type IN ('SHOWROOM_SALE', 'SHOWROOM_SALE_CANCEL') AND location_type = 'SHOWROOM'
      AND showroom_bill_id IS NOT NULL AND showroom_bill_item_id IS NOT NULL AND transfer_id IS NULL AND transfer_line_id IS NULL
      AND transfer_step IS NULL AND transfer_direction IS NULL AND transfer_revision IS NULL)
    OR (event_type NOT IN ('TRANSFER_OUT', 'TRANSFER_IN', 'SHOWROOM_SALE', 'SHOWROOM_SALE_CANCEL') AND location_type = 'WAREHOUSE'
      AND transfer_id IS NULL AND transfer_line_id IS NULL AND transfer_step IS NULL AND transfer_direction IS NULL AND transfer_revision IS NULL
      AND showroom_bill_id IS NULL AND showroom_bill_item_id IS NULL)
  )
);

INSERT INTO carton_stock_events_with_showroom_sales (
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

ALTER TABLE carton_stock_events_with_showroom_sales RENAME TO carton_stock_events;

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

CREATE INDEX IF NOT EXISTS idx_carton_stock_events_showroom_bill ON carton_stock_events(showroom_bill_id) WHERE showroom_bill_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_carton_stock_events_showroom_item_once
  ON carton_stock_events(showroom_bill_item_id, event_type) WHERE showroom_bill_item_id IS NOT NULL;
