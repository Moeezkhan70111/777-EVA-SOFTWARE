import React, { useCallback, useRef, useState } from "react";
import { SearchField } from "../../components/shared/SearchField";
import { StateView } from "../../components/shared/StateView";
import { KpiCard } from "../../components/dashboard/KpiCard";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { DATA_KIND } from "../../../shared/dataChange";
import { useStockList, type StockRead } from "../kindStock/useStockList";
import { CartonStockSkeleton } from "./CartonStockSkeleton";
import { dozenFigure } from "./CartonMatrix";
import { bArticleGroups, parseBStockReply, type BArticleGroup, type BStock, type BStockRow } from "./bStockData";
import { AddBDialog } from "./AddBDialog";

// B MAAL (owner, 29 Dec 2026): B goods are mixed colours, so their stock is one figure per article + size, no colour.
// Add B puts B maal in (or takes it out to correct the count), a B bill takes it out, and a minus is B billed before it
// was recorded. Every figure is the main process's (bStockList); this page only shows it.

const text = copy.cartonStock.b;
const CARTON_CHANGES = [DATA_KIND.CARTONS, DATA_KIND.PRODUCTS, DATA_KIND.BILLING] as const;

/** One article: a heading row with its name and total, then its sizes under it (owner, 1 Jan 2027). */
const ArticleRows: React.FC<{ group: BArticleGroup }> = ({ group }) => (
  <tbody className="b-stock-group">
    <tr className={group.cartons < 0 ? "b-stock-group-head is-minus" : "b-stock-group-head"}>
      <th scope="rowgroup" colSpan={2} className="b-stock-article">{group.article}</th>
      <td className="num b-stock-figure">{dozenFigure(group.cartons)}</td>
      <td className="num">{group.cartons.toLocaleString()}</td>
    </tr>
    {group.rows.map((row) => (
      <tr key={row.size} className={row.cartons < 0 ? "is-minus" : undefined}>
        <td><span className="sr-only">{group.article}</span></td>
        <td><span className="b-option-size">{row.size}</span></td>
        <td className="num b-stock-figure">{dozenFigure(row.cartons)}</td>
        <td className="num">{row.cartons.toLocaleString()}</td>
      </tr>
    ))}
  </tbody>
);

const BStockTable: React.FC<{ rows: BStockRow[]; refreshing: boolean }> = ({ rows, refreshing }) => (
  <div className={refreshing ? "stock-results is-refreshing" : "stock-results"} aria-busy={refreshing || undefined}>
    <table className="data-table b-stock-table" aria-label={text.tableLabel} data-testid="b-stock-table">
      <thead>
        <tr>
          <th scope="col">{text.article}</th>
          <th scope="col">{text.size}</th>
          <th scope="col" className="num">{text.dozens}</th>
          <th scope="col" className="num">{text.cartons}</th>
        </tr>
      </thead>
      {bArticleGroups(rows).map((group) => <ArticleRows key={group.article} group={group} />)}
    </table>
  </div>
);

/** toolbarEnd: the side-by-side button, as on the colour tab. */
export const BStockPanel: React.FC<{ toolbarEnd?: React.ReactNode; token?: string }> = ({ toolbarEnd = null, token = "" }) => {
  const api = useDesktopApi();
  const searchRef = useRef<HTMLInputElement>(null);
  const read = useCallback<StockRead<BStock>>(async ({ search }) => parseBStockReply(await api.getBStock({ search })), [api]);
  const stock = useStockList(read, CARTON_CHANGES);
  const [adding, setAdding] = useState(false);

  if (!stock.data && !stock.error) return <CartonStockSkeleton />;

  const body = () => {
    if (stock.error) return <StateView kind="error" title={text.failed} message={stock.error} onRetry={stock.retry} />;
    if (!stock.data) return null;
    if (stock.data.rows.length === 0) {
      return stock.searching ? <StateView kind="empty" title={copy.cartonStock.noMatchTitle} hint={text.noMatchHint} /> : <StateView kind="empty" title={text.emptyTitle} hint={text.emptyHint} />;
    }
    return <BStockTable rows={stock.data.rows} refreshing={stock.loading} />;
  };

  return (
    <div className="cs-panel" data-testid="b-stock-panel">
      <div className="cs-overview">
        {stock.data && !stock.error ? (
          <KpiCard className="cs-summary cs-summary--hero" label={text.totalLabel} value={dozenFigure(stock.data.totalCartons)}
            sub={text.totalSub(stock.data.rows.length, stock.data.totalCartons.toLocaleString())} />
        ) : null}
      </div>
      <div className="cs-toolbar stock-toolbar">
        <SearchField value={stock.search} onChange={stock.setSearch} label={text.searchLabel} placeholder={text.searchPlaceholder}
          clearLabel={copy.kindStock.searchClear} shortcutHint={copy.kindStock.searchShortcut} inputRef={searchRef} />
        <button type="button" className="btn btn-primary cs-add-b" onClick={() => setAdding(true)} data-testid="add-b">+ {text.add}</button>
        {toolbarEnd}
      </div>
      {body()}
      {adding ? <AddBDialog token={token} bRows={stock.data?.rows ?? []} onClose={() => setAdding(false)} onSaved={stock.retry} /> : null}
    </div>
  );
};
