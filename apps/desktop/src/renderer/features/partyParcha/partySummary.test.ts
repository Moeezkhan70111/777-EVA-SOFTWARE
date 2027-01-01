import { describe, expect, it } from "vitest";
import type { ArchiveEntry } from "../ledgerArchive/archiveReplies";
import { toCsv } from "../../utils/exportFile";
import { partyParchaHtml } from "./partyParchaReport";
import { partyParchaSheet } from "./partySummarySheet";
import type { LedgerEntry, LedgerLineItem } from "../customerLedger/ledgerTypes";
import { partySummary } from "./partySummary";

// The party summary (owner, 15 Dec 2026), checked on the figures of the old software's Monthly Party Report:
// previous 1,255,480 + sales 4,028,400 − receipts 2,126,937 − less 403,200 (EVR Gents 672 Dzn @ 600) − claim 27,680
// = 2,726,063.

const item = (fields: Partial<LedgerLineItem>): LedgerLineItem => ({
  id: "l", article: "HR-1", color: "BLACK", size: "7/10", groupName: "EVR Gents", quantity: 1, unitPrice: 0, discount: 0, totalPrice: 0, ...fields,
});

const entry = (fields: Partial<LedgerEntry>): LedgerEntry => ({
  voucherId: "v", voucherNumber: "1", voucherDate: "2026-11-10", voucherType: "SALE", description: "", debitAmount: 0, creditAmount: 0, balance: 0, ...fields,
});

const archived = (fields: Partial<ArchiveEntry>): ArchiveEntry => ({
  id: "a", statementId: "s", sequence: 1, entryDate: "2026-11-09", originalDateText: "", voucherNumber: "12000", transactionType: "SL", billNumber: "13300",
  description: "", quantityText: "", quantity: null, debitPaisa: 0, creditPaisa: 0, balancePaisa: 0, ...fields,
});

const entries: LedgerEntry[] = [
  // 672 Dzn at 600 less a dozen: gross 4,028,400, less 403,200, the bill 3,625,200.
  entry({ voucherNumber: "SV-1", debitAmount: 3_625_200, lineItems: [
    item({ quantity: 400, discount: 240_000, totalPrice: 2_157_600 }),
    item({ quantity: 272, discount: 163_200, totalPrice: 1_467_600 }),
  ] }),
  entry({ voucherType: "CASH_RECEIPT", voucherKind: "CASH", creditAmount: 2_126_937 }),
  entry({ voucherType: "CASH_RECEIPT", voucherKind: "CLAIM", creditAmount: 27_680 }),
];

describe("partySummary", () => {
  it("reads the reference report's figures and adds up to the ledger's balance", () => {
    const summary = partySummary(entries, [], 1_255_480, 2_726_063);
    expect(summary.salesPaisa).toBe(402_840_000);
    expect(summary.previousPaisa + summary.salesPaisa).toBe(528_388_000);
    expect(summary.receiptsPaisa).toBe(212_693_700);
    expect(summary.less).toEqual([{ group: "EVR Gents", dozens: 672, perDozenPaisa: 60_000, amountPaisa: 40_320_000 }]);
    expect(summary.claimsPaisa).toBe(2_768_000);
    expect(summary.netPaisa).toBe(272_606_300);
    expect(summary.reconciles).toBe(true);
    // The bill before its less (owner, 25 Dec 2026): 3,625,200 charged + 403,200 less = 4,028,400, the Sales line.
    expect(summary.bills).toEqual([{ date: "2026-11-10", billNumber: "SV-1", dozens: 672, amountPaisa: 402_840_000 }]);
    expect(summary.billPaisa).toBe(summary.salesPaisa);
  });

  it("counts the imported ledger's sales as bills and its JV as an adjustment", () => {
    const old = [archived({ debitPaisa: 10_000_000, quantity: 20 }), archived({ transactionType: "CV", creditPaisa: 3_000_000 }), archived({ transactionType: "JV", creditPaisa: 500_000 })];
    const summary = partySummary([], old, 0, 65_000);
    expect(summary.bills).toEqual([{ date: "2026-11-09", billNumber: "13300", dozens: 20, amountPaisa: 10_000_000 }]);
    expect(summary.receiptsPaisa).toBe(3_000_000);
    expect(summary.adjustmentCreditPaisa).toBe(500_000);
    expect(summary.netPaisa).toBe(6_500_000);
    expect(summary.reconciles).toBe(true);
  });

  it("says when it does not add up to the ledger's balance", () => {
    expect(partySummary(entries, [], 1_255_480, 1).reconciles).toBe(false);
  });
});

describe("the Party Parcha PDF and spreadsheet", () => {
  const reference = () => partySummary(entries, [], 1_255_480, 2_726_063);
  const html = (summary = reference()) => partyParchaHtml({ customerName: "Mama Chappal", fromDate: "2026-11-10", toDate: "2026-12-15", summary, logoDataUrl: "", printedAt: "15 Dec 2026" });

  it("prints the customer, the bills and the summary, and no ledger", () => {
    const page = html();
    expect(page).toContain("Party Parcha");
    expect(page).toContain("Mama Chappal");
    expect(page).toContain("Previous balance");
    expect(page).toContain("4,028,400");
    expect(page).toContain("403,200");
    expect(page).toContain("2,726,063");
    expect(page).toContain("Total (1 bill)");
    expect(page).not.toContain("does not add up");
  });

  it("writes the same lines and the bills to the spreadsheet, amounts as numbers, no cell a formula", () => {
    const sheet = partyParchaSheet({ customerName: "Mama Chappal", fromDate: "2026-11-10", toDate: "2026-12-15", printedAt: "15 Dec 2026", summary: reference() });
    expect(sheet.headers).toEqual(["Line", "Qty (Dzn)", "Less / Dzn", "Amount (Rs.)"]);
    expect(sheet.rows).toContainEqual(["Sales (before less)", "", "", 4_028_400]);
    expect(sheet.rows).toContainEqual(["    EVR Gents", 672, 600, 403_200]);
    expect(sheet.rows).toContainEqual(["Claims", "", "", 27_680]);
    expect(sheet.rows).toContainEqual(["Net balance", "", "", 2_726_063]);
    expect(sheet.rows).toContainEqual([1, "2026-11-10", "SV-1", 672, 4_028_400]);
    expect(sheet.rows.some((row) => /^[+=−-]/.test(String(row[0] ?? "")))).toBe(false);
    expect(toCsv(sheet)).toContain("Party Parcha — Mama Chappal");
  });

  it("escapes a product group's name", () => {
    const summary = partySummary([entry({ debitAmount: 100, lineItems: [item({ groupName: "<b>x</b>", quantity: 1, discount: 10, totalPrice: 100 })] })], [], 0, 100);
    expect(html(summary)).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});
