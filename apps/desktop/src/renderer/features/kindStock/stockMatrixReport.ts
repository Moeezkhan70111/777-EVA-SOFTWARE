import { copy } from "../../config/copy";
import { formatDateTime, formatTime, toIsoDate } from "../../utils/dates";
import { escapeHtml as e } from "../../utils/html";
import { BRAND_PRINT_COLOURS as C } from "../../config/branding";
import { STOCK_PRINT_CSS, stockPrintHead } from "./stockPrintLook";

// A STOCK PDF (owner, 2 Dec 2026: "add a pdf button in carton and upper stock to download the stock"), one layout for
// Carton Stock and Upper Stock (R1), in the store PDFs' look (stockPrintLook.ts, 2 Jan 2027): the logo and title, what
// was shown (search, series or kind), the total, then one table per article under its navy bar, Size down the side, its
// colours across, a Total column, a navy Total row (or a GROUP TOTAL bar), and the GRAND TOTAL bar last:
//
//   [letterhead ──────────────────────────────────────────────────────────────────────────────]
//   CARTON STOCK                                                     As of 2 Dec 2026, 5:10 PM
//   Shown: Series SKECHERS · Search "sk"          [ Total 1,234.5 dozen ]  [ Articles 87 ]
//   SK12 ·························································· 214 dozen
//   │ Size │ BLACK │ BLUE │ … │ Total │      Total row along the bottom where the page has one
//   … every article …
//   All figures are in dozen. · Printed 2 Dec 2026, 5:10 PM                          page 1 / 3
//
// Every figure is worded by the page that asks (the same words as on screen); this only lays them out. Every text from
// the data (articles, colours, sizes) is escaped (R9). Colours are their English names, as stored.

const text = copy.stockPdf;

export interface StockReportRow {
  label: string;
  /** A second line under the label (Upper Stock's type). */
  detail?: string;
  cells: readonly string[];
  total: string;
}

export interface StockReportArticle {
  name: string;
  /** What the article holds, on its heading's right ("214 dozen"), and what kind it is, if the page says. */
  total: string;
  tag?: string;
  colours: readonly string[];
  rows: readonly StockReportRow[];
  /** The Total row along the bottom, when the page has one: a total per colour, then the grand total. */
  footer?: { cells: readonly string[]; total: string };
}

export interface StockReportInput {
  title: string;
  /** What was shown, already worded ("Series SKECHERS"); empty for everything. */
  shown: readonly string[];
  figures: ReadonlyArray<{ label: string; value: string; main?: boolean }>;
  /** Said once under the tables ("All figures are in dozen."), when the page has one unit. */
  unitNote?: string;
  /** When more articles hold stock than one PDF takes, says how many are in it. */
  partNote?: string;
  articles: readonly StockReportArticle[];
  /** The GRAND TOTAL bar at the end ("1,234.5 dozen"), when the page adds its stock up. */
  grandTotal?: string;
  logoDataUrl: string | null;
  printedAt: Date;
}

const STYLES = `
  ${STOCK_PRINT_CSS}
  body { font-size: 11px; }
  .summary { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 12px; }
  .shown { font-size: 11px; }
  .shown b { font-size: 9px; text-transform: uppercase; letter-spacing: .08em; margin-right: 6px; color: ${C.navy}; }
  .figures { display: flex; gap: 8px; }
  .figure { border: 1px solid ${C.grid}; padding: 6px 12px; min-width: 120px; }
  .figure span { display: block; font-size: 9px; text-transform: uppercase; letter-spacing: .08em; color: ${C.navy}; }
  .figure strong { font-size: 15px; font-variant-numeric: tabular-nums; }
  .figure.main { border-color: ${C.navy}; background: ${C.head}; }
  .article { break-inside: avoid; page-break-inside: avoid; margin-bottom: 12px; }
  .article > .bar:first-child { break-after: avoid; page-break-after: avoid; }
  .bar .tag { margin-left: 8px; font-size: 9.5px; font-weight: 600; opacity: .85; }
  table.grid thead th { word-break: break-word; }
  table.grid th.size { width: 12%; }
  table.grid th.total, table.grid td.total { width: 10%; background: ${C.head}; font-weight: 800; }
  table.grid tbody th { background: #fff; }
  table.grid tbody th small { display: block; font-weight: 500; }
  table.grid tfoot th, table.grid tfoot td, table.grid tfoot td.total { background: ${C.navy}; color: #fff; border-color: ${C.navy}; }
  .foot { display: flex; justify-content: space-between; margin-top: 8px; font-size: 10px; color: #555; }
`;

