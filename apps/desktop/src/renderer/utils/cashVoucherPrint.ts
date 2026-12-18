import { addMoney } from "@erp/domain";
import { formatMoney } from "../app/format";
import { copy } from "../config/copy";
import type { CashVoucher } from "../types/desktopApi";
import { formatBookDate, formatDateTime } from "./dates";
import { escapeHtml as e } from "./html";
import { LETTERHEAD_CSS, letterheadHtml } from "./printLetterhead";
import { A5_PAGE_SIZE, loadLogoDataUrl, printDocumentDirect, type PrintDirectResult } from "../platform/print";

// THE PRINTED CASH VOUCHER (owner, 30 Nov 2026: "put a print voucher button. and the voucher should also follow the rules
// and should be clean"). One A5 portrait page (owner, 9 Dec 2026: A5 by default, and Print opens the print
// preview at once, no second button; 18 Dec 2026: portrait, not landscape) in the bill's own look (saleVoucherPrint.ts), its letterhead shared:
//
//   [777 logo]                          address │ phones
//   ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//   CASH VOUCHER                                            VOUCHER NO.  12
//                                                          DATE         30/11/2026
//   # │ Party            │ Mode / details      │ Description │ Received (Rs) │ Paid (Rs)
//   1 │ MAMA CHAPPAL     │ Cheque · HBL · 1234 │ Nov payment │     10,000.00 │
//     │                                         Total      │     10,000.00 │      0.00    the figures under their columns
//   REMARKS  …
//   Prepared by            Checked by            Received by
//
// What the voucher says happened, nothing else: who, how, how much, which way. The totals are added in paisa from the
// stored lines (addMoney), so the paper cannot disagree with the ledger. Figures are tabular and right-aligned.

const text = copy.cashVoucherPrint;

const STYLES = `
  * { box-sizing: border-box; }
  @page { size: A5 portrait; margin: 8mm; }
  body { font-family: "Segoe UI", Helvetica, Arial, sans-serif; margin: 24px; color: #14213d; font-size: 13px; line-height: 1.45; font-kerning: normal; background: #e9edf3; }
  .print-actions { text-align: center; margin-bottom: 18px; }
  .print-actions button { padding: 10px 26px; font-size: 13px; font-weight: 700; background: #17365d; color: #fff; border: none; border-radius: 6px; cursor: pointer; }
  .page { width: 132mm; min-height: 194mm; margin: 0 auto 24px; padding: 6mm; border: 1px solid #17365d; background: #fff; box-shadow: 0 2px 10px rgba(20, 33, 61, .12); }
  .caps { font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #5e6e8a; }
  .company .phones, .meta dd, .grid td.num { font-family: "Times New Roman", Times, serif; }
  ${LETTERHEAD_CSS}
  .letterhead { gap: 14px; padding-bottom: 12px; }
  .letterhead img { height: 52px; }
  .company { font-size: 10.5px; column-gap: 6px; }
  .company .phones { font-size: 11.5px; }
  .company dt svg { width: 14px; height: 14px; }
  .company dt:nth-of-type(2) { margin-left: 6px; padding-left: 8px; }
  .title-row { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin: 14px 0 12px; }
  .title { margin: 0; font-size: 20px; font-weight: 900; letter-spacing: .06em; color: #17365d; text-wrap: balance; }
  .meta { display: grid; gap: 6px; margin: 0; min-width: 170px; }
  .meta div { display: grid; grid-template-columns: 78px 1fr; align-items: end; gap: 8px; }
  .meta dt { margin: 0; }
  .meta dd { margin: 0; padding: 0 2px 2px; border-bottom: 1px solid #c9d3e3; font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .grid { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
  .grid th, .grid td { padding: 5px 5px; border: 1px solid #14213d; text-align: left; vertical-align: top; }
  .grid thead th { background: #eef2f7; font-size: 9px; font-weight: 800; letter-spacing: .03em; text-transform: uppercase; white-space: nowrap; }
  .grid td { font-size: 11px; line-height: 1.3; overflow-wrap: anywhere; }
  .grid .no { width: 22px; text-align: center; }
  .grid .num { width: 74px; text-align: right; white-space: nowrap; }
  .grid td.num { font-size: 12px; font-weight: 700; }
  .grid .party { width: 26%; }
  .grid .mode { width: 20%; }
  .grid .party { font-weight: 700; }
  .grid .mode small { display: block; margin-top: 2px; color: #5e6e8a; font-size: 9.5px; }
  .grid tbody tr:nth-child(even) td { background: #f7f9fc; }
  .grid tfoot td { border-top: 2px solid #14213d; background: #eef2f7; font-weight: 800; }
  .grid tfoot .label { text-align: right; text-transform: uppercase; letter-spacing: .06em; font-size: 10px; }
  .grid tfoot .num { font-size: 13px; }
  .remarks { display: flex; gap: 10px; align-items: baseline; margin-top: 12px; }
  .sign { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 40px; }
  .sign div { padding-top: 6px; border-top: 1px solid #14213d; text-align: center; }
  .foot { margin-top: 10px; font-size: 10px; color: #5e6e8a; text-align: center; }
  @media print {
    .print-actions { display: none; }
    body { margin: 0; background: none; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .page { margin: 0 auto; box-shadow: none; }
  }
`;

