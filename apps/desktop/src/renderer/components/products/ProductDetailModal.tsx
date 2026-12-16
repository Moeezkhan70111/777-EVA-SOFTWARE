import React from "react";
import type { InventoryRow, ProductRow } from "../../types/desktopApi";
import { copy } from "../../config/copy";
import { formatDozens, formatWholeMoney } from "../../app/format";
import { Modal } from "../shared/Modal";
import { ProductDetailSizeTable } from "./ProductDetailSizeTable";

export type SellingType = "NORMAL" | "B_TYPE";

interface ProductDetailModalProps {
  product: ProductRow;
  sellingType: SellingType;
  /** Every size of this article (one row per size). */
  articleSizes: ProductRow[];
  /** Distinct physical colours on hand across the whole article. */
  colors: string[];
  /** On-hand cartons across the whole article. */
  totalStockCartons: number;
  imageUrl: string | null;
  stockRowsFor: (article: string, size: string) => InventoryRow[];
  onClose: () => void;
  onEdit: (productId: string) => void;
}

// Summary figure only — whole rupees, like the ledger pages; exact prices are in the table.
const priceRange = (sizes: ProductRow[]): string => {
  const prices = sizes.map((row) => row.sellingPrice).filter((price): price is number => price !== null);
  if (prices.length === 0) return "—";
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return min === max ? formatWholeMoney(min) : `${formatWholeMoney(min)} – ${formatWholeMoney(max)}`;
};

const classification = (product: ProductRow): string =>
  [product.mainGroupName, product.groupName, product.articleSeriesName]
    .filter((name): name is string => Boolean(name))
    .join(" · ") || copy.products.detail.unclassified;

/**
 * The article popup opened from the product list (double-click a row). The shared themed Modal (docs/56 §7):
 * the article's picture and its one main figure — the stock on hand — then the smaller facts, then one row per size.
 */
export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product, sellingType, articleSizes, colors, totalStockCartons, imageUrl, stockRowsFor, onClose, onEdit,
}) => {
  const labels = copy.products.detail;
  const isBType = sellingType === "B_TYPE";

  return (
    <Modal
      title={product.article}
      subtitle={classification(product)}
      onClose={onClose}
      wide
      themed
      className="pdm"
      dismissLabel={copy.common.close}
      headerAction={
        <span className={`product-type-badge pdm-type ${isBType ? "b-type" : "normal"}`}>
          {isBType ? labels.sellingTypeB : labels.sellingTypeA}
        </span>
      }
      footer={
        <button type="button" className="btn btn-primary" onClick={() => onEdit(product.id)}>
          {labels.editProduct}
        </button>
      }
    >
      <div className="pdm-summary">
        <figure className="pdm-picture">
          {imageUrl ? (
            <img src={imageUrl} alt={`${product.article} product`} />
          ) : (
            <span className="pdm-no-picture">{copy.empty.noImage}</span>
          )}
        </figure>

        <div className="pdm-figures">
          <div className="pdm-main-figure">
            <span>{labels.totalStock}</span>
            <strong>
              {formatDozens(totalStockCartons)} <small>{labels.dozen}</small>
            </strong>
          </div>
          <dl className="pdm-facts">
            <div><dt>{labels.sizes}</dt><dd>{articleSizes.length}</dd></div>
            <div><dt>{labels.colors}</dt><dd>{colors.length}</dd></div>
            <div><dt>{labels.priceRange}</dt><dd>{priceRange(articleSizes)}</dd></div>
            {product.productCode && <div><dt>{labels.productCode}</dt><dd className="pdm-code">{product.productCode}</dd></div>}
          </dl>
        </div>
      </div>

      <div className="pdm-table-wrap">
        <ProductDetailSizeTable sizes={articleSizes} stockRowsFor={stockRowsFor} />
      </div>

      {product.description && (
        <div className="pdm-description">
          <span>{copy.columns.description}</span>
          <p>{product.description}</p>
        </div>
      )}
    </Modal>
  );
};
