import { RAW_MATERIAL_KIND, type StockKind } from "@erp/domain";
import { copy } from "../../config/copy";
import { formatQuantity } from "../rawMaterial/rawMaterial";

// The words on the Dana Stock page, and a balance as the store says it. The sheet it shows is read and checked in
// stockSheet.ts (R25).

/** "1,200 DOZEN": a balance as the store says it. */
export const quantityLabel = (quantity: number, unitCode: string): string =>
  `${Number(formatQuantity(quantity)).toLocaleString()} ${unitCode}`.trim();

/** The words on each kind's page. */
export const KIND_STOCK_TEXT: Record<StockKind, { title: string; emptyTitle: string; emptyHint: string }> = {
  [RAW_MATERIAL_KIND.UPPER]: { title: copy.nav.items.upperStock.label, emptyTitle: copy.kindStock.upperEmptyTitle, emptyHint: copy.kindStock.upperEmptyHint },
  [RAW_MATERIAL_KIND.DANA]: { title: copy.nav.items.danaStock.label, emptyTitle: copy.kindStock.danaEmptyTitle, emptyHint: copy.kindStock.danaEmptyHint },
};
