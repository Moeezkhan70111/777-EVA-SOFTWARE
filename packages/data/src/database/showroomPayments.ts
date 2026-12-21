// What a showroom customer paid for a cash bill, and the showroom's day closed (owner, 17-18 Dec 2026; docs/65 phase 4;
// local 142). The rules are @erp/domain showroomPayment.ts; here they are checked again and written.
//
//   receiveShowroomPayment   money taken against what a saved bill still owes. Idempotent by request id.
//   reverseShowroomPayment   a wrong payment, or online money that never arrived, undone with a reason (kept).
//   confirmShowroomPayment   bank, cheque or online money checked, on the showroom's computer or on PC1.
//   getShowroomDay           one day's money per method, what still waits to be confirmed, and its closing.
//   closeShowroomDay         the cash counted against the opening cash and the day's cash, once per open day.
//   reopenShowroomDay        an administrator's: a closed day opened again with a reason, its closing kept.
//
// Every payment is taken today (Asia/Karachi), whatever the bill's date: it is when the money came in. Money going back
// (a refund, a reversal) is also today's. A closed day takes no more money in or out until it is reopened.
//
// CONFIRMATION (owner, 18 Dec 2026: "PC1 can confirm too"). A confirmation is its own row named by the payment
// (showroom_payment_confirmations), so PC1 never writes the showroom's bill. A payment is confirmed when it was cash
// or card, or when its confirmation row exists. Unconfirmed money covers a bill but is not counted as paid.

import {
  SHOWROOM_BILL_STATUS,
  SHOWROOM_CONFIRM_SITE,
  SHOWROOM_PAYMENT_METHOD,
  SHOWROOM_PAYMENT_STATUS,
  businessToday,
  isBusinessDate,
  isShowroomPaymentMethod,
  settleShowroomPayments,
  showroomCountedCashProblem,
  showroomDrawer,
  showroomMethodDays,
  showroomPaymentStatusOnReceipt,
  showroomReasonProblem,
  type ShowroomAppliedPayment,
  type ShowroomConfirmSite,
  type ShowroomMethodDay,
  type ShowroomPaymentDetail,
  type ShowroomPaymentDetails,
  type ShowroomPaymentEntry,
  type ShowroomPaymentMethod,
  type ShowroomPaymentStatus,
} from "@erp/domain";
import crypto from "node:crypto";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import type { ShowroomBill } from "./showroomBills.js";
import {
  SHOWROOM_UUID,
  ShowroomBillRefused,
  showroomNullable,
  showroomOptional,
  showroomText,
  showroomTransaction,
  showroomWho,
  type ShowroomRow,
} from "./showroomStock.js";

export interface ShowroomBillPayment {
  readonly id: string;
  readonly paymentNo: number;
  readonly method: ShowroomPaymentMethod;
  readonly amountPaisa: number;
  /** Cash handed over (amount + change); null for every other method. */
  readonly tenderedPaisa: number | null;
  /** Its method's details, as the cash voucher keeps them (bank / account title, cheque, online from / to, reference). */
  readonly details: ShowroomPaymentDetails;
  /** As it stands now: a payment to be checked that has a confirmation reads CONFIRMED. */
  readonly status: ShowroomPaymentStatus;
  /** Bank, cheque or online money: checked before it counts (kept after a refund or reversal). */
  readonly needsConfirm: boolean;
  readonly businessDate: string;
  readonly receivedBy: string;
  readonly receivedAt: string;
  readonly confirmedBy: string | null;
  readonly confirmedAt: string | null;
  readonly confirmedSite: ShowroomConfirmSite | null;
  /** Refunded or reversed: who, when, the day and why. */
  readonly voidBy: string | null;
  readonly voidDate: string | null;
  readonly voidReason: string | null;
}

export interface ShowroomPaymentInput {
  /** The screen's id for this press: sent twice, the money is taken once. */
  readonly requestId: string;
  readonly billId: string;
  readonly payments: readonly ShowroomPaymentEntry[];
  readonly receivedBy: string;
}

