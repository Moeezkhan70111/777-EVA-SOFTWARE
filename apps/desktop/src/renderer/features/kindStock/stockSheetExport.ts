import { colorToUrdu, type ColorDictionary } from "@erp/domain";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import type { CsvSheet } from "../../utils/exportFile";
import type { KindSheetLayout } from "./kindStock";
import type { StockSheet } from "./stockSheet";

// DANA STOCK AND KHAALI CARTON AS EXCEL (owner, 1 Jan 2027): the whole store of the kind, one line per material under
// its article and kind, as the sheet groups it, then a total per unit. The figures are the sheet's own (stockSheet.ts),
// so the file, the screen and the paper agree. Like Print, it is always the whole store, whatever the search.

const text = copy.stockExport;

/** The sheet as one flat table: Article, Kind, Colour (with its Urdu) or Size, Quantity, Unit. */
export const stockSheetCsv = (sheet: StockSheet, layout: KindSheetLayout, colours: ColorDictionary, takenAt: Date): CsvSheet => {
  const headers = layout.rowsAreSizes
    ? [text.article, text.kind, text.size, text.quantity, text.unit]
    : [text.article, text.kind, text.colour, text.colourUrdu, text.size, text.quantity, text.unit];
  const rows = sheet.sections.flatMap((section) =>
    section.tables.flatMap((table) =>
      table.rows.map((row) => {
        const name = layout.rowsAreSizes ? [row.colour] : [row.colour, row.colourUrdu || colorToUrdu(row.colour, colours) || "", row.size];
        return [section.banner, table.title, ...name, row.quantity, row.unitCode];
      })
    )
  );
  const blanks = headers.length - 3;
  const totals = sheet.totals.map((total) => [text.total, ...Array<string>(blanks).fill(""), total.quantity, total.unitCode]);
  return { preamble: [layout.sheetTitle, `${copy.kindStock.sheetDate} ${formatDate(takenAt)}`], headers, rows: [...rows, ...totals] };
};
