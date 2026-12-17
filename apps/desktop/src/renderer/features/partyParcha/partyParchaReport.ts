import { copy } from "../../config/copy";
import { A4_PAGE_SIZE } from "../../platform/print";
import { formatDate } from "../../utils/dates";
import { escapeHtml } from "../../utils/html";
import type { PartySummary } from "./partySummary";
import { PARTY_SUMMARY_STYLES, partySummaryHtml } from "./partySummaryHtml";

// THE PARTY PARCHA AS A PDF (owner, 15 Dec 2026): the letterhead, who and which period, then the bills and the
// summary below them on A4 portrait, as the old software's report was. The same page is previewed in the app, printed
// straight to the printer, and saved as the PDF. Every figure is the summary's; every text from the data is escaped.
//
//   ┌ logo ───────────────────────────────────── PARTY PARCHA ┐
//   │ Customer  Mama Chappal Karachi     Period 10 Nov – 15 Dec │
//   │ [ Bills ─────────────────────────────────────────────── ] │
//   │ [ Summary ───────────────────────────────────────────── ] │
//   └ Printed 15 Dec 2026, 3:40 PM ─────────────── Page 1 of 1 ┘

const text = copy.partyParcha;

export interface PartyParchaReportInput {
  customerName: string;
  fromDate: string;
  toDate: string;
  summary: PartySummary;
  logoDataUrl: string;
  printedAt: string;
}

const STYLES = `
  * { box-sizing: border-box; }
  @page { size: A4 portrait; margin: 12mm 10mm 14mm; }
  body { margin: 0; font-family: "Segoe UI", Helvetica, Arial, sans-serif; color: #111; font-size: 10.5px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .letterhead { display: flex; justify-content: space-between; align-items: center; padding-bottom: 8px; border-bottom: 3px solid #17365d; }
  .letterhead img { height: 44px; }
  .brand-text { font-size: 20px; font-weight: 900; color: #17365d; }
  .letterhead h1 { margin: 0; font-size: 18px; letter-spacing: .14em; text-transform: uppercase; color: #17365d; }
  .facts { display: flex; flex-wrap: wrap; gap: 4px 26px; margin: 10px 0 10px; font-size: 12px; }
  .facts b { font-size: 9px; text-transform: uppercase; letter-spacing: .08em; color: #555; margin-right: 6px; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th, td { border: 1px solid #b8c2cf; padding: 4px 5px; vertical-align: top; text-align: left; }
  thead th { background: #eef2f7; color: #17365d; font-size: 8.5px; text-transform: uppercase; letter-spacing: .05em; }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  tfoot td { background: #eef2f7; font-weight: 800; }
  .foot { margin-top: 4px; font-size: 9px; color: #666; }
  .ps { grid-template-columns: 1fr; }
  @media screen { body { padding: 12mm 10mm; } }
`;

/** A4 portrait in inches, for printing the parcha straight to the printer. */
export const PARCHA_PAGE_SIZE = A4_PAGE_SIZE;

export function partyParchaHtml(input: PartyParchaReportInput): string {
  const brand = input.logoDataUrl ? `<img src="${escapeHtml(input.logoDataUrl)}" alt="777" />` : `<div class="brand-text">777</div>`;
  const period = `${formatDate(input.fromDate, input.fromDate)} – ${formatDate(input.toDate, input.toDate)}`;
  const facts = `<div class="facts">
    <div><b>${escapeHtml(text.reportParty)}</b>${escapeHtml(input.customerName)}</div>
    <div><b>${escapeHtml(text.reportPeriod)}</b>${escapeHtml(period)}</div>
  </div>`;
  return `<!doctype html><html><head><meta charset="utf-8" /><title>${escapeHtml(text.reportTitle)}</title><style>${PARTY_SUMMARY_STYLES}${STYLES}</style></head><body>
    <div class="letterhead">${brand}<h1>${escapeHtml(text.reportTitle)}</h1></div>${facts}
    ${partySummaryHtml(input.summary, period)}
    <p class="foot">${escapeHtml(text.printed(input.printedAt))}</p></body></html>`;
}

/** The name offered when saving: nothing in it a file name cannot hold. */
export const partyParchaFileName = (customer: string, from: string, to: string): string => text.fileName(customer, from, to).replace(/[\\/:*?"<>|]/g, " ");