export interface ShowroomDayClosing {
  readonly id: string;
  readonly businessDate: string;
  readonly openingCashPaisa: number;
  /** The cash the day's payments brought in, less what went back. */
  readonly salesCashPaisa: number;
  readonly expectedCashPaisa: number;
  readonly countedCashPaisa: number;
  /** Counted minus expected: below 0 the drawer is short, above 0 it is over. */
  readonly differencePaisa: number;
  readonly unconfirmedPaisa: number;
  readonly note: string | null;
  readonly closedBy: string;
  readonly closedAt: string;
  readonly reopenedBy: string | null;
  readonly reopenedAt: string | null;
  readonly reopenReason: string | null;
}

export interface ShowroomDay {
  readonly date: string;
  readonly methods: readonly ShowroomMethodDay[];
  /** The cash the day's payments brought in, less what went back (the opening cash is added at closing). */
  readonly salesCashPaisa: number;
  /** Online money received up to this day that still waits to be confirmed. */
  readonly unconfirmedCount: number;
  readonly unconfirmedPaisa: number;
  /** The day's closing while it is closed; null while it is open. */
  readonly closing: ShowroomDayClosing | null;
  /** Earlier closings of this day that an administrator reopened, newest first. */
  readonly reopened: readonly ShowroomDayClosing[];
}

export interface ShowroomDayCloseInput {
  readonly businessDate: string;
  readonly openingCashPaisa: number;
  readonly countedCashPaisa: number;
  readonly note?: string;
  readonly closedBy: string;
}

/** A payment's status as it stands: a confirmation turns an unconfirmed one confirmed. */
const STATUS_NOW = `CASE WHEN p.status = 'UNCONFIRMED' AND c.id IS NOT NULL THEN 'CONFIRMED' ELSE p.status END`;
const PAYMENT_ROWS = `SELECT p.*, ${STATUS_NOW} AS status_now, c.confirmed_by, c.confirmed_at, c.confirmed_site
  FROM showroom_bill_payments p LEFT JOIN showroom_payment_confirmations c ON c.id = p.id`;
/** Online money not yet confirmed, as an SQL condition on p. */
export const PENDING_PAYMENT = "p.status = 'UNCONFIRMED' AND NOT EXISTS (SELECT 1 FROM showroom_payment_confirmations c WHERE c.id = p.id)";

/** Each detail and the column that keeps it (the cash voucher's own names). */
const DETAIL_COLUMNS: ReadonlyArray<readonly [ShowroomPaymentDetail, string]> = [
  ["bankAccountTitle", "bank_account_title"], ["chequeNumber", "cheque_number"], ["chequeDate", "cheque_date"],
  ["onlineFrom", "online_from"], ["onlineTo", "online_to"], ["referenceNo", "reference_no"],
];

const methodOf = (value: unknown): ShowroomPaymentMethod => (isShowroomPaymentMethod(value) ? value : SHOWROOM_PAYMENT_METHOD.CASH);
const STATUSES: readonly string[] = Object.values(SHOWROOM_PAYMENT_STATUS);
const statusOf = (value: unknown): ShowroomPaymentStatus =>
  STATUSES.includes(String(value)) ? (String(value) as ShowroomPaymentStatus) : SHOWROOM_PAYMENT_STATUS.UNCONFIRMED;
const siteOf = (value: unknown): ShowroomConfirmSite | null =>
  value === SHOWROOM_CONFIRM_SITE.FACTORY || value === SHOWROOM_CONFIRM_SITE.SHOWROOM ? value : null;

/** A payment row's details: only those it carries. */
const detailsOf = (row: ShowroomRow): ShowroomPaymentDetails => {
  const details: ShowroomPaymentDetails = {};
  for (const [detail, column] of DETAIL_COLUMNS) {
    const value = showroomNullable(row[column]);
    if (value) details[detail] = value;
  }
  return details;
};

