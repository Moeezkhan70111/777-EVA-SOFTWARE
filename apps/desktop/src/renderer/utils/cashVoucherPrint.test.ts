import { describe, expect, it } from "vitest";
import type { CashVoucher } from "../types/desktopApi";
import { renderCashVoucherPrintHtml } from "./cashVoucherPrint";

// The printed cash voucher (owner, 30 Nov 2026: "put a print voucher button ... the voucher should be clean"): who, how,
// what for, how much each way, the totals under their columns, and nothing the voucher does not say.

const line = (partyName: string, receiptAmount: number, paymentAmount: number, extra: Partial<NonNullable<CashVoucher["lines"]>[number]> = {}) => ({
  partyId: partyName, partyName, description: "", modeOfTransfer: "Cash", bankAccountTitle: "", chequeNumber: "", chequeDate: "", onlineFrom: "", onlineTo: "", referenceNo: "",
  receiptAmount, paymentAmount, ...extra,
});

const voucher: CashVoucher = {
  id: "cv-1", voucherNumber: 12, partyId: "p", partyName: "MAMA CHAPPAL", voucherDate: "2026-11-30", modeOfTransfer: "Cash", description: "November payments",
  receiptAmount: 25000, paymentAmount: 0, status: "ACTIVE",
  lines: [
    line("MAMA CHAPPAL", 25000.5, 0),
    line("ALI TRADERS", 140500, 0, { modeOfTransfer: "Cheque", bankAccountTitle: "HBL", chequeNumber: "448812", chequeDate: "2026-12-02" }),
    line("SADIQ PACKERS", 0, 18750, { modeOfTransfer: "Online Transfer", onlineFrom: "Meezan", referenceNo: "TX9" }),
  ],
};

describe("printed cash voucher", () => {
  it("shows its number, date, every party line with how the money moved, and the remarks", () => {
    const html = renderCashVoucherPrintHtml(voucher);
    expect(html).toContain("CASH VOUCHER");
    expect(html).toContain(">12<");
    expect(html).toContain("30/11/2026");
    expect(html).toContain("ALI TRADERS");
    expect(html).toContain("HBL · Cheque 448812 · 02/12/2026");
    expect(html).toContain("From Meezan · Ref. TX9");
    expect(html).toContain("November payments");
  });

  it("adds the totals exactly from the lines, under their columns", () => {
    const html = renderCashVoucherPrintHtml(voucher);
    const total = html.slice(html.indexOf("<tfoot>"), html.indexOf("</tfoot>"));
    expect(total).toContain("165,500.50");
    expect(total).toContain("18,750.00");
  });

  it("an old voucher with no lines prints its header as its one line", () => {
    const html = renderCashVoucherPrintHtml({ ...voucher, lines: undefined, description: "" });
    expect(html).toContain("MAMA CHAPPAL");
    expect(html).toContain("25,000.00");
    expect(html).not.toContain("Remarks");
  });
});
