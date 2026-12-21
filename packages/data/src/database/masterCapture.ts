// Which master record a write changed -- marked by the database, not remembered by each write path.
//
// Master data replicates whole, by revision (cloud migration 013, docs/37 W.1). To queue a record,
// this computer first has to know it changed. About fifty write paths touch master data, so instead
// of each remembering to say so, a trigger on every master table marks the changed RECORD in
// sync_dirty_records (migration 094), in the same transaction as the write. One builder later
// snapshots each marked record whole and queues it with its next revision.
//
// ONE MAP. MASTER_CAPTURE says, for each master table, which record a row belongs to: a material's
// values and unit steps mark the material, a category's fields and options mark the category. The
// triggers are generated from it, and masterCapture.test.ts fails on any table in the database that
// is neither in it nor classified as not master data -- so a new master table cannot go uncaptured.
//
// WHEN THE TRIGGERS EXIST.
//   * Dropped at the start of every migration run, inside its transaction: no migration fires them,
//     and none trips over a trigger naming a table it is rebuilding.
//   * Installed again after migrations, on every start. A rebuild migration that drops a table (and
//     with it the table's triggers) is repaired the next time the application starts.
//   * Suppressed, inside a transaction, for writes that are not this computer's own changes:
//     applying another computer's revision, and the backfill (withCaptureSuppressed).

import { CARTON_STOCK_EVENT_TYPE, SITE, STOCK_TRANSFER_DIRECTION, TRANSFER_STEP, writerSite } from "@erp/domain";
import { LEASED_AGGREGATE_DOMAIN, SYNC_AGGREGATE, type SyncAggregateType } from "./syncEvents.js";

/** The narrow surface needed: run SQL, read a row, and say whether a transaction is open. */
export interface CaptureHandle {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: Array<string | number | null>): unknown;
    get(...params: Array<string | number | null>): unknown;
    all(...params: Array<string | number | null>): unknown[];
  };
  /** node:sqlite reports it. Used to refuse suppression outside a transaction. */
  readonly isTransaction?: boolean;
}

export interface MasterTableCapture {
  readonly table: string;
  readonly record: SyncAggregateType;
  /** The record's id as SQL over the row; `{row}` is NEW or OLD. Null means "no record" (skipped). */
  readonly recordId: string;
  /**
   * Rows of one table that belong to another record type, written under another lease: SQL over the row, as recordId.
   * A row it is true for is marked as split.record, every other row as record. One trigger, two guarded marks.
   */
  readonly split?: { readonly record: SyncAggregateType; readonly when: string; readonly needsColumn?: string };
}

const ROW = "{row}";

/** True for a transfer movement the showroom writes (@erp/domain writerSite): generated, so the rule lives once. */
const SHOWROOM_WRITES_MOVEMENT = (() => {
  const pairs: string[] = [];
  for (const direction of Object.values(STOCK_TRANSFER_DIRECTION)) {
    const steps = Object.values(TRANSFER_STEP).filter((step) => writerSite(direction, step) === SITE.SHOWROOM);
    pairs.push(`(${ROW}.transfer_direction = '${direction}' AND ${ROW}.transfer_step IN (${steps.map((step) => `'${step}'`).join(", ")}))`);
  }
  // A showroom cash bill's movements are the showroom's own too (local 142).
  pairs.push(`(${ROW}.event_type IN ('${CARTON_STOCK_EVENT_TYPE.SHOWROOM_SALE}', '${CARTON_STOCK_EVENT_TYPE.SHOWROOM_SALE_CANCEL}'))`);
  return `(${pairs.join(" OR ")})`;
})();

/** A Stock Transfer document sent by the showroom: a return, written under the showroom's lease. */
const RETURN_DOCUMENT = (transferId: string): string =>
  `(SELECT direction FROM stock_transfers WHERE id = ${transferId}) = '${STOCK_TRANSFER_DIRECTION.TO_FACTORY}'`;

/**
 * Every master table, and the record each of its rows belongs to. A row of a child table changes
 * its parent record: replication replaces the parent whole, children included.
 */
