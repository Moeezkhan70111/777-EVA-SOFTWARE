import type { ColorDictionary } from "@erp/domain";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import { escapeHtml as e } from "../../utils/html";
import { formatQuantity } from "../rawMaterial/rawMaterial";
import { DEFAULT_SHEET_LAYOUT, sheetRowName, type KindSheetLayout } from "./kindStock";
import { sheetGroups, type GroupRow, type SheetGroup } from "./sheetGroups";
import { STOCK_PRINT_CSS, stockPrintHead } from "./stockPrintLook";
import { type SheetTotal, type StockSheet, type StockSheetRow } from "./stockSheet";

// A STOCK SHEET ON PAPER, as the store's own PDFs are (owner, 2 Jan 2027: their Dana, Khaali Carton, Dye and Chemical
// sheets are the look for every stock sheet), A4 portrait:
//
//                                  [ 777 logo ]                              01 Jan 2027     repeated on every page
//                                DANA STOCK SHEET
//   ██████████████████████████████████ FAST ██████████████████████████████████   the article on a navy bar
//     COLOUR                         EVA                    EVR                   a pale row of headings
//     سیاہ                          46 BAG                 36 BAG                 a dana's colour in Urdu
//     EXPENDER — NATURAL              7 BAG                   —
//   ██ TABLE TOTAL ████████████████ 211 BAG ███████████████ 160 BAG ████████████   each kind's total
//   …
//   ████████████████████████ GRAND TOTAL: 1,789 BAG ████████████████████████████
//
// A sheet of one kind (Khaali Carton: SIZE | IN STORE) sets its articles two to a row and ends each with
// "GROUP TOTAL: 50 BUNDLE". Every article, kind and colour comes from the sheet (stockSheet.ts, sheetGroups.ts); nothing
// is named here. A count always carries its unit; units are never added together. Standalone HTML for the PDF writer and
// the print window alike, so its colours are config/branding.ts's. Urdu is the app's bundled Nastaliq (urduFontFaceCss).

const URDU_FONT_STACK = `"Noto Nastaliq Urdu", "Noto Naskh Arabic", Tahoma, sans-serif`;

const STYLES = `
  ${STOCK_PRINT_CSS}
  @page { size: A4 portrait; margin: 10mm 9mm 12mm; }
  .page { width: 100%; border-collapse: collapse; }
  .page > thead > tr > td, .page > tbody > tr > td { padding: 0; border: 0; }
  .groups { column-gap: 12px; }
  .groups.two { columns: 2; }
  .group { break-inside: avoid; margin-bottom: 12px; }
  .group.tall { break-inside: auto; }
  .group > .bar:first-child { break-after: avoid; }
  table.grid td.name { text-transform: uppercase; overflow-wrap: anywhere; }
  table.grid .size { margin-left: 6px; font-size: 8.5px; font-weight: 400; direction: ltr; unicode-bidi: isolate; }
  .ur { font-family: ${URDU_FONT_STACK}; font-size: 10px; line-height: 1.8; }
`;

/** "40", "1,200.5"; "" for nothing in store. */
export const sheetFigure = (quantity: number): string => (quantity === 0 ? "" : Number(formatQuantity(quantity)).toLocaleString("en-US"));

/** A count with its unit, "46 BAG"; "" for nothing in store. */
export const sheetCount = (quantity: number, unitCode: string, showUnit = true): string => {
  const shown = sheetFigure(quantity);
  return showUnit && shown ? `${shown} ${unitCode}` : shown;
};

/** A table's, article's or sheet's total: "0" for nothing, each unit on its own ("40 BAG + 12 KG"). */
export const sheetTotalText = (totals: readonly SheetTotal[], showUnit = true): string =>
  totals.length === 0 ? "0" : totals.map((total) => sheetCount(total.quantity, total.unitCode, showUnit) || "0").join(" + ");

const words = copy.kindStock;

/** "BROWN/DARKCHOCOLATE" may wrap after its slash rather than in the middle of a word. */
const wrapAtSlash = (escaped: string): string => escaped.replaceAll("/", "/<wbr>");

