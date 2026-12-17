import { describe, expect, it } from "vitest";
import { copy } from "../../config/copy";
import { renderSaleVoucherPrintHtml } from "../../utils/saleVoucherPrint";
import { showroomBillPrintable } from "./showroomBillPrint";
import type { ShowroomBill } from "./showroomBillReply";

// The printed showroom bill (docs/65 phase 4 step 4.2): the factory bill's print with the factory's figures (owner,
// 17 Dec 2026: "same as factory"): lines at their rate, the total before the less, the less never on paper.

const bill: ShowroomBill = {
  id: "b-1", billNumber: 1, code: "SHRMBILL-00001", status: "SAVED", gatepassId: "g-1", gatepassCode: "SHRMGP-0000001",
  businessDate: "2026-12-17", customerName: null, customerPhone: null, bookNo: null, totalPairs: 24, grossPaisa: 2_400_000,
  lessPaisa: 40_800, netPaisa: 2_359_200, remarks: null, createdBy: "showroom", createdAt: "2026-12-17T07:00:00.000Z",
  cancelledBy: null, cancelledAt: null, cancelReason: null,
  lines: [{ id: "l-1", lineNo: 1, productVariantId: "v-1", article: "SK30", size: "4/6", priceType: "NORMAL", cartons: 4,
    pairRatePaisa: 100_000, lessPerPairPaisa: 1_700, amountPaisa: 2_400_000, netPaisa: 2_359_200 }],
};

describe("the printed showroom bill", () => {
  it("hands the factory print each line at its rate, in dozens, its less as the line's discount", () => {
    expect(showroomBillPrintable(bill).lineItems).toEqual([{ quantity: 2, unitPrice: 1000, discount: 408, article: "SK30", size: "4/6", groupName: null }]);
  });

  it("names the walk-in, the bill's code and its gatepass, and totals before the less", () => {
    const html = renderSaleVoucherPrintHtml(showroomBillPrintable(bill));
    expect(html).toContain("SHRMBILL-00001");
    expect(html).toContain("SHRMGP-0000001");
    expect(html).toContain(copy.showroomBill.walkIn);
    expect(html).toContain("24,000");
  });

  it("never shows the less nor the net after it", () => {
    const html = renderSaleVoucherPrintHtml(showroomBillPrintable(bill));
    expect(html).not.toContain("23,592");
    expect(html).not.toMatch(/>\s*408(\.00)?\s*</);
  });
});
