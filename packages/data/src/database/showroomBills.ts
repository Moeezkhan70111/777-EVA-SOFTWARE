// The showroom's cash customer bill (owner, 17 Dec 2026: "our current 100% final system design for a walk in cash
// customer"; docs/65 phase 4 step 4.2; local 146).
//
// ONE STEP. The desk picks articles by size and colour; saving the bill, SHRMBILL-00001, takes each colour's cartons
// out of the showroom (SHOWROOM_SALE), refused with nothing written if the showroom holds too few. The bill shows one
// line per article and size, never the colours: its cartons are the sum of its colours, worked out here, never the
// screen's figure. Each line is at a rate per pair (NORMAL or B-TYPE) less its own less per pair, checked here.
// Cash: no party, no ledger. The money rules are @erp/domain showroomBill.ts.
//
//   saveShowroomBill    a new bill and its cartons out, in one transaction. Idempotent by request id.
//   cancelShowroomBill  marked cancelled with a reason, every colour's cartons back into the showroom, its money given back.
//
// PAYMENTS (owner, 17 Dec 2026; showroomPayments.ts): a bill may be saved paid, part paid or unpaid, the rest taken later.
// What it took is never more than its net: an edit may not bring the net below it.
//   listShowroomBills / getShowroomBill / getShowroomBillByNumber   reads.

import {
  CARTON_STOCK_EVENT_TYPE,
  SHOWROOM_BILL_MAX_LINES,
  SHOWROOM_SALE_KIND,
  type ShowroomSaleKind,
  SHOWROOM_BILL_STATUS,
  SITE_STOCK_LOCATION_TYPE,
  formatShowroomBillCode,
  isBusinessDate,
  isShowroomPaymentMethod,
  showroomBillTotals,
  showroomCartonsProblem,
  showroomLessProblem,
  showroomLineAmountPaisa,
  showroomPaidState,
  SHOWROOM_PAID_STATE,
  showroomPriceTypeProblem,
  type ShowroomBillStatus,
  type ShowroomPaidState,
  type ShowroomPaymentEntry,
  type ShowroomPaymentMethod,
  type ShowroomPriceType,
} from "@erp/domain";
import crypto from "node:crypto";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import { CartonStockWouldGoNegative, recordCartonStockMovement } from "./cartonStock.js";
import { allocateNumberInRange } from "./numberRange.js";
import { PENDING_PAYMENT, type ShowroomBillPayment } from "./showroomPayments.js";
import {
  SHOWROOM_LOCATION_ID,
  SHOWROOM_UUID,
  ShowroomBillRefused,
  showroomNullable,
  showroomOptional,
  showroomPage,
  showroomText,
  showroomTransaction,
  showroomWho,
  type ShowroomRow,
  type ShowroomVariant,
} from "./showroomStock.js";

/** One colour of an article and size, as the desk picked it, in cartons. */
export interface ShowroomBillItemInput {
  readonly productVariantId: string;
  readonly cartons: number;
}

/** One article and size's price on the bill: its cartons are worked out here from its colours. */
export interface ShowroomBillLineInput {
  readonly article: string;
  readonly size: string;
  readonly priceType: string;
  readonly pairRatePaisa: number;
  readonly lessPerPairPaisa: number;
}

export interface ShowroomBillSaveInput {
  /** The screen's id for this save: the bill's id, so a Save pressed twice saves one bill. */
  readonly requestId: string;
  readonly businessDate: string;
  /** A ledger party ticked Showroom allowed (local 147): the bill goes on its ledger, on credit, with no payments. */
  readonly partyId?: string;
  readonly customerName?: string;
  readonly customerPhone?: string;
  readonly bookNo?: string;
  readonly remarks?: string;
  /** The less typed once for the whole bill, kept as it was given. */
  readonly billLessPerPairPaisa: number;
  readonly items: readonly ShowroomBillItemInput[];
  readonly lines: readonly ShowroomBillLineInput[];
  /** What the customer paid at the counter: none, part or all (cash over the net is change). */
  readonly payments?: readonly ShowroomPaymentEntry[];
  readonly createdBy: string;
  readonly workstationId?: string;
}