/** The colours to write in Urdu, and how this kind's sheet reads (kindStock.ts). */
interface Look {
  colours: ColorDictionary;
  layout: KindSheetLayout;
}

/** A row's name: a dana's colour in Urdu; a part (REDUCER) or a carton's size in English; "—" for no colour. */
const nameCell = (row: StockSheetRow, look: Look): string => {
  const size = row.size ? `<span class="size">${e(row.size)}</span>` : "";
  if (!row.colour) return `<td class="name blank">—${size}</td>`;
  if (row.part || look.layout.rowsAreSizes) return `<td class="name">${wrapAtSlash(e(row.colour))}${size}</td>`;
  return `<td class="name ur" dir="rtl">${wrapAtSlash(e(sheetRowName(row, look.colours, look.layout)))}${size}</td>`;
};

const countCell = (cell: StockSheetRow | null): string => {
  const shown = cell ? sheetCount(cell.quantity, cell.unitCode) : "";
  return shown ? `<td class="qty">${e(shown)}</td>` : `<td class="qty blank">—</td>`;
};

const rowHtml = (row: GroupRow, look: Look): string => `<tr>${nameCell(row.row, look)}${row.cells.map(countCell).join("")}</tr>`;

/** Rows past this run over a page anyway: such a table starts where it is and goes on over the page. */
const TALL_TABLE_ROWS = 28;

/** One column's heading: the kind (EVA), or IN STORE when the sheet has one kind. */
const columnHeads = (group: SheetGroup): string[] => (group.columns.length > 1 ? group.columns : [words.sheetQuantity]);

/** Several kinds: a TABLE TOTAL row with each kind's total. One kind: a GROUP TOTAL bar under the table. */
const totalRowHtml = (group: SheetGroup): string =>
  group.columns.length > 1
    ? `<tr class="total"><td>${e(words.sheetTableTotal)}</td>${group.columnTotals.map((totals) => `<td class="qty">${e(sheetTotalText(totals))}</td>`).join("")}</tr>`
    : "";

const groupHtml = (group: SheetGroup, look: Look): string => {
  const heads = [look.layout.rowHeading, ...columnHeads(group)].map((head) => `<th>${e(head)}</th>`).join("");
  const foot = group.columns.length > 1 ? "" : `<div class="bar">${e(words.sheetGroupTotal(sheetTotalText(group.totals)))}</div>`;
  return `<section class="group${group.rows.length > TALL_TABLE_ROWS ? " tall" : ""}">
    <div class="bar">${e(group.title)}</div>
    <table class="grid"><thead><tr>${heads}</tr></thead><tbody>${group.rows.map((row) => rowHtml(row, look)).join("")}${totalRowHtml(group)}</tbody></table>
    ${foot}
  </section>`;
};

const bodyHtml = (sheet: StockSheet, look: Look): string => {
  if (sheet.sections.length === 0) return `<div class="empty">${e(words.sheetEmpty)}</div>`;
  const groups = sheetGroups(sheet, look.layout);
  const twoUp = sheet.kindTotals.length <= 1;
  return `<div class="groups${twoUp ? " two" : ""}">${groups.map((group) => groupHtml(group, look)).join("")}</div>
    <div class="grand">${e(words.sheetGrandTotal(sheetTotalText(sheet.totals)))}</div>`;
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
  /** Which kind's sheet this is (kindStock.ts): Dana's when not said. */
  layout?: KindSheetLayout;
}

/**
 * The sheet as one page of HTML: the header in a table head, so the browser draws it again at the top of every page,
 * and the sheet in its body.
 */
export const buildStockSheetHtml = ({ sheet, colours, takenAt, logoDataUrl = "", urduFontCss = "", layout = DEFAULT_SHEET_LAYOUT }: StockSheetDocument): string => `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8" /><title>${e(layout.sheetTitle)}</title><style>${urduFontCss}${STYLES}</style></head>
<body>
  <table class="page">
    <thead><tr><td>${stockPrintHead(logoDataUrl, layout.sheetTitle, formatDate(takenAt))}</td></tr></thead>
    <tbody><tr><td>${bodyHtml(sheet, { colours, layout })}</td></tr></tbody>
  </table>
</body></html>`;
