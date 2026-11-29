-- PICTURES (owner, 29 Nov 2026: "make a card named pictures. inside that make a way to upload an image. set its name. add a
-- search bar ... filters buttons for (With rate, without rate, Posters) ... click on image to magnify it").
--
--   pictures          one picture: its name, its kind (WITH_RATE, WITHOUT_RATE, POSTER), the file's type, size, width and
--                     height and its SHA-256, and where the file and its thumbnail are kept in the cloud's picture store
--                     (cloud 045). Written on the computer that writes Product Master (MASTER_DATA, PC1) and travelling as
--                     the PICTURE leased record to every computer. A picture is removed by marking it (deleted_at),
--                     never by deleting the row.
--   picture_uploads   ON THIS COMPUTER ONLY: which pictures' files it has put in the cloud's store. Never travels.
--
-- The files themselves are kept in the data folder (pictures/) on every computer: the one that added a picture writes
-- them there and uploads them, and every other computer downloads them once its record arrives, so a picture opens
-- offline.
--
-- THE OUTBOX LEARNS ONE TYPE, by the same rebuild as 124. Until cloud 045 is applied a picture waits on PC1 as
-- UNKNOWN_RECORD_TYPE and nothing else is held up.
--
-- (No semicolons in comments: the migration runner splits statements on them.)

CREATE TABLE IF NOT EXISTS pictures (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  sha256 TEXT NOT NULL,
  file_path TEXT NOT NULL,
  thumb_path TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by TEXT,
  origin_device_id TEXT,
  CHECK (TRIM(name) <> ''),
  CHECK (kind IN ('WITH_RATE','WITHOUT_RATE','POSTER')),
  CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  CHECK (size_bytes > 0)
);

CREATE INDEX IF NOT EXISTS idx_pictures_kind ON pictures(kind, created_at);

CREATE TABLE IF NOT EXISTS picture_uploads (
  picture_id TEXT PRIMARY KEY,
  uploaded_at TEXT NOT NULL
);

CREATE TABLE sync_outbox_with_pictures (
  id TEXT PRIMARY KEY,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  lock_token TEXT,
  available_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  transient_attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  lease_epoch INTEGER,
  CHECK (aggregate_type IN (
    'QR_MASTER','PRODUCT_VARIANT','PRODUCTION_EVENT','PRODUCTION_PRODUCED','DISPATCH_EVENT','RETURN_EVENT','PROJECTION',
    'RAW_MATERIAL_QR_BATCH','RAW_MATERIAL_QR',
    'PARTY_GROUP','PARTY','INVENTORY_UNIT','UNIT_LADDER_PRESET','INVENTORY_CATEGORY','INVENTORY_ITEM','WORK_SECTION','MACHINE',
    'STOCK_EVENT','CARTON_STOCK_EVENT',
    'MAIN_GROUP','PRODUCT_GROUP','ARTICLE_SERIES','PRODUCT_TYPE','PRODUCT_SUB_GROUP','ARTICLE_SIZE',
    'MANUAL_PRODUCTION_ENTRY','GATEPASS','SALE_VOUCHER','CASH_VOUCHER',
    'COLOR_TRANSLATION',
    'CARTON_STOCK_ADJUSTMENT',
    'PRODUCTION_DAY',
    'STORE_HAND_VOUCHER',
    'LEDGER_ARCHIVE_STATEMENT','LEDGER_ARCHIVE_ENTRY_PAGE',
    'CUSTOMER_ORDER','GATEPASS_ORDER_ALLOCATION',
    'PARTY_OPENING_BALANCE',
    'PURCHASE_VOUCHER',
    'PARTY_CLAIM_REQUEST','PARTY_CLAIM','PARTY_CLAIM_REJECTION',
    'SALE_RETURN',
    'ARTICLE_COLOR_REQUEST',
    'EMPLOYEE',
    'PICTURE'
  )),
  CHECK (operation IN ('INSERT','UPDATE')),
  CHECK (status IN ('PENDING','IN_FLIGHT','FAILED','DEAD_LETTER','SYNCED'))
);

INSERT INTO sync_outbox_with_pictures (
  id, aggregate_type, aggregate_id, operation, dedupe_key, payload_json,
  status, lock_token, available_at, attempts, transient_attempts, last_error, created_at, updated_at, lease_epoch
)
SELECT
  id, aggregate_type, aggregate_id, operation, dedupe_key, payload_json,
  status, lock_token, available_at, attempts, transient_attempts, last_error, created_at, updated_at, lease_epoch
FROM sync_outbox
ORDER BY rowid;

DROP TABLE sync_outbox;
ALTER TABLE sync_outbox_with_pictures RENAME TO sync_outbox;
CREATE INDEX IF NOT EXISTS idx_sync_outbox_status_available_at ON sync_outbox(status, available_at);
