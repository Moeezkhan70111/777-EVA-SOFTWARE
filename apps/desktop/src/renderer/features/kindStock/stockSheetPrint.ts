import type { ColorDictionary } from "@erp/domain";
import { BRAND_PRINT_COLOURS as C } from "../../config/branding";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import { escapeHtml as e } from "../../utils/html";
import { formatQuantity } from "../rawMaterial/rawMaterial";
import { sheetColourName, type SheetSection, type SheetTable, type SheetTotal, type StockSheet, type StockSheetRow } from "./stockSheet";

// THE DANA STOCK SHEET ON PAPER, after the store's own sheet (owner, 2 Dec 2026: the company logo, centred headings, a
// big heading per article and under it EVA and EVR side by side, each with its own table; no size column; 3 Dec 2026:
// TWO articles side by side, narrow colour columns, in the logo's blue, COMPOUND COLOR a plain table at the end),
// A4 portrait. Drawn here one article wide for clarity; on paper two articles share each row:
//
//                                  [ 777 logo ]                                  repeated on every page
//   ────────────────────────────────────────────────────────────────────────────
//                               DANA STOCK SHEET
//                              DATE 02 Dec 2026
//   ────────────────────────────────────────────────────────────────────────────
//   ████████████████████████████████ VOTS ████████████████████████████████████   the article, big
//   ┌─────────── EVA ───────────┐      ┌─────────── EVR ───────────┐              a column per kind, always in the
//   │   تعداد   │        رنگ    │      │   تعداد   │        رنگ    │              same place; empty when the article
//   │     30    │       سیاہ    │      │     32    │       سیاہ    │              has none of that kind
//   │     38    │ ███ TOTAL ███ │      │     78    │ ███ TOTAL ███ │
//   …
//   EVA 1,020 · EVR 705                     [ 1,725 ][█ TOTAL █]                  each kind, then the grand total
//
// Every article, kind and colour comes from the sheet (stockSheet.ts); nothing is named here. A material with nothing
// in store keeps its row with a blank count, so the sheet can still be written on. A size, should a material ever have
// one, is written after its colour. Units are never added together; a count carries its unit only when the sheet holds
// more than one. Standalone HTML for the PDF writer and the print window alike, so its colours are the logo's, from
// config/branding.ts (BRAND_PRINT_COLOURS). Urdu is the app's bundled Nastaliq (urduFontFaceCss), shaped and set right to left by the browser.

const URDU_FONT_STACK = `"Noto Nastaliq Urdu", "Noto Naskh Arabic", Tahoma, sans-serif`;

