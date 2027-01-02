import { useCallback } from "react";
import { CARTON_STOCK_MOST_SHOWN, type CartonMatrixArticle, type StockView } from "@erp/domain";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useSavePdf } from "../../hooks/useSavePdf";
import { loadLogoDataUrl } from "../../platform/print";
import { stockReportFileName, stockReportHtml, type StockReportArticle } from "../kindStock/stockMatrixReport";
import { dozenCell, dozenFigure } from "./CartonMatrix";
import { parseCartonMatrixReply } from "./cartonMatrixReply";

// CARTON STOCK AS A PDF (owner, 2 Dec 2026): every article the search and series show -- not only the 20 on screen --
// read again from the main process at once, in dozens as on screen, with each article's Total row.

const text = copy.stockPdf;

/** One article as the PDF lays it out: the same figures and words as its card. */
const asReportArticle = (article: CartonMatrixArticle): StockReportArticle => ({
  name: article.article,
  total: text.carton.articleTotal(dozenFigure(article.total)),
  colours: article.colours,
  rows: article.rows.map((row) => ({ label: row.size, cells: row.quantities.map(dozenCell), total: dozenCell(row.total) })),
  footer: { cells: article.colourTotals.map(dozenCell), total: dozenCell(article.total) },
});

/** What the download holds, said on it: the view, the series and the search (the PDF's and the Excel file's alike). */
export const cartonShownLines = (search: string, series: string, view: StockView): string[] =>
  [text.carton.site(copy.cartonStock.views[view]), series ? text.carton.series(series) : "", search.trim() ? text.search(search.trim()) : ""].filter(Boolean);

export const useCartonStockPdf = () => {
  const api = useDesktopApi();
  const { save, making } = useSavePdf(text);

  const download = useCallback(
    (search: string, series: string, view: StockView) =>
      save("carton", async () => {
        const reply = parseCartonMatrixReply(await api.getCartonStockMatrix({ search: search.trim(), series, shown: CARTON_STOCK_MOST_SHOWN, view }));
        if (!reply.ok) throw new Error(reply.reason);
        const { articles, articleCount, totalCartons } = reply.data;
        const printedAt = new Date();
        const shown = cartonShownLines(search, series, view);
        const html = stockReportHtml({
          title: text.carton.title,
          shown,
          figures: [{ label: text.carton.totalLabel, value: dozenFigure(totalCartons), main: true }, { label: text.articles, value: articleCount.toLocaleString() }],
          unitNote: text.carton.unitNote,
          partNote: articles.length < articleCount ? text.partNote(articles.length, articleCount) : undefined,
          articles: articles.map(asReportArticle),
          grandTotal: text.carton.articleTotal(dozenFigure(totalCartons)),
          logoDataUrl: await loadLogoDataUrl(),
          printedAt,
        });
        return { html, fileName: stockReportFileName(text.carton.title, printedAt), landscape: true, pageNumbers: true };
      }),
    [api, save]
  );

  return { download, making: making !== null };
};