export const MASTER_CAPTURE: readonly MasterTableCapture[] = [
  { table: "party_groups", record: SYNC_AGGREGATE.PARTY_GROUP, recordId: `${ROW}.id` },
  { table: "parties", record: SYNC_AGGREGATE.PARTY, recordId: `${ROW}.id` },
  // A customer's discount rules are part of the customer (27 Nov 2026).
  { table: "party_product_group_discounts", record: SYNC_AGGREGATE.PARTY, recordId: `${ROW}.party_id` },
  { table: "party_article_series_discounts", record: SYNC_AGGREGATE.PARTY, recordId: `${ROW}.party_id` },
  { table: "party_article_discounts", record: SYNC_AGGREGATE.PARTY, recordId: `${ROW}.party_id` },
  { table: "party_price_range_discounts", record: SYNC_AGGREGATE.PARTY, recordId: `${ROW}.party_id` },
  { table: "inventory_units", record: SYNC_AGGREGATE.INVENTORY_UNIT, recordId: `${ROW}.id` },
  // A conversion is the unit it converts FROM.
  { table: "inventory_unit_conversions", record: SYNC_AGGREGATE.INVENTORY_UNIT, recordId: `${ROW}.from_unit_id` },
  { table: "unit_ladder_presets", record: SYNC_AGGREGATE.UNIT_LADDER_PRESET, recordId: `${ROW}.id` },
  { table: "unit_ladder_preset_steps", record: SYNC_AGGREGATE.UNIT_LADDER_PRESET, recordId: `${ROW}.preset_id` },
  { table: "inventory_categories", record: SYNC_AGGREGATE.INVENTORY_CATEGORY, recordId: `${ROW}.id` },
  { table: "inventory_category_fields", record: SYNC_AGGREGATE.INVENTORY_CATEGORY, recordId: `${ROW}.category_id` },
  // An option belongs to a field, and the field to its category. If the field is already gone (it was
  // deleted first), the field's own trigger has marked the category, and this one marks nothing.
  {
    table: "inventory_category_field_options",
    record: SYNC_AGGREGATE.INVENTORY_CATEGORY,
    recordId: `(SELECT category_id FROM inventory_category_fields WHERE id = ${ROW}.field_id)`,
  },
  { table: "inventory_items", record: SYNC_AGGREGATE.INVENTORY_ITEM, recordId: `${ROW}.id` },
  { table: "inventory_item_values", record: SYNC_AGGREGATE.INVENTORY_ITEM, recordId: `${ROW}.item_id` },
  { table: "inventory_item_unit_steps", record: SYNC_AGGREGATE.INVENTORY_ITEM, recordId: `${ROW}.item_id` },
  { table: "work_sections", record: SYNC_AGGREGATE.WORK_SECTION, recordId: `${ROW}.id` },
  { table: "machines", record: SYNC_AGGREGATE.MACHINE, recordId: `${ROW}.id` },
  // The colour list (docs/45): one row is one record.
  { table: "color_translations", record: SYNC_AGGREGATE.COLOR_TRANSLATION, recordId: `${ROW}.id` },
  // ── The production-to-cash workflow (docs/43). Marked by the database, like the rest. ──
  { table: "main_groups", record: SYNC_AGGREGATE.MAIN_GROUP, recordId: `${ROW}.id` },
  { table: "product_groups", record: SYNC_AGGREGATE.PRODUCT_GROUP, recordId: `${ROW}.id` },
  { table: "article_series", record: SYNC_AGGREGATE.ARTICLE_SERIES, recordId: `${ROW}.id` },
  { table: "product_types", record: SYNC_AGGREGATE.PRODUCT_TYPE, recordId: `${ROW}.id` },
  { table: "product_sub_groups", record: SYNC_AGGREGATE.PRODUCT_SUB_GROUP, recordId: `${ROW}.id` },
  { table: "article_sizes", record: SYNC_AGGREGATE.ARTICLE_SIZE, recordId: `${ROW}.id` },
  // A colour with no product yet (it arrived alone, as PRODUCT_VARIANT) marks nothing: its id is null.
  { table: "product_variants", record: SYNC_AGGREGATE.ARTICLE_SIZE, recordId: `${ROW}.article_size_id` },
  { table: "manual_production_entries", record: SYNC_AGGREGATE.MANUAL_PRODUCTION_ENTRY, recordId: `${ROW}.id` },
  { table: "gatepasses", record: SYNC_AGGREGATE.GATEPASS, recordId: `${ROW}.id` },
  { table: "gatepass_lines", record: SYNC_AGGREGATE.GATEPASS, recordId: `${ROW}.gatepass_id` },
  // What an edited gatepass was before each edit (local migration 118): part of the gatepass record.
  { table: "gatepass_versions", record: SYNC_AGGREGATE.GATEPASS, recordId: `${ROW}.gatepass_id` },
  { table: "sale_vouchers", record: SYNC_AGGREGATE.SALE_VOUCHER, recordId: `${ROW}.id` },
  { table: "sale_voucher_line_items", record: SYNC_AGGREGATE.SALE_VOUCHER, recordId: `${ROW}.voucher_id` },
  { table: "dispatch_sessions", record: SYNC_AGGREGATE.SALE_VOUCHER, recordId: `${ROW}.voucher_id` },
  { table: "cash_vouchers", record: SYNC_AGGREGATE.CASH_VOUCHER, recordId: `${ROW}.id` },
  { table: "cash_voucher_lines", record: SYNC_AGGREGATE.CASH_VOUCHER, recordId: `${ROW}.voucher_id` },
  { table: "cash_voucher_claim_items", record: SYNC_AGGREGATE.CASH_VOUCHER, recordId: `${ROW}.voucher_id` },
  // A Stock Adjustment document and its lines (docs/46): written once, never changed.
  { table: "carton_stock_adjustments", record: SYNC_AGGREGATE.CARTON_STOCK_ADJUSTMENT, recordId: `${ROW}.id` },
  { table: "carton_stock_adjustment_lines", record: SYNC_AGGREGATE.CARTON_STOCK_ADJUSTMENT, recordId: `${ROW}.adjustment_id` },
  // A completed production day (docs/48): one row is one record.
  { table: "production_days", record: SYNC_AGGREGATE.PRODUCTION_DAY, recordId: `${ROW}.id` },
  // A store hand voucher (Move In SIV-, Move Out SOV-) and its lines (docs/49): edited or deleted on its own day, as a new revision.
  { table: "store_hand_vouchers", record: SYNC_AGGREGATE.STORE_HAND_VOUCHER, recordId: `${ROW}.id` },
  { table: "store_hand_voucher_lines", record: SYNC_AGGREGATE.STORE_HAND_VOUCHER, recordId: `${ROW}.voucher_id` },
  // A party's archived statement (docs/50): written once by the import, then only withdrawn. Its rows belong to their
  // PAGE (local 117), so a statement's header and each page of its rows are separate records.
  { table: "ledger_archive_statements", record: SYNC_AGGREGATE.LEDGER_ARCHIVE_STATEMENT, recordId: `${ROW}.id` },
  { table: "ledger_archive_entry_pages", record: SYNC_AGGREGATE.LEDGER_ARCHIVE_ENTRY_PAGE, recordId: `${ROW}.id` },
  { table: "ledger_archive_entries", record: SYNC_AGGREGATE.LEDGER_ARCHIVE_ENTRY_PAGE, recordId: `${ROW}.page_id` },
  // A party's opening balance and its history (docs/53): a posting or reversal is a new revision of the one record.
  { table: "party_opening_balances", record: SYNC_AGGREGATE.PARTY_OPENING_BALANCE, recordId: `${ROW}.id` },
  { table: "party_opening_balance_entries", record: SYNC_AGGREGATE.PARTY_OPENING_BALANCE, recordId: `${ROW}.opening_balance_id` },
  { table: "purchase_vouchers", record: SYNC_AGGREGATE.PURCHASE_VOUCHER, recordId: `${ROW}.id` },
  { table: "purchase_voucher_line_items", record: SYNC_AGGREGATE.PURCHASE_VOUCHER, recordId: `${ROW}.voucher_id` },
  // Claims (docs/55): the store's request, Accounts' claim (posting and reversal are revisions of it) and rejection.
  { table: "party_claim_requests", record: SYNC_AGGREGATE.PARTY_CLAIM_REQUEST, recordId: `${ROW}.id` },
  { table: "party_claims", record: SYNC_AGGREGATE.PARTY_CLAIM, recordId: `${ROW}.id` },
  { table: "party_claim_rejections", record: SYNC_AGGREGATE.PARTY_CLAIM_REJECTION, recordId: `${ROW}.id` },
  // A customer's carton return credit, and its cancellation with its bill (docs/55).
  { table: "sale_returns", record: SYNC_AGGREGATE.SALE_RETURN, recordId: `${ROW}.id` },
  // A customer order and its lines, and one gatepass's allocation against orders and its lines (docs/52).
  { table: "customer_orders", record: SYNC_AGGREGATE.CUSTOMER_ORDER, recordId: `${ROW}.id` },
  { table: "customer_order_lines", record: SYNC_AGGREGATE.CUSTOMER_ORDER, recordId: `${ROW}.order_id` },
  { table: "gatepass_order_allocations", record: SYNC_AGGREGATE.GATEPASS_ORDER_ALLOCATION, recordId: `${ROW}.id` },
  { table: "gatepass_order_allocation_lines", record: SYNC_AGGREGATE.GATEPASS_ORDER_ALLOCATION, recordId: `${ROW}.allocation_id` },
  // A colour asked for in Enter Orders, on the orders computer (articleColorRequests.ts).
  { table: "article_color_requests", record: SYNC_AGGREGATE.ARTICLE_COLOR_REQUEST, recordId: `${ROW}.id` },
  // An employee and their salary (Salaries page).
  { table: "employees", record: SYNC_AGGREGATE.EMPLOYEE, recordId: `${ROW}.id` },
  // Its salary history (local 126): a new line is a new revision of the employee.
  { table: "employee_salary_changes", record: SYNC_AGGREGATE.EMPLOYEE, recordId: `${ROW}.employee_id` },
  // A picture of the Pictures page (local 128).
  { table: "pictures", record: SYNC_AGGREGATE.PICTURE, recordId: `${ROW}.id` },
  // A Raw Material Input session and its first-time packets (local 138): opened, received into and closed at the store.
  { table: "raw_material_receiving_sessions", record: SYNC_AGGREGATE.RAW_MATERIAL_RECEIVING_SESSION, recordId: `${ROW}.id` },
  { table: "raw_material_receipt_lines", record: SYNC_AGGREGATE.RAW_MATERIAL_RECEIVING_SESSION, recordId: `${ROW}.session_id` },
  // A Stock Transfer and its lines (local 141, docs/65): the sender's document. The factory's under its carton lease, a
  // return from the showroom under the showroom's.
  {
    table: "stock_transfers",
    record: SYNC_AGGREGATE.STOCK_TRANSFER,
    recordId: `${ROW}.id`,
    split: { record: SYNC_AGGREGATE.STOCK_RETURN, when: RETURN_DOCUMENT(`${ROW}.id`) },
  },
  {
    table: "stock_transfer_lines",
    record: SYNC_AGGREGATE.STOCK_TRANSFER,
    recordId: `${ROW}.transfer_id`,
    split: { record: SYNC_AGGREGATE.STOCK_RETURN, when: RETURN_DOCUMENT(`${ROW}.transfer_id`) },
  },
  // A showroom cash bill with its lines and items (local 142, docs/65 phase 4): the showroom's alone, under its
  // lease.
    { table: "showroom_bills", record: SYNC_AGGREGATE.SHOWROOM_BILL, recordId: `${ROW}.id` },
  { table: "showroom_bill_lines", record: SYNC_AGGREGATE.SHOWROOM_BILL, recordId: `${ROW}.bill_id` },
  { table: "showroom_bill_items", record: SYNC_AGGREGATE.SHOWROOM_BILL, recordId: `${ROW}.bill_id` },
  { table: "showroom_bill_payments", record: SYNC_AGGREGATE.SHOWROOM_BILL, recordId: `${ROW}.bill_id` },
  { table: "showroom_day_closings", record: SYNC_AGGREGATE.SHOWROOM_DAY_CLOSE, recordId: `${ROW}.id` },
  // An online payment confirmed: the showroom's under its lease, PC1's under the accounts lease (owner, 18 Dec 2026).
  {
    table: "showroom_payment_confirmations",
    record: SYNC_AGGREGATE.SHOWROOM_PAYMENT_CONFIRM,
    recordId: `${ROW}.id`,
    split: { record: SYNC_AGGREGATE.OFFICE_PAYMENT_CONFIRM, when: `${ROW}.confirmed_site = 'FACTORY'` },
  },
];

