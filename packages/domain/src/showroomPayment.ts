// What a showroom customer pays for a cash bill, and the showroom's daily closing (owner, 17 Dec 2026; docs/65 phase 4).
//
// THE OWNER'S RULES (17 Dec 2026):
//   - A bill may be paid in any way: cash, bank transfer, cheque, online transfer (JazzCash, Easypaisa, Raast…) or a
//     card, and in more than one way at once (part cash, part online). Each mode asks the same details the factory's cash
//     voucher asks (owner, 18 Dec 2026): bank / account title; cheque number and date; sent from, sent to, reference.
//   - A bill may be saved unpaid or part paid, and the rest received later ("settle").
//   - Cash handed over beyond what is due is CHANGE given back: only what the bill took is recorded.
//   - REST (owner, 18 Dec 2026): what is left after the money taken may be let go — the showroom compensates the
//     customer and takes nothing for it. It settles the bill but is never money: not paid, not in the drawer, not in the
//     day's closing, never refunded. It is kept like a payment (who, when) and can be reversed with a reason.
//   - Bank, cheque and online money stays UNCONFIRMED until someone checks the account (a cheque: until it clears) and
//     confirms it, on the showroom's computer or on PC1 (owner, 18 Dec 2026). Cash and card are confirmed when
//     received. Unconfirmed money is not counted as paid: the bill waits for it (AWAITING).
//   - A wrong payment, or online money that never arrived, is REVERSED with a reason. A cancelled bill's payments are
//     REFUNDED. Neither is ever deleted, and each counts as money out on the day it happened.
//   - At the end of a day the cash counted in the drawer is compared with the cash expected: the opening cash plus the
//     cash the day's payments brought in, less what went back. An administrator may reopen a closed day, with a reason.
//
// No ledger: the customer is a walk-in. Money in paisa (R15). One source for the arithmetic: the screen shows it, the
// data layer checks it again.

export const SHOWROOM_PAYMENT_METHOD = {
  CASH: "CASH",
  BANK: "BANK",
  CHEQUE: "CHEQUE",
  ONLINE: "ONLINE",
  CARD: "CARD",
  /** Not money: the leftover the showroom lets go. */
  REST: "REST",
} as const;

export type ShowroomPaymentMethod = (typeof SHOWROOM_PAYMENT_METHOD)[keyof typeof SHOWROOM_PAYMENT_METHOD];

export const SHOWROOM_PAYMENT_METHODS: readonly ShowroomPaymentMethod[] = Object.values(SHOWROOM_PAYMENT_METHOD);
/** The methods that are money (every one but REST): the day's closing and refunds count only these. */
export const SHOWROOM_MONEY_METHODS: readonly ShowroomPaymentMethod[] = SHOWROOM_PAYMENT_METHODS.filter((method) => method !== SHOWROOM_PAYMENT_METHOD.REST);

export const SHOWROOM_PAYMENT_STATUS = {
  CONFIRMED: "CONFIRMED",
  UNCONFIRMED: "UNCONFIRMED",
  /** Given back: the bill was cancelled. Kept, never deleted. */
  REFUNDED: "REFUNDED",
  /** Undone: typed wrong, or online money that never arrived. Kept with its reason, never deleted. */
  REVERSED: "REVERSED",
} as const;

export type ShowroomPaymentStatus = (typeof SHOWROOM_PAYMENT_STATUS)[keyof typeof SHOWROOM_PAYMENT_STATUS];

/** A bill's state of payment, read from what it took against its net. */
export const SHOWROOM_PAID_STATE = {
  PAID: "PAID",
  /** Fully covered, but some of it is online money not yet confirmed. */
  AWAITING: "AWAITING",
  PART_PAID: "PART_PAID",
  UNPAID: "UNPAID",
  /** A bill to a ledger party (local 143): on credit, owed on the party's ledger, never at the counter. */
  ON_ACCOUNT: "ON_ACCOUNT",
} as const;

export type ShowroomPaidState = (typeof SHOWROOM_PAID_STATE)[keyof typeof SHOWROOM_PAID_STATE];

/** The longest any one detail (a title, a number, a reference) may be. */
export const SHOWROOM_PAYMENT_DETAIL_MAX = 60;
export const SHOWROOM_MAX_PAYMENTS = 20;

