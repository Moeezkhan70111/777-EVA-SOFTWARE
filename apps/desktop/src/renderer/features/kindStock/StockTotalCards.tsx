import React from "react";
import { KpiCard } from "../../components/dashboard/KpiCard";
import { copy } from "../../config/copy";
import { quantityLabel } from "./kindStock";
import type { SheetTotal, StockSheet } from "./stockSheet";

// The cards on top of Dana Stock (owner, 17 Dec 2026): the store's total in the stock pages' blue hero card, then one
// card per kind (EVA, EVR) in Carton Stock's white card. The kinds are the sheet's own, never named here. Always the
// whole store: the search and the article filter change the sheet below, whose foot carries their own totals.

const text = copy.kindStock;

/** Each unit on its own ("1,250 KG · 30 BAG"), never added together. */
const figureOf = (totals: readonly SheetTotal[]): string =>
  totals.length === 0 ? "0" : totals.map((total) => quantityLabel(total.quantity, total.unitCode)).join(" · ");

export const StockTotalCards: React.FC<{ sheet: StockSheet; materials: number }> = ({ sheet, materials }) => (
  <div className="cs-overview">
    <KpiCard className="cs-summary cs-summary--hero" label={text.totalLabel} value={figureOf(sheet.totals)} sub={text.materialCount(materials)} />
    {sheet.kindTotals.map((kind) => (
      <KpiCard key={kind.title} className="cs-summary" label={kind.title} value={figureOf(kind.totals)} sub={text.kindMaterials(kind.materials)} />
    ))}
  </div>
);