/** A figure, or "—" where the article holds none of that colour and size. */
const cellHtml = (cell: string): string => (cell ? `<td>${e(cell)}</td>` : `<td class="blank">—</td>`);

const articleTable = (article: StockReportArticle): string => {
  const head = `<tr><th class="size">${e(text.size)}</th>${article.colours.map((colour) => `<th>${e(colour || text.noColour)}</th>`).join("")}<th class="total">${e(text.total)}</th></tr>`;
  const rows = article.rows
    .map((row) => `<tr><th>${e(row.label)}${row.detail ? `<small>${e(row.detail)}</small>` : ""}</th>${row.cells.map(cellHtml).join("")}<td class="total">${e(row.total)}</td></tr>`)
    .join("");
  const foot = article.footer
    ? `<tfoot><tr><th>${e(text.total)}</th>${article.footer.cells.map((cell) => `<td>${e(cell)}</td>`).join("")}<td class="total">${e(article.footer.total)}</td></tr></tfoot>`
    : "";
  const groupTotal = article.footer ? "" : `<div class="bar">${e(copy.kindStock.sheetGroupTotal(article.total))}</div>`;
  return `<section class="article">
    <div class="bar">${e(article.name)}${article.tag ? `<span class="tag">${e(article.tag)}</span>` : ""}</div>
    <table class="grid"><thead>${head}</thead><tbody>${rows}</tbody>${foot}</table>
    ${groupTotal}
  </section>`;
};

/** The whole PDF page, standalone HTML for savePdfDocument. */
export function stockReportHtml(input: StockReportInput): string {
  const when = formatDateTime(input.printedAt.toISOString());
  const shown = input.shown.length > 0 ? input.shown.join(" · ") : text.everything;
  const figures = input.figures.map((figure) => `<div class="figure${figure.main ? " main" : ""}"><span>${e(figure.label)}</span><strong>${e(figure.value)}</strong></div>`).join("");
  const body = input.articles.length > 0 ? input.articles.map(articleTable).join("") : `<p class="empty">${e(text.empty)}</p>`;
  const notes = [input.unitNote, input.partNote].filter(Boolean).map((note) => e(note ?? "")).join(" · ");
  const grand = input.grandTotal && input.articles.length > 0 ? `<div class="grand">${e(copy.kindStock.sheetGrandTotal(input.grandTotal))}</div>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(input.title)}</title><style>${STYLES}</style></head><body>
    ${stockPrintHead(input.logoDataUrl, input.title, text.asOf(when))}
    <div class="summary"><div class="shown"><b>${e(text.shownLabel)}</b>${e(shown)}</div><div class="figures">${figures}</div></div>
    ${body}
    ${grand}
    <div class="foot"><span>${notes}</span><span>${e(text.printed(when))}</span></div>
  </body></html>`;
}

/**
 * "Carton Stock 2026-12-02 5.10 PM": the file's name, by when it was made in the business timezone (R16), so two the
 * same day do not collide. No colon: a file name may not hold one.
 */
export function stockReportFileName(title: string, printedAt: Date): string {
  return `${title} ${toIsoDate(printedAt)} ${formatTime(printedAt).replace(":", ".")}`;
}
