// The showroom's cash bill (owner, 17 Dec 2026: "make it gatepass -> bill"; docs/65 phase 4 step 4.2; local 142).
//
// Made from one showroom gatepass (showroomGatepasses.ts), in the factory bill's shape (owner, 17 Dec 2026: "same
// as factory, for showroom"): one line per article and size, its cartons exactly the gatepass's, at a rate per pair
// (NORMAL or B-TYPE) less a less per pair, as the screen sent them and checked here. A bill moves no stock: the
// gatepass already took the cartons out. Cash: no party, no ledger. The money rules are @erp/domain showroomBill.ts.
//
//   saveShowroomBill    a bill for a gatepass that has none live. Idempotent by request id.
//   cancelShowroomBill  marked cancelled with a reason. The cartons stay out, and the gatepass may be billed again.
//   listShowroomBills / getShowroomBill / getShowroomBillByNumber   reads.

import {
  SHOWROOM_BILL_STATUS,
  SHOWROOM_GATEPASS_STATUS,
  formatShowroomBillCode,
  formatShowroomGatepassCode,
  isBusinessDate,
  showroomBillTotals,
  showroomLessProblem,
  showroomLineAmountPaisa,
  showroomPriceTypeProblem,
  type ShowroomBillStatus,
  type ShowroomPriceType,
} from "@erp/domain";
import crypto from "node:crypto";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import { allocateNumberInRange } from "./numberRange.js";
import {
  SHOWROOM_UUID,
  ShowroomBillRefused,
  showroomOptional,
  showroomPage,
  showroomText,
  showroomTransaction,
  showroomWho,
  type ShowroomGatepass,
  type ShowroomRow,
} from "./showroomGatepasses.js";

export interface ShowroomBillLineInput {
  /** Any colour of the line's article and size, as a factory bill line names it. */
  readonly productVariantId: string;
  readonly priceType: string;
  readonly cartons: number;
  readonly pairRatePaisa: number;
  readonly lessPerPairPaisa: number;
}

export interface ShowroomBillSaveInput {
  /** The screen's id for this save: the bill's id, so a Save pressed twice saves one bill. */
  readonly requestId: string;
  readonly gatepassId: string;
  readonly businessDate: string;
  readonly bookNo?: string;
  readonly remarks?: string;
  readonly lines: readonly ShowroomBillLineInput[];
  readonly createdBy: string;
  readonly workstationId?: string;
}

export interface ShowroomBillLine {
  readonly id: string;
  readonly lineNo: number;
  readonly productVariantId: string;
  readonly article: string;
  readonly size: string;
  readonly priceType: ShowroomPriceType;
  readonly cartons: number;
  readonly pairRatePaisa: number;
  readonly lessPerPairPaisa: number;
  readonly amountPaisa: number;
  readonly netPaisa: number;
}

export interface ShowroomBill {
  readonly id: string;
  readonly billNumber: number;
  readonly code: string;
  readonly status: ShowroomBillStatus;
  readonly gatepassId: string;
  readonly gatepassCode: string;
  readonly businessDate: string;
  readonly customerName: string | null;
  readonly customerPhone: string | null;
  readonly bookNo: string | null;
  readonly totalPairs: number;
  readonly grossPaisa: number;
  readonly lessPaisa: number;
  readonly netPaisa: number;
  readonly remarks: string | null;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly cancelledBy: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
  readonly lines: readonly ShowroomBillLine[];
}

export interface ShowroomBillPage {
  readonly bills: readonly Omit<ShowroomBill, "lines">[];
  readonly total: number;
  readonly page: number;
  readonly pages: number;
}

interface CheckedBillLine {
  readonly productVariantId: string;
  readonly article: string;
  readonly size: string;
  readonly priceType: ShowroomPriceType;
  readonly cartons: number;
  readonly ratePaisa: number;
  readonly lessPaisa: number;
}

const sizeKey = (article: string, size: string): string => `${article}\u0000${size}`;

const BILL_SELECT = `SELECT b.*, g.gatepass_number AS gatepass_number FROM showroom_bills b JOIN showroom_gatepasses g ON g.id = b.gatepass_id`;
const nullable = (value: unknown): string | null => (value == null ? null : showroomText(value));

