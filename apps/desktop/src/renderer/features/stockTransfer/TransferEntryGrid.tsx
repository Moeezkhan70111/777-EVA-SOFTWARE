import React, { useMemo, useState } from "react";
import { SearchableCombobox } from "../../components/shared/SearchableCombobox";
import { SizeColourGrid } from "../../components/shared/SizeColourGrid";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { articlesOf } from "../manualProduction/productChoices";
import { useProductChoices } from "../manualProduction/useManualProduction";
import { entryGrid } from "../stockAdjustment/stockAdjustmentDraft";
import { useTransferArticle } from "./useStockTransfers";
import { STOCK_TRANSFER_DIRECTION, type StockTransferDirection } from "@erp/domain";
import { dozensText } from "./stockTransferRules";
import { lineKey, readGrid, type DraftLine } from "./transferDraft";

// ONE ARTICLE, EVERY COLOUR AND SIZE AT ONCE, IN DOZENS: the shared quantity grid (SizeColourGrid) as on Stock
// Adjustment, each box with what the store holds under it. "Add to transfer" (or Enter) puts every typed cell on the
// transfer. The figures are what the SENDING place holds (useTransferArticle): the store, or the showroom for a return.

const text = copy.stockTransfer;

export const TransferEntryGrid: React.FC<{ direction: StockTransferDirection; onAdd: (lines: readonly DraftLine[]) => void }> = ({ direction, onAdd }) => {
  const products = useProductChoices();
  const [article, setArticle] = useState("");
  const [typed, setTyped] = useState<Record<string, string>>({});
  const choices = useTransferArticle(article, direction);
  const heldText = direction === STOCK_TRANSFER_DIRECTION.TO_FACTORY ? text.atShowroom : text.inStore;
  const grid = useMemo(() => entryGrid(choices.value), [choices.value]);
  const read = readGrid(article, choices.value, typed);
  const canAdd = read.lines.length > 0 && read.problems.size === 0;
  const add = () => {
    if (!canAdd) return;
    onAdd(read.lines);
    setTyped({});
  };

  if (products.error) return <StateView kind="error" compact message={products.error} onRetry={() => void products.reload()} />;
  return (
    <div className="st-entry">
      <label className="st-field st-article">
        <span className="input-label" aria-hidden="true">{text.articleLabel}</span>
        <SearchableCombobox ariaLabel={text.articleLabel} placeholder={text.articlePlaceholder} value={article}
          options={articlesOf(products.value).map((name) => ({ value: name, label: name }))} onChange={(value) => { setArticle(value); setTyped({}); }} />
      </label>
      {article && choices.loading && choices.value.length === 0 ? <StateView kind="loading" compact message={text.loadingArticle} /> : null}
      {choices.error ? <StateView kind="error" compact message={choices.error} onRetry={() => void choices.reload()} /> : null}
      {article && grid.sizes.length > 0 ? (
        <SizeColourGrid label={text.gridLabel(article)} sizeHeader={text.sizeColumn} colours={grid.colours} onEnter={add}
          sizes={grid.sizes.map((size) => ({ id: size.articleSizeId, size: size.size }))}
          renderCell={(size, colour, box) => {
            const key = lineKey(size.id, colour);
            const choice = grid.cells.get(key);
            if (!choice || choice.colorMissing) return <td className="st-cell"><span className="st-note">{copy.common.none}</span></td>;
            const problem = read.problems.get(key);
            return (
              <td className={problem ? "st-cell is-invalid" : "st-cell"}>
                <input className="form-input st-qty" inputMode="decimal" autoComplete="off" value={typed[key] ?? ""} {...box}
                  aria-label={text.quantityFor(colour, size.size)} aria-invalid={problem !== undefined}
                  onChange={(event) => setTyped((current) => ({ ...current, [key]: event.target.value }))} />
                <span className="st-note">{heldText(dozensText(choice.inStore))}</span>
                {problem ? <span className="st-problem" role="alert">⚠ {problem}</span> : null}
              </td>
            );
          }} />
      ) : null}
      {article ? (
        <div className="st-actions">
          <button type="button" className="btn btn-secondary" disabled={!canAdd} onClick={add}>{text.addLines}</button>
        </div>
      ) : null}
    </div>
  );
};