/**
 * APPEND-ONLY EVENT TABLES, captured the same way but on INSERT only: a new row is a new event to
 * send, once. A stock event is marked under the raw-material store lease, and the builder
 * (stockEventSync.ts) queues it with the change it made to the balance.
 *
 * An UPDATE or DELETE of a stored event is one of the history rewrites of docs/37 W.5 (a unit
 * correction, a material removed for good). Those are not replicated yet, by decision, so they are
 * not captured: sending a rewrite as if it were a new event would move another computer's balance
 * a second time.
 */
export const EVENT_CAPTURE: readonly MasterTableCapture[] = [
  { table: "inventory_stock_events", record: SYNC_AGGREGATE.STOCK_EVENT, recordId: `${ROW}.id` },
  // Never updated or deleted at all: a carton movement is undone by an opposite movement (docs/42).
  // A transfer step the showroom writes goes under the showroom's lease (docs/65 phase 3).
  {
    table: "carton_stock_events",
    record: SYNC_AGGREGATE.CARTON_STOCK_EVENT,
    recordId: `${ROW}.id`,
    // A database from before local 141 has no transfer columns: its movements are all the factory's, unsplit.
    split: { record: SYNC_AGGREGATE.SHOWROOM_STOCK_EVENT, when: SHOWROOM_WRITES_MOVEMENT, needsColumn: "transfer_direction" },
  },
];