export const paymentOf = (row: ShowroomRow): ShowroomBillPayment => ({
  id: showroomText(row.id), paymentNo: Number(row.payment_no), method: methodOf(row.method), amountPaisa: Number(row.amount_paisa),
  tenderedPaisa: row.tendered_paisa == null ? null : Number(row.tendered_paisa), details: detailsOf(row),
  status: statusOf(row.status_now ?? row.status), needsConfirm: Number(row.needs_confirm) === 1, businessDate: showroomText(row.business_date),
  receivedBy: showroomText(row.received_by), receivedAt: showroomText(row.received_at),
  confirmedBy: showroomNullable(row.confirmed_by), confirmedAt: showroomNullable(row.confirmed_at), confirmedSite: siteOf(row.confirmed_site),
  voidBy: showroomNullable(row.void_by), voidDate: showroomNullable(row.void_date), voidReason: showroomNullable(row.void_reason),
});

const closingOf = (row: ShowroomRow): ShowroomDayClosing => ({
  id: showroomText(row.id), businessDate: showroomText(row.business_date), openingCashPaisa: Number(row.opening_cash_paisa),
  salesCashPaisa: Number(row.sales_cash_paisa), expectedCashPaisa: Number(row.expected_cash_paisa), countedCashPaisa: Number(row.counted_cash_paisa),
  differencePaisa: Number(row.difference_paisa), unconfirmedPaisa: Number(row.unconfirmed_paisa), note: showroomNullable(row.note),
  closedBy: showroomText(row.closed_by), closedAt: showroomText(row.closed_at), reopenedBy: showroomNullable(row.reopened_by),
  reopenedAt: showroomNullable(row.reopened_at), reopenReason: showroomNullable(row.reopen_reason),
});

/** The typed payments, each field read as it came (the domain checks them). */
const entriesOf = (payments: readonly ShowroomPaymentEntry[] | undefined): ShowroomPaymentEntry[] =>
  (Array.isArray(payments) ? payments : []).map((entry) => ({ method: entry.method, amountPaisa: Number(entry.amountPaisa), details: detailsIn(entry.details) }));

/** The typed details, text only. */
const detailsIn = (details: unknown): ShowroomPaymentDetails => {
  const kept: ShowroomPaymentDetails = {};
  if (typeof details !== "object" || details === null) return kept;
  for (const [detail] of DETAIL_COLUMNS) {
    const value = (details as Record<string, unknown>)[detail];
    if (typeof value === "string") kept[detail] = value;
  }
  return kept;
};

const requireReason = (reason: unknown): string => {
  const text = showroomText(reason).trim();
  const problem = showroomReasonProblem(text);
  if (problem) throw new ShowroomBillRefused(problem);
  return text;
};

