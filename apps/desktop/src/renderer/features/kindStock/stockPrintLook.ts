import { BRAND_PRINT_COLOURS as C } from "../../config/branding";
import { copy } from "../../config/copy";
import { escapeHtml as e } from "../../utils/html";

// THE LOOK OF EVERY STOCK PDF (owner, 2 Jan 2027: the store's own Dana, Khaali Carton, Dye and Chemical sheets), one
// place for it (R1, R3): the logo and title centred with the date on the right, a navy bar per group, a table with a
// pale row of headings and soft lines, a navy total row or bar, and a navy GRAND TOTAL bar. Used by the stock sheets
// (stockSheetPrint.ts) and the Carton / Upper Stock PDF (stockMatrixReport.ts); each adds only its own layout.

export const STOCK_PRINT_CSS = `
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body { font-family: Arial, Helvetica, sans-serif; color: ${C.text}; font-size: 10px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .head { position: relative; padding-bottom: 12px; text-align: center; }
  .logo img { height: 52px; width: auto; }
  .logo .brand { font-size: 22px; font-weight: 800; letter-spacing: .14em; color: ${C.navy}; }
  .sheet-title { margin-top: 2px; font-size: 14px; font-weight: 800; letter-spacing: .04em; color: ${C.navy}; text-transform: uppercase; }
  .sheet-date { position: absolute; top: 4px; right: 0; font-size: 10px; color: ${C.text}; }
  .bar { padding: 7px 10px; background: ${C.navy}; color: #fff; text-align: center; font-size: 11.5px; font-weight: 800; letter-spacing: .03em; text-transform: uppercase; overflow-wrap: anywhere; }
  table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.grid tr { break-inside: avoid; }
  table.grid th, table.grid td { border: .6px solid ${C.grid}; padding: 3px 8px; height: 26px; text-align: center; font-weight: 700; }
  table.grid thead th { background: ${C.head}; color: ${C.navy}; font-size: 8.5px; letter-spacing: .04em; text-transform: uppercase; }
  table.grid td { font-size: 10px; background: #fff; font-variant-numeric: tabular-nums; }
  table.grid tr.total th, table.grid tr.total td { background: ${C.navy}; color: #fff; border-color: ${C.navy}; font-size: 10px; }
  .blank { color: #9aa9b8; }
  .empty { padding: 24px; text-align: center; color: #555; border: 1px dashed ${C.grid}; margin-top: 14px; font-size: 12px; }
  .grand { margin-top: 6px; padding: 10px; background: ${C.navy}; color: #fff; text-align: center; font-size: 14px; font-weight: 800; letter-spacing: .03em; break-inside: avoid; }
`;

/** The logo (the company's name in words when it cannot be read) and the title, centred; the date on the right. */
export const stockPrintHead = (logoDataUrl: string | null, title: string, date: string): string => `
  <div class="head">
    <div class="logo">${logoDataUrl ? `<img src="${logoDataUrl}" alt="${e(copy.app.brandLine)}" />` : `<span class="brand">${e(copy.app.brandLine)}</span>`}</div>
    <div class="sheet-title">${e(title)}</div>
    <div class="sheet-date">${e(date)}</div>
  </div>`;
