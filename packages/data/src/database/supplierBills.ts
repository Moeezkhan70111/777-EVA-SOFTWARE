// PENDING SUPPLIER BILLS (owner, 13 Dec 2026, local 138): each delivery the store received from a supplier, waiting for
// Accounts to price it into a purchase bill.
//
//   WRITE  writeReceiptLine         with the STORE_ENTRY that receives a packet for the first time in a session
//   READ   listPendingSupplierBills sessions (RMI-) and hand vouchers in (SIV-) not yet on a live bill
//   READ   supplierBillSource       one delivery: its supplier, day and materials, totalled per material
//   WRITE  createSupplierBill       the bill, its lines taken from the delivery, priced by Accounts
//   WRITE  repriceSupplierBill      a bill's prices and header changed, its materials and quantities kept
//
// THE DELIVERY DECIDES WHAT IS BILLED. The screen sends only prices, so a bill can never say more or less than the
// store received. One live bill per delivery: checked here, and enforced by the unique index of local 138, so two
// windows cannot both bill it. A session is billed once closed (no more packets can join it). A hand voucher is billed
// as soon as it is written (owner, 13 Dec 2026); once it is on a live bill the store can no longer edit or delete it
// (handVouchers.ts), so the bill and the voucher never disagree.
//
// These methods are merged onto SqliteDatabase (see sqliteDatabase.ts, "Feature modules").

import type { DatabaseSync } from "node:sqlite";
import {
  RAW_MATERIAL_QR_STATUS,
  STORE_DIRECTION,
  STORE_HAND_VOUCHER_STATUS,
  SUPPLIER_BILL_SOURCE,
  SUPPLIER_BILL_WAIT,
  SUPPLIER_BILLS_START_DATE,
  businessDateOf,
  fromPaisa,
  formatHandVoucherCode,
  formatReceivingSessionCode,
  supplierBillPricesProblem,
  type SupplierBillSourceKind,
  type SupplierBillWait,
} from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";

type Row = Record<string, unknown>;
const text = (value: unknown): string => (value == null ? "" : String(value));

/** One delivery waiting for its bill. */
export interface PendingSupplierBill {
  kind: SupplierBillSourceKind;
  id: string;
  /** RMI-000123 or SIV-100012. */
  code: string;
  partyId: string;
  partyName: string;
  /** The business day it was received. */
  date: string;
  materials: number;
  /** Packets received, for a session. Null for a hand voucher, which has no labels. */
  packets: number | null;
  /** Why it cannot be billed yet, or null when it can. */
  wait: SupplierBillWait | null;
}

/** One material of a delivery: everything received of it, in the unit it is stocked in. */
export interface SupplierBillSourceLine {
  itemId: string;
  itemName: string;
  quantity: number;
  unitCode: string;
  /** The material's cost price from Raw Material Master, offered as the price. Null when it has none. */
  costPrice: number | null;
}

export interface SupplierBillSource {
  kind: SupplierBillSourceKind;
  id: string;
  code: string;
  partyId: string;
  partyName: string;
  date: string;
  wait: SupplierBillWait | null;
  lines: SupplierBillSourceLine[];
  /** The live bill already made from it, if any. */
  billId: string | null;
}

export interface SupplierBillInput {
  kind: SupplierBillSourceKind;
  sourceId: string;
  /** Price per unit in rupees, by material id. */
  prices: Readonly<Record<string, unknown>>;
  voucherDate: string;
  bookNo?: string;
  referenceNo?: string;
  remarks?: string;
}

export type SupplierBillReply = { accepted: true; id: string; voucherNumber: string } | { accepted: false; reason: string };

/** The receipt line a first-time STORE_ENTRY in a receiving session makes. Nothing for any other movement. */
export function writeReceiptLine(
  db: DatabaseSync,
  event: { eventId: string; eventType: string; sessionId: string | null; previousStatus: string; qrId: string; itemId: string; itemDisplayName: string; quantity: number; unitId: string; occurredAt: string }
): void {
  if (event.eventType !== "STORE_ENTRY" || !event.sessionId || event.previousStatus !== RAW_MATERIAL_QR_STATUS.GENERATED) return;
  if (!(event.quantity > 0)) return;
  db.prepare(
    `INSERT INTO raw_material_receipt_lines (id, session_id, qr_id, item_id, item_name, quantity, unit_code, received_at)
     SELECT ?, s.id, ?, ?, ?, ?, COALESCE((SELECT code FROM inventory_units WHERE id = ?), ''), ?
       FROM raw_material_receiving_sessions s WHERE s.id = ?`
  ).run(event.eventId, event.qrId, event.itemId, event.itemDisplayName, event.quantity, event.unitId, event.occurredAt, event.sessionId);
}

const LIVE_BILL = (kind: SupplierBillSourceKind, idColumn: string): string =>
  `NOT EXISTS (SELECT 1 FROM purchase_vouchers pv WHERE pv.source_kind = '${kind}' AND pv.source_id = ${idColumn} AND pv.deleted_at IS NULL)`;