function billOf(row: ShowroomRow): Omit<ShowroomBill, "lines"> {
  return {
    id: showroomText(row.id),
    billNumber: Number(row.bill_number),
    code: formatShowroomBillCode(Number(row.bill_number)),
    status: row.status === SHOWROOM_BILL_STATUS.CANCELLED ? SHOWROOM_BILL_STATUS.CANCELLED : SHOWROOM_BILL_STATUS.SAVED,
    gatepassId: showroomText(row.gatepass_id),
    gatepassCode: formatShowroomGatepassCode(Number(row.gatepass_number)),
    businessDate: showroomText(row.business_date),
    customerName: nullable(row.customer_name),
    customerPhone: nullable(row.customer_phone),
    bookNo: nullable(row.book_no),
    totalPairs: Number(row.total_pairs),
    grossPaisa: Number(row.gross_paisa),
    lessPaisa: Number(row.less_paisa),
    netPaisa: Number(row.net_paisa),
    remarks: nullable(row.remarks),
    createdBy: showroomText(row.created_by),
    createdAt: showroomText(row.created_at),
    cancelledBy: nullable(row.cancelled_by),
    cancelledAt: nullable(row.cancelled_at),
    cancelReason: nullable(row.cancel_reason),
  };
}

const lineOf = (line: ShowroomRow): ShowroomBillLine => ({
  id: showroomText(line.id), lineNo: Number(line.line_no), productVariantId: showroomText(line.product_variant_id),
  article: showroomText(line.article), size: showroomText(line.size),
  priceType: line.price_type === "B_TYPE" ? "B_TYPE" : "NORMAL", cartons: Number(line.cartons),
  pairRatePaisa: Number(line.pair_rate_paisa), lessPerPairPaisa: Number(line.less_per_pair_paisa),
  amountPaisa: Number(line.amount_paisa), netPaisa: Number(line.net_paisa),
});

/** Why this gatepass cannot be billed; null when it can. */
function unbillable(gatepass: ShowroomGatepass): string | null {
  if (gatepass.status === SHOWROOM_GATEPASS_STATUS.CANCELLED) return `${gatepass.code} is cancelled. A cancelled gatepass is not billed.`;
  if (gatepass.billCode) return `${gatepass.code} is already billed on ${gatepass.billCode}.`;
  return null;
}