/** Every capture trigger's name starts with this, so they can all be found and dropped. */
export const CAPTURE_TRIGGER_PREFIX = "trg_capture_";

const OPERATIONS = [
  { suffix: "ins", event: "INSERT", rows: ["NEW"] },
  { suffix: "upd", event: "UPDATE", rows: ["NEW", "OLD"] },
  { suffix: "del", event: "DELETE", rows: ["OLD"] },
] as const;

export const captureTriggerName = (table: string, suffix: "ins" | "upd" | "del"): string =>
  `${CAPTURE_TRIGGER_PREFIX}${table}_${suffix}`;

/** The marks for one row: one, or with a split, two guarded ones of which exactly one applies. */
function markStatement(capture: MasterTableCapture, row: "NEW" | "OLD"): string {
  const at = (sql: string): string => sql.split(ROW).join(row);
  if (capture.split === undefined) return markOne(capture.record, at(capture.recordId), "1");
  const when = `COALESCE(${at(capture.split.when)}, 0)`;
  return [markOne(capture.record, at(capture.recordId), `NOT ${when}`), markOne(capture.split.record, at(capture.recordId), when)].join("\n  ");
}

/** One mark: the record, the epoch of its lease held now, and when. Coalesced per record. */
function markOne(record: SyncAggregateType, id: string, guard: string): string {
  const domain = LEASED_AGGREGATE_DOMAIN[record] ?? "MASTER_DATA";
  return `INSERT INTO sync_dirty_records (aggregate_type, record_id, lease_epoch, marked_at)
    SELECT '${record}', ${id}, (SELECT epoch FROM sync_domain_leases WHERE domain = '${domain}'),
           strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE ${id} IS NOT NULL AND ${guard}
    ON CONFLICT (aggregate_type, record_id) DO UPDATE SET lease_epoch = excluded.lease_epoch, marked_at = excluded.marked_at;`;
}