const sessionWait = (status: string): SupplierBillWait | null => (status === "OPEN" ? SUPPLIER_BILL_WAIT.STILL_RECEIVING : null);

function pendingSessions(db: SqliteDatabase): PendingSupplierBill[] {
  const since = db.localDayStartIso(SUPPLIER_BILLS_START_DATE) ?? `${SUPPLIER_BILLS_START_DATE}T00:00:00.000Z`;
  const rows = db.db
    .prepare(
      `SELECT s.id, s.session_number, s.party_id, p.party_name, s.status, s.started_at,
              COUNT(l.id) AS packets, COUNT(DISTINCT l.item_id) AS materials
         FROM raw_material_receiving_sessions s
         JOIN parties p ON p.id = s.party_id
         JOIN raw_material_receipt_lines l ON l.session_id = s.id
        WHERE s.started_at >= ? AND ${LIVE_BILL(SUPPLIER_BILL_SOURCE.RECEIVING_SESSION, "s.id")}
        GROUP BY s.id
        ORDER BY s.started_at DESC
        LIMIT 500`
    )
    .all(since) as Row[];
  return rows.map((row) => ({
    kind: SUPPLIER_BILL_SOURCE.RECEIVING_SESSION,
    id: text(row.id),
    code: formatReceivingSessionCode(Number(row.session_number)),
    partyId: text(row.party_id),
    partyName: text(row.party_name),
    date: businessDateOf(text(row.started_at)),
    materials: Number(row.materials),
    packets: Number(row.packets),
    wait: sessionWait(text(row.status)),
  }));
}

function pendingHandVouchers(db: SqliteDatabase): PendingSupplierBill[] {
  const rows = db.db
    .prepare(
      `SELECT v.id, v.voucher_number, v.party_id, p.party_name, v.business_date, COUNT(DISTINCT l.item_id) AS materials
         FROM store_hand_vouchers v
         JOIN parties p ON p.id = v.party_id
         JOIN store_hand_voucher_lines l ON l.voucher_id = v.id
        WHERE v.direction = ? AND v.status = ? AND v.business_date >= ? AND p.party_type = 'SUPPLIER'
          AND ${LIVE_BILL(SUPPLIER_BILL_SOURCE.HAND_VOUCHER, "v.id")}
        GROUP BY v.id
        ORDER BY v.business_date DESC, v.created_at DESC
        LIMIT 500`
    )
    .all(STORE_DIRECTION.IN, STORE_HAND_VOUCHER_STATUS.POSTED, SUPPLIER_BILLS_START_DATE) as Row[];
  return rows.map((row) => ({
    kind: SUPPLIER_BILL_SOURCE.HAND_VOUCHER,
    id: text(row.id),
    code: formatHandVoucherCode(STORE_DIRECTION.IN, Number(row.voucher_number)),
    partyId: text(row.party_id),
    partyName: text(row.party_name),
    date: text(row.business_date),
    materials: Number(row.materials),
    packets: null,
    wait: null,
  }));
}

/** A delivery's materials, totalled per material and unit, with each material's cost price. */
function sourceLines(db: SqliteDatabase, kind: SupplierBillSourceKind, sourceId: string): SupplierBillSourceLine[] {
  const fromTable = kind === SUPPLIER_BILL_SOURCE.RECEIVING_SESSION
    ? "SELECT item_id, item_name, quantity, unit_code FROM raw_material_receipt_lines WHERE session_id = ?"
    : "SELECT item_id, item_name, quantity, stock_unit_code AS unit_code FROM store_hand_voucher_lines WHERE voucher_id = ?";
  const rows = db.db
    .prepare(
      `SELECT l.item_id, MIN(l.item_name) AS item_name, SUM(l.quantity) AS quantity, l.unit_code, ii.cost_price_paisa
         FROM (${fromTable}) l
         LEFT JOIN inventory_items ii ON ii.id = l.item_id
        GROUP BY l.item_id, l.unit_code
        ORDER BY MIN(l.item_name)`
    )
    .all(sourceId) as Row[];
  return rows.map((row) => ({
    itemId: text(row.item_id),
    itemName: text(row.item_name),
    quantity: Number(Number(row.quantity).toFixed(3)),
    unitCode: text(row.unit_code),
    costPrice: row.cost_price_paisa == null ? null : fromPaisa(Number(row.cost_price_paisa)),
  }));
}

