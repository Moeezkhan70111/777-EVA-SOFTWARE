import {
  SHOWROOM_BILL_STATUS,
  SHOWROOM_PAID_STATE,
  SHOWROOM_PAYMENT_DETAIL,
  SHOWROOM_PAYMENT_METHODS,
  SHOWROOM_PAYMENT_STATUS,
  type ShowroomBillStatus,
  type ShowroomPaidState,
  type ShowroomConfirmSite,
  type ShowroomPaymentDetails,
  type ShowroomPaymentMethod,
  type ShowroomPaymentStatus,
} from "@erp/domain";
import { copy } from "../../config/copy";

// What Cash Customer Billing reads from the main process, checked at the boundary (R25). Every figure is the main
// process's (packages/data showroomBills.ts); money in paisa.

export type Checked<T> = { ok: true; value: T } | { ok: false; reason: string };

export interface ShowroomBillLine {
  readonly id: string;
  readonly lineNo: number;
  readonly productVariantId: string;
  readonly article: string;
  readonly size: string;
  readonly priceType: "NORMAL" | "B_TYPE";
  readonly cartons: number;
  readonly pairRatePaisa: number;
  readonly lessPerPairPaisa: number;
  readonly amountPaisa: number;
  readonly netPaisa: number;
}

/** One colour of a line: the cartons the bill took out of the showroom. Never printed. */
export interface ShowroomBillItem {
  readonly id: string;
  readonly lineId: string;
  readonly productVariantId: string;
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly cartons: number;
}

/** One payment the bill took: cash keeps what was handed over; online money waits to be confirmed. */
export interface ShowroomBillPayment {
  readonly id: string;
  readonly paymentNo: number;
  readonly method: ShowroomPaymentMethod;
  readonly amountPaisa: number;
  readonly tenderedPaisa: number | null;
  readonly details: ShowroomPaymentDetails;
  readonly status: ShowroomPaymentStatus;
  readonly needsConfirm: boolean;
  readonly businessDate: string;
  readonly receivedBy: string;
  readonly receivedAt: string;
  readonly confirmedBy: string | null;
  readonly confirmedAt: string | null;
  readonly confirmedSite: ShowroomConfirmSite | null;
  /** Refunded or reversed: who, the day and why. */
  readonly voidBy: string | null;
  readonly voidDate: string | null;
  readonly voidReason: string | null;
}

export interface ShowroomBill {
  readonly id: string;
  readonly billNumber: number;
  readonly code: string;
  readonly status: ShowroomBillStatus;
  readonly businessDate: string;
  /** The ledger party it was sold to on credit (local 147); null for a walk-in, whose name is customerName. */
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
  /** Its confirmed money, what it still owes, and its online money waiting to be confirmed (not paid, not owed). */
  readonly paidPaisa: number;
  readonly duePaisa: number;
  /** The rest let go: settles the bill, is not money. */
  readonly letGoPaisa: number;
  readonly unconfirmedPaisa: number;
  readonly paidState: ShowroomPaidState;
  /** How it was paid (first taken first), and what a cancel gave back. */
  readonly paidMethods: readonly ShowroomPaymentMethod[];
  readonly refundedPaisa: number;
  /** Empty in a list: only one bill read alone carries its lines, items and payments. */
  readonly lines: readonly ShowroomBillLine[];
  readonly items: readonly ShowroomBillItem[];
  readonly payments: readonly ShowroomBillPayment[];
}

type Shape = Record<string, (value: unknown) => boolean>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isCount = (value: unknown): boolean => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isText = (value: unknown): boolean => typeof value === "string";
const isTextOrNull = (value: unknown): boolean => value === null || isText(value);
const isOneOf = (values: readonly string[]) => (value: unknown): boolean => typeof value === "string" && values.includes(value);
const isCountOrNull = (value: unknown): boolean => value === null || isCount(value);
const isWhole = (value: unknown): boolean => typeof value === "number" && Number.isInteger(value);

