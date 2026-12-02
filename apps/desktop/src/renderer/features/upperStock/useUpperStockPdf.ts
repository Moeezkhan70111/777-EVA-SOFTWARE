import { useCallback } from "react";
import { UPPER_STOCK_CATEGORY, UPPER_STOCK_MOST_SHOWN, type UpperMatrixArticle, type UpperStockCategory, type UpperStockSort } from "@erp/domain";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useSavePdf } from "../../hooks/useSavePdf";
import { loadLogoDataUrl } from "../../platform/print";
import { stockReportFileName, stockReportHtml, type StockReportArticle } from "../kindStock/stockMatrixReport";
import { categoryLabel, cellText, parseUpperStockReply, stockPillText } from "./upperStock";

// UPPER STOCK AS A PDF (owner, 2 Dec 2026): every article the kind, search and sort show -- not only the 20 on screen
// -- read again from the main process at once, worded as on screen. Articles count in their own units (dozen, metre),
// so there is no one total across them: each article's heading says what it holds.

const text = copy.stockPdf;

const asReportArticle = (article: UpperMatrixArticle): StockReportArticle => ({
  name: article.article || copy.upperStock.noArticle,
  tag: categoryLabel(article.categoryName),
  total: stockPillText(article.total, article.unitCode),
  colours: article.colours,
  rows: article.rows.map((row) => ({ label: row.size || copy.upperStock.noSize, detail: row.type || undefined, cells: row.quantities.map(cellText), total: cellText(row.total) })),
});

export const useUpperStockPdf = () => {
  const api = useDesktopApi();
  const { save, making } = useSavePdf(text);

  const download = useCallback(
    (query: { search: string; category: UpperStockCategory; sort: UpperStockSort }) =>
      save("upper", async () => {
        const search = query.search.trim();
        const reply = parseUpperStockReply(await api.listUpperStockMatrix({ search, category: query.category, sort: query.sort, page: 1, pageSize: UPPER_STOCK_MOST_SHOWN }));
        if (!reply.ok) throw new Error(reply.reason);
        const { articles, articleCount } = reply.data;
        const printedAt = new Date();
        const shown = [query.category !== UPPER_STOCK_CATEGORY.ALL ? text.upper.kind(categoryLabel(query.category)) : "", search ? text.search(search) : ""].filter(Boolean);
        const html = stockReportHtml({
          title: text.upper.title,
          shown,
          figures: [{ label: text.articles, value: articleCount.toLocaleString(), main: true }],
          partNote: articles.length < articleCount ? text.partNote(articles.length, articleCount) : undefined,
          articles: articles.map(asReportArticle),
          logoDataUrl: await loadLogoDataUrl(),
          printedAt,
        });
        return { html, fileName: stockReportFileName(text.upper.title, printedAt), landscape: true, pageNumbers: true };
      }),
    [api, save]
  );

  return { download, making: making !== null };
};
