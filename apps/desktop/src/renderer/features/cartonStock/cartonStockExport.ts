import { cartonsToDozens, type CartonStockMatrix } from "@erp/domain";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import type { CsvSheet } from "../../utils/exportFile";

// CARTON STOCK AS EXCEL (owner, 1 Jan 2027): every article the search, series and view show (the PDF's own read),
// one line per article, size and colour that holds cartons, in dozens as on screen, then the total. A figure of 0
// is left out: Excel filters and sums what is there.

const text = copy.stockExport;

/** The matrix flattened: Article, Size, Colour, Dozens, then the grand total in dozens. */
export const cartonStockCsv = (matrix: Pick<CartonStockMatrix, "articles" | "totalCartons">, shown: readonly string[], takenAt: Date): CsvSheet => {
  const rows = matrix.articles.flatMap((article) =>
    article.rows.flatMap((row) =>
      row.quantities.flatMap((cartons, index) => (cartons === 0 ? [] : [[article.article, row.size, article.colours[index] ?? "", cartonsToDozens(cartons)]]))
    )
  );
  return {
    preamble: [copy.stockPdf.carton.title, ...shown, `${copy.kindStock.sheetDate} ${formatDate(takenAt)}`],
    headers: [text.article, text.size, text.colour, text.dozens],
    rows: [...rows, [text.total, "", "", cartonsToDozens(matrix.totalCartons)]],
  };
};