const DETAIL_NAMES: readonly string[] = Object.values(SHOWROOM_PAYMENT_DETAIL);
/** A payment's details: known names, text values. */
const isDetails = (value: unknown): boolean =>
  isRecord(value) && Object.entries(value).every(([name, text]) => DETAIL_NAMES.includes(name) && typeof text === "string");

const BILL_LINE: Shape = {
  id: isText, lineNo: isCount, productVariantId: isText, article: isText, size: isText, priceType: isOneOf(["NORMAL", "B_TYPE"]),
  cartons: isCount, pairRatePaisa: isCount, lessPerPairPaisa: isCount, amountPaisa: isCount, netPaisa: isCount,
};
const BILL_ITEM: Shape = {
  id: isText, lineId: isText, productVariantId: isText, article: isText, size: isText, color: isText, cartons: isCount,
};
const BILL: Shape = {
  id: isText, billNumber: isCount, code: isText, status: isOneOf(Object.values(SHOWROOM_BILL_STATUS)),
  businessDate: isText, partyId: isTextOrNull, customerName: isTextOrNull, customerPhone: isTextOrNull, bookNo: isTextOrNull,
  billLessPerPairPaisa: isCount, totalCartons: isCount, totalPairs: isCount, grossPaisa: isCount,
  lessPaisa: isCount, netPaisa: isCount, remarks: isTextOrNull, createdBy: isText, createdAt: isText, cancelledBy: isTextOrNull,
  cancelledAt: isTextOrNull, cancelReason: isTextOrNull, editCount: isCount, editedBy: isTextOrNull, editedAt: isTextOrNull,
  lessPerPairLowPaisa: isCount, lessPerPairHighPaisa: isCount,
  paidPaisa: isCount, duePaisa: isCount, unconfirmedPaisa: isCount, paidState: isOneOf(Object.values(SHOWROOM_PAID_STATE)),
  paidMethods: (value) => Array.isArray(value) && value.every(isOneOf(SHOWROOM_PAYMENT_METHODS)), refundedPaisa: isCount, letGoPaisa: isCount,
};
const BILL_PAYMENT: Shape = {
  id: isText, paymentNo: isCount, method: isOneOf(SHOWROOM_PAYMENT_METHODS), amountPaisa: isCount, tenderedPaisa: isCountOrNull,
  details: isDetails, status: isOneOf(Object.values(SHOWROOM_PAYMENT_STATUS)), needsConfirm: (value) => typeof value === "boolean", businessDate: isText,
  receivedBy: isText, receivedAt: isText, confirmedBy: isTextOrNull, confirmedAt: isTextOrNull,
  confirmedSite: (value) => value === null || isOneOf(["SHOWROOM", "FACTORY"])(value), voidBy: isTextOrNull, voidDate: isTextOrNull, voidReason: isTextOrNull,
};

const fits = (value: unknown, shape: Shape): value is Record<string, unknown> =>
  isRecord(value) && Object.entries(shape).every(([field, check]) => check(value[field]));

/** A list field whose every entry fits its shape: absent in a list reply, so it reads as none. */
const rowsOf = (value: unknown, shape: Shape): unknown[] | null => {
  const rows = value === undefined ? [] : value;
  return Array.isArray(rows) && rows.every((row) => fits(row, shape)) ? rows : null;
};

/** A bill with its lines and items, every field checked against its shape; null when anything does not fit. */
function readBill(value: unknown): ShowroomBill | null {
  if (!fits(value, BILL)) return null;
  const lines = rowsOf(value.lines, BILL_LINE);
  const items = rowsOf(value.items, BILL_ITEM);
  const payments = rowsOf(value.payments, BILL_PAYMENT);
  if (!lines || !items || !payments) return null;
  return { ...value, lines, items, payments } as unknown as ShowroomBill;
}

const failed = (reply: unknown): { ok: false; reason: string } => ({
  ok: false,
  reason: isRecord(reply) && typeof reply.reason === "string" ? reply.reason : copy.showroomBill.failed,
});