export const isShowroomPaymentMethod = (value: unknown): value is ShowroomPaymentMethod =>
  typeof value === "string" && (SHOWROOM_PAYMENT_METHODS as readonly string[]).includes(value);

/** Bank, cheque and online money is checked (a cheque: cleared) before it counts as confirmed. */
export const showroomPaymentNeedsConfirm = (method: ShowroomPaymentMethod): boolean =>
  method === SHOWROOM_PAYMENT_METHOD.BANK || method === SHOWROOM_PAYMENT_METHOD.CHEQUE || method === SHOWROOM_PAYMENT_METHOD.ONLINE;

/** The status a payment is recorded with when received. */
export const showroomPaymentStatusOnReceipt = (method: ShowroomPaymentMethod): ShowroomPaymentStatus =>
  showroomPaymentNeedsConfirm(method) ? SHOWROOM_PAYMENT_STATUS.UNCONFIRMED : SHOWROOM_PAYMENT_STATUS.CONFIRMED;

/** The details a payment may carry: the cash voucher's own (bank / account title, cheque, online from / to, reference). */
export const SHOWROOM_PAYMENT_DETAIL = {
  BANK_ACCOUNT_TITLE: "bankAccountTitle",
  CHEQUE_NUMBER: "chequeNumber",
  CHEQUE_DATE: "chequeDate",
  ONLINE_FROM: "onlineFrom",
  ONLINE_TO: "onlineTo",
  REFERENCE_NO: "referenceNo",
} as const;

export type ShowroomPaymentDetail = (typeof SHOWROOM_PAYMENT_DETAIL)[keyof typeof SHOWROOM_PAYMENT_DETAIL];
export type ShowroomPaymentDetails = Partial<Record<ShowroomPaymentDetail, string>>;

/** Which details each method asks, in the cash voucher's order. Cash and card ask none. */
export const SHOWROOM_METHOD_DETAILS: Record<ShowroomPaymentMethod, readonly ShowroomPaymentDetail[]> = {
  CASH: [],
  BANK: ["bankAccountTitle"],
  CHEQUE: ["bankAccountTitle", "chequeNumber", "chequeDate"],
  ONLINE: ["onlineFrom", "onlineTo", "referenceNo"],
  CARD: [],
  REST: [],
};

/** The one detail each checked method must carry, so the money can be found when it is confirmed. */
const REQUIRED_DETAIL: Partial<Record<ShowroomPaymentMethod, { detail: ShowroomPaymentDetail; problem: string }>> = {
  BANK: { detail: "bankAccountTitle", problem: "Enter the bank / account title the transfer came into." },
  CHEQUE: { detail: "chequeNumber", problem: "Enter the cheque number." },
  ONLINE: { detail: "referenceNo", problem: "Enter the reference number of the online transfer." },
};

/** One payment as the desk typed it: for cash, the amount handed over (change may come back). */
export interface ShowroomPaymentEntry {
  readonly method: ShowroomPaymentMethod;
  readonly amountPaisa: number;
  readonly details?: ShowroomPaymentDetails;
}

/** The method's own details, trimmed; any other detail dropped. */
export function showroomPaymentDetails(method: ShowroomPaymentMethod, details: ShowroomPaymentDetails | undefined): ShowroomPaymentDetails {
  const kept: ShowroomPaymentDetails = {};
  for (const detail of SHOWROOM_METHOD_DETAILS[method] ?? []) {
    const value = (details?.[detail] ?? "").trim();
    if (value) kept[detail] = value;
  }
  return kept;
}

/** Why a typed payment cannot be taken; null when it can. */
export function showroomPaymentProblem(entry: ShowroomPaymentEntry): string | null {
  if (!isShowroomPaymentMethod(entry.method)) return "Choose how the customer paid.";
  if (!Number.isInteger(entry.amountPaisa) || entry.amountPaisa <= 0) {
    return entry.method === SHOWROOM_PAYMENT_METHOD.REST ? "Nothing is left on the bill to let go." : "Enter the amount received, more than 0.";
  }
  const details = showroomPaymentDetails(entry.method, entry.details);
  const required = REQUIRED_DETAIL[entry.method];
  if (required && !details[required.detail]) return required.problem;
  if (Object.values(details).some((value) => value.length > SHOWROOM_PAYMENT_DETAIL_MAX)) return "A payment detail is too long.";
  if (details.chequeDate && !/^\d{4}-\d{2}-\d{2}$/.test(details.chequeDate)) return "Enter the cheque date as a date.";
  return null;
}

