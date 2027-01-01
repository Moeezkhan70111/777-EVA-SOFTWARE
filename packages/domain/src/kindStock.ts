// The Upper Stock, Dana Stock and Khaali Carton pages: one kind of store stock each, behind a permission of its
// own. One list, read by the main process that enforces it and the screens that offer the pages, so they cannot
// disagree. Each kind is a store category, named by its path from the top (STOCK_KIND_CATEGORY_PATH).

import { PERMISSION, type PermissionCode } from "./constants.js";
import { RAW_MATERIAL_KIND } from "./machineProgram.js";

export const STOCK_KIND = {
  ...RAW_MATERIAL_KIND,
  /** The empty cartons the pairs are packed in (owner, 1 Jan 2027: Khaali Carton): PACKING -> CARTON in the store. */
  EMPTY_CARTON: "EMPTY_CARTON",
} as const;

export type StockKind = (typeof STOCK_KIND)[keyof typeof STOCK_KIND];

export const STOCK_KIND_PERMISSION: Record<StockKind, PermissionCode> = {
  [STOCK_KIND.UPPER]: PERMISSION.STOCK_UPPER_VIEW,
  [STOCK_KIND.DANA]: PERMISSION.STOCK_DANA_VIEW,
  [STOCK_KIND.EMPTY_CARTON]: PERMISSION.STOCK_EMPTY_CARTON_VIEW,
};

/** The store categories each kind is, by name from the top: everything under the last one, however deep. */
export const STOCK_KIND_CATEGORY_PATH: Record<StockKind, readonly string[]> = {
  [STOCK_KIND.UPPER]: ["UPPER"],
  [STOCK_KIND.DANA]: ["DANA"],
  [STOCK_KIND.EMPTY_CARTON]: ["PACKING", "CARTON"],
};

export const isStockKind = (value: unknown): value is StockKind =>
  typeof value === "string" && Object.hasOwn(STOCK_KIND_PERMISSION, value);

/** Rows on one page of a kind's stock list, and the most a caller may ask for. */
export const KIND_STOCK_PAGE_SIZE = 50;
export const KIND_STOCK_MAX_PAGE_SIZE = 100;
