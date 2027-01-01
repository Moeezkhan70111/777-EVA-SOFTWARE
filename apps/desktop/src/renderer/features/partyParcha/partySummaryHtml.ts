import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import { escapeHtml } from "../../utils/html";
import type { LessLine, PartySummary } from "./partySummary";
import { parchaDozens, parchaRupees, summaryLines, type SummaryLine } from "./partySummaryLines";

// The Party Parcha's two boxes, for its PDF: the period's bills on the left, how the balance is
// made on the right (Gestalt common region: each its own box). Which lines show is partySummaryLines' (shared with
// the spreadsheet). Every text from the data is escaped (R9).
//
//   ┌ Bills ─────────────────────────────┐  ┌ Summary 10 Nov – 15 Dec ─────────┐
//   │ # │ Date │ Bill No. │ Qty │ Amount │  │ Previous balance       1,255,480 │
//   │ 1 │ 10 Nov │ 13317  │ 20  │168,000 │  │ + Sales (before less)  4,028,400 │
//   │ Total (before less)  672  4,028,400│  │ = Balance              5,283,880 │
//   └────────────────────────────────────┘  │ − Receipts             2,126,937 │
//                                           │ − Less  EVR Gents 672 × 600  403,200 │
//                                           │ − Claims                       0 │
//                                           │ = Net balance          2,753,743 │
//                                           └──────────────────────────────────┘

const text = copy.partyParcha;

const rupees = parchaRupees;
const signed = parchaRupees;
const dozens = (value: number | null): string => escapeHtml(parchaDozens(value));

function billsHtml(summary: PartySummary): string {
  const rows = summary.bills.length === 0
    ? `<tr><td colspan="5">${escapeHtml(text.noBills)}</td></tr>`
    : summary.bills.map((bill, index) => `<tr><td class="num">${String(index + 1)}</td><td>${escapeHtml(formatDate(bill.date, bill.date))}</td>
      <td>${escapeHtml(bill.billNumber || "-")}</td><td class="num">${dozens(bill.dozens)}</td><td class="num">${rupees(bill.amountPaisa)}</td></tr>`).join("");
  const head = ["#", text.date, text.billNo, text.dozens, text.amount].map((label) => `<th>${escapeHtml(label)}</th>`).join("");
  return `<section class="ps-box"><h2>${escapeHtml(text.billsTitle)}</h2>
    <table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody>
    <tfoot><tr><td colspan="3">${escapeHtml(text.total(summary.bills.length))}</td><td class="num">${dozens(summary.billDozens)}</td><td class="num">${rupees(summary.billPaisa)}</td></tr></tfoot></table></section>`;
}

const lineRow = (item: SummaryLine): string =>
  `<tr class="${item.total ? "ps-total" : ""}"><td class="ps-sign">${escapeHtml(item.sign)}</td><td colspan="3">${escapeHtml(item.label)}</td><td class="num">${signed(item.paisa)}</td></tr>`;

const lessRow = (less: LessLine): string =>
  `<tr class="ps-less"><td></td><td>${escapeHtml(less.group || text.noGroup)}</td><td class="num">${dozens(less.dozens)}</td><td class="num">${rupees(less.perDozenPaisa)}</td><td class="num">${rupees(less.amountPaisa)}</td></tr>`;

/** A line, and under the Less line its product groups with a heading for their columns. */
function lineHtml(item: SummaryLine): string {
  if (!item.less || item.less.length === 0) return lineRow(item);
  const head = `<tr class="ps-less-head"><td></td><td>${escapeHtml(text.lessGroup)}</td><td class="num">${escapeHtml(text.dozens)}</td><td class="num">${escapeHtml(text.lessPerDozen)}</td><td></td></tr>`;
  return lineRow(item) + head + item.less.map(lessRow).join("");
}

function figuresHtml(summary: PartySummary, period: string): string {
  const warning = summary.reconciles ? "" : `<p class="ps-warning">${escapeHtml(text.notReconciled)}</p>`;
  return `<section class="ps-box"><h2>${escapeHtml(text.title)} <small>${escapeHtml(period)}</small></h2>
    <table class="ps-figures"><tbody>${summaryLines(summary).map(lineHtml).join("")}</tbody></table>${warning}</section>`;
}

export const PARTY_SUMMARY_STYLES = `
  .ps { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; align-items: start; margin-bottom: 14px; }
  .ps-box { border: 1px solid #c9d3e0; border-radius: 6px; padding: 8px 10px; break-inside: avoid; }
  .ps-box h2 { margin: 0 0 6px; font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: #17365d; }
  .ps-box h2 small { margin-left: 6px; font-size: 9.5px; letter-spacing: 0; text-transform: none; color: #555; font-weight: 600; }
  .ps-figures td { border: 0; border-bottom: 1px solid #e3e8ef; padding: 4px 5px; }
  .ps-sign { width: 14px; color: #555; font-weight: 800; text-align: center; }
  .ps-total td { background: #eef2f7; font-weight: 800; font-size: 11.5px; }
  .ps-less td { color: #333; font-size: 9.5px; padding-top: 2px; padding-bottom: 2px; }
  .ps-less td:nth-child(2) { padding-left: 14px; }
  .ps-less-head td { font-size: 8px; text-transform: uppercase; letter-spacing: .06em; color: #555; padding-top: 2px; padding-bottom: 2px; }
  .ps-warning { margin: 6px 0 0; font-size: 9px; font-weight: 700; color: #8a1c1c; }
`;

export const partySummaryHtml = (summary: PartySummary, period: string): string =>
  `<div class="ps">${billsHtml(summary)}${figuresHtml(summary, period)}</div>`;
