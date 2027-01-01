import { copy } from "../../config/copy";
import type { RawMaterialReceivingSessionSummary } from "../../types/desktopApi";
import { printStoreVoucher, renderStoreVoucherHtml, type StoreVoucher, type StoreVoucherOptions, type VoucherPrintOutcome } from "./storeVoucher";

// The printed voucher for one supplier's delivery — the store voucher (storeVoucher.ts) filled in
// for Move In. The Move Out slip is the same voucher (issueSlip.ts).
//
// Lifted out of RawMaterialInputPage so the Raw Material workspace can re-print a past
// delivery from the Receipts tab without a second copy of this markup drifting away from the
// one the store actually hands over.

export type ReceivingReceiptOptions = StoreVoucherOptions;

// A contractor's return (owner, 21 Dec 2026) prints on the same voucher under its own title.
const receivingVoucher = (summary: RawMaterialReceivingSessionSummary): StoreVoucher => {
  const isReturn = summary.session.kind === "RETURN";
  return {
    title: isReturn ? copy.storeReturn.slipTitle : "Raw Material Received",
    partyName: summary.session.partyName,
    session: summary.session,
    totalPackets: summary.totalPackets,
    byMaterial: summary.byMaterial,
    nothingLine: isReturn ? copy.storeReturn.slipNothing : "Nothing was received in this session.",
  };
};

/** Builds the printable HTML for a receiving session's voucher. Exported so it can be tested without a window. */
export const renderReceivingReceiptHtml = (summary: RawMaterialReceivingSessionSummary, options: ReceivingReceiptOptions = {}): string =>
  renderStoreVoucherHtml(receivingVoucher(summary), options);

/** Sends the voucher to the slip printer (storeVoucher.ts). */
export const printReceivingReceipt = (summary: RawMaterialReceivingSessionSummary, printedBy?: string | null): Promise<VoucherPrintOutcome> =>
  printStoreVoucher(receivingVoucher(summary), printedBy);
