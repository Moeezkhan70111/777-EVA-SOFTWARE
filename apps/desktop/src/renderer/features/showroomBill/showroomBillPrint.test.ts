import { describe, expect, it } from "vitest";
import { copy } from "../../config/copy";
import { renderSaleVoucherPrintHtml } from "../../utils/saleVoucherPrint";
import { showroomBillPrintable } from "./showroomBillPrint";
import type { ShowroomBill } from "./showroomBillReply";

// The printed showroom bill (docs/65 phase 4 step 4.2): the factory bill's print with the factory's figures (owner,
// 17 Dec 2026: "same as factory"): lines at their rate, the total before the less, the less never on paper.

const bill: ShowroomBill = {
  id: "b-1", billNumber: 1, code: "SHRMBILL-00001", status: "SAVED",
  businessDate: "2026-12-17", partyId: null, customerName: null, customerPhone: null, bookNo: null, billLessPerPairPaisa: 1_700, totalCartons: 4, totalPairs: 24, grossPaisa: 2_400_000,
  lessPaisa: 40_800, netPaisa: 2_359_200, remarks: null, createdBy: "showroom", createdAt: "2026-12-17T07:00:00.000Z",
  cancelledBy: null, cancelledAt: null, cancelReason: null, editCount: 0, editedBy: null, editedAt: null, lessPerPairLowPaisa: 1_700, lessPerPairHighPaisa: 1_700,
  paidPaisa: 2_359_200, duePaisa: 0, unconfirmedPaisa: 0, paidState: "PAID", paidMethods: ["CASH"], refundedPaisa: 0, letGoPaisa: 0, payments: [],
  lines: [{ id: "l-1", lineNo: 1, productVariantId: "v-1", article: "SK30", size: "4/6", priceType: "NORMAL", cartons: 4,
    pairRatePaisa: 100_000, lessPerPairPaisa: 1_700, amountPaisa: 2_400_000, netPaisa: 2_359_200 }],
  items: [{ id: "i-1", lineId: "l-1", productVariantId: "v-1", article: "SK30", size: "4/6", color: "BLACK", cartons: 4 }],
};

describe("the printed showroom bill", () => {
  it("hands the factory print each line at its rate, in dozens, its less as the line's discount", () => {
    expect(showroomBillPrintable(bill).lineItems).toEqual([{ quantity: 2, priceType: "NORMAL", unitPrice: 1000, discount: 408, article: "SK30", size: "4/6", groupName: null }]);
  });

  it("names the walk-in and the bill's code, never a colour, and totals before the less", () => {
    const html = renderSaleVoucherPrintHtml(showroomBillPrintable(bill));
    expect(html).toContain("SHRMBILL-00001");
    expect(html).not.toContain("BLACK");
    expect(html).toContain(copy.showroomBill.walkIn);
    expect(html).toContain("24,000");
  });

  it("never shows the less nor the net after it", () => {
    const html = renderSaleVoucherPrintHtml(showroomBillPrintable(bill));
    expect(html).not.toContain("23,592");
    expect(html).not.toMatch(/>\s*408(\.00)?\s*</);
  });
});