/** One payment as the bill keeps it: cash cut down to what the bill took. */
export interface ShowroomAppliedPayment {
  readonly method: ShowroomPaymentMethod;
  readonly amountPaisa: number;
  /** For cash: what was handed over (amount + change). Null for every other method. */
  readonly tenderedPaisa: number | null;
  /** Its method's details as typed (trimmed); none for cash and card. */
  readonly details: ShowroomPaymentDetails;
}

export interface ShowroomSettlement {
  readonly payments: readonly ShowroomAppliedPayment[];
  /** The money the bill takes now (never the rest let go). */
  readonly receivedPaisa: number;
  /** The rest let go: settles the bill, is not money. */
  readonly letGoPaisa: number;
  /** Cash given back to the customer. */
  readonly changePaisa: number;
  /** What is still owed after these payments. */
  readonly duePaisa: number;
  readonly problem: string | null;
}

/**
 * Takes typed payments against what a bill still owes. Cash comes last: the other methods are taken at their amount
 * (they may not be more than what is owed), then cash covers the rest and anything over is change.
 */
export function settleShowroomPayments(owedPaisa: number, entries: readonly ShowroomPaymentEntry[]): ShowroomSettlement {
  const owed = Math.max(0, owedPaisa);
  const none = (problem: string | null): ShowroomSettlement => ({ payments: [], receivedPaisa: 0, letGoPaisa: 0, changePaisa: 0, duePaisa: owed, problem });
  if (entries.length > SHOWROOM_MAX_PAYMENTS) return none(`One bill takes at most ${SHOWROOM_MAX_PAYMENTS} payments at once.`);
  for (const entry of entries) {
    const problem = showroomPaymentProblem(entry);
    if (problem) return none(problem);
  }
  const { CASH, REST } = SHOWROOM_PAYMENT_METHOD;
  const others = entries.filter((entry) => entry.method !== CASH && entry.method !== REST);
  const cash = entries.filter((entry) => entry.method === CASH);
  const rest = entries.filter((entry) => entry.method === REST);
  if (rest.length > 1) return none("Let the rest go once.");
  const othersTotal = others.reduce((sum, entry) => sum + entry.amountPaisa, 0);
  if (othersTotal > owed) return none("Bank, cheque, online and card payments are more than the bill owes. Only cash can give change.");
  let left = owed - othersTotal;
  let changePaisa = 0;
  const applied: ShowroomAppliedPayment[] = others.map((entry) => ({ method: entry.method, amountPaisa: entry.amountPaisa, tenderedPaisa: null, details: showroomPaymentDetails(entry.method, entry.details) }));
  for (const entry of cash) {
    const taken = Math.min(entry.amountPaisa, left);
    changePaisa += entry.amountPaisa - taken;
    left -= taken;
    if (taken > 0) applied.push({ method: entry.method, amountPaisa: taken, tenderedPaisa: entry.amountPaisa, details: {} });
  }
  const receivedPaisa = applied.reduce((sum, payment) => sum + payment.amountPaisa, 0);
  const letGoPaisa = rest[0]?.amountPaisa ?? 0;
  if (letGoPaisa > left) return none("The rest let go is more than what is left on the bill.");
  if (letGoPaisa > 0) applied.push({ method: REST, amountPaisa: letGoPaisa, tenderedPaisa: null, details: {} });
  return { payments: applied, receivedPaisa, letGoPaisa, changePaisa, duePaisa: left - letGoPaisa, problem: null };
}

/**
 * A bill's state from its confirmed money and its money still waiting to be confirmed: paid in full, covered but waiting
 * for an online payment to be confirmed, part paid, or nothing received yet.
 */
export function showroomPaidState(netPaisa: number, confirmedPaisa: number, pendingPaisa = 0): ShowroomPaidState {
  if (confirmedPaisa >= netPaisa) return SHOWROOM_PAID_STATE.PAID;
  if (confirmedPaisa + pendingPaisa >= netPaisa) return SHOWROOM_PAID_STATE.AWAITING;
  return confirmedPaisa + pendingPaisa > 0 ? SHOWROOM_PAID_STATE.PART_PAID : SHOWROOM_PAID_STATE.UNPAID;
}

