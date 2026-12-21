// What the showroom holds, read for its cash bill (showroomBills.ts) and for the owner (docs/65 phase 4), and the
// helpers the showroom's documents share.
//
//   listShowroomStock   what the showroom holds, colour by colour, in the factory gatepass grid's shape (GatepassStockRow).
//   showroomWorth       what it is worth at the Product List's rates, for the owner.
//   showroomVariant     one active product and what the showroom holds of it.

import { SITE_STOCK_LOCATION_TYPE, showroomStockWorth, type ShowroomWorth } from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import type { GatepassStockRow } from "./types.js";
import { stockAtPlaceSql } from "./shared.js";

export const SHOWROOM_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SHOWROOM_MAX_PAGE_SIZE = 50;
/** The one showroom's place, as Stock Transfer names it. */
export const SHOWROOM_LOCATION_ID = "SHOWROOM";
/** What the showroom holds of a variant: the same projection as the store's figure, at the showroom. */
export const SHOWROOM_STOCK_SQL = stockAtPlaceSql(SITE_STOCK_LOCATION_TYPE.SHOWROOM);

export type ShowroomRow = Record<string, unknown>;
export const showroomText = (value: unknown): string => (value == null ? "" : String(value));
export const showroomOptional = (value: unknown, most: number): string | null => showroomText(value).trim().slice(0, most) || null;
export const showroomNullable = (value: unknown): string | null => (value == null ? null : showroomText(value));

/** A refusal the screen shows as it is: nothing was written. */
export class ShowroomBillRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShowroomBillRefused";
  }
}

export function showroomTransaction<T>(database: SqliteDatabase, work: () => T): T {
  database.db.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    const result = work();
    database.db.exec("COMMIT");
    return result;
  } catch (error) {
    try { database.db.exec("ROLLBACK"); } catch { /* ignore missing transaction state */ }
    throw error;
  }
}

export function showroomWho(value: unknown): string {
  const who = showroomText(value).trim();
  if (!who) throw new ShowroomBillRefused("Sign in again. Nothing was changed.");
  return who;
}

/** A page's bounds, as every showroom list reads them. */
export function showroomPage(total: number, query: { page?: number; pageSize?: number }) {
  const pageSize = Math.min(SHOWROOM_MAX_PAGE_SIZE, Math.max(1, Math.trunc(Number(query.pageSize) || 10)));
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(query.page) || 1)));
  return { pageSize, pages, page, offset: (page - 1) * pageSize };
}

export interface ShowroomVariant {
  readonly id: string;
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly held: number;
}

export const showroomStockMethods = {
  /** What the showroom holds, colour by colour, in the factory gatepass grid's shape. Nothing reserved: it sells at once. */
  listShowroomStock(this: SqliteDatabase): GatepassStockRow[] {
    const rows = this.db
      .prepare(
        `SELECT pv.id, pv.article, pv.color, pv.size, pg.group_name, ${SHOWROOM_STOCK_SQL} AS store_quantity
         FROM product_variants pv
         JOIN article_sizes ass ON ass.id = pv.article_size_id
         LEFT JOIN product_groups pg ON pg.id = ass.product_group_id
         WHERE pv.status = 'ACTIVE' AND pv.deleted_at IS NULL AND ass.status = 'ACTIVE' AND ass.deleted_at IS NULL
           AND ${SHOWROOM_STOCK_SQL} > 0
         ORDER BY pv.article ASC, pv.color ASC, pv.size ASC`
      )
      .all() as ShowroomRow[];
    return rows.map((row) => {
      const held = Number(row.store_quantity);
      return {
        productVariantId: showroomText(row.id), article: showroomText(row.article), color: showroomText(row.color), size: showroomText(row.size),
        groupName: showroomNullable(row.group_name), storeQuantity: held, reservedQuantity: 0, reflectedQuantity: held,
      };
    });
  },

  /** What the showroom holds is worth now, at the Product List's rates (docs/65): for the owner on factory computers. */
  showroomWorth(this: SqliteDatabase): ShowroomWorth {
    const rows = this.db
      .prepare(
        `SELECT held, ass.selling_price_paisa AS rate_paisa
         FROM (SELECT pv.article_size_id, ${SHOWROOM_STOCK_SQL} AS held FROM product_variants pv) stock
         JOIN article_sizes ass ON ass.id = stock.article_size_id
         WHERE held > 0`
      )
      .all() as ShowroomRow[];
    return showroomStockWorth(rows.map((row) => ({ cartons: Number(row.held), ratePaisa: row.rate_paisa == null ? null : Number(row.rate_paisa) })));
  },

  /** @internal An active product and what the showroom holds of it, or a refusal in the showroom's words. */
  showroomVariant(this: SqliteDatabase, variantId: string): ShowroomVariant {
    const row = this.db
      .prepare(`SELECT pv.id, pv.article, pv.size, pv.color, ${SHOWROOM_STOCK_SQL} AS held FROM product_variants pv
                WHERE pv.id = ? AND pv.status = 'ACTIVE' AND pv.deleted_at IS NULL`)
      .get(variantId) as ShowroomRow | undefined;
    if (!row) throw new ShowroomBillRefused("A line names a product that is not in the Product List. Nothing was saved.");
    return { id: showroomText(row.id), article: showroomText(row.article), size: showroomText(row.size), color: showroomText(row.color), held: Number(row.held) };
  },
};

export type ShowroomStockMethods = typeof showroomStockMethods;