type Line = NonNullable<CashVoucher["lines"]>[number];

/** The voucher's lines, or one made from its header for an old voucher without lines. */
const linesOf = (voucher: CashVoucher): Line[] =>
  voucher.lines?.length
    ? voucher.lines
    : [{ partyId: voucher.partyId, partyName: voucher.partyName, description: voucher.description, modeOfTransfer: voucher.modeOfTransfer ?? "Cash",
        bankAccountTitle: "", chequeNumber: "", chequeDate: "", onlineFrom: "", onlineTo: "", referenceNo: "", receiptAmount: voucher.receiptAmount, paymentAmount: voucher.paymentAmount }];

/** How the money moved, and its particulars under it (bank, cheque, online). */
const modeHtml = (line: Line): string => {
  const facts = [line.bankAccountTitle, line.chequeNumber ? `${text.cheque} ${line.chequeNumber}` : "", line.chequeDate ? formatBookDate(line.chequeDate) : "",
    line.onlineFrom ? `${text.from} ${line.onlineFrom}` : "", line.onlineTo ? `${text.to} ${line.onlineTo}` : "", line.referenceNo ? `${text.ref} ${line.referenceNo}` : ""]
    .filter(Boolean);
  return `${e(copy.cashVoucher.modes[line.modeOfTransfer as keyof typeof copy.cashVoucher.modes] ?? line.modeOfTransfer)}${facts.length ? `<small>${e(facts.join(" · "))}</small>` : ""}`;
};

const money = (rupees: number): string => (rupees ? formatMoney(rupees) : "");

const rowHtml = (line: Line, index: number): string => `<tr>
        <td class="no">${index + 1}</td>
        <td class="party">${e(line.partyName)}</td>
        <td class="mode">${modeHtml(line)}</td>
        <td>${e(line.description)}</td>
        <td class="num">${e(money(line.receiptAmount))}</td>
        <td class="num">${e(money(line.paymentAmount))}</td>
      </tr>`;

/** One A5 voucher page (the cash voucher's, and the claim voucher's): letterhead, title, number and date, its table, remarks, signatures. */
export interface VoucherPrintPage {
  docTitle: string;
  title: string;
  voucherNumber: number;
  voucherDate: string;
  /** The table's rows, already escaped: thead, tbody and tfoot. */
  tableHtml: string;
  remarks: string;
  logoDataUrl?: string | null;
}

export const renderVoucherPrintPage = (page: VoucherPrintPage): string => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${e(page.docTitle)}</title>
  <style>${STYLES}</style>
</head>
<body>
  <div class="print-actions"><button onclick="window.print()">${e(copy.reports.printOrSave)}</button></div>
  <section class="page">
    ${letterheadHtml(page.logoDataUrl)}
    <div class="title-row">
      <h1 class="title">${e(page.title)}</h1>
      <dl class="meta">
        <div><dt class="caps">${e(text.voucherNo)}</dt><dd>${e(page.voucherNumber)}</dd></div>
        <div><dt class="caps">${e(text.date)}</dt><dd>${e(formatBookDate(page.voucherDate))}</dd></div>
      </dl>
    </div>
    <table class="grid">${page.tableHtml}</table>
    ${page.remarks ? `<div class="remarks"><span class="caps">${e(text.remarks)}</span><span>${e(page.remarks)}</span></div>` : ""}
    <div class="sign">
      <div class="caps">${e(text.sign.prepared)}</div>
      <div class="caps">${e(text.sign.checked)}</div>
      <div class="caps">${e(text.sign.received)}</div>
    </div>
    <div class="foot">${e(text.printed(formatDateTime(new Date().toISOString())))}</div>
  </section>
</body>
</html>`;

export const renderCashVoucherPrintHtml = (voucher: CashVoucher, options: { logoDataUrl?: string | null } = {}): string => {
  const lines = linesOf(voucher);
  const received = addMoney(...lines.map((line) => line.receiptAmount));
  const paid = addMoney(...lines.map((line) => line.paymentAmount));
  const tableHtml = `
      <thead><tr><th class="no">#</th><th class="party">${e(text.columns.party)}</th><th class="mode">${e(text.columns.mode)}</th><th>${e(text.columns.description)}</th><th class="num">${e(text.columns.received)}</th><th class="num">${e(text.columns.paid)}</th></tr></thead>
      <tbody>${lines.map(rowHtml).join("")}</tbody>
      <tfoot><tr><td colspan="4" class="label">${e(text.total)}</td><td class="num">${e(formatMoney(received))}</td><td class="num">${e(formatMoney(paid))}</td></tr></tfoot>`;
  return renderVoucherPrintPage({ docTitle: text.docTitle(voucher.voucherNumber), title: text.title, voucherNumber: voucher.voucherNumber,
    voucherDate: voucher.voucherDate, tableHtml, remarks: voucher.description, logoDataUrl: options.logoDataUrl });
};

/** Prints the voucher straight on this computer's default printer, A5 portrait: no window, no dialog (owner, 18 Dec 2026). */
export const printCashVoucher = async (voucher: CashVoucher): Promise<PrintDirectResult> =>
  printDocumentDirect(renderCashVoucherPrintHtml(voucher, { logoDataUrl: await loadLogoDataUrl() }), A5_PAGE_SIZE);