export const showroomPaymentMethods = {
  /** Money taken against what a saved bill still owes. Sent twice with one request id, it is taken once. */
  receiveShowroomPayment(this: SqliteDatabase, input: ShowroomPaymentInput): { bill: ShowroomBill; duplicate: boolean } {
    const by = showroomWho(input.receivedBy);
    const requestId = showroomText(input.requestId);
    if (!SHOWROOM_UUID.test(requestId)) throw new ShowroomBillRefused("This payment could not be identified. Nothing was changed. Try again.");
    const billId = showroomText(input.billId);
    const duplicate = showroomTransaction(this, () => {
      if (this.db.prepare("SELECT 1 AS here FROM showroom_bill_payments WHERE request_id = ? AND bill_id = ?").get(requestId, billId)) return true;
      const bill = this.getShowroomBill(billId);
      if (bill.status === SHOWROOM_BILL_STATUS.CANCELLED) throw new ShowroomBillRefused(`${bill.code} is cancelled: it takes no payment.`);
      if (bill.partyId) throw new ShowroomBillRefused(`${bill.code} is on ${bill.customerName ?? "its party"}'s ledger: its money is taken at the factory, not here.`);
      if (bill.duePaisa <= 0) throw new ShowroomBillRefused(`${bill.code} owes nothing more.`);
      const taken = this.takeShowroomPayments(bill.id, bill.duePaisa, input.payments, by, requestId);
      if (taken === 0) throw new ShowroomBillRefused("Enter the amount received, more than 0.");
      return false;
    });
    return { bill: this.getShowroomBill(billId), duplicate };
  },

  /** A wrong payment, or online money that never arrived, undone today with a reason. It stays, marked REVERSED. */
  reverseShowroomPayment(this: SqliteDatabase, input: { paymentId: string; reason: string; reversedBy: string }): ShowroomBill {
    const by = showroomWho(input.reversedBy);
    const reason = requireReason(input.reason);
    let billId = "";
    showroomTransaction(this, () => {
      const row = this.db.prepare("SELECT * FROM showroom_bill_payments WHERE id = ?").get(showroomText(input.paymentId)) as ShowroomRow | undefined;
      if (!row) throw new ShowroomBillRefused("That payment does not exist.");
      billId = showroomText(row.bill_id);
      if (row.status === SHOWROOM_PAYMENT_STATUS.REFUNDED || row.status === SHOWROOM_PAYMENT_STATUS.REVERSED) {
        throw new ShowroomBillRefused("That payment was already given back or reversed.");
      }
      const today = businessToday();
      this.requireShowroomDayOpen(today);
      this.db
        .prepare("UPDATE showroom_bill_payments SET status = 'REVERSED', void_by = ?, void_at = ?, void_date = ?, void_reason = ? WHERE id = ? AND status IN ('CONFIRMED', 'UNCONFIRMED')")
        .run(by, new Date().toISOString(), today, reason, showroomText(row.id));
    });
    return this.getShowroomBill(billId);
  },

  /**
   * Online money checked against the bank or wallet, on the showroom's computer or at the factory (PC1). One row named by
   * the payment: confirmed twice, from both places, it is still one confirmation.
   */
  confirmShowroomPayment(this: SqliteDatabase, input: { paymentId: string; confirmedBy: string; site: ShowroomConfirmSite }): ShowroomBill {
    const by = showroomWho(input.confirmedBy);
    const site = siteOf(input.site);
    if (!site) throw new ShowroomBillRefused("This computer's site is not known: nothing was confirmed.");
    const row = this.db.prepare(`${PAYMENT_ROWS} WHERE p.id = ?`).get(showroomText(input.paymentId)) as ShowroomRow | undefined;
    if (!row) throw new ShowroomBillRefused("That payment does not exist.");
    if (row.status_now !== SHOWROOM_PAYMENT_STATUS.UNCONFIRMED) throw new ShowroomBillRefused("That payment is not waiting to be confirmed.");
    this.db
      .prepare("INSERT INTO showroom_payment_confirmations (id, bill_id, confirmed_site, confirmed_by, confirmed_at) VALUES (?, ?, ?, ?, ?)")
      .run(showroomText(row.id), showroomText(row.bill_id), site, by, new Date().toISOString());
    return this.getShowroomBill(showroomText(row.bill_id));
  },

  /** One day's money per method, the online money still waiting, and its closing while it is closed. */
  getShowroomDay(this: SqliteDatabase, date: string): ShowroomDay {
    if (!isBusinessDate(date)) throw new ShowroomBillRefused("Choose the day.");
    const byMethod = (sql: string) => {
      const rows = this.db.prepare(sql).all(date) as ShowroomRow[];
      return Object.fromEntries(rows.map((row) => [methodOf(row.method), Number(row.paisa)])) as Partial<Record<ShowroomPaymentMethod, number>>;
    };
    const received = byMethod("SELECT method, SUM(amount_paisa) AS paisa FROM showroom_bill_payments WHERE business_date = ? GROUP BY method");
    const out = byMethod("SELECT method, SUM(amount_paisa) AS paisa FROM showroom_bill_payments WHERE void_date = ? GROUP BY method");
    const methods = showroomMethodDays(received, out);
    const pending = this.db
      .prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(p.amount_paisa), 0) AS paisa FROM showroom_bill_payments p WHERE ${PENDING_PAYMENT} AND p.business_date <= ?`)
      .get(date) as ShowroomRow;
    const closings = (this.db.prepare("SELECT * FROM showroom_day_closings WHERE business_date = ? ORDER BY closed_at DESC").all(date) as ShowroomRow[]).map(closingOf);
    return {
      date,
      methods,
      salesCashPaisa: methods.find((method) => method.method === SHOWROOM_PAYMENT_METHOD.CASH)?.netPaisa ?? 0,
      unconfirmedCount: Number(pending.n),
      unconfirmedPaisa: Number(pending.paisa),
      closing: closings.find((closing) => closing.reopenedAt === null) ?? null,
      reopened: closings.filter((closing) => closing.reopenedAt !== null),
    };
  },

  /** The day closed: the cash counted against the opening cash plus the day's cash. Once while the day is open. */
  closeShowroomDay(this: SqliteDatabase, input: ShowroomDayCloseInput): ShowroomDayClosing {
    const by = showroomWho(input.closedBy);
    const date = showroomText(input.businessDate);
    if (!isBusinessDate(date)) throw new ShowroomBillRefused("Choose the day to close.");
    if (date > businessToday()) throw new ShowroomBillRefused("A day can be closed only once it has started.");
    const counted = Number(input.countedCashPaisa);
    const opening = Number(input.openingCashPaisa);
    const problem = showroomCountedCashProblem(counted, opening);
    if (problem) throw new ShowroomBillRefused(problem);
    const id = crypto.randomUUID();
    showroomTransaction(this, () => {
      const day = this.getShowroomDay(date);
      if (day.closing) throw new ShowroomBillRefused(`${date} was already closed by ${day.closing.closedBy}.`);
      const net = (method: ShowroomPaymentMethod) => day.methods.find((entry) => entry.method === method)?.netPaisa ?? 0;
      const expected = showroomDrawer(opening, day.salesCashPaisa, counted).expectedPaisa;
      this.db
        .prepare(
          `INSERT INTO showroom_day_closings (id, business_date, opening_cash_paisa, sales_cash_paisa, expected_cash_paisa, counted_cash_paisa,
             difference_paisa, bank_paisa, cheque_paisa, online_paisa, card_paisa, unconfirmed_paisa, note, closed_by, closed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(id, date, opening, day.salesCashPaisa, expected, counted, counted - expected, net(SHOWROOM_PAYMENT_METHOD.BANK),
          net(SHOWROOM_PAYMENT_METHOD.CHEQUE), net(SHOWROOM_PAYMENT_METHOD.ONLINE), net(SHOWROOM_PAYMENT_METHOD.CARD), day.unconfirmedPaisa, showroomOptional(input.note, 300), by,
          new Date().toISOString());
    });
    return closingOf(this.db.prepare("SELECT * FROM showroom_day_closings WHERE id = ?").get(id) as ShowroomRow);
  },

  /** A closed day opened again by an administrator, with a reason. Its closing stays, marked reopened. */
  reopenShowroomDay(this: SqliteDatabase, input: { businessDate: string; reason: string; reopenedBy: string }): ShowroomDay {
    const by = showroomWho(input.reopenedBy);
    const reason = requireReason(input.reason);
    const date = showroomText(input.businessDate);
    showroomTransaction(this, () => {
      const day = this.getShowroomDay(date);
      if (!day.closing) throw new ShowroomBillRefused(`${date} is not closed.`);
      this.db
        .prepare("UPDATE showroom_day_closings SET reopened_by = ?, reopened_at = ?, reopen_reason = ? WHERE id = ? AND reopened_at IS NULL")
        .run(by, new Date().toISOString(), reason, day.closing.id);
    });
    return this.getShowroomDay(date);
  },

  /** @internal A bill's payments, oldest first, each as it stands now. */
  showroomBillPayments(this: SqliteDatabase, billId: string): ShowroomBillPayment[] {
    const rows = this.db.prepare(`${PAYMENT_ROWS} WHERE p.bill_id = ? ORDER BY p.payment_no`).all(billId) as ShowroomRow[];
    return rows.map(paymentOf);
  },

  /** @internal Refused while the day is closed: no money goes in or out of a closed day until it is reopened. */
  requireShowroomDayOpen(this: SqliteDatabase, date: string): void {
    if (this.db.prepare("SELECT 1 AS closed FROM showroom_day_closings WHERE business_date = ? AND reopened_at IS NULL").get(date)) {
      throw new ShowroomBillRefused(`Today's cash (${date}) is already closed. An administrator can reopen the day. Nothing was changed.`);
    }
  },

  /** @internal Typed payments taken against what is owed, written today under one request. Returns what the bill took. */
  takeShowroomPayments(this: SqliteDatabase, billId: string, owedPaisa: number, payments: readonly ShowroomPaymentEntry[] | undefined, by: string, requestId: string): number {
    const entries = entriesOf(payments);
    if (entries.length === 0) return 0;
    const settlement = settleShowroomPayments(owedPaisa, entries);
    if (settlement.problem) throw new ShowroomBillRefused(settlement.problem);
    if (settlement.payments.length === 0) return 0;
    const today = businessToday();
    this.requireShowroomDayOpen(today);
    const last = this.db.prepare("SELECT COALESCE(MAX(payment_no), 0) AS n FROM showroom_bill_payments WHERE bill_id = ?").get(billId) as ShowroomRow;
    settlement.payments.forEach((payment, index) => this.insertShowroomPayment(billId, Number(last.n) + index + 1, payment, today, by, requestId));
    return settlement.receivedPaisa + settlement.letGoPaisa;
  },

  /** @internal One payment written: cash and card confirmed as they are taken, bank, cheque and online money waiting to be checked. */
  insertShowroomPayment(this: SqliteDatabase, billId: string, paymentNo: number, payment: ShowroomAppliedPayment, date: string, by: string, requestId: string): void {
    const status = showroomPaymentStatusOnReceipt(payment.method);
    this.db
      .prepare(
        `INSERT INTO showroom_bill_payments (id, bill_id, payment_no, request_id, method, amount_paisa, tendered_paisa, bank_account_title,
           cheque_number, cheque_date, online_from, online_to, reference_no, status, needs_confirm, business_date, received_by, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(crypto.randomUUID(), billId, paymentNo, requestId, payment.method, payment.amountPaisa, payment.tenderedPaisa,
        ...DETAIL_COLUMNS.map(([detail]) => payment.details[detail] ?? null), status,
        status === SHOWROOM_PAYMENT_STATUS.UNCONFIRMED ? 1 : 0, date, by, new Date().toISOString());
  },

  /** @internal A cancelled bill's money given back today: every payment still standing marked REFUNDED with the reason. */
  refundShowroomPayments(this: SqliteDatabase, billId: string, by: string, nowIso: string, reason: string): void {
    const open = this.db.prepare("SELECT COUNT(*) AS n FROM showroom_bill_payments WHERE bill_id = ? AND status IN ('CONFIRMED', 'UNCONFIRMED')").get(billId) as ShowroomRow;
    if (Number(open.n) === 0) return;
    const today = businessToday();
    this.requireShowroomDayOpen(today);
    this.db
      .prepare("UPDATE showroom_bill_payments SET status = 'REFUNDED', void_by = ?, void_at = ?, void_date = ?, void_reason = ? WHERE bill_id = ? AND status IN ('CONFIRMED', 'UNCONFIRMED')")
      .run(by, nowIso, today, reason, billId);
  },
};

export type ShowroomPaymentMethods = typeof showroomPaymentMethods;
