import { formatWholeMoney } from "../../app/format";
import { copy } from "../../config/copy";
import { formatDate, formatDateTime, formatTime, toIsoDate } from "../../utils/dates";
import { escapeHtml as e } from "../../utils/html";
import { LETTERHEAD_CSS, letterheadHtml } from "../../utils/printLetterhead";
import { balancePosition } from "../customerLedger/ledgerFigures";
import type { BalanceTotals, CustomerBalanceRow } from "./customerBalances";

// CUSTOMER BALANCE AS A PDF (owner, 9 Dec 2026: "add a pdf button on customer balance page"):
//
//   [letterhead ────────────────────────────────────────────────────────────]
//   CUSTOMER BALANCE                                    Balance till 9 Dec 2026
//   Shown: Group LAHORE · Search "ali"      [ Total receivable ] [ Customers ]
//   # | Customer (city) | Group | Last activity | Sales | Cash received | Balance
//   … every customer shown, not only the page on screen …
//   Total                                          Rs. …    Rs. …       Rs. …
//   Printed 9 Dec 2026, 5:10 PM                                        page 1 / 3
//
// The figures are the page's own (main process balances, totals added in paisa); this only lays them out. Every text
// from the data is escaped (R9). How a balance stands is said in words, never by colour alone (R18).

const text = copy.customerBalance;
const pdfText = copy.customerBalance.pdf;
const positionText = copy.customerLedger.position;

export interface CustomerBalanceReportInput {
  asOfDate: string;
  group: string;
  search: string;
  rows: readonly CustomerBalanceRow[];
  totals: BalanceTotals;
  logoDataUrl: string | null;
  printedAt: Date;
}

const STYLES = `
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", Helvetica, Arial, sans-serif; color: #111; font-size: 10.5px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  ${LETTERHEAD_CSS}
  .head { display: flex; justify-content: space-between; align-items: baseline; gap: 24px; margin: 14px 0 6px; }
  .head h1 { margin: 0; font-size: 19px; letter-spacing: .14em; text-transform: uppercase; color: #17365d; }
  .head .when { font-size: 12px; font-weight: 700; color: #333; }
  .summary { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 12px; }
  .shown { font-size: 11px; color: #444; }
  .shown b { font-size: 9px; text-transform: uppercase; letter-spacing: .08em; color: #555; margin-right: 6px; }
  .figures { display: flex; gap: 8px; }
  .figure { border: 1px solid #c9d3e0; border-radius: 6px; padding: 6px 12px; min-width: 110px; }
  .figure span { display: block; font-size: 9px; text-transform: uppercase; letter-spacing: .08em; color: #555; }
  .figure strong { font-size: 15px; font-variant-numeric: tabular-nums; }
  .figure.main { border-color: #17365d; background: #eef2f7; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th, td { border: 1px solid #9aa5b4; padding: 4px 6px; text-align: left; vertical-align: top; }
  thead th { background: #eef2f7; color: #17365d; font-size: 9px; text-transform: uppercase; letter-spacing: .03em; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .serial { width: 4%; color: #555; }
  td small { display: block; color: #555; }
  .pos { display: block; font-size: 8.5px; text-transform: uppercase; letter-spacing: .05em; color: #555; }
  .bal { font-weight: 800; }
  tfoot th, tfoot td { background: #f5f7fa; font-weight: 800; }
  .foot { display: flex; justify-content: flex-end; margin-top: 10px; padding-top: 6px; border-top: 1px solid #c9d3e0; font-size: 10px; color: #555; }
  .empty { margin: 30px 0; text-align: center; color: #555; font-size: 13px; }
`;

const rupees = (value: number) => `Rs. ${formatWholeMoney(value)}`;

const balanceCell = (balance: number) =>
  `<td class="num"><span class="bal">${e(rupees(Math.abs(balance)))}</span><span class="pos">${e(positionText[balancePosition(balance)])}</span></td>`;

const rowHtml = (row: CustomerBalanceRow, index: number) => `<tr>
    <td class="serial">${index + 1}</td>
    <td>${e(row.partyName)}${row.city ? `<small>${e(row.city)}</small>` : ""}</td>
    <td>${e(row.groupName ?? "—")}</td>
    <td class="num">${e(row.lastVoucherDate ? formatDate(row.lastVoucherDate) : text.noActivity)}</td>
    <td class="num">${e(rupees(row.totalSales))}</td>
    <td class="num">${e(row.totalReceipts > 0 ? rupees(row.totalReceipts) : "—")}</td>
    ${balanceCell(row.balance)}
  </tr>`;

const tableHtml = (rows: readonly CustomerBalanceRow[], totals: BalanceTotals) => {
  const c = text.columns;
  const head = `<tr><th class="serial">#</th><th>${e(c.customer)}</th><th>${e(c.group)}</th><th class="num">${e(c.lastActivity)}</th><th class="num">${e(c.sales)}</th><th class="num">${e(c.receipts)}</th><th class="num">${e(c.balance)}</th></tr>`;
  const foot = `<tr><th colspan="4">${e(pdfText.total)}</th><td class="num">${e(rupees(totals.sales))}</td><td class="num">${e(rupees(totals.receipts))}</td>${balanceCell(totals.balance)}</tr>`;
  return `<table><thead>${head}</thead><tbody>${rows.map(rowHtml).join("")}</tbody><tfoot>${foot}</tfoot></table>`;
};

/** The whole PDF page, standalone HTML for savePdfDocument. */
export function customerBalanceReportHtml(input: CustomerBalanceReportInput): string {
  const shown = [input.group ? pdfText.group(input.group) : "", input.search.trim() ? pdfText.search(input.search.trim()) : ""].filter(Boolean);
  const figures = [
    `<div class="figure main"><span>${e(text.totalLabel)}</span><strong>${e(rupees(Math.abs(input.totals.balance)))}</strong></div>`,
    `<div class="figure"><span>${e(pdfText.customers)}</span><strong>${e(input.totals.count.toLocaleString())}</strong></div>`,
  ].join("");
  const body = input.rows.length > 0 ? tableHtml(input.rows, input.totals) : `<p class="empty">${e(text.noMatchTitle)}</p>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(text.title)}</title><style>${STYLES}</style></head><body>
    ${letterheadHtml(input.logoDataUrl)}
    <div class="head"><h1>${e(text.title)}</h1><span class="when">${e(pdfText.asOf(formatDate(input.asOfDate)))}</span></div>
    <div class="summary"><div class="shown"><b>${e(pdfText.shownLabel)}</b>${e(shown.length > 0 ? shown.join(" · ") : pdfText.everyone)}</div><div class="figures">${figures}</div></div>
    ${body}
    <div class="foot"><span>${e(pdfText.printed(formatDateTime(input.printedAt.toISOString())))}</span></div>
  </body></html>`;
}

/** "Customer Balance 2026-12-09 5.10 PM": no colon, a file name may not hold one. */
export function customerBalanceFileName(printedAt: Date): string {
  return `${text.title} ${toIsoDate(printedAt)} ${formatTime(printedAt).replace(":", ".")}`;
}