const STYLES = `
  * { box-sizing: border-box; }
  @page { size: A4 portrait; margin: 10mm 9mm 12mm; }
  html, body { margin: 0; }
  body { font-family: "Segoe UI", Helvetica, Arial, sans-serif; color: ${C.ink}; font-size: 10px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .print-actions { text-align: center; margin: 14px 0; }
  .print-actions button { padding: 10px 26px; font-size: 13px; font-weight: 600; background: ${C.deep}; color: #fff; border: none; border-radius: 4px; cursor: pointer; }
  .page { width: 100%; border-collapse: collapse; }
  .page > thead > tr > td, .page > tbody > tr > td { padding: 0; border: 0; }
  .head { padding-bottom: 8px; text-align: center; }
  .rule { border-top: 1.5px solid ${C.blue}; }
  .logo { padding: 2px 0 6px; }
  .logo img { height: 46px; width: auto; }
  .logo .brand { font-size: 20px; font-weight: 800; letter-spacing: .14em; color: ${C.blue}; }
  .sheet-title { padding: 5px 0 4px; }
  .sheet-title b { display: block; font-size: 13px; font-weight: 800; letter-spacing: .14em; color: ${C.deep}; }
  .sheet-title span { display: block; margin-top: 1px; font-size: 9.5px; font-weight: 700; letter-spacing: .06em; }
  /* Two articles to a row, each half the page; a row stays on one page unless a table in it is too tall for that. */
  .pair { display: flex; gap: 14px; align-items: flex-start; margin-top: 9px; break-inside: avoid; }
  .pair.split { break-inside: auto; }
  .article { flex: 1 1 0; min-width: 0; }
  .article-head { padding: 6px 8px; background: ${C.blue}; color: #fff; text-align: center; font-size: 13px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; overflow-wrap: anywhere; break-after: avoid; }
  .kinds { display: flex; gap: 6px; align-items: flex-start; margin-top: 5px; }
  .kind-col { flex: 1 1 0; min-width: 0; }
  .kind-head { padding: 3px 6px; background: ${C.deep}; color: #fff; text-align: center; font-size: 9.5px; font-weight: 800; letter-spacing: .12em; break-after: avoid; }
  table.kind { width: 100%; border-collapse: collapse; direction: rtl; break-inside: avoid; table-layout: fixed; }
  table.kind.tall { break-inside: auto; }
  table.kind tr { break-inside: avoid; }
  table.kind th, table.kind td { border: .6px solid ${C.line}; padding: 0 4px; text-align: center; height: 16px; }
  table.kind th.col { background: ${C.tint}; color: ${C.deep}; font-size: 8.5px; font-weight: 700; }
  table.kind col.colour { width: 62%; }
  table.kind col.qty { width: 38%; }
  table.kind td.qty { font-weight: 700; font-variant-numeric: tabular-nums; direction: ltr; }
  table.kind td.colour { text-align: right; overflow-wrap: anywhere; }
  table.kind td.colour.part { font-size: 8px; font-weight: 700; letter-spacing: .04em; direction: ltr; text-align: left; }
  table.kind td.colour .size { margin-right: 6px; font-family: "Segoe UI", Arial, sans-serif; font-size: 8.5px; direction: ltr; unicode-bidi: isolate; }
  /* The total is the table's last row, not a table foot: a foot would be drawn again under every page the table runs over. */
  table.kind tr.total td { font-weight: 800; background: ${C.tint}; }
  table.kind tr.total td.label { background: ${C.deep}; color: #fff; font-size: 8px; letter-spacing: .1em; direction: ltr; }
  /* A stock that is not a shoe article (COMPOUND COLOR): a plain table the width of one kind's column, at the end. */
  .end-tables { display: flex; flex-wrap: wrap; gap: 14px; margin-top: 14px; break-inside: avoid; }
  .compact { width: calc((100% - 14px - 12px) / 4); }
  .compact .kind-head { background: ${C.blue}; }
  .ur { font-family: ${URDU_FONT_STACK}; font-size: 9px; line-height: 1.85; }
  .blank { color: #8aa3b5; }
  .foot { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; margin-top: 12px; break-inside: avoid; }
  .kinds-summary { border-collapse: collapse; }
  .kinds-summary th, .kinds-summary td { border: .6px solid ${C.line}; padding: 4px 10px; font-size: 10px; text-align: left; }
  .kinds-summary th { background: ${C.tint}; color: ${C.deep}; font-weight: 800; letter-spacing: .06em; }
  .kinds-summary td { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
  .grand { display: flex; border: 1.5px solid ${C.blue}; }
  .grand .figure { min-width: 110px; padding: 9px 18px; font-size: 20px; font-weight: 800; text-align: center; font-variant-numeric: tabular-nums; color: ${C.deep}; }
  .grand .label { padding: 9px 22px; background: ${C.blue}; color: #fff; font-size: 17px; font-weight: 800; letter-spacing: .14em; }
  .empty { padding: 24px; text-align: center; color: #555; border: 1px dashed ${C.line}; margin-top: 14px; }
  @media print { .print-actions { display: none; } }
`;

/** "40", "1,200.5"; blank for nothing in store, so the sheet can still be written on. */
const figure = (quantity: number): string => (quantity === 0 ? "" : Number(formatQuantity(quantity)).toLocaleString("en-US"));

/** A count, with its unit only when the sheet holds more than one unit (they are never added together). */
const countLabel = (quantity: number, unitCode: string, showUnit: boolean): string => {
  const shown = figure(quantity);
  return showUnit && shown ? `${shown} ${unitCode}` : shown;
};

