import { CASH_VOUCHER_KIND, toPaisa } from "@erp/domain";
import type { ArchiveEntry } from "../ledgerArchive/archiveReplies";
import { LEDGER_TYPE, type LedgerEntry } from "../customerLedger/ledgerTypes";

// THE PARTY SUMMARY (owner, 15 Dec 2026, after the old software's "Monthly Party Report"): the period's bills, then
//
//   Previous balance + Sales (before the less) = Balance
//   − Receipts − Less (by product group, per dozen) − Claims − Returns + Paid to customer ± Old ledger adjustments
//   = Net balance
//
// Sales are the bills' line totals before the less; the less is each line's own discount, grouped by product group
// and its rate per dozen, so Sales − Less is exactly what the bills charged. Nothing here decides a balance: the net
// balance must come out at the main process's closing balance, and `reconciles` says whether it did.
// Every figure is worked in paisa. The imported ledger's rows in the period count too: a sale (SL) as a bill whose
// less is not known, a JV as an adjustment, any other credit as a receipt and any other debit as a payment.

const ARCHIVE_SALE = "SL";
const ARCHIVE_JOURNAL = "JV";

export interface SummaryBill {
  date: string;
  billNumber: string;
  /** Dozens, or null when the imported row printed none. */
  dozens: number | null;
  /**
   * The bill's amount BEFORE the less, in paisa (owner, 25 Dec 2026: "the bill amount should be before less"): what it
   * charged plus its lines' less. An old-ledger bill carries no less, so it is what that ledger printed.
   */
  amountPaisa: number;
}

export interface LessLine {
  group: string;
  dozens: number;
  perDozenPaisa: number;
  amountPaisa: number;
}

export interface PartySummary {
  bills: SummaryBill[];
  billDozens: number;
  billPaisa: number;
  previousPaisa: number;
  salesPaisa: number;
  receiptsPaisa: number;
  less: LessLine[];
  lessPaisa: number;
  claimsPaisa: number;
  returnsPaisa: number;
  paymentsPaisa: number;
  /** The old ledger's JV rows: credit lowers the balance, debit raises it. */
  adjustmentCreditPaisa: number;
  adjustmentDebitPaisa: number;
  netPaisa: number;
  /** Whether netPaisa is the main process's closing balance. */
  reconciles: boolean;
}

/** Dozens summed in hundredths, so halves never drift. */
const addDozens = (a: number, b: number): number => (Math.round(a * 100) + Math.round(b * 100)) / 100;

function lessLines(entries: readonly LedgerEntry[]): LessLine[] {
  const lines = new Map<string, LessLine>();
  for (const entry of entries) {
    for (const item of entry.lineItems ?? []) {
      const discountPaisa = toPaisa(item.discount);
      if (discountPaisa === 0 || item.quantity === 0) continue;
      const group = item.groupName ?? "";
      const perDozenPaisa = Math.round(discountPaisa / item.quantity);
      const key = `${group}|${String(perDozenPaisa)}`;
      const line = lines.get(key) ?? { group, dozens: 0, perDozenPaisa, amountPaisa: 0 };
      lines.set(key, { ...line, dozens: addDozens(line.dozens, item.quantity), amountPaisa: line.amountPaisa + discountPaisa });
    }
  }
  return [...lines.values()].sort((a, b) => a.group.localeCompare(b.group) || a.perDozenPaisa - b.perDozenPaisa);
}

const saleDozens = (entry: LedgerEntry): number => (entry.lineItems ?? []).reduce((sum, item) => addDozens(sum, item.quantity), 0);
/** The less a bill's lines carried, in paisa. */
const saleLessPaisa = (entry: LedgerEntry): number => (entry.lineItems ?? []).reduce((sum, item) => sum + toPaisa(item.discount), 0);

