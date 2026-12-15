import { fromPaisa } from "@erp/domain";
import { formatMoney, formatWholeMoney } from "../../app/format";
import { copy } from "../../config/copy";
import type { LessLine, PartySummary } from "./partySummary";

// The party summary's lines in order, for the PDF and the spreadsheet alike (one source for both): which lines show,
// their sign and their words. Lines only some customers have are left out when nil; the four every summary has,
// and Less and Claims, always show.

const text = copy.partyParcha;

export const SUMMARY_SIGN = { NONE: "", ADD: "+", SUBTRACT: "−", EQUALS: "=" } as const;
export type SummarySign = (typeof SUMMARY_SIGN)[keyof typeof SUMMARY_SIGN];

export interface SummaryLine {
  sign: SummarySign;
  label: string;
  paisa: number;
  /** A result line: Balance and Net balance. */
  total: boolean;
  /** The less's lines by product group, under the Less line. */
  less?: readonly LessLine[];
}

const line = (sign: SummarySign, label: string, paisa: number, total = false): SummaryLine => ({ sign, label, paisa, total });

export function summaryLines(summary: PartySummary): SummaryLine[] {
  const occasional = [
    line(SUMMARY_SIGN.SUBTRACT, text.returns, summary.returnsPaisa),
    line(SUMMARY_SIGN.ADD, text.payments, summary.paymentsPaisa),
    line(SUMMARY_SIGN.SUBTRACT, text.adjustmentCredit, summary.adjustmentCreditPaisa),
    line(SUMMARY_SIGN.ADD, text.adjustmentDebit, summary.adjustmentDebitPaisa),
  ].filter((item) => item.paisa !== 0);
  return [
    line(SUMMARY_SIGN.NONE, text.previous, summary.previousPaisa),
    line(SUMMARY_SIGN.ADD, text.sales, summary.salesPaisa),
    line(SUMMARY_SIGN.EQUALS, text.balance, summary.previousPaisa + summary.salesPaisa, true),
    line(SUMMARY_SIGN.SUBTRACT, text.receipts, summary.receiptsPaisa),
    { ...line(SUMMARY_SIGN.SUBTRACT, text.less, summary.lessPaisa), less: summary.less },
    line(SUMMARY_SIGN.SUBTRACT, text.claims, summary.claimsPaisa),
    ...occasional,
    line(SUMMARY_SIGN.EQUALS, text.net, summary.netPaisa, true),
  ];
}

/** Paisa as the parcha shows them, on screen and on paper: whole rupees unless there are paisa; a minus sign when below 0. */
export function parchaRupees(paisa: number): string {
  const value = fromPaisa(Math.abs(paisa));
  const shown = Number.isInteger(value) ? formatWholeMoney(value) : formatMoney(value);
  return paisa < 0 ? `−${shown}` : shown;
}

/** Dozens as the parcha shows them: two decimals, as the old report printed them. */
export const parchaDozens = (value: number | null): string => (value === null ? "-" : value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
