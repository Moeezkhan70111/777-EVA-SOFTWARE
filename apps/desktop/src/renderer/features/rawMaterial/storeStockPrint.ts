import type { RawMaterialMovementConfigRow } from "../../types/desktopApi";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import { escapeHtml as e } from "../../utils/html";
import { STOCK_PRINT_CSS, stockPrintHead } from "../kindStock/stockPrintLook";
import { formatQuantity, packCountLabel, packetsInStore, type InventoryItemRow } from "./rawMaterial";

// THE STORE'S STOCK REPORT (Store page, Stock tab, "Stock report (PDF)"), in the store's own PDFs' look (owner, 2 Jan
// 2027; stockPrintLook.ts), as their CHEMICAL + AUTO 3 COLOR + CRUSH sheet is:
//
//                                  [ 777 logo ]                              02 Jan 2027
//                                  STORE STOCK
//                     Shown: Category: DANA · 41 materials
//   ██████████████████████████████████ CHEMICAL ██████████████████████████████████
//     MATERIAL                       PACKETS          QUANTITY          UNIT
//     RAISEN                         41 BAGS             41              BAG
//   ██████████████████████████ GROUP TOTAL: 41 BAG ███████████████████████████████
//   ████████████████████████ GRAND TOTAL: 1,200 BAG + 12 KG █████████████████████
//
// One table per category, exactly the materials on screen (already filtered). The grand total is the data layer's own
// (totalsByUnit); a category's total only adds up the balances its table lists, a unit at a time.

const text = copy.storeStockPdf;

const STYLES = `
  ${STOCK_PRINT_CSS}
  @page { size: A4 portrait; margin: 10mm 9mm 12mm; }
  .shown { margin: -4px 0 12px; text-align: center; font-size: 10px; }
  .group { break-inside: avoid; margin-bottom: 12px; }
  .group.tall { break-inside: auto; }
  .group > .bar:first-child { break-after: avoid; }
  table.grid td.name { text-align: left; text-transform: uppercase; overflow-wrap: anywhere; }
  table.grid th.name { text-align: left; }
  table.grid col.name { width: 46%; }
`;

export interface StoreStockInput {
  items: readonly InventoryItemRow[];
  configByItem: Map<string, RawMaterialMovementConfigRow>;
  filters: ReadonlyArray<{ label: string; value: string }>;
  /** The data layer's totals for what is shown, a unit at a time. */
  totalsByUnit: ReadonlyArray<{ unitCode: string; quantity: number }>;
  logoDataUrl: string;
  takenAt: Date;
}

interface Group {
  title: string;
  items: InventoryItemRow[];
}

const groupTitle = (item: InventoryItemRow): string => {
  const top = String(item.top_category_name ?? item.category_name ?? "").trim() || text.noCategory;
  const sub = String(item.sub_category_name ?? "").trim();
  return sub ? `${top} — ${sub}` : top;
};

/** The materials by category, A to Z, in the order the screen lists them within each. */
const groupsOf = (items: readonly InventoryItemRow[]): Group[] => {
  const byTitle = new Map<string, InventoryItemRow[]>();
  for (const item of items) byTitle.set(groupTitle(item), [...(byTitle.get(groupTitle(item)) ?? []), item]);
  return Array.from(byTitle, ([title, rows]) => ({ title, items: rows })).sort((a, b) => a.title.localeCompare(b.title, "en"));
};

/** "41 BAG + 12 KG": each unit on its own, never added together. */
const totalText = (totals: ReadonlyArray<{ unitCode: string; quantity: number }>): string =>
  totals.length === 0 ? "0" : totals.map((total) => `${formatQuantity(total.quantity)} ${total.unitCode}`.trim()).join(" + ");

const groupTotals = (items: readonly InventoryItemRow[]): Array<{ unitCode: string; quantity: number }> => {
  const byUnit = new Map<string, number>();
  for (const item of items) byUnit.set(String(item.unit_code ?? ""), (byUnit.get(String(item.unit_code ?? "")) ?? 0) + Number(item.quantity_on_hand ?? 0));
  return Array.from(byUnit, ([unitCode, quantity]) => ({ unitCode, quantity }));
};

/** The material's name under its category's bar: "RUBBER UPPER — SK6 — RED" reads "SK6 — RED" there. */
const shortName = (item: InventoryItemRow, title: string): string => {
  const name = String(item.display_name ?? "");
  const top = title.split(" — ")[0] ?? "";
  return top && name.startsWith(`${top} — `) ? name.slice(top.length + 3) : name;
};

const rowHtml = (item: InventoryItemRow, group: Group, input: StoreStockInput): string => {
  const config = input.configByItem.get(String(item.id));
  const packs = packetsInStore(config);
  const packCell = packs == null ? `<td class="blank">—</td>` : `<td>${e(packCountLabel(packs, config))}</td>`;
  return `<tr><td class="name">${e(shortName(item, group.title))}</td>${packCell}<td>${e(formatQuantity(Number(item.quantity_on_hand ?? 0)))}</td><td>${e(String(item.unit_code ?? ""))}</td></tr>`;
};

const groupHtml = (group: Group, input: StoreStockInput): string => `
  <section class="group${group.items.length > 28 ? " tall" : ""}">
    <div class="bar">${e(group.title)}</div>
    <table class="grid">
      <colgroup><col class="name" /><col /><col /><col /></colgroup>
      <thead><tr><th class="name">${e(text.material)}</th><th>${e(text.packets)}</th><th>${e(text.quantity)}</th><th>${e(text.unit)}</th></tr></thead>
      <tbody>${group.items.map((item) => rowHtml(item, group, input)).join("")}</tbody>
    </table>
    <div class="bar">${e(copy.kindStock.sheetGroupTotal(totalText(groupTotals(group.items))))}</div>
  </section>`;

const shownLine = (input: StoreStockInput): string => {
  const parts = [...input.filters.map((filter) => `${filter.label}: ${filter.value}`), text.materials(input.items.length)];
  return `<div class="shown">${e(text.shown(parts.join(" · ")))}</div>`;
};

/** The whole report, standalone HTML for the print window (Save as PDF there). */
export const buildStoreStockHtml = (input: StoreStockInput): string => {
  const body =
    input.items.length === 0
      ? `<div class="empty">${e(text.empty)}</div>`
      : `${groupsOf(input.items).map((group) => groupHtml(group, input)).join("")}<div class="grand">${e(copy.kindStock.sheetGrandTotal(totalText(input.totalsByUnit)))}</div>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><title>${e(text.title)}</title><style>${STYLES}</style></head><body>
    ${stockPrintHead(input.logoDataUrl, text.title, formatDate(input.takenAt))}
    ${shownLine(input)}
    ${body}
  </body></html>`;
};