function billsOf(entries: readonly LedgerEntry[], archived: readonly ArchiveEntry[]): SummaryBill[] {
  const live = entries.filter((entry) => entry.voucherType === LEDGER_TYPE.SALE)
    .map((entry) => ({ date: entry.voucherDate, billNumber: entry.voucherNumber, dozens: saleDozens(entry), amountPaisa: toPaisa(entry.debitAmount) + saleLessPaisa(entry) }));
  const old = archived.filter((entry) => entry.transactionType === ARCHIVE_SALE && entry.debitPaisa > 0)
    .map((entry) => ({ date: entry.entryDate, billNumber: entry.billNumber || entry.voucherNumber, dozens: entry.quantity, amountPaisa: entry.debitPaisa }));
  return [...old, ...live].sort((a, b) => a.date.localeCompare(b.date));
}

const sumOf = (entries: readonly LedgerEntry[], pick: (entry: LedgerEntry) => boolean, side: "debitAmount" | "creditAmount"): number =>
  entries.filter(pick).reduce((sum, entry) => sum + toPaisa(entry[side]), 0);

const isClaim = (entry: LedgerEntry): boolean => entry.voucherType === LEDGER_TYPE.CASH_RECEIPT && entry.voucherKind === CASH_VOUCHER_KIND.CLAIM;

/** The other archived rows: JV as adjustments, the rest as receipts (credit) and payments (debit). */
function archivedMoves(archived: readonly ArchiveEntry[]) {
  const journal = archived.filter((entry) => entry.transactionType === ARCHIVE_JOURNAL);
  const other = archived.filter((entry) => entry.transactionType !== ARCHIVE_JOURNAL && !(entry.transactionType === ARCHIVE_SALE && entry.debitPaisa > 0));
  const total = (rows: readonly ArchiveEntry[], side: "debitPaisa" | "creditPaisa") => rows.reduce((sum, entry) => sum + entry[side], 0);
  return { creditPaisa: total(other, "creditPaisa"), debitPaisa: total(other, "debitPaisa"), adjustCredit: total(journal, "creditPaisa"), adjustDebit: total(journal, "debitPaisa") };
}

/**
 * The summary of one customer's period. `entries` and `archived` are the whole period's, never a search's; the
 * previous balance is the screen's brought forward (periodSum), and `closingBalance` the main process's, in rupees.
 */
export function partySummary(entries: readonly LedgerEntry[], archived: readonly ArchiveEntry[], previousBalance: number, closingBalance: number): PartySummary {
  const bills = billsOf(entries, archived);
  const less = lessLines(entries);
  const lessPaisa = less.reduce((sum, line) => sum + line.amountPaisa, 0);
  const moves = archivedMoves(archived);
  const opening = sumOf(entries, (entry) => entry.voucherType === LEDGER_TYPE.OPENING_BALANCE, "debitAmount") - sumOf(entries, (entry) => entry.voucherType === LEDGER_TYPE.OPENING_BALANCE, "creditAmount");
  const previousPaisa = toPaisa(previousBalance) + opening;
  // The bills are before the less, so their total is the Sales line itself; the less comes off below.
  const billPaisa = bills.reduce((sum, bill) => sum + bill.amountPaisa, 0);
  const salesPaisa = billPaisa;
  const receiptsPaisa = sumOf(entries, (entry) => entry.voucherType === LEDGER_TYPE.CASH_RECEIPT && !isClaim(entry), "creditAmount") + moves.creditPaisa;
  const claimsPaisa = sumOf(entries, isClaim, "creditAmount");
  const returnsPaisa = sumOf(entries, (entry) => entry.voucherType === LEDGER_TYPE.SALE_RETURN, "creditAmount");
  const paymentsPaisa = sumOf(entries, (entry) => entry.voucherType === LEDGER_TYPE.CASH_PAYMENT, "debitAmount") + moves.debitPaisa;
  const netPaisa = previousPaisa + salesPaisa - receiptsPaisa - lessPaisa - claimsPaisa - returnsPaisa + paymentsPaisa - moves.adjustCredit + moves.adjustDebit;
  return {
    bills, billDozens: bills.reduce((sum, bill) => addDozens(sum, bill.dozens ?? 0), 0), billPaisa,
    previousPaisa, salesPaisa, receiptsPaisa, less, lessPaisa, claimsPaisa, returnsPaisa, paymentsPaisa,
    adjustmentCreditPaisa: moves.adjustCredit, adjustmentDebitPaisa: moves.adjustDebit,
    netPaisa, reconciles: netPaisa === toPaisa(closingBalance),
  };
}
