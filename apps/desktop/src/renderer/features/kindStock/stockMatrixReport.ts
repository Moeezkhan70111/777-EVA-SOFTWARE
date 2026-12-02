import { copy } from "../../config/copy";
import { formatDateTime, formatTime, toIsoDate } from "../../utils/dates";
import { escapeHtml as e } from "../../utils/html";
import { LETTERHEAD_CSS, letterheadHtml } from "../../utils/printLetterhead";

// A STOCK PDF (owner, 2 Dec 2026: "add a pdf button in carton and upper stock to download the stock"), one layout for
// Carton Stock and Upper Stock (R1): the company letterhead, the title and when it was printed, what was shown (search,
// series or kind), the total, then one table per article, Size down the side, its colours across, a Total column:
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
  logoDataUrl: string | null;
  printedAt: Date;
}

const STYLES = `
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", Helvetica, Arial, sans-serif; color: #111; font-size: 11px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  ${LETTERHEAD_CSS}
  .head { display: flex; justify-content: space-between; align-items: baseline; gap: 24px; margin: 14px 0 6px; }
  .head h1 { margin: 0; font-size: 19px; letter-spacing: .14em; text-transform: uppercase; color: #17365d; }
  .head .when { font-size: 12px; font-weight: 700; color: #333; }
  .summary { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 14px; }
  .shown { font-size: 11px; color: #444; }
  .shown b { font-size: 9px; text-transform: uppercase; letter-spacing: .08em; color: #555; margin-right: 6px; }
  .figures { display: flex; gap: 8px; }
  .figure { border: 1px solid #c9d3e0; border-radius: 6px; padding: 6px 12px; min-width: 120px; }
  .figure span { display: block; font-size: 9px; text-transform: uppercase; letter-spacing: .08em; color: #555; }
  .figure strong { font-size: 16px; font-variant-numeric: tabular-nums; }
  .figure.main { border-color: #17365d; background: #eef2f7; }
  .article { break-inside: avoid; page-break-inside: avoid; margin-bottom: 12px; }
  .article h2 { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin: 0 0 5px; padding-bottom: 3px; font-size: 13px; color: #17365d; border-bottom: 1px solid #c9d3e0; break-after: avoid; page-break-after: avoid; }
  .article h2 .tag { font-size: 10px; font-weight: 600; color: #555; letter-spacing: .04em; margin-left: 8px; }
  .article h2 .held { font-size: 12px; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; table-layout: fixed; }
  th, td { border: 1px solid #9aa5b4; padding: 4px 5px; text-align: center; font-variant-numeric: tabular-nums; }
  thead th { background: #eef2f7; color: #17365d; font-size: 9px; text-transform: uppercase; letter-spacing: .03em; word-break: break-word; }
  th.size { width: 12%; text-align: left; }
  th.total, td.total { width: 10%; background: #f5f7fa; font-weight: 800; }
  tbody th { text-align: left; font-weight: 700; }
  tbody th small { display: block; font-weight: 500; color: #555; }
  tfoot th, tfoot td { background: #f5f7fa; font-weight: 800; }
  tfoot th { text-align: left; }
  .foot { display: flex; justify-content: space-between; margin-top: 10px; padding-top: 6px; border-top: 1px solid #c9d3e0; font-size: 10px; color: #555; }
  .empty { margin: 30px 0; text-align: center; color: #555; font-size: 13px; }
`;

const articleTable = (article: StockReportArticle): string => {
  const head = `<tr><th class="size">${e(text.size)}</th>${article.colours.map((colour) => `<th>${e(colour || text.noColour)}</th>`).join("")}<th class="total">${e(text.total)}</th></tr>`;
  const rows = article.rows
    .map((row) => `<tr><th>${e(row.label)}${row.detail ? `<small>${e(row.detail)}</small>` : ""}</th>${row.cells.map((cell) => `<td>${e(cell)}</td>`).join("")}<td class="total">${e(row.total)}</td></tr>`)
    .join("");
  const foot = article.footer
    ? `<tfoot><tr><th>${e(text.total)}</th>${article.footer.cells.map((cell) => `<td>${e(cell)}</td>`).join("")}<td class="total">${e(article.footer.total)}</td></tr></tfoot>`
    : "";
  return `<section class="article">
    <h2><span>${e(article.name)}${article.tag ? `<span class="tag">${e(article.tag)}</span>` : ""}</span><span class="held">${e(article.total)}</span></h2>
    <table><thead>${head}</thead><tbody>${rows}</tbody>${foot}</table>
  </section>`;
};

/** The whole PDF page, standalone HTML for savePdfDocument. */
export function stockReportHtml(input: StockReportInput): string {
  const when = formatDateTime(input.printedAt.toISOString());
  const shown = input.shown.length > 0 ? input.shown.join(" · ") : text.everything;
  const figures = input.figures.map((figure) => `<div class="figure${figure.main ? " main" : ""}"><span>${e(figure.label)}</span><strong>${e(figure.value)}</strong></div>`).join("");
  const body = input.articles.length > 0 ? input.articles.map(articleTable).join("") : `<p class="empty">${e(text.empty)}</p>`;
  const notes = [input.unitNote, input.partNote].filter(Boolean).map((note) => e(note ?? "")).join(" · ");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(input.title)}</title><style>${STYLES}</style></head><body>
    ${letterheadHtml(input.logoDataUrl)}
    <div class="head"><h1>${e(input.title)}</h1><span class="when">${e(text.asOf(when))}</span></div>
    <div class="summary"><div class="shown"><b>${e(text.shownLabel)}</b>${e(shown)}</div><div class="figures">${figures}</div></div>
    ${body}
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