/** The three triggers for one master table, as SQL. An update marks both the old and the new record. */
export function captureTriggerSql(capture: MasterTableCapture): string[] {
  return OPERATIONS.map(
    (operation) => `CREATE TRIGGER ${captureTriggerName(capture.table, operation.suffix)}
  AFTER ${operation.event} ON ${capture.table}
  WHEN COALESCE((SELECT suppressed FROM sync_capture WHERE id = 1), 0) = 0
BEGIN
  ${operation.rows.map((row) => markStatement(capture, row)).join("\n  ")}
END`
  );
}

const tableExists = (db: CaptureHandle, table: string): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1").get(table) !== undefined;

/** The one INSERT trigger for an append-only event table, as SQL. */
export function eventCaptureTriggerSql(capture: MasterTableCapture): string {
  return `CREATE TRIGGER ${captureTriggerName(capture.table, "ins")}
  AFTER INSERT ON ${capture.table}
  WHEN COALESCE((SELECT suppressed FROM sync_capture WHERE id = 1), 0) = 0
BEGIN
  ${markStatement(capture, "NEW")}
END`;
}

/** The capture as it fits this database: without its split when the column the split reads is not there yet. */
function splitThatFits(db: CaptureHandle, capture: MasterTableCapture): MasterTableCapture {
  const column = capture.split?.needsColumn;
  if (column === undefined) return capture;
  const columns = db.prepare(`PRAGMA table_info(${capture.table})`).all() as Array<{ name: string }>;
  return columns.some((info) => info.name === column) ? capture : { table: capture.table, record: capture.record, recordId: capture.recordId };
}