/** A saved bill's prices again (editShowroomBill): every line, the bill's less, and who it is for. */
export interface ShowroomBillEditInput {
  readonly billId: string;
  readonly billLessPerPairPaisa: number;
  readonly customerName?: string;
  readonly customerPhone?: string;
  readonly bookNo?: string;
  readonly remarks?: string;
  readonly lines: readonly ShowroomBillLineInput[];
  readonly editedBy: string;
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

export interface ShowroomBillItem {
  readonly id: string;
  readonly lineId: string;
  readonly productVariantId: string;
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly cartons: number;
}

export interface ShowroomBill {
  readonly id: string;
  readonly billNumber: number;
  readonly code: string;
  readonly status: ShowroomBillStatus;
  readonly businessDate: string;
  /** The ledger party it was sold to on credit (local 147); null for a walk-in. customerName then holds its name. */
  readonly partyId: string | null;
  readonly customerName: string | null;
  readonly customerPhone: string | null;
  readonly bookNo: string | null;
  readonly billLessPerPairPaisa: number;
  readonly totalCartons: number;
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
  /** The lowest and highest less per pair on its lines: the same when every line took the bill's less. */
  readonly lessPerPairLowPaisa: number;
  readonly lessPerPairHighPaisa: number;
  /** How many times its prices were edited, and the last edit's who and when. */
  readonly editCount: number;
  readonly editedBy: string | null;
  readonly editedAt: string | null;
  /**
   * Its confirmed money (refunded and reversed payments not counted), what it still owes after every payment standing,
   * and its online money still waiting to be confirmed (not paid yet, but not owed again either).
   */
  readonly paidPaisa: number;
  /** The rest let go (REST): settles the bill, is not money. */
  readonly letGoPaisa: number;
  readonly duePaisa: number;
  readonly unconfirmedPaisa: number;
  readonly paidState: ShowroomPaidState;
  /** How it was paid: the methods of its payments standing, first taken first. */
  readonly paidMethods: readonly ShowroomPaymentMethod[];
  /** What a cancel gave back. */
  readonly refundedPaisa: number;
  /** Empty in a list: only one bill read alone carries its lines, items and payments. */
  readonly lines: readonly ShowroomBillLine[];
  readonly items: readonly ShowroomBillItem[];
  readonly payments: readonly ShowroomBillPayment[];
}

/** What a list of bills is asked for: a page, and optionally a search and a date range (dates YYYY-MM-DD, inclusive). */
export interface ShowroomBillQuery {
  readonly page?: number;
  readonly pageSize?: number;
  /** The bill's number or code, the customer's name, or their phone. */
  readonly search?: string;
  readonly from?: string;
  readonly to?: string;
  /** Only saved bills that still owe money. */
  readonly due?: boolean;
  /** Only bills with online money waiting to be confirmed. */
  readonly unconfirmed?: boolean;
  /** Cash sales (walk-ins) or credit sales (ledger parties); every bill when left out. */
  readonly sale?: ShowroomSaleKind;
}

/** The saved (not cancelled) bills matching a list's search and dates, summed: what the desk took in. */
export interface ShowroomBillTotals {
  readonly bills: number;
  readonly pairs: number;
  readonly grossPaisa: number;
  readonly lessPaisa: number;
  readonly netPaisa: number;
  /** What those bills have been paid (confirmed), what waits to be confirmed, and what they still owe, whenever paid. */
  readonly receivedPaisa: number;
  readonly pendingPaisa: number;
  readonly duePaisa: number;
  /** What the saved party bills put on their parties' ledgers (local 147): sold on credit, not owed at the counter. */
  readonly onAccountPaisa: number;
}

/** One business day of the list, its saved bills summed over everything the list matches (not only this page). */
export interface ShowroomBillDay extends ShowroomBillTotals {
  readonly date: string;
}

export interface ShowroomBillPage {
  readonly bills: readonly ShowroomBill[];
  readonly total: number;
  readonly page: number;
  readonly pages: number;
  readonly totals: ShowroomBillTotals;
  /** The days this page's bills fall on, newest first. */
  readonly days: readonly ShowroomBillDay[];
}

interface CheckedItem extends ShowroomVariant {
  readonly cartons: number;
}

interface CheckedLine {
  readonly key: string;
  readonly productVariantId: string;
  readonly article: string;
  readonly size: string;
  readonly priceType: ShowroomPriceType;
  readonly cartons: number;
  readonly ratePaisa: number;
  readonly lessPaisa: number;
}

interface SizeCartons {
  readonly variantId: string;
  readonly article: string;
  readonly size: string;
  cartons: number;
}

const sizeKey = (article: string, size: string): string => `${article}\u0000${size}`;

function billOf(row: ShowroomRow): ShowroomBill {
  const cancelled = row.status === SHOWROOM_BILL_STATUS.CANCELLED;
  const netPaisa = Number(row.net_paisa);
  const paidPaisa = Number(row.paid ?? 0);
  const pendingPaisa = Number(row.pending ?? 0);
  const letGoPaisa = Number(row.let_go ?? 0);
  const onAccount = row.party_id != null;
  return {
  id: showroomText(row.id),
  billNumber: Number(row.bill_number),
  code: formatShowroomBillCode(Number(row.bill_number)),
  status: row.status === SHOWROOM_BILL_STATUS.CANCELLED ? SHOWROOM_BILL_STATUS.CANCELLED : SHOWROOM_BILL_STATUS.SAVED,
  businessDate: showroomText(row.business_date),
  partyId: showroomNullable(row.party_id),
  customerName: showroomNullable(row.customer_name),
  customerPhone: showroomNullable(row.customer_phone),
  bookNo: showroomNullable(row.book_no),
  billLessPerPairPaisa: Number(row.bill_less_per_pair_paisa),
  totalCartons: Number(row.total_cartons),
  totalPairs: Number(row.total_pairs),
  grossPaisa: Number(row.gross_paisa),
  lessPaisa: Number(row.less_paisa),
  netPaisa: Number(row.net_paisa),
  remarks: showroomNullable(row.remarks),
  createdBy: showroomText(row.created_by),
  createdAt: showroomText(row.created_at),
  cancelledBy: showroomNullable(row.cancelled_by),
  cancelledAt: showroomNullable(row.cancelled_at),
  cancelReason: showroomNullable(row.cancel_reason),
  lessPerPairLowPaisa: Number(row.less_low ?? 0),
  lessPerPairHighPaisa: Number(row.less_high ?? 0),
  editCount: Number(row.edit_count ?? 0),
  editedBy: showroomNullable(row.edited_by),
  editedAt: showroomNullable(row.edited_at),
  paidPaisa,
  letGoPaisa,
  duePaisa: cancelled || onAccount ? 0 : Math.max(0, netPaisa - paidPaisa - pendingPaisa - letGoPaisa),
  unconfirmedPaisa: pendingPaisa,
  paidState: onAccount ? SHOWROOM_PAID_STATE.ON_ACCOUNT : showroomPaidState(cancelled ? 0 : netPaisa, paidPaisa + letGoPaisa, pendingPaisa),
  paidMethods: showroomText(row.methods ?? "").split(",").filter(isShowroomPaymentMethod),
  refundedPaisa: Number(row.refunded ?? 0),
  lines: [],
  items: [],
  payments: [],
  };
}

const lineOf = (line: ShowroomRow): ShowroomBillLine => ({
  id: showroomText(line.id), lineNo: Number(line.line_no), productVariantId: showroomText(line.product_variant_id),
  article: showroomText(line.article), size: showroomText(line.size),
  priceType: line.price_type === "B_TYPE" ? "B_TYPE" : "NORMAL", cartons: Number(line.cartons),
  pairRatePaisa: Number(line.pair_rate_paisa), lessPerPairPaisa: Number(line.less_per_pair_paisa),
  amountPaisa: Number(line.amount_paisa), netPaisa: Number(line.net_paisa),
});

const itemOf = (item: ShowroomRow): ShowroomBillItem => ({
  id: showroomText(item.id), lineId: showroomText(item.line_id), productVariantId: showroomText(item.product_variant_id),
  article: showroomText(item.article), size: showroomText(item.size), color: showroomText(item.color), cartons: Number(item.cartons),
});

/** Every cash bill names its customer (owner, 19 Dec 2026). Older bills saved without one keep it empty until edited. */
const CUSTOMER_NAME_NEEDED = "Enter the customer's name. Every cash bill needs one.";
/** A party bill is on credit (owner, 20 Dec 2026): its money is taken on the party's ledger at the factory. */
const ON_CREDIT_ONLY = (party: string): string => `${party} buys on credit: the bill goes on its ledger. Take no money at the counter.`;

export const showroomBillMethods = {
  /** Saves a new cash bill and takes its cartons out of the showroom, in one transaction. */
  saveShowroomBill(this: SqliteDatabase, input: ShowroomBillSaveInput): { bill: ShowroomBill; duplicate: boolean } {
    if (!SHOWROOM_UUID.test(showroomText(input.requestId))) throw new ShowroomBillRefused("This bill could not be identified. Nothing was changed. Try again.");
    if (!isBusinessDate(input.businessDate)) throw new ShowroomBillRefused("Enter the bill date.");
    const party = input.partyId ? this.showroomParty(input.partyId) : null;
    if (party && (input.payments ?? []).length > 0) throw new ShowroomBillRefused(ON_CREDIT_ONLY(party.partyName));
    if (!party && !showroomOptional(input.customerName, 80)) throw new ShowroomBillRefused(CUSTOMER_NAME_NEEDED);
    const toWrite: ShowroomBillSaveInput = party ? { ...input, partyId: party.id, customerName: party.partyName, payments: [] } : { ...input, partyId: undefined };
    const billLess = Number(input.billLessPerPairPaisa);
    if (!Number.isInteger(billLess) || billLess < 0) throw new ShowroomBillRefused("The less is rupees per pair, 0 or more.");
    const by = showroomWho(input.createdBy);
    const duplicate = showroomTransaction(this, () => {
      if (this.db.prepare("SELECT 1 AS here FROM showroom_bills WHERE id = ?").get(input.requestId)) return true;
      const items = this.checkedShowroomItems(input.items);
      const lines = checkedLines(input.lines, items);
      this.insertShowroomBill(toWrite, lines, by);
      this.sellShowroomItems(input.requestId, lines, items, by);
      const netPaisa = showroomBillTotals(lines).netPaisa;
      if (party) this.assertShowroomPartyWithinLimit(party.id, netPaisa);
      else this.takeShowroomPayments(input.requestId, netPaisa, input.payments, by, input.requestId);
      return false;
    });
    return { bill: this.getShowroomBill(input.requestId), duplicate };
  },

  /**
   * Edits a saved bill's prices (owner, 17 Dec 2026): each line's price type, rate and less, the bill's less, and who it
   * is for. Its cartons, colours and stock never change here: every line on the bill must be priced again, and no other.
   */
  editShowroomBill(this: SqliteDatabase, input: ShowroomBillEditInput): ShowroomBill {
    const by = showroomWho(input.editedBy);
    const billLess = Number(input.billLessPerPairPaisa);
    if (!Number.isInteger(billLess) || billLess < 0) throw new ShowroomBillRefused("The less is rupees per pair, 0 or more.");
    showroomTransaction(this, () => {
      const bill = this.getShowroomBill(input.billId);
      if (bill.status === SHOWROOM_BILL_STATUS.CANCELLED) throw new ShowroomBillRefused(`${bill.code} is cancelled and cannot be edited.`);
      // A party bill stays its party's (its name is the party's), a walk-in bill must name its customer.
      const customerName = bill.partyId ? bill.customerName : showroomOptional(input.customerName, 80);
      if (!customerName) throw new ShowroomBillRefused(CUSTOMER_NAME_NEEDED);
      const lines = pricedLines(input.lines, sizesOfBill(bill));
      const totals = showroomBillTotals(lines);
      const taken = bill.paidPaisa + bill.unconfirmedPaisa + bill.letGoPaisa;
      if (totals.netPaisa < taken) {
        throw new ShowroomBillRefused(`${bill.code} has taken Rs ${taken / 100}, more than this new total. Reverse a payment first, then edit. Nothing was changed.`);
      }
      const update = this.db.prepare(
        "UPDATE showroom_bill_lines SET price_type = ?, pair_rate_paisa = ?, less_per_pair_paisa = ?, amount_paisa = ?, net_paisa = ? WHERE bill_id = ? AND article = ? AND size = ?"
      );
      for (const line of lines) {
        update.run(line.priceType, line.ratePaisa, line.lessPaisa, showroomLineAmountPaisa(line.ratePaisa, 0, line.cartons),
          showroomLineAmountPaisa(line.ratePaisa, line.lessPaisa, line.cartons), bill.id, line.article, line.size);
      }
      this.db
        .prepare(
          `UPDATE showroom_bills SET bill_less_per_pair_paisa = ?, gross_paisa = ?, less_paisa = ?, net_paisa = ?, customer_name = ?, customer_phone = ?,
             book_no = ?, remarks = ?, edit_count = edit_count + 1, edited_by = ?, edited_at = ? WHERE id = ? AND status = 'SAVED'`
        )
        .run(billLess, totals.grossPaisa, totals.lessTotalPaisa, totals.netPaisa, customerName,
          showroomOptional(input.customerPhone, 30), showroomOptional(input.bookNo, 40), showroomOptional(input.remarks, 500), by, new Date().toISOString(), bill.id);
      if (bill.partyId) this.assertShowroomPartyWithinLimit(bill.partyId, totals.netPaisa);
    });
    return this.getShowroomBill(input.billId);
  },

  /** Cancels a bill: every colour's cartons back into the showroom. The bill stays, marked cancelled with the reason. */
  cancelShowroomBill(this: SqliteDatabase, input: { billId: string; reason: string; cancelledBy: string }): ShowroomBill {
    const by = showroomWho(input.cancelledBy);
    const reason = showroomText(input.reason).trim();
    if (!reason) throw new ShowroomBillRefused("Give a reason for cancelling. Every computer shows it.");
    showroomTransaction(this, () => {
      const bill = this.getShowroomBill(input.billId);
      if (bill.status === SHOWROOM_BILL_STATUS.CANCELLED) throw new ShowroomBillRefused(`${bill.code} was already cancelled.`);
      const nowIso = new Date().toISOString();
      for (const item of bill.items) {
        recordCartonStockMovement(this.db, {
          variantId: item.productVariantId, eventType: CARTON_STOCK_EVENT_TYPE.SHOWROOM_SALE_CANCEL, cartons: item.cartons,
          locationType: SITE_STOCK_LOCATION_TYPE.SHOWROOM, locationId: SHOWROOM_LOCATION_ID, createdBy: by, createdAt: nowIso,
          showroomSale: { billId: bill.id, itemId: item.id },
        });
      }
      this.refundShowroomPayments(bill.id, by, nowIso, `Bill cancelled: ${reason}`);
      this.db
        .prepare("UPDATE showroom_bills SET status = 'CANCELLED', cancelled_by = ?, cancelled_at = ?, cancel_reason = ? WHERE id = ? AND status = 'SAVED'")
        .run(by, nowIso, reason, bill.id);
    });
    return this.getShowroomBill(input.billId);
  },

  /**
   * A page of bills, newest day first (newest bill first within a day), without their lines; the saved ones among all
   * that match summed, and summed again for each day on this page.
   */
  listShowroomBills(this: SqliteDatabase, query: ShowroomBillQuery): ShowroomBillPage {
    const { where, params } = billFilter(query);
    const sums = this.db.prepare(`SELECT COUNT(*) AS n, ${SAVED_SUMS} FROM showroom_bills ${where}`).get(...params) as ShowroomRow;
    const total = Number(sums.n);
    const { pageSize, pages, page, offset } = showroomPage(total, query);
    const rows = this.db
      .prepare(`SELECT ${BILL_COLUMNS} FROM showroom_bills ${where} ORDER BY business_date DESC, bill_number DESC LIMIT ? OFFSET ?`)
      .all(...params, pageSize, offset) as ShowroomRow[];
    return { bills: rows.map(billOf), total, page, pages, totals: totalsOf(sums), days: this.showroomBillDays(rows, where, params) };
  },

  /** @internal The saved bills of each day on a page, summed over everything the list matches. */
  showroomBillDays(this: SqliteDatabase, rows: readonly ShowroomRow[], where: string, params: ReadonlyArray<string | number>): ShowroomBillDay[] {
    const dates = [...new Set(rows.map((row) => showroomText(row.business_date)))];
    if (dates.length === 0) return [];
    const inDates = `business_date IN (${dates.map(() => "?").join(", ")})`;
    const scoped = where ? `${where} AND ${inDates}` : `WHERE ${inDates}`;
    const days = this.db
      .prepare(`SELECT business_date, ${SAVED_SUMS} FROM showroom_bills ${scoped} GROUP BY business_date ORDER BY business_date DESC`)
      .all(...params, ...dates) as ShowroomRow[];
    return days.map((day) => ({ date: showroomText(day.business_date), ...totalsOf(day) }));
  },

  /** One bill by its number, for ‹ › and the number box; null when there is none. */
  getShowroomBillByNumber(this: SqliteDatabase, billNumber: number): ShowroomBill | null {
    const row = this.db.prepare("SELECT id FROM showroom_bills WHERE bill_number = ?").get(Math.trunc(Number(billNumber))) as ShowroomRow | undefined;
    return row ? this.getShowroomBill(showroomText(row.id)) : null;
  },

  /** One bill with its lines and items. */
  getShowroomBill(this: SqliteDatabase, billId: string): ShowroomBill {
    const row = this.db.prepare(`SELECT ${BILL_COLUMNS} FROM showroom_bills WHERE id = ?`).get(showroomText(billId)) as ShowroomRow | undefined;
    if (!row) throw new ShowroomBillRefused("That showroom bill does not exist.");
    const id = showroomText(row.id);
    const lines = this.db.prepare("SELECT * FROM showroom_bill_lines WHERE bill_id = ? ORDER BY line_no").all(id) as ShowroomRow[];
    const items = this.db.prepare("SELECT * FROM showroom_bill_items WHERE bill_id = ? ORDER BY item_no").all(id) as ShowroomRow[];
    return { ...billOf(row), lines: lines.map(lineOf), items: items.map(itemOf), payments: this.showroomBillPayments(id) };
  },

  /** @internal Every colour checked: its cartons, its product, each product once, and what the showroom holds of it. */
  checkedShowroomItems(this: SqliteDatabase, items: readonly ShowroomBillItemInput[]): CheckedItem[] {
    if (!Array.isArray(items) || items.length === 0) throw new ShowroomBillRefused("Add at least one article.");
    if (items.length > SHOWROOM_BILL_MAX_LINES) throw new ShowroomBillRefused(`One bill may hold at most ${SHOWROOM_BILL_MAX_LINES} colours.`);
    const seen = new Set<string>();
    return items.map((item) => {
      const cartonsProblem = showroomCartonsProblem(Number(item.cartons));
      if (cartonsProblem) throw new ShowroomBillRefused(cartonsProblem);
      const variant = this.showroomVariant(showroomText(item.productVariantId));
      if (seen.has(variant.id)) throw new ShowroomBillRefused(`${variant.article} ${variant.size} ${variant.color} is entered twice.`);
      seen.add(variant.id);
      return { ...variant, cartons: Number(item.cartons) };
    });
  },

  /** @internal The bill written: its figures from the checked lines alone. */
  insertShowroomBill(this: SqliteDatabase, input: ShowroomBillSaveInput, lines: readonly CheckedLine[], by: string): void {
    const totals = showroomBillTotals(lines);
    const cartons = lines.reduce((sum, line) => sum + line.cartons, 0);
    const number = allocateNumberInRange(this, "showroomBill");
    const workstation = this.db.prepare("SELECT workstation_code FROM workstations WHERE id = ?").get(showroomText(input.workstationId)) as ShowroomRow | undefined;
    this.db
      .prepare(
        `INSERT INTO showroom_bills (id, bill_number, status, business_date, customer_name, customer_phone, book_no, bill_less_per_pair_paisa,
           total_cartons, total_pairs, gross_paisa, less_paisa, net_paisa, remarks, created_by, created_at, workstation_code, party_id)
         VALUES (?, ?, 'SAVED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(input.requestId, number, input.businessDate, showroomOptional(input.customerName, 80), showroomOptional(input.customerPhone, 30),
        showroomOptional(input.bookNo, 40), Number(input.billLessPerPairPaisa), cartons, totals.pairs, totals.grossPaisa, totals.lessTotalPaisa,
        totals.netPaisa, showroomOptional(input.remarks, 500), by, new Date().toISOString(), workstation ? showroomText(workstation.workstation_code) : null,
        input.partyId ?? null);
  },

  /** @internal Each line written, then each colour under it, its cartons out of the showroom. */
  sellShowroomItems(this: SqliteDatabase, billId: string, lines: readonly CheckedLine[], items: readonly CheckedItem[], by: string): void {
    const nowIso = new Date().toISOString();
    const insertLine = this.db.prepare(
      `INSERT INTO showroom_bill_lines (id, bill_id, line_no, product_variant_id, article, size, price_type, cartons, pair_rate_paisa,
         less_per_pair_paisa, amount_paisa, net_paisa) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const lineIds = new Map<string, string>();
    lines.forEach((line, index) => {
      const id = crypto.randomUUID();
      lineIds.set(line.key, id);
      insertLine.run(id, billId, index + 1, line.productVariantId, line.article, line.size, line.priceType, line.cartons, line.ratePaisa,
        line.lessPaisa, showroomLineAmountPaisa(line.ratePaisa, 0, line.cartons), showroomLineAmountPaisa(line.ratePaisa, line.lessPaisa, line.cartons));
    });
    items.forEach((item, index) => this.sellShowroomItem(billId, lineIds.get(sizeKey(item.article, item.size)) ?? "", index + 1, item, by, nowIso));
  },

  /** @internal One colour written and its cartons taken out of the showroom: refused, nothing written, if it holds too few. */
  sellShowroomItem(this: SqliteDatabase, billId: string, lineId: string, itemNo: number, item: CheckedItem, by: string, nowIso: string): void {
    const short = () => new ShowroomBillRefused(`The showroom does not hold enough ${item.article} ${item.size} ${item.color}. Nothing was saved.`);
    if (item.held < item.cartons) throw short();
    const itemId = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO showroom_bill_items (id, bill_id, line_id, item_no, product_variant_id, article, size, color, cartons, store_quantity_at_creation)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(itemId, billId, lineId, itemNo, item.id, item.article, item.size, item.color, item.cartons, item.held);
    try {
      recordCartonStockMovement(this.db, {
        variantId: item.id, eventType: CARTON_STOCK_EVENT_TYPE.SHOWROOM_SALE, cartons: item.cartons,
        locationType: SITE_STOCK_LOCATION_TYPE.SHOWROOM, locationId: SHOWROOM_LOCATION_ID, createdBy: by, createdAt: nowIso,
        showroomSale: { billId, itemId },
      });
    } catch (error) {
      if (error instanceof CartonStockWouldGoNegative) throw short();
      throw error;
    }
  },
};

/** Each article and size's cartons, summed from its colours, in the order they were first picked. */
function cartonsBySize(items: readonly CheckedItem[]): Map<string, SizeCartons> {
  const sizes = new Map<string, SizeCartons>();
  for (const item of items) {
    const key = sizeKey(item.article, item.size);
    const known = sizes.get(key);
    if (known) known.cartons += item.cartons;
    else sizes.set(key, { variantId: item.id, article: item.article, size: item.size, cartons: item.cartons });
  }
  return sizes;
}

/** Every line given, keyed by its article and size: one each, and only for an article and size that was picked. */
function pricesBySize(lines: readonly ShowroomBillLineInput[], sizes: ReadonlyMap<string, SizeCartons>): Map<string, ShowroomBillLineInput> {
  const priced = new Map<string, ShowroomBillLineInput>();
  for (const line of Array.isArray(lines) ? lines : []) {
    const key = sizeKey(showroomText(line.article), showroomText(line.size));
    if (!sizes.has(key)) throw new ShowroomBillRefused(`${line.article} ${line.size} is priced but has no colour picked.`);
    if (priced.has(key)) throw new ShowroomBillRefused(`${line.article} ${line.size} is on the bill twice.`);
    priced.set(key, line);
  }
  return priced;
}

/** What a bill has been paid: its payments standing, confirmed (cash and card at once, online once confirmed). */
const PAID = `(SELECT COALESCE(SUM(p.amount_paisa), 0) FROM showroom_bill_payments p WHERE p.bill_id = showroom_bills.id
  AND p.status IN ('CONFIRMED', 'UNCONFIRMED') AND p.method <> 'REST' AND NOT (${PENDING_PAYMENT}))`;
/** The rest it let go: settles it, is not money. */
const LET_GO = `(SELECT COALESCE(SUM(p.amount_paisa), 0) FROM showroom_bill_payments p WHERE p.bill_id = showroom_bills.id
  AND p.status = 'CONFIRMED' AND p.method = 'REST')`;
/** Its online money still waiting to be confirmed. */
const PENDING = `(SELECT COALESCE(SUM(p.amount_paisa), 0) FROM showroom_bill_payments p WHERE p.bill_id = showroom_bills.id AND ${PENDING_PAYMENT})`;
/** Every payment standing: confirmed or waiting. What a bill may not go below, and what is no longer owed. */
const TAKEN = `(SELECT COALESCE(SUM(p.amount_paisa), 0) FROM showroom_bill_payments p WHERE p.bill_id = showroom_bills.id AND p.status IN ('CONFIRMED', 'UNCONFIRMED'))`;

/** The methods of its payments standing, first taken first, comma-joined. */
const METHODS = `(SELECT GROUP_CONCAT(method, ',') FROM (SELECT method, MIN(payment_no) AS first FROM showroom_bill_payments p
  WHERE p.bill_id = showroom_bills.id AND p.status IN ('CONFIRMED', 'UNCONFIRMED') AND p.method <> 'REST' GROUP BY method ORDER BY first))`;
/** What its cancel gave back. */
const REFUNDED = `(SELECT COALESCE(SUM(p.amount_paisa), 0) FROM showroom_bill_payments p WHERE p.bill_id = showroom_bills.id AND p.status = 'REFUNDED' AND p.method <> 'REST')`;

/** A bill's own columns, with the lowest and highest less per pair its lines carry. */
const BILL_COLUMNS = `*,
  (SELECT COALESCE(MIN(less_per_pair_paisa), 0) FROM showroom_bill_lines l WHERE l.bill_id = showroom_bills.id) AS less_low,
  (SELECT COALESCE(MAX(less_per_pair_paisa), 0) FROM showroom_bill_lines l WHERE l.bill_id = showroom_bills.id) AS less_high,
  ${PAID} AS paid,
  ${PENDING} AS pending,
  ${LET_GO} AS let_go,
  ${METHODS} AS methods,
  ${REFUNDED} AS refunded`;

/** The saved (not cancelled) bills summed: what the desk took in. */
const SAVED_SUMS = `COALESCE(SUM(CASE WHEN status = 'SAVED' THEN 1 ELSE 0 END), 0) AS bills,
  COALESCE(SUM(CASE WHEN status = 'SAVED' THEN total_pairs ELSE 0 END), 0) AS pairs,
  COALESCE(SUM(CASE WHEN status = 'SAVED' THEN gross_paisa ELSE 0 END), 0) AS gross,
  COALESCE(SUM(CASE WHEN status = 'SAVED' THEN less_paisa ELSE 0 END), 0) AS less,
  COALESCE(SUM(CASE WHEN status = 'SAVED' THEN net_paisa ELSE 0 END), 0) AS net,
  COALESCE(SUM(CASE WHEN status = 'SAVED' THEN ${PAID} ELSE 0 END), 0) AS received,
  COALESCE(SUM(CASE WHEN status = 'SAVED' THEN ${PENDING} ELSE 0 END), 0) AS pending,
  COALESCE(SUM(CASE WHEN status = 'SAVED' AND party_id IS NULL THEN MAX(0, net_paisa - ${TAKEN}) ELSE 0 END), 0) AS due,
  COALESCE(SUM(CASE WHEN status = 'SAVED' AND party_id IS NOT NULL THEN net_paisa ELSE 0 END), 0) AS on_account`;

const totalsOf = (row: ShowroomRow): ShowroomBillTotals => ({
  bills: Number(row.bills), pairs: Number(row.pairs), grossPaisa: Number(row.gross), lessPaisa: Number(row.less), netPaisa: Number(row.net),
  receivedPaisa: Number(row.received), pendingPaisa: Number(row.pending), duePaisa: Number(row.due), onAccountPaisa: Number(row.on_account ?? 0),
});

/** The WHERE of a bill list: its search (number, code, customer, phone) and its dates, each only when given. */
function billFilter(query: ShowroomBillQuery): { where: string; params: Array<string | number> } {
  const clauses: string[] = [];
  const params: Array<string | number> = [];
  const search = showroomText(query.search ?? "").trim().toUpperCase().slice(0, 80);
  if (search) {
    const digits = search.replace(/^SHRMBILL-?/, "");
    const asNumber = /^\d+$/.test(digits) ? Number(digits) : -1;
    clauses.push("(bill_number = ? OR UPPER(COALESCE(customer_name, '')) LIKE ? OR COALESCE(customer_phone, '') LIKE ?)");
    params.push(asNumber, `%${search}%`, `%${search}%`);
  }
  if (isBusinessDate(query.from ?? "")) { clauses.push("business_date >= ?"); params.push(String(query.from)); }
  if (isBusinessDate(query.to ?? "")) { clauses.push("business_date <= ?"); params.push(String(query.to)); }
  // Show only (owner, 21 Dec 2026): money due, online to confirm, or both, which means EITHER, never only bills that are both.
  const needs: string[] = [];
  if (query.due === true) needs.push(`(status = 'SAVED' AND party_id IS NULL AND net_paisa > ${TAKEN})`);
  if (query.unconfirmed === true) needs.push(`(${PENDING} > 0)`);
  if (needs.length > 0) clauses.push(`(${needs.join(" OR ")})`);
  if (query.sale === SHOWROOM_SALE_KIND.CASH) clauses.push("party_id IS NULL");
  if (query.sale === SHOWROOM_SALE_KIND.CREDIT) clauses.push("party_id IS NOT NULL");
  return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
}

/** A saved bill's articles and sizes with their cartons: what an edit must price again. */
function sizesOfBill(bill: ShowroomBill): Map<string, SizeCartons> {
  return new Map(bill.lines.map((line) => [sizeKey(line.article, line.size), { variantId: line.productVariantId, article: line.article, size: line.size, cartons: line.cartons }]));
}

/** The bill's lines: one priced line for every article and size picked; the cartons are its colours'. */
function checkedLines(lines: readonly ShowroomBillLineInput[], items: readonly CheckedItem[]): CheckedLine[] {
  return pricedLines(lines, cartonsBySize(items));
}

/** One priced line for every article and size given, and for no other: each rate and less checked. */
function pricedLines(lines: readonly ShowroomBillLineInput[], sizes: ReadonlyMap<string, SizeCartons>): CheckedLine[] {
  const priced = pricesBySize(lines, sizes);
  return [...sizes.entries()].map(([key, size]) => {
    const name = `${size.article} ${size.size}`;
    const line = priced.get(key);
    if (!line) throw new ShowroomBillRefused(`${name} has no price on the bill.`);
    const rate = Number(line.pairRatePaisa);
    const less = Number(line.lessPerPairPaisa);
    const problem = showroomLessProblem(less, rate) ?? showroomPriceTypeProblem(showroomText(line.priceType), less);
    if (problem) throw new ShowroomBillRefused(`${name}: ${problem}`);
    const priceType: ShowroomPriceType = line.priceType === "B_TYPE" ? "B_TYPE" : "NORMAL";
    return { key, productVariantId: size.variantId, article: size.article, size: size.size, priceType, cartons: size.cartons, ratePaisa: rate, lessPaisa: less };
  });
}

export type ShowroomBillMethods = typeof showroomBillMethods;
