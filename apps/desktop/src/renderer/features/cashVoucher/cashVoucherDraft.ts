import { fromPaisa, typedRupeesToPaisa } from "@erp/domain";
import { copy } from "../../config/copy";
import type { CashVoucher } from "../../types/desktopApi";

// THE CASH VOUCHER BEING WRITTEN (30 Nov 2026 redesign, docs/56): its party lines as typed, what each is missing, and
// the voucher's totals in integer paisa (R15). The main process checks every line again (ipc/cash.ts) and keeps the
// money in paisa (cash.ts); here the screen only says what is wrong before Save, in words.

const words = copy.cashVoucher;

/** How the money moved. The order the old voucher offered them in. */
export const TRANSFER_MODES = ["Cash", "Bank Transfer", "Cheque", "Online Transfer", "Other"] as const;
export type TransferMode = (typeof TRANSFER_MODES)[number];

/** The extra facts each mode asks for, beside the description. */
export const MODE_DETAILS: Record<string, ReadonlyArray<"bankAccountTitle" | "chequeNumber" | "chequeDate" | "onlineFrom" | "onlineTo" | "referenceNo">> = {
  "Bank Transfer": ["bankAccountTitle"],
  Cheque: ["bankAccountTitle", "chequeNumber", "chequeDate"],
  "Online Transfer": ["onlineFrom", "onlineTo", "referenceNo"],
};

export interface VoucherLine {
  id: string;
  partyId: string;
  partyName: string;
  description: string;
  modeOfTransfer: string;
  bankAccountTitle: string;
  chequeNumber: string;
  chequeDate: string;
  onlineFrom: string;
  onlineTo: string;
  referenceNo: string;
  /** Rupees as typed. */
  receiptAmount: string;
  paymentAmount: string;
}

export const emptyLine = (): VoucherLine => ({
  id: crypto.randomUUID(), partyId: "", partyName: "", description: "", modeOfTransfer: "Cash",
  bankAccountTitle: "", chequeNumber: "", chequeDate: "", onlineFrom: "", onlineTo: "", referenceNo: "", receiptAmount: "", paymentAmount: "",
});

/** A stored voucher's lines as the form edits them; an old voucher without lines becomes one line from its header. */
export const linesOf = (voucher: CashVoucher): VoucherLine[] => {
  const amount = (rupees: number | undefined) => (rupees ? String(rupees) : "");
  if (!voucher.lines?.length) {
    return [{ ...emptyLine(), partyId: voucher.partyId, partyName: voucher.partyName, description: voucher.description,
      modeOfTransfer: voucher.modeOfTransfer ?? "Cash", receiptAmount: amount(voucher.receiptAmount), paymentAmount: amount(voucher.paymentAmount) }];
  }
  return voucher.lines.map((line) => ({
    ...emptyLine(), partyId: line.partyId, partyName: line.partyName, description: line.description, modeOfTransfer: line.modeOfTransfer || "Cash",
    bankAccountTitle: line.bankAccountTitle ?? "", chequeNumber: line.chequeNumber ?? "", chequeDate: line.chequeDate ?? "",
    onlineFrom: line.onlineFrom ?? "", onlineTo: line.onlineTo ?? "", referenceNo: line.referenceNo ?? "",
    receiptAmount: amount(line.receiptAmount), paymentAmount: amount(line.paymentAmount),
  }));
};

/** Rupees as typed, read loosely (Postel: "1,000", " 1000 ", "1000.50"): paisa, 0 when empty, null when not money. */
export const amountPaisa = (typed: string): number | null => {
  const cleaned = typed.replace(/[,\s]/g, "");
  if (cleaned === "") return 0;
  return typedRupeesToPaisa(cleaned);
};

/** A line someone has started: anything typed or chosen in it. */
export const isStarted = (line: VoucherLine): boolean =>
  Boolean(line.partyId || line.description.trim() || line.receiptAmount.trim() || line.paymentAmount.trim() ||
    line.bankAccountTitle.trim() || line.chequeNumber.trim() || line.chequeDate || line.onlineFrom.trim() || line.onlineTo.trim() || line.referenceNo.trim());

/** Why a started line cannot be saved, in words, or null. */
export const lineProblem = (line: VoucherLine): string | null => {
  if (!isStarted(line)) return null;
  const receipt = amountPaisa(line.receiptAmount);
  const payment = amountPaisa(line.paymentAmount);
  if (receipt === null || payment === null) return words.notMoney;
  if (!line.partyId) return words.choosePartyLine;
  if (receipt > 0 && payment > 0) return words.oneSideOnly;
  if (receipt <= 0 && payment <= 0) return words.amountNeeded;
  return null;
};

export interface DraftTotals {
  readonly receivedPaisa: number;
  readonly paidPaisa: number;
}

export const totalsOf = (lines: readonly VoucherLine[]): DraftTotals => ({
  receivedPaisa: lines.reduce((sum, line) => sum + (amountPaisa(line.receiptAmount) ?? 0), 0),
  paidPaisa: lines.reduce((sum, line) => sum + (amountPaisa(line.paymentAmount) ?? 0), 0),
});

/** Why Save cannot be pressed yet, or null. */
export const draftProblem = (voucherDate: string, lines: readonly VoucherLine[]): string | null => {
  if (!voucherDate) return words.dateNeeded;
  const started = lines.filter(isStarted);
  if (started.length === 0) return words.lineNeeded;
  return started.some((line) => lineProblem(line) !== null) ? words.fixLines : null;
};

/** The lines as the main process takes them: started lines only, trimmed, rupees from exact paisa. */
export const linesToSave = (lines: readonly VoucherLine[]) =>
  lines.filter(isStarted).map((line) => ({
    partyId: line.partyId, description: line.description.trim(), modeOfTransfer: line.modeOfTransfer || "Cash",
    bankAccountTitle: line.bankAccountTitle.trim(), chequeNumber: line.chequeNumber.trim(), chequeDate: line.chequeDate,
    onlineFrom: line.onlineFrom.trim(), onlineTo: line.onlineTo.trim(), referenceNo: line.referenceNo.trim(),
    receiptAmount: fromPaisa(amountPaisa(line.receiptAmount) ?? 0), paymentAmount: fromPaisa(amountPaisa(line.paymentAmount) ?? 0),
  }));