const totalLabel = (totals: readonly SheetTotal[], showUnit: boolean): string =>
  totals.length === 0 ? "0" : totals.map((total) => countLabel(total.quantity, total.unitCode, showUnit) || "0").join(" + ");

const words = copy.kindStock;

/** "BROWN/DARKCHOCOLATE" may wrap after its slash rather than in the middle of a word. */
const wrapAtSlash = (escaped: string): string => escaped.replaceAll("/", "/<wbr>");

const rowHtml = (row: StockSheetRow, colours: ColorDictionary, showUnit: boolean): string => {
  const colour = row.colour ? sheetColourName(row, colours) : "";
  const size = row.size ? `<span class="size">${e(row.size)}</span>` : "";
  // A part of the article (REDUCER, EXPANDER) is English, left to right.
  const cellClass = row.part ? "colour part" : "colour ur";
  const colourCell = colour ? `<td class="${cellClass}">${wrapAtSlash(e(colour))}${size}</td>` : `<td class="colour blank">—${size}</td>`;
  return `<tr>${colourCell}<td class="qty">${e(countLabel(row.quantity, row.unitCode, showUnit))}</td></tr>`;
};

/** Rows past this run over a page anyway: such a table starts where it is and goes on over the page, its head repeated. */
const TALL_TABLE_ROWS = 28;

/** One kind's column under an article: its small heading and its table. */
const kindHtml = (table: SheetTable, colours: ColorDictionary, showUnit: boolean): string => `
  <div class="kind-col">
    <div class="kind-head">${e(table.title)}</div>
    <table class="kind${table.rows.length > TALL_TABLE_ROWS ? " tall" : ""}">
      <colgroup><col class="colour" /><col class="qty" /></colgroup>
      <thead><tr><th class="col ur">${e(words.sheetColour)}</th><th class="col ur">${e(words.sheetQuantity)}</th></tr></thead>
      <tbody>${table.rows.map((row) => rowHtml(row, colours, showUnit)).join("")}
        <tr class="total"><td class="label">${e(words.sheetTotalLabel)}</td><td class="qty">${e(totalLabel(table.totals, showUnit))}</td></tr>
      </tbody>
    </table>
  </div>`;

/**
 * An article's tables in the sheet's kind columns (EVA, EVR, A to Z across the whole sheet), each kind always in the same
 * place; null where the article has none of a kind, so that column stays empty.
 */
export const kindColumns = (section: SheetSection, kinds: readonly string[]): Array<SheetTable | null> =>
  kinds.map((kind) => section.tables.find((table) => table.title === kind) ?? null);

const isTall = (section: SheetSection): boolean => section.tables.some((table) => table.rows.length > TALL_TABLE_ROWS);

/** The article's big heading, and its kinds side by side under it. */
const articleHtml = (section: SheetSection, kinds: readonly string[], colours: ColorDictionary, showUnit: boolean): string => {
  const columns = kindColumns(section, kinds).map((table) => (table ? kindHtml(table, colours, showUnit) : `<div class="kind-col"></div>`));
  return `<section class="article"><div class="article-head">${e(section.banner)}</div><div class="kinds">${columns.join("")}</div></section>`;
};

/** Two articles to a row, the second place left empty when the count is odd. */
const pairsHtml = (sections: readonly SheetSection[], kinds: readonly string[], colours: ColorDictionary, showUnit: boolean): string => {
  const rows: string[] = [];
  for (let index = 0; index < sections.length; index += 2) {
    const pair = sections.slice(index, index + 2);
    const cells = pair.map((section) => articleHtml(section, kinds, colours, showUnit));
    if (cells.length === 1) cells.push(`<section class="article"></section>`);
    rows.push(`<div class="pair${pair.some(isTall) ? " split" : ""}">${cells.join("")}</div>`);
  }
  return rows.join("");
};