/** One bill as a write or a read answers it; null when a read by number finds none. */
function parseOne(reply: unknown): Checked<ShowroomBill | null> {
  if (!isRecord(reply) || reply.accepted !== true) return failed(reply);
  if (reply.bill === null) return { ok: true, value: null };
  const bill = readBill(reply.bill);
  return bill ? { ok: true, value: bill } : { ok: false, reason: copy.showroomBill.unreadable };
}

/** A write's or an id read's answer: the document must be there. */
function required<T>(checked: Checked<T | null>): Checked<T> {
  if (!checked.ok) return checked;
  return checked.value === null ? { ok: false, reason: copy.showroomBill.unreadable } : { ok: true, value: checked.value };
}

export const parseBillReply = (reply: unknown): Checked<ShowroomBill> => required(parseOne(reply));
export const parseMaybeBillReply = (reply: unknown): Checked<ShowroomBill | null> => parseOne(reply);

/** The highest bill number on a page of bills, or 0 when there are none: where the ‹ › navigator starts. */
export function parseLatestNumber(reply: unknown): number | null {
  if (!isRecord(reply) || reply.accepted !== true || !isRecord(reply.page)) return null;
  const rows = reply.page.bills;
  if (!Array.isArray(rows)) return null;
  return Math.max(0, ...rows.map((row) => (isRecord(row) && isCount(row.billNumber) ? Number(row.billNumber) : 0)));
}

/** The saved bills among a list's matches, summed (cancelled ones are listed, never counted). Money in paisa. */
export interface ShowroomBillTotals {
  readonly bills: number;
  readonly pairs: number;
  readonly grossPaisa: number;
  readonly lessPaisa: number;
  readonly netPaisa: number;
  readonly receivedPaisa: number;
  readonly pendingPaisa: number;
  readonly duePaisa: number;
  /** Sold on credit to ledger parties (local 147): on their ledgers, not owed at the counter. */
  readonly onAccountPaisa: number;
}

export interface ShowroomBillList {
  readonly bills: readonly ShowroomBill[];
  readonly total: number;
  readonly page: number;
  readonly pages: number;
  readonly totals: ShowroomBillTotals;
  readonly days: readonly ShowroomBillDay[];
}

const TOTALS: Shape = { bills: isCount, pairs: isCount, grossPaisa: isCount, lessPaisa: isCount, netPaisa: isCount, receivedPaisa: isCount, pendingPaisa: isCount, duePaisa: isCount, onAccountPaisa: isCount };

/** A page of bills with its sums; one malformed bill fails the read, so a list with bills missing is never shown. */
export function parseBillList(reply: unknown): Checked<ShowroomBillList> {
  if (!isRecord(reply) || reply.accepted !== true) return failed(reply);
  const page = reply.page;
  if (!isRecord(page) || !Array.isArray(page.bills) || !isCount(page.total) || !isCount(page.page) || !isCount(page.pages) || !fits(page.totals, TOTALS)) {
    return { ok: false, reason: copy.showroomBill.unreadable };
  }
  const bills = page.bills.map(readBill);
  const days = Array.isArray(page.days) && page.days.every((day) => fits(day, { ...TOTALS, date: isText })) ? page.days : null;
  if (!days || !bills.every((bill): bill is ShowroomBill => bill !== null)) return { ok: false, reason: copy.showroomBill.unreadable };
  return {
    ok: true,
    value: {
      bills, total: Number(page.total), page: Number(page.page), pages: Number(page.pages),
      totals: page.totals as unknown as ShowroomBillTotals, days: days as unknown as ShowroomBillDay[],
    },
  };
}

/** One day of the list, its saved bills summed over everything the list matches. */
export interface ShowroomBillDay extends ShowroomBillTotals {
  readonly date: string;
}

/** One method's money on a day: what came in, what was given back, and what that leaves. */
export interface ShowroomMethodDay {
  readonly method: ShowroomPaymentMethod;
  readonly receivedPaisa: number;
  readonly refundedPaisa: number;
  readonly netPaisa: number;
}

