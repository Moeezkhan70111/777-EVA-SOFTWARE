import React, { useMemo, useRef, useState } from "react";
import type { StockKind } from "@erp/domain";
import { PdfDownloadButton } from "../../components/shared/PdfDownloadButton";
import { SearchField } from "../../components/shared/SearchField";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { currentColorDictionary } from "../colorTranslation/colorDictionaryStore";
import { ArticlePicker } from "./ArticlePicker";
import { KIND_STOCK_TEXT, buildKindSheet } from "./kindStock";
import { filterSheetByArticle, filterSheetRows } from "./stockSheet";
import { StockSheetPreview } from "./StockSheetPreview";
import { stockSheetCsv } from "./stockSheetExport";
import { downloadCsv, exportFileName } from "../../utils/exportFile";
import { StockSheetSkeleton, StockSheetView } from "./StockSheetView";
import { StockTotalCards } from "./StockTotalCards";
import { useStockSheet } from "./useStockSheet";

// DANA STOCK: what is in the store, drawn as the Dana Stock Sheet (owner, 17 Dec 2026: "same as it is as our pdf",
// proper tables article-wise), with one Print button that opens the in-app preview and prints A4 from there. Laid out
// as Carton Stock is (docs/56 Jakob, Proximity): one panel, the total cards on top, then the search, the article
// filter and Print in one row. The page's title is the app bar's, as on the other stock pages.
//
//   ┌ IN STORE ──────────┐ ┌ EVA ───────┐ ┌ EVR ───────┐      the whole store; a card per kind on the sheet
//   │ 1,250 KG            │ │ 1,020 KG    │ │ 230 KG      │
//   │ 48 materials        │ │ 30 materials│ │ 18 materials│
//   └─────────────────────┘ └─────────────┘ └─────────────┘
//   [ Search article, colour or size                     / ]  [ ● All articles ▾ ]  [ 🖨 Print ]
//   ██████ VOTS ██████   ██████ FAST ██████        two articles to a row, EVA and EVR side by side under each
//   EVA │ EVR            EVA │ EVR
//   …                                   EVA 1,020 · EVR 705   [ 1,725 | TOTAL ]
//
// The total is the one figure in the blue (von Restorff); every balance is the data layer's, added up per unit only
// (stockSheet.ts). The article filter and the search narrow the sheet below, and its tables and foot are theirs; the
// cards stay the whole store, and Print always prints the whole store. The main process decides who may read this
// (STOCK_KIND_PERMISSION).

const text = copy.kindStock;

const PrintIcon: React.FC = () => (
  <svg className="pd-pdf-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
    <path d="M6 7V3h8v4M6 14H4.5A1.5 1.5 0 0 1 3 12.5v-4A1.5 1.5 0 0 1 4.5 7h11A1.5 1.5 0 0 1 17 8.5v4a1.5 1.5 0 0 1-1.5 1.5H14M6 11h8v6H6z"
      fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const KindStockPage: React.FC<{ kind: StockKind }> = ({ kind }) => {
  const words = KIND_STOCK_TEXT[kind];
  const stock = useStockSheet(kind);
  const [search, setSearch] = useState("");
  const [article, setArticle] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const colours = currentColorDictionary();
  const { rows } = stock;
  const whole = useMemo(() => (rows ? buildKindSheet(rows, words) : null), [rows, words]);
  const shown = useMemo(
    () => (rows ? buildKindSheet(filterSheetRows(filterSheetByArticle(rows, article, words.tableName), search, colours), words) : null),
    [rows, article, search, colours, words]
  );
  const refreshing = stock.loading && rows !== null;
  // Excel, like Print, is the whole store of the kind, whatever the search (stockSheetExport.ts).
  const exportExcel = () => {
    if (!whole) return;
    const takenAt = new Date();
    downloadCsv(exportFileName(words.sheetTitle.toLowerCase().replace(/\s+/g, "-"), takenAt), stockSheetCsv(whole, words, colours, takenAt));
  };

  const body = () => {
    if (stock.error && !rows) return <StateView kind="error" title={text.failedTitle} message={stock.error} onRetry={stock.retry} />;
    if (!rows || !shown) return <StockSheetSkeleton />;
    if (rows.length === 0) return <StateView kind="empty" title={words.emptyTitle} hint={words.emptyHint} />;
    if (shown.sections.length === 0) return <StateView kind="empty" title={text.noMatchTitle} hint={text.noMatchHint} />;
    return <StockSheetView sheet={shown} colours={colours} refreshing={refreshing} layout={words} />;
  };

  return (
    <div className="page-stack kind-stock-page">
      {previewing && <StockSheetPreview kind={kind} onClose={() => setPreviewing(false)} />}
      <section className="cs-panel" aria-label={words.title}>
        {rows && whole ? <StockTotalCards sheet={whole} materials={rows.length} /> : null}
        <div className="cs-toolbar stock-toolbar">
          <SearchField value={search} onChange={setSearch} label={text.searchLabel} placeholder={words.search} clearLabel={text.searchClear}
            shortcutHint={text.searchShortcut} inputRef={searchRef} />
          {whole && whole.sections.length > 0 ? <ArticlePicker sheet={whole} value={article} onChange={setArticle} /> : null}
          <button type="button" className="btn pd-pdf-button" disabled={!rows || rows.length === 0} onClick={() => setPreviewing(true)}>
            <PrintIcon />
            {text.print}
          </button>
          <PdfDownloadButton className="btn" label={copy.stockExport.button} ariaLabel={copy.stockExport.buttonLabel(words.title)} busy={false}
            disabled={!rows || rows.length === 0} onClick={exportExcel} />
        </div>
        {stock.error && rows ? <StateView kind="error" compact message={stock.error} onRetry={stock.retry} /> : null}
        {body()}
      </section>
    </div>
  );
};