/** A stock that is not a shoe article: each of its kinds a plain table headed with its name, one column wide. */
const compactHtml = (section: SheetSection, colours: ColorDictionary, showUnit: boolean): string =>
  section.tables
    .map((table) => {
      const title = section.tables.length > 1 ? `${section.banner} — ${table.title}` : section.banner;
      return `<section class="compact">${kindHtml({ ...table, title }, colours, showUnit)}</section>`;
    })
    .join("");

const rowsHtml = (sheet: StockSheet, colours: ColorDictionary, showUnit: boolean): string => {
  const kinds = sheet.kindTotals.map((kind) => kind.title);
  const plain = sheet.sections.filter((section) => section.compact);
  const end = plain.length > 0 ? `<div class="end-tables">${plain.map((section) => compactHtml(section, colours, showUnit)).join("")}</div>` : "";
  return `${pairsHtml(sheet.sections.filter((section) => !section.compact), kinds, colours, showUnit)}${end}`;
};

/** Each kind across every article, then the grand total: the last thing on the sheet. */
const footHtml = (sheet: StockSheet, showUnit: boolean): string => `
  <div class="foot">
    <table class="kinds-summary"><tbody>${sheet.kindTotals.map((kind) => `<tr><th>${e(kind.title)}</th><td>${e(totalLabel(kind.totals, showUnit))}</td></tr>`).join("")}</tbody></table>
    <div class="grand"><div class="figure">${e(totalLabel(sheet.totals, showUnit))}</div><div class="label">${e(words.sheetTotalLabel)}</div></div>
  </div>`;

/** The company logo (its name in words when the logo cannot be read), then the sheet's title and date, all centred. */
const headHtml = (takenAt: Date, logoDataUrl: string): string => `
  <div class="head">
    <div class="logo">${logoDataUrl ? `<img src="${logoDataUrl}" alt="${e(copy.app.brandLine)}" />` : `<span class="brand">${e(copy.app.brandLine)}</span>`}</div>
    <div class="rule"></div>
    <div class="sheet-title"><b>${e(words.sheetTitle)}</b><span>${e(words.sheetDate)} ${e(formatDate(takenAt))}</span></div>
    <div class="rule"></div>
  </div>`;

const bodyHtml = (sheet: StockSheet, colours: ColorDictionary): string => {
  if (sheet.sections.length === 0) return `<div class="empty">${e(words.sheetEmpty)}</div>`;
  const showUnit = sheet.totals.length > 1;
  return `${rowsHtml(sheet, colours, showUnit)}${footHtml(sheet, showUnit)}`;
};

export interface StockSheetDocument {
  sheet: StockSheet;
  colours: ColorDictionary;
  /** When the balances were read. */
  takenAt: Date;
  /** The company logo as a data URL (loadLogoDataUrl); "" writes the company's name instead. */
  logoDataUrl?: string;
  /** The app's bundled Nastaliq (urduFontFaceCss); "" falls back to the computer's Urdu font. */
  urduFontCss?: string;
  /** The print window's own Print button; none in a PDF. */
  printButton?: boolean;
}

/**
 * The sheet as one page of HTML: the header in a table head, so the browser draws it again at the top of every page,
 * and the sheet in its body.
 */
export const buildStockSheetHtml = ({ sheet, colours, takenAt, logoDataUrl = "", urduFontCss = "", printButton = false }: StockSheetDocument): string => `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><title>${e(words.sheetTitle)}</title><style>${urduFontCss}${STYLES}</style></head>
<body>
  ${printButton ? `<div class="print-actions"><button onclick="window.print()">${e(copy.reports.printOrSave)}</button></div>` : ""}
  <table class="page">
    <thead><tr><td>${headHtml(takenAt, logoDataUrl)}</td></tr></thead>
    <tbody><tr><td>${bodyHtml(sheet, colours)}</td></tr></tbody>
  </table>
</body></html>`;

/** What the print window says when the stock could not be read: the reason, never a blank or partial sheet. */
export const buildStockSheetFailureHtml = (reason: string): string => `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><title>${e(words.sheetTitle)}</title><style>${STYLES}</style></head>
<body><div class="empty" role="alert"><b>${e(words.failedTitle)}</b><br />${e(reason)}</div></body></html>`;
