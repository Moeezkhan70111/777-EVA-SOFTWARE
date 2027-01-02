import { compareSizes } from "@erp/domain";
import { copy } from "../../config/copy";
import type { GatepassStockRow } from "../../types/desktopApi";
import type { SelectOption } from "../gatepass/SearchSelect";
import type { StockReply } from "../kindStock/useStockList";

// B MAAL (owner, 29 Dec 2026): B goods are mixed colours, so B maal is one figure per article + size, no colour. Every
// figure is the main process's (bStockList in @erp/data); these only check it and name the article + size.

export interface BStockRow {
  article: string;
  size: string;
  cartons: number;
}

export interface BStock {
  rows: BStockRow[];
  totalCartons: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isRow = (value: unknown): value is BStockRow =>
  isRecord(value) && typeof value.article === "string" && typeof value.size === "string" && isNumber(value.cartons);

/** The main process's answer, checked at the boundary (R25). Anything malformed is a failure, never a blank list. */
export const parseBStockReply = (reply: unknown): StockReply<BStock> => {
  const failed = copy.cartonStock.b.failed;
  if (!isRecord(reply)) return { ok: false, reason: failed };
  if (reply.accepted !== true) return { ok: false, reason: typeof reply.reason === "string" ? reply.reason : failed };
  const { rows, totalCartons } = reply;
  return Array.isArray(rows) && rows.every(isRow) && isNumber(totalCartons) ? { ok: true, data: { rows, totalCartons } } : { ok: false, reason: failed };
};

/** One article on the B Maal tab (owner, 1 Jan 2027: "group by article name"): its sizes and what they add up to. */
export interface BArticleGroup {
  article: string;
  rows: BStockRow[];
  cartons: number;
}

/** The rows grouped by article, A to Z, each article's sizes in the store's size order (10/12, 7/10, 4/6, 1/3, ...). */
export const bArticleGroups = (rows: readonly BStockRow[]): BArticleGroup[] => {
  const groups = new Map<string, BStockRow[]>();
  for (const row of rows) groups.set(row.article, [...(groups.get(row.article) ?? []), row]);
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([article, held]) => ({
      article,
      rows: [...held].sort((a, b) => compareSizes(a.size, b.size)),
      cartons: held.reduce((sum, row) => sum + row.cartons, 0),
    }));
};

export interface BArticleOption extends SelectOption {
  /** Names the article + size; B maal is the article + size's, whichever colour this is. */
  productVariantId: string;
  article: string;
  size: string;
  groupName: string | null;
  /** B maal now; a minus is B billed before it was recorded. */
  cartons: number;
}

const sizeKey = (article: string, size: string): string => `${article.trim().toUpperCase()}\u0000${size.trim().toUpperCase()}`;
const isMix = (row: GatepassStockRow): boolean => row.color.trim().toUpperCase() === "MIX";

/** One option per article + size (through its MIX colour when it has one), with its B maal figure. */
export const bArticleOptions = (rows: readonly GatepassStockRow[], bRows: readonly BStockRow[]): BArticleOption[] => {
  const bFigure = new Map(bRows.map((row) => [sizeKey(row.article, row.size), row.cartons]));
  const bySize = new Map<string, GatepassStockRow>();
  for (const row of rows) {
    const key = sizeKey(row.article, row.size);
    const held = bySize.get(key);
    if (!held || (isMix(row) && !isMix(held))) bySize.set(key, row);
  }
  return [...bySize.entries()]
    .map(([key, row]) => ({
      id: row.productVariantId, label: `${row.article} ${row.size}`, sub: row.groupName ?? undefined,
      productVariantId: row.productVariantId, article: row.article, size: row.size, groupName: row.groupName, cartons: bFigure.get(key) ?? 0,
    }))
    .sort((a, b) => a.article.localeCompare(b.article, undefined, { numeric: true }) || a.size.localeCompare(b.size, undefined, { numeric: true }));
};