/** Why a payment cannot be reversed, a cancel undone or a day reopened: a reason is always given. */
export function showroomReasonProblem(reason: string): string | null {
  const text = reason.trim();
  if (text.length === 0) return "Give a reason. Every computer shows it.";
  if (text.length > 200) return "The reason is too long.";
  return null;
}

/** One method's money on one day: what came in, what was given back, and what that leaves. */
export interface ShowroomMethodDay {
  readonly method: ShowroomPaymentMethod;
  readonly receivedPaisa: number;
  readonly refundedPaisa: number;
  readonly netPaisa: number;
}

/** The day's money per method, every method listed, from what came in and what went back that day. */
export function showroomMethodDays(
  received: Partial<Record<ShowroomPaymentMethod, number>>,
  refunded: Partial<Record<ShowroomPaymentMethod, number>>
): ShowroomMethodDay[] {
  return SHOWROOM_MONEY_METHODS.map((method) => {
    const receivedPaisa = received[method] ?? 0;
    const refundedPaisa = refunded[method] ?? 0;
    return { method, receivedPaisa, refundedPaisa, netPaisa: receivedPaisa - refundedPaisa };
  });
}

/** Why a day's counted or opening cash cannot be recorded; null when it can. */
export function showroomCountedCashProblem(countedPaisa: number, openingPaisa = 0): string | null {
  if (!Number.isInteger(openingPaisa) || openingPaisa < 0) return "Enter the cash in the drawer at the start of the day, 0 or more.";
  if (!Number.isInteger(countedPaisa) || countedPaisa < 0) return "Enter the cash counted in the drawer, 0 or more.";
  return null;
}

/** Where an online payment was confirmed: on the showroom's computer, or at the factory (PC1). */
export const SHOWROOM_CONFIRM_SITE = { SHOWROOM: "SHOWROOM", FACTORY: "FACTORY" } as const;
export type ShowroomConfirmSite = (typeof SHOWROOM_CONFIRM_SITE)[keyof typeof SHOWROOM_CONFIRM_SITE];

/** What cancelling a bill gives back, by how it goes back: cash from the drawer, card, confirmed online, and unconfirmed. */
export interface ShowroomRefundSplit {
  readonly cashPaisa: number;
  readonly cardPaisa: number;
  /** Bank, cheque and online money that was confirmed: sent back the same way. */
  readonly onlinePaisa: number;
  /** Money never confirmed: check whether it arrived (or the cheque cleared) before sending anything back. */
  readonly pendingPaisa: number;
  readonly totalPaisa: number;
}

/** The payments still standing on a bill, split by how they would be given back. */
export function showroomRefundSplit(payments: readonly { method: ShowroomPaymentMethod; amountPaisa: number; status: ShowroomPaymentStatus }[]): ShowroomRefundSplit {
  let cashPaisa = 0;
  let cardPaisa = 0;
  let onlinePaisa = 0;
  let pendingPaisa = 0;
  for (const payment of payments) {
    if (payment.status === SHOWROOM_PAYMENT_STATUS.UNCONFIRMED) pendingPaisa += payment.amountPaisa;
    else if (payment.status !== SHOWROOM_PAYMENT_STATUS.CONFIRMED || payment.method === SHOWROOM_PAYMENT_METHOD.REST) continue;
    else if (payment.method === SHOWROOM_PAYMENT_METHOD.CASH) cashPaisa += payment.amountPaisa;
    else if (payment.method === SHOWROOM_PAYMENT_METHOD.CARD) cardPaisa += payment.amountPaisa;
    else onlinePaisa += payment.amountPaisa;
  }
  return { cashPaisa, cardPaisa, onlinePaisa, pendingPaisa, totalPaisa: cashPaisa + cardPaisa + onlinePaisa + pendingPaisa };
}

/** The drawer at closing: the cash expected (opening + the day's cash) and the count's difference (below 0 is short). */
export function showroomDrawer(openingPaisa: number, salesCashPaisa: number, countedPaisa: number): { expectedPaisa: number; differencePaisa: number } {
  const expectedPaisa = openingPaisa + salesCashPaisa;
  return { expectedPaisa, differencePaisa: countedPaisa - expectedPaisa };
}