function sourceHead(db: SqliteDatabase, kind: SupplierBillSourceKind, sourceId: string): Omit<SupplierBillSource, "lines" | "billId"> | null {
  if (kind === SUPPLIER_BILL_SOURCE.RECEIVING_SESSION) {
    const row = db.db
      .prepare("SELECT s.id, s.session_number, s.party_id, p.party_name, s.status, s.started_at FROM raw_material_receiving_sessions s JOIN parties p ON p.id = s.party_id WHERE s.id = ?")
      .get(sourceId) as Row | undefined;
    if (!row) return null;
    return { kind, id: text(row.id), code: formatReceivingSessionCode(Number(row.session_number)), partyId: text(row.party_id), partyName: text(row.party_name), date: businessDateOf(text(row.started_at)), wait: sessionWait(text(row.status)) };
  }
  const row = db.db
    .prepare("SELECT v.id, v.voucher_number, v.party_id, p.party_name, v.business_date, v.direction, v.status FROM store_hand_vouchers v JOIN parties p ON p.id = v.party_id WHERE v.id = ?")
    .get(sourceId) as Row | undefined;
  if (!row || text(row.direction) !== STORE_DIRECTION.IN || text(row.status) !== STORE_HAND_VOUCHER_STATUS.POSTED) return null;
  return { kind, id: text(row.id), code: formatHandVoucherCode(STORE_DIRECTION.IN, Number(row.voucher_number)), partyId: text(row.party_id), partyName: text(row.party_name), date: text(row.business_date), wait: null };
}

const liveBillOf = (db: SqliteDatabase, kind: SupplierBillSourceKind, sourceId: string): string | null => {
  const row = db.db
    .prepare("SELECT id FROM purchase_vouchers WHERE source_kind = ? AND source_id = ? AND deleted_at IS NULL LIMIT 1")
    .get(kind, sourceId) as Row | undefined;
  return row ? text(row.id) : null;
};

/** Why this delivery cannot be billed now, in words, or null. */
function billRefusal(source: SupplierBillSource | null, prices: Readonly<Record<string, unknown>>): string | null {
  if (!source) return "That delivery is not on this computer.";
  if (source.billId) return `${source.code} is already on a bill.`;
  if (source.wait === SUPPLIER_BILL_WAIT.STILL_RECEIVING) return `${source.code} is still being received at the store. Bill it once the store closes it.`;
  if (source.lines.length === 0) return `${source.code} has nothing received on it.`;
  return supplierBillPricesProblem(source.lines.map((line) => line.itemId), prices);
}

export const supplierBillsMethods = {
  listPendingSupplierBills(this: SqliteDatabase): PendingSupplierBill[] {
    return [...pendingSessions(this), ...pendingHandVouchers(this)].sort((a, b) => b.date.localeCompare(a.date) || a.code.localeCompare(b.code));
  },

  supplierBillSource(this: SqliteDatabase, kind: SupplierBillSourceKind, sourceId: string): SupplierBillSource | null {
    const head = sourceHead(this, kind, sourceId);
    if (!head) return null;
    return { ...head, lines: sourceLines(this, kind, sourceId), billId: liveBillOf(this, kind, sourceId) };
  },

  createSupplierBill(this: SqliteDatabase, input: SupplierBillInput): SupplierBillReply {
    const source = this.supplierBillSource(input.kind, input.sourceId);
    const refusal = billRefusal(source, input.prices);
    if (refusal || !source) return { accepted: false, reason: refusal ?? "That delivery is not on this computer." };
    try {
      const made = this.createPurchaseVoucher({
        partyId: source.partyId,
        voucherDate: input.voucherDate,
        bookNo: input.bookNo,
        referenceNo: input.referenceNo,
        remarks: input.remarks,
        source: { kind: source.kind, id: source.id },
        lines: source.lines.map((line) => ({ itemId: line.itemId, quantity: line.quantity, unitPrice: Number(input.prices[line.itemId]) })),
      });
      return { accepted: true, ...made };
    } catch (error) {
      // The unique index: another window billed it between the check and the save.
      if (String(error).includes("idx_purchase_vouchers_one_live_bill_per_source") || String(error).includes("UNIQUE")) {
        return { accepted: false, reason: `${source.code} is already on a bill.` };
      }
      throw error;
    }
  },

  /**
   * A bill's prices and header, its materials and quantities kept. `prices` is keyed by the bill's LINE id, not the
   * material: a bill made by hand before local 138 may name one material on two lines at two prices.
   */
  repriceSupplierBill(
    this: SqliteDatabase,
    voucherId: string,
    input: { prices: Readonly<Record<string, unknown>>; voucherDate: string; bookNo?: string; referenceNo?: string; remarks?: string }
  ): { accepted: true } | { accepted: false; reason: string } {
    const bill = this.getPurchaseVoucher(voucherId) as { lineItems: Array<{ id: string; itemId: string; quantity: number }> } | null;
    if (!bill) return { accepted: false, reason: "That bill is not on this computer, or it was deleted." };
    const problem = supplierBillPricesProblem(bill.lineItems.map((line) => line.id), input.prices);
    if (problem) return { accepted: false, reason: problem };
    this.updatePurchaseVoucher(voucherId, {
      voucherDate: input.voucherDate,
      bookNo: input.bookNo ?? "",
      referenceNo: input.referenceNo ?? "",
      remarks: input.remarks ?? "",
      lines: bill.lineItems.map((line) => ({ itemId: line.itemId, quantity: line.quantity, unitPrice: Number(input.prices[line.id]) })),
    });
    return { accepted: true };
  },
};

export type SupplierBillsMethods = typeof supplierBillsMethods;
