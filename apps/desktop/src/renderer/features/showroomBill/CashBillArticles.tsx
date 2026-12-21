import React, { useMemo } from "react";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import type { StockGrid } from "../../utils/gatepassGrid";
import { ArticleGridCard } from "../gatepass/ArticleGridCard";
import { ArticlePicker } from "../gatepass/ArticlePicker";
import { groupArticles, listArticleOptions, type DraftArticle } from "../gatepass/gatepassDraft";
import { useArticleImages } from "../gatepass/useArticleImages";
import type { ShowroomStockState } from "./useShowroomBills";
import type { BillLine, EditableLineField } from "../billing/billLines";
import { formatMoney } from "../../app/format";
import { sizePriceColumns } from "./SizePriceColumns";

// The articles of a cash bill: the factory gatepass's own picker and colour grids (R1) over what the showroom holds.
// The desk types dozens per colour here, and each size's price sits at the end of its row (SizePriceColumns).

interface CashBillArticlesProps {
  stock: ShowroomStockState;
  grid: StockGrid;
  articles: readonly DraftArticle[];
  expandedArticle: string | null;
  onPick: (article: string) => void;
  onToggle: (article: string) => void;
  onRemove: (article: string) => void;
  onQuantityChange: (productVariantId: string, text: string) => void;
  onRetry: () => void;
  /** The bill's lines, one per size picked: their price shows in each size's row. */
  lines: readonly BillLine[];
  disabled: boolean;
  onFieldChange: (index: number, field: EditableLineField, value: number) => void;
}

const text = copy.showroomBill;

export const CashBillArticles: React.FC<CashBillArticlesProps> = (props) => {
  const { stock, grid, articles, expandedArticle } = props;
  const groups = useMemo(() => groupArticles(articles), [articles]);
  const options = useMemo(() => listArticleOptions(grid), [grid]);
  const images = useArticleImages(articles.map((entry) => entry.article));

  const body = () => {
    if (stock.loading && grid.rows.length === 0) return <StateView kind="loading" compact />;
    if (stock.error) return <StateView kind="error" compact message={stock.error} onRetry={props.onRetry} />;
    if (grid.rows.length === 0) return <StateView kind="empty" compact title={text.noStockTitle} hint={text.noStockHint} />;
    if (groups.length === 0) return <StateView kind="empty" compact title={text.noArticlesTitle} hint={text.noArticlesHint} />;
    return (
      <div className="gp-article-list" data-testid="cash-bill-articles">
        {groups.map((group) => {
          const price = sizePriceColumns(props, group.sizes.map((entry) => entry.key));
          return (
            <ArticleGridCard key={group.article} group={group} grid={grid} expanded={expandedArticle === group.article} image={images[group.article]}
              canAddColour={false} onToggle={() => props.onToggle(group.article)} onRemove={() => props.onRemove(group.article)}
              onQuantityChange={props.onQuantityChange} onColourAdded={props.onRetry} trailing={price.trailing}
              metaExtra={price.total > 0 ? text.articleAmount(formatMoney(price.total)) : undefined} />
          );
        })}
      </div>
    );
  };

  return (
    <section className="card gp-card gp-section gp-articles" aria-labelledby="cash-bill-articles-title">
      <div className="gp-section-head-row">
        <h2 className="gp-section-title" id="cash-bill-articles-title">{text.articlesSection}</h2>
        <ArticlePicker options={options} disabled={Boolean(stock.error) || grid.rows.length === 0} onPick={props.onPick} />
      </div>
      {body()}
    </section>
  );
};