export const showroomBillMethods = {
  /** Saves a bill for a gatepass that has none live, every line priced from the Product List. Moves no stock. */
  saveShowroomBill(this: SqliteDatabase, input: ShowroomBillSaveInput): { bill: ShowroomBill; duplicate: boolean } {
    if (!SHOWROOM_UUID.test(showroomText(input.requestId))) throw new ShowroomBillRefused("This bill could not be identified. Nothing was changed. Try again.");
    if (!isBusinessDate(input.businessDate)) throw new ShowroomBillRefused("Enter the bill date.");
    const by = showroomWho(input.createdBy);
    const duplicate = showroomTransaction(this, () => {
      if (this.db.prepare("SELECT 1 AS here FROM showroom_bills WHERE id = ?").get(input.requestId)) return true;
      const gatepass = this.getShowroomGatepass(input.gatepassId);
      const problem = unbillable(gatepass);
      if (problem) throw new ShowroomBillRefused(problem);
      const lines = this.checkedShowroomBillLines(input.lines, gatepass);
      this.insertShowroomBill(input, gatepass, lines, by);
      return false;
    });
    return { bill: this.getShowroomBill(input.requestId), duplicate };
  },

  /** Cancels a saved bill. The gatepass's cartons stay out, and it may be billed again. */
  cancelShowroomBill(this: SqliteDatabase, input: { billId: string; reason: string; cancelledBy: string }): ShowroomBill {
    const by = showroomWho(input.cancelledBy);
    const reason = showroomText(input.reason).trim();
    if (!reason) throw new ShowroomBillRefused("Give a reason for cancelling. Every computer shows it.");
    showroomTransaction(this, () => {
      const bill = this.getShowroomBill(input.billId);
      if (bill.status === SHOWROOM_BILL_STATUS.CANCELLED) throw new ShowroomBillRefused(`${bill.code} was already cancelled.`);
      this.db
        .prepare("UPDATE showroom_bills SET status = 'CANCELLED', cancelled_by = ?, cancelled_at = ?, cancel_reason = ? WHERE id = ? AND status = 'SAVED'")
        .run(by, new Date().toISOString(), reason, bill.id);
    });
    return this.getShowroomBill(input.billId);
  },

  /** A page of bills, newest first. */
  listShowroomBills(this: SqliteDatabase, query: { page?: number; pageSize?: number }): ShowroomBillPage {
    const total = Number((this.db.prepare("SELECT COUNT(*) AS n FROM showroom_bills").get() as ShowroomRow).n);
    const bounds = showroomPage(total, query);
    const rows = this.db
      .prepare(`${BILL_SELECT} ORDER BY b.created_at DESC, b.bill_number DESC LIMIT ? OFFSET ?`)
      .all(bounds.pageSize, bounds.offset) as ShowroomRow[];
    return { bills: rows.map(billOf), total, page: bounds.page, pages: bounds.pages };
  },

  /** One bill by its number, for ‹ › and the number box; null when there is none. */
  getShowroomBillByNumber(this: SqliteDatabase, billNumber: number): ShowroomBill | null {
    const row = this.db.prepare("SELECT id FROM showroom_bills WHERE bill_number = ?").get(Math.trunc(Number(billNumber))) as ShowroomRow | undefined;
    return row ? this.getShowroomBill(showroomText(row.id)) : null;
  },

  /** One bill with its lines. */
  getShowroomBill(this: SqliteDatabase, billId: string): ShowroomBill {
    const row = this.db.prepare(`${BILL_SELECT} WHERE b.id = ?`).get(showroomText(billId)) as ShowroomRow | undefined;
    if (!row) throw new ShowroomBillRefused("The bill was not found.");
    const lines = this.db.prepare("SELECT * FROM showroom_bill_lines WHERE bill_id = ? ORDER BY line_no").all(showroomText(billId)) as ShowroomRow[];
    return { ...billOf(row), lines: lines.map(lineOf) };
  },

  /**
   * @internal The bill's lines, checked against its gatepass: one per article and size, exactly the gatepass's cartons
   * for it, every article and size of the gatepass billed, each at a rate with a less no more than it.
   */
  checkedShowroomBillLines(this: SqliteDatabase, lines: readonly ShowroomBillLineInput[], gatepass: ShowroomGatepass): CheckedBillLine[] {
    const owed = new Map<string, number>();
    for (const line of gatepass.lines) owed.set(sizeKey(line.article, line.size), (owed.get(sizeKey(line.article, line.size)) ?? 0) + line.cartons);
    if (!Array.isArray(lines) || lines.length === 0) throw new ShowroomBillRefused("The bill has no lines.");
    const billed = new Set<string>();
    const checked = lines.map((line) => {
      const variant = this.showroomVariant(showroomText(line.productVariantId));
      const key = sizeKey(variant.article, variant.size);
      const name = `${variant.article} ${variant.size}`;
      if (!owed.has(key)) throw new ShowroomBillRefused(`${name} is not on ${gatepass.code}.`);
      if (billed.has(key)) throw new ShowroomBillRefused(`${name} is on the bill twice.`);
      billed.add(key);
      if (Number(line.cartons) !== owed.get(key)) throw new ShowroomBillRefused(`${name}: the bill must carry what ${gatepass.code} took.`);
      const rate = Number(line.pairRatePaisa);
      const less = Number(line.lessPerPairPaisa);
      const problem = showroomLessProblem(less, rate) ?? showroomPriceTypeProblem(showroomText(line.priceType), less);
      if (problem) throw new ShowroomBillRefused(`${name}: ${problem}`);
      return { productVariantId: variant.id, article: variant.article, size: variant.size, priceType: line.priceType as ShowroomPriceType, cartons: Number(line.cartons), ratePaisa: rate, lessPaisa: less };
    });
    if (billed.size !== owed.size) throw new ShowroomBillRefused(`Bill every article and size of ${gatepass.code}.`);
    return checked;
  },

  /** @internal The bill and its lines written, the customer copied from the gatepass so the bill stands alone. */
  insertShowroomBill(this: SqliteDatabase, input: ShowroomBillSaveInput, gatepass: ShowroomGatepass, lines: readonly CheckedBillLine[], by: string): void {
    const totals = showroomBillTotals(lines);
    const number = allocateNumberInRange(this, "showroomBill");
    const workstation = this.db.prepare("SELECT workstation_code FROM workstations WHERE id = ?").get(showroomText(input.workstationId)) as ShowroomRow | undefined;
    this.db
      .prepare(
        `INSERT INTO showroom_bills (id, bill_number, gatepass_id, status, business_date, customer_name, customer_phone, book_no,
           total_pairs, gross_paisa, less_paisa, net_paisa, remarks, created_by, created_at, workstation_code)
         VALUES (?, ?, ?, 'SAVED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(input.requestId, number, gatepass.id, input.businessDate, gatepass.customerName, gatepass.customerPhone, showroomOptional(input.bookNo, 40),
        totals.pairs, totals.grossPaisa, totals.lessTotalPaisa, totals.netPaisa, showroomOptional(input.remarks, 500), by, new Date().toISOString(),
        workstation ? showroomText(workstation.workstation_code) : null);
    const insertLine = this.db.prepare(
      `INSERT INTO showroom_bill_lines (id, bill_id, line_no, product_variant_id, article, size, price_type, cartons, pair_rate_paisa,
         less_per_pair_paisa, amount_paisa, net_paisa)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    lines.forEach((line, index) => {
      insertLine.run(crypto.randomUUID(), input.requestId, index + 1, line.productVariantId, line.article, line.size, line.priceType, line.cartons,
        line.ratePaisa, line.lessPaisa, showroomLineAmountPaisa(line.ratePaisa, 0, line.cartons), showroomLineAmountPaisa(line.ratePaisa, line.lessPaisa, line.cartons));
    });
  },
};

export type ShowroomBillMethods = typeof showroomBillMethods;