/** Drops every capture trigger. Opens no transaction of its own: the migration runner calls it inside its own. */
export function dropCaptureTriggers(db: CaptureHandle): void {
  const triggers = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE ?")
    .all(`${CAPTURE_TRIGGER_PREFIX}%`) as Array<{ name: string }>;
  for (const { name } of triggers) db.exec(`DROP TRIGGER IF EXISTS "${name}"`);
}

/**
 * Replaces every capture trigger with the current definitions, in one transaction. Returns false,
 * with none installed, when the tables they write do not exist yet (before migrations 093 and 094).
 */
export function installCaptureTriggers(db: CaptureHandle): boolean {
  const ready = ["sync_capture", "sync_dirty_records", "sync_domain_leases"].every((table) => tableExists(db, table));
  db.exec("BEGIN IMMEDIATE");
  try {
    dropCaptureTriggers(db);
    if (ready) {
      for (const capture of MASTER_CAPTURE) {
        if (!tableExists(db, capture.table)) continue;
        for (const sql of captureTriggerSql(capture)) db.exec(sql);
      }
      for (const capture of EVENT_CAPTURE) {
        if (tableExists(db, capture.table)) db.exec(eventCaptureTriggerSql(splitThatFits(db, capture)));
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return ready;
}

/**
 * Runs `work` with marking off: for writes that are not this computer's own changes (applying
 * another computer's revision, the backfill). Must be called INSIDE the transaction of those writes,
 * so a crash rolls the switch back with them and it can never be left off.
 */
export function withCaptureSuppressed<T>(db: CaptureHandle, work: () => T): T {
  if (db.isTransaction === false) {
    throw new Error("withCaptureSuppressed must run inside a transaction, so the switch cannot outlive it.");
  }
  db.prepare("UPDATE sync_capture SET suppressed = 1 WHERE id = 1").run();
  try {
    return work();
  } finally {
    db.prepare("UPDATE sync_capture SET suppressed = 0 WHERE id = 1").run();
  }
}
