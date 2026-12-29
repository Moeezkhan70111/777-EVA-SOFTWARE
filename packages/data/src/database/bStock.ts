// B MAAL STOCK (owner, 29 Dec 2026, local migration 143).
//
// B goods are mixed colours, so B maal has no colour: its figure is per article + size, and it is the sum of that
// article + size's B movements (B_ADJUST_IN, B_ADJUST_OUT, B_BILL_ISSUE, B_BILL_RETURN on carton_stock_events). They
// travel like every carton movement but never move a colour's figure (moveCartonStock skips them). A movement's
// product_variant_id only names its article + size (any colour of it), as a bill line does.
//
// IN: Carton Stock, B Maal tab, Add B (adjustBStock): dozens in, or out to correct the count, with a reason.
// OUT: a B bill. A bill's B maal out is always what its B lines say, never more or less: settleBBillStock compares the
// two per article + size and records only the difference, as B_BILL_ISSUE (more goes out) or B_BILL_RETURN (some comes
// back). It runs inside the writer's own transaction after every change to a bill's lines and when the bill is deleted,
// so the bill and the figure change together or not at all, and running it twice moves nothing the second time.
//
// Which lines count: a live line priced B-TYPE on a bill with no gatepass (a gatepass bill's cartons are the gatepass's).
// A deleted bill counts nothing, so everything comes back. Everything may take the figure below zero (owner, 29 Dec
// 2026): a minus is B billed before it was recorded.

import type { SqliteDatabase } from "../sqliteDatabase.js";
import { B_STOCK_EVENT_TYPES, CARTON_STOCK_EVENT_TYPE, PRICE_TYPE, dozensToCartons } from "@erp/domain";
import { recordCartonStockMovement, type CartonSql } from "./cartonStock.js";

const B_TYPES_SQL = B_STOCK_EVENT_TYPES.map((type) => `'${type}'`).join(", ");

/** A whole carton: 1 dozen is 2 cartons, so B maal moves in half dozens. */
const cartonsOf = (dozens: number, label: string): number => {
  const cartons = dozensToCartons(dozens);
  if (!Number.isInteger(cartons)) throw new Error(`${label}: B maal moves in whole cartons, so type whole or half dozens. Nothing was saved.`);
  return cartons;
};

/** Where a B movement is recorded. B maal has no store figure of its own, but every movement names this computer's store. */
const storeOf = (database: SqliteDatabase): string => {
  if (!database.cartonStoreLocationId) throw new Error("This computer's store is not set up, so B maal cannot move here. Nothing was saved.");
  return database.cartonStoreLocationId;
};

interface SizeFigure {
  articleSizeId: string;
  /** Any colour of the article + size: the movement only names the article + size through it. */
  variantId: string;
  cartons: number;
}

/** B maal each article + size should have out for this bill, by its lines now. */
function cartonsBilled(sql: CartonSql, voucherId: string): SizeFigure[] {
  const rows = sql
    .prepare(
      `SELECT pv.article_size_id, MIN(li.product_variant_id) AS variant_id, pv.article, pv.size, SUM(li.quantity) AS dozens
         FROM sale_voucher_line_items li
         JOIN sale_vouchers sv ON sv.id = li.voucher_id
         JOIN product_variants pv ON pv.id = li.product_variant_id
        WHERE li.voucher_id = ? AND li.deleted_at IS NULL AND li.price_type = ?
          AND sv.deleted_at IS NULL AND sv.gatepass_id IS NULL AND pv.article_size_id IS NOT NULL
        GROUP BY pv.article_size_id`
    )
    .all(voucherId, PRICE_TYPE.B_TYPE) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    articleSizeId: String(row.article_size_id),
    variantId: String(row.variant_id),
    cartons: cartonsOf(Number(row.dozens), `${String(row.article)} ${String(row.size)}`),
  }));
}

/** B maal this bill has out now, per article + size (its own movements). */
function cartonsOut(sql: CartonSql, voucherId: string): SizeFigure[] {
  const rows = sql
    .prepare(
      `SELECT pv.article_size_id, MIN(e.product_variant_id) AS variant_id, -SUM(e.balance_delta) AS cartons
         FROM carton_stock_events e JOIN product_variants pv ON pv.id = e.product_variant_id
        WHERE e.sale_voucher_id = ? AND e.event_type IN (?, ?)
        GROUP BY pv.article_size_id`
    )
    .all(voucherId, CARTON_STOCK_EVENT_TYPE.B_BILL_ISSUE, CARTON_STOCK_EVENT_TYPE.B_BILL_RETURN) as Array<Record<string, unknown>>;
  return rows.map((row) => ({ articleSizeId: String(row.article_size_id), variantId: String(row.variant_id), cartons: Number(row.cartons) }));
}

/**
 * One bill write, its lines and its B maal, all of it or none. Inside a caller's transaction (a whole bill saved at
 * once) it runs as part of that one.
 */
export function inBillWrite<T>(database: SqliteDatabase, work: () => T): T {
  if (database.db.isTransaction) return work();
  database.db.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    const result = work();
    database.db.exec("COMMIT");
    return result;
  } catch (error) {
    try { database.db.exec("ROLLBACK"); } catch { /* no transaction to roll back */ }
    throw error;
  }
}

export interface BStockRow {
  articleSizeId: string;
  article: string;
  size: string;
  cartons: number;
}

