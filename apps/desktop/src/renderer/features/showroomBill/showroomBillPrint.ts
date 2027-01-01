import { PAIRS_PER_DOZEN, cartonsToPairs, fromPaisa } from "@erp/domain";
import { copy } from "../../config/copy";
import { openSaleVoucherPrintWindow, type PrintableBill } from "../../utils/saleVoucherPrint";
import type { ShowroomBill } from "./showroomBillReply";

// THE PRINTED SHOWROOM BILL (owner, 17 Dec 2026: "same as factory, for showroom"; docs/65 phase 4 step 4.2): the
// factory bill's own print (utils/saleVoucherPrint.ts) with the factory's own figures, so the two bills look alike and
// change together (R1). Each line is printed at its rate per pair, its less handed over as the line's discount, which
// the factory print never shows (owner, 28 Nov 2026: the less is confidential): lines and total before the less. The
// customer, or "Walk-in customer", is Bill to. One line per article and size: colours are never printed.

const asPrintable = (bill: ShowroomBill): PrintableBill => ({
  voucherNumber: bill.code,
  voucherDate: bill.businessDate,
  partyName: bill.customerName ?? copy.showroomBill.walkIn,
  partyNameUrdu: null,
  subPartyName: null,
  subPartyNameUrdu: null,
  remarks: bill.remarks,
  gatepassId: null,
  gatepassCode: null,
  lineItems: bill.lines.map((line) => ({
    quantity: cartonsToPairs(line.cartons) / PAIRS_PER_DOZEN,
    priceType: line.priceType,
    unitPrice: fromPaisa(line.pairRatePaisa),
    discount: fromPaisa(line.amountPaisa - line.netPaisa),
    article: line.article,
    size: line.size,
    groupName: null,
  })),
});

/** The bill as the paper shows it. Exported for its test. */
export const showroomBillPrintable = asPrintable;

/** Opens the print window; false when it was blocked. */
export const printShowroomBill = (bill: ShowroomBill): boolean => openSaleVoucherPrintWindow(asPrintable(bill));