/** A day closed: the cash counted against the cash expected (difference below 0 is short). */
export interface ShowroomDayClosing {
  readonly id: string;
  readonly businessDate: string;
  readonly openingCashPaisa: number;
  readonly salesCashPaisa: number;
  readonly expectedCashPaisa: number;
  readonly countedCashPaisa: number;
  readonly differencePaisa: number;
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
  /** The cash the day's payments brought in, less what went back. */
  readonly salesCashPaisa: number;
  /** Online money received up to this day still waiting to be confirmed. */
  readonly unconfirmedCount: number;
  readonly unconfirmedPaisa: number;
  readonly closing: ShowroomDayClosing | null;
  /** Earlier closings an administrator reopened. */
  readonly reopened: readonly ShowroomDayClosing[];
}

const METHOD_DAY: Shape = { method: isOneOf(SHOWROOM_PAYMENT_METHODS), receivedPaisa: isCount, refundedPaisa: isCount, netPaisa: isWhole };
const CLOSING: Shape = {
  id: isText, businessDate: isText, openingCashPaisa: isCount, salesCashPaisa: isWhole, expectedCashPaisa: isWhole, countedCashPaisa: isCount,
  differencePaisa: isWhole, note: isTextOrNull, closedBy: isText, closedAt: isText, reopenedBy: isTextOrNull, reopenedAt: isTextOrNull,
  reopenReason: isTextOrNull,
};
const DAY: Shape = { date: isText, salesCashPaisa: isWhole, unconfirmedCount: isCount, unconfirmedPaisa: isCount };

const readClosing = (value: unknown): ShowroomDayClosing | null => (fits(value, CLOSING) ? (value as unknown as ShowroomDayClosing) : null);

/** One day's money as the main process summed it, with its closing when the day was closed. */
export function parseDayReply(reply: unknown): Checked<ShowroomDay> {
  if (!isRecord(reply) || reply.accepted !== true) return failed(reply);
  const day = reply.day;
  if (!fits(day, DAY) || !Array.isArray(day.methods) || !day.methods.every((method) => fits(method, METHOD_DAY))) {
    return { ok: false, reason: copy.showroomBill.unreadable };
  }
  const closing = day.closing === null ? null : readClosing(day.closing);
  const reopened = Array.isArray(day.reopened) ? day.reopened.map(readClosing) : null;
  if ((day.closing !== null && closing === null) || !reopened || reopened.some((entry) => entry === null)) {
    return { ok: false, reason: copy.showroomBill.unreadable };
  }
  return { ok: true, value: { ...(day as unknown as ShowroomDay), closing, reopened: reopened as ShowroomDayClosing[] } };
}

/** A day just closed. */
export function parseClosingReply(reply: unknown): Checked<ShowroomDayClosing> {
  if (!isRecord(reply) || reply.accepted !== true) return failed(reply);
  const closing = readClosing(reply.closing);
  return closing ? { ok: true, value: closing } : { ok: false, reason: copy.showroomBill.unreadable };
}

/** A party the showroom may bill on credit (local 147): ticked Showroom allowed on PC1. */
export interface ShowroomPartyOption {
  readonly id: string;
  readonly partyCode: string;
  readonly partyName: string;
  readonly partyNameUrdu: string;
  readonly city: string | null;
}

const SHOWROOM_PARTY: Shape = { id: isText, partyCode: isText, partyName: isText, partyNameUrdu: isText, city: isTextOrNull };

/** The showroom's parties, each checked (R25): an entry that does not fit fails the whole answer. */
export function parseShowroomParties(reply: unknown): Checked<ShowroomPartyOption[]> {
  if (!isRecord(reply) || reply.accepted !== true) return failed(reply);
  const parties = reply.parties;
  if (!Array.isArray(parties) || !parties.every((party) => fits(party, SHOWROOM_PARTY))) return { ok: false, reason: copy.showroomBill.unreadable };
  return { ok: true, value: parties as unknown as ShowroomPartyOption[] };
}