export interface BStockAdjustInput {
  /** The screen's id for this press: a repeated press is the same movement, never a second one. */
  requestId: string;
  /** Any colour of the article + size: B maal is the article + size's, not the colour's. */
  productVariantId: string;
  dozens: number;
  direction: "IN" | "OUT";
  reason: string;
  actor: string;
}

/** The article + size of the variant named, through its MIX colour when it has one: a B movement names its article + size. */
function anchorVariant(database: SqliteDatabase, productVariantId: string): { id: string; article: string; size: string } {
  const variant = database.db
    .prepare(
      `SELECT pv.id, pv.article, pv.size FROM product_variants pv
        WHERE pv.article_size_id = (SELECT article_size_id FROM product_variants WHERE id = ?) AND pv.deleted_at IS NULL
        ORDER BY CASE WHEN UPPER(TRIM(pv.color)) = 'MIX' THEN 0 ELSE 1 END, pv.id LIMIT 1`
    )
    .get(productVariantId) as { id: string; article: string; size: string } | undefined;
  if (!variant) throw new Error("This article + size has no product to record B maal against. Nothing was saved.");
  return variant;
}

export const bStockMethods = {
  /**
   * Moves B maal so the bill has out exactly what its B lines say. Inside the writer's transaction only.
   * Returns the cartons moved (out positive, back negative).
   */
  settleBBillStock(this: SqliteDatabase, voucherId: string): number {
    const sql = this.db as unknown as CartonSql;
    const billed = cartonsBilled(sql, voucherId);
    const out = cartonsOut(sql, voucherId);
    const sizes = new Set([...billed.map((row) => row.articleSizeId), ...out.map((row) => row.articleSizeId)]);
    let moved = 0;
    for (const articleSizeId of sizes) {
      const want = billed.find((row) => row.articleSizeId === articleSizeId);
      const have = out.find((row) => row.articleSizeId === articleSizeId);
      const difference = (want?.cartons ?? 0) - (have?.cartons ?? 0);
      const anchor = want ?? have;
      if (difference === 0 || !anchor) continue;
      recordCartonStockMovement(sql, {
        variantId: anchor.variantId,
        eventType: difference > 0 ? CARTON_STOCK_EVENT_TYPE.B_BILL_ISSUE : CARTON_STOCK_EVENT_TYPE.B_BILL_RETURN,
        cartons: Math.abs(difference),
        locationId: storeOf(this),
        createdBy: null,
        createdAt: new Date().toISOString(),
        saleVoucherId: voucherId,
      });
      moved += difference;
    }
    return moved;
  },

  /** Add B (or take out to correct the count): dozens of one article + size, with a reason. Below zero allowed. */
  adjustBStock(this: SqliteDatabase, input: BStockAdjustInput): { cartons: number; repeated: boolean } {
    const reason = input.reason.trim();
    const actor = input.actor.trim();
    if (!input.requestId.trim()) throw new Error("This entry could not be identified. Nothing was saved. Press Save again.");
    if (!reason) throw new Error("Say why B maal is added or taken out.");
    if (!actor) throw new Error("Adding B maal needs the signed-in user.");
    if (!(input.dozens > 0)) throw new Error("Type how many dozens, more than 0.");
    const variant = anchorVariant(this, input.productVariantId);
    const cartons = cartonsOf(input.dozens, `${variant.article} ${variant.size}`);
    return inBillWrite(this, () => {
      if (this.db.prepare("SELECT 1 AS here FROM carton_stock_events WHERE id = ?").get(input.requestId)) return { cartons, repeated: true };
      recordCartonStockMovement(this.db as unknown as CartonSql, {
        eventId: input.requestId,
        variantId: variant.id,
        eventType: input.direction === "OUT" ? CARTON_STOCK_EVENT_TYPE.B_ADJUST_OUT : CARTON_STOCK_EVENT_TYPE.B_ADJUST_IN,
        cartons,
        locationId: storeOf(this),
        createdBy: actor,
        createdAt: new Date().toISOString(),
        reason,
      });
      return { cartons, repeated: false };
    });
  },

  /** B maal by article + size, every size that holds any (a minus too), searched by article or size. Reads only. */
  bStockList(this: SqliteDatabase, query: { search?: string } = {}): { rows: BStockRow[]; totalCartons: number } {
    const terms = String(query.search ?? "").toUpperCase().split(/\s+/).filter(Boolean);
    const rows = (
      this.db
        .prepare(
          `SELECT a.id AS article_size_id, a.article, a.size, SUM(e.balance_delta) AS cartons
             FROM carton_stock_events e
             JOIN product_variants pv ON pv.id = e.product_variant_id
             JOIN article_sizes a ON a.id = pv.article_size_id
            WHERE e.event_type IN (${B_TYPES_SQL})
            GROUP BY a.id, a.article, a.size
           HAVING SUM(e.balance_delta) <> 0`
        )
        .all() as Array<Record<string, unknown>>
    )
      .map((row) => ({ articleSizeId: String(row.article_size_id), article: String(row.article), size: String(row.size), cartons: Number(row.cartons) }))
      .filter((row) => terms.every((term) => `${row.article} ${row.size}`.toUpperCase().includes(term)))
      .sort((a, b) => a.article.localeCompare(b.article, undefined, { numeric: true }) || a.size.localeCompare(b.size, undefined, { numeric: true }));
    return { rows, totalCartons: rows.reduce((sum, row) => sum + row.cartons, 0) };
  },
};

export type BStockMethods = typeof bStockMethods;
