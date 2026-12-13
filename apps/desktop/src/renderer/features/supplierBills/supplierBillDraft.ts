import { fromPaisa, isSupplierBillSourceKind, typedRupeesToPaisa, type SupplierBillSourceKind, type SupplierBillWait } from "@erp/domain";
import { copy } from "../../config/copy";
import type { PurchaseVoucher, SupplierBillSource } from "../../types/desktopApi";

// THE BILL BEING PRICED (owner, 13 Dec 2026). Materials and quantities come from the store's delivery and are never
// typed; the screen keeps only the prices (as typed) and the bill's header. Every figure is worked in paisa (R15).

/** What the bill page opens: a delivery to bill, or a bill already made. Carried in the route's id. */
export type SupplierBillTarget = { kind: SupplierBillSourceKind; id: string } | { kind: typeof BILL_TARGET; id: string };
export const BILL_TARGET = "BILL";

export const encodeBillTarget = (target: SupplierBillTarget): string => `${target.kind}:${target.id}`;

export const decodeBillTarget = (value: string | undefined): SupplierBillTarget | null => {
  if (!value) return null;
  const at = value.indexOf(":");
  const kind = value.slice(0, at);
  const id = value.slice(at + 1);
  if (at <= 0 || !id) return null;
  if (kind === BILL_TARGET) return { kind: BILL_TARGET, id };
  return isSupplierBillSourceKind(kind) ? { kind, id } : null;
};

export interface BillLineDraft {
  /** The material id on a new bill, the bill line's id on a saved one: what the price is sent under. */
  key: string;
  name: string;
  quantity: number;
  unitCode: string;
  /** As typed, rupees. */
  price: string;
}

export interface BillDraft {
  /** Set on a delivery not billed yet. */
  source: { kind: SupplierBillSourceKind; id: string } | null;
  /** Set on a saved bill. */
  bill: { id: string; voucherNumber: string } | null;
  code: string | null;
  partyName: string;
  receivedDate: string | null;
  wait: SupplierBillWait | null;
  voucherDate: string;
  bookNo: string;
  referenceNo: string;
  remarks: string;
  lines: BillLineDraft[];
}

export type BillHeaderField = "voucherDate" | "bookNo" | "referenceNo" | "remarks";

const priceText = (price: number | null | undefined): string => (price == null ? "" : String(price));

/** A delivery not billed yet: its materials, priced at their cost price where Raw Material Master has one. */
export const draftFromSource = (source: SupplierBillSource, today: string): BillDraft => ({
  source: { kind: source.kind, id: source.id },
  bill: null,
  code: source.code,
  partyName: source.partyName,
  receivedDate: source.date,
  wait: source.wait,
  voucherDate: today,
  bookNo: "",
  referenceNo: "",
  remarks: "",
  lines: source.lines.map((line) => ({ key: line.itemId, name: line.itemName, quantity: line.quantity, unitCode: line.unitCode, price: priceText(line.costPrice) })),
});

/** A saved bill, with the delivery it was made from when that is still on this computer. */
export const draftFromBill = (bill: PurchaseVoucher, source: SupplierBillSource | null): BillDraft => ({
  source: null,
  bill: { id: bill.id, voucherNumber: bill.voucherNumber },
  code: source?.code ?? null,
  partyName: bill.partyName,
  receivedDate: source?.date ?? null,
  wait: null,
  voucherDate: bill.voucherDate,
  bookNo: bill.bookNo ?? "",
  referenceNo: bill.referenceNo ?? "",
  remarks: bill.remarks ?? "",
  lines: bill.lineItems.map((line) => ({ key: line.id, name: line.displayName, quantity: line.quantity, unitCode: line.unitCode ?? "", price: priceText(line.unitPrice) })),
});

/** A line's amount in paisa, or null while its price is not a sum of money. */
export const lineAmountPaisa = (line: BillLineDraft): number | null => {
  const price = typedRupeesToPaisa(line.price);
  return price === null ? null : Math.round(price * line.quantity);
};

/** The bill's total in paisa: the lines priced so far. */
export const billTotalPaisa = (lines: readonly BillLineDraft[]): number =>
  lines.reduce((total, line) => total + (lineAmountPaisa(line) ?? 0), 0);

/** The prices to send, in rupees by line key, or the first line still without a usable price. */
export const pricesOf = (lines: readonly BillLineDraft[]): { ok: true; prices: Record<string, number> } | { ok: false; reason: string } => {
  const prices: Record<string, number> = {};
  for (const line of lines) {
    const paisa = typedRupeesToPaisa(line.price);
    if (paisa === null) return { ok: false, reason: copy.supplierBill.priceMissing(line.name) };
    prices[line.key] = fromPaisa(paisa);
  }
  return { ok: true, prices };
};
