// The showroom's gatepass (owner, 17 Dec 2026: "make it gatepass -> bill"; docs/65 phase 4 step 4.2; local 142).
//
// A walk-in customer's cartons leave the showroom on a gatepass, SHRMGP-0000001, as it is saved. The bill is made from
// it afterwards (showroomBills.ts). The rules are @erp/domain showroomBill.ts; this file writes them.
//
//   saveShowroomGatepass    a new gatepass: its cartons out of the showroom (SHOWROOM_GATEPASS_ISSUE), never below
//                           zero. Idempotent by request id.
//   cancelShowroomGatepass  marked cancelled with a reason, each line's cartons back (SHOWROOM_GATEPASS_CANCEL). Refused
//                           while the gatepass has a live bill: cancel the bill first.
//   listShowroomGatepasses / getShowroomGatepass / getShowroomGatepassByNumber   reads, each with its live bill.
//   listShowroomStock       what the showroom holds, in the factory gatepass screen's shape (GatepassStockRow).
//   showroomWorth           what it is worth at the Product List's rates (docs/65), for the owner.
//
// THE SAME SHAPE AS THE FACTORY'S (owner, 17 Dec 2026): lines by product variant in cartons, each keeping what the
// showroom held of it just before, so the factory's gatepass screens show a showroom gatepass as they show their own.

import {
  CARTON_STOCK_EVENT_TYPE,
  SHOWROOM_BILL_MAX_LINES,
  SHOWROOM_GATEPASS_STATUS,
  SITE_STOCK_LOCATION_TYPE,
  formatShowroomBillCode,
  formatShowroomGatepassCode,
  isBusinessDate,
  showroomCartonsProblem,
  showroomStockWorth,
  type ShowroomWorth,
  type ShowroomGatepassStatus,
} from "@erp/domain";
import crypto from "node:crypto";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import type { GatepassStockRow } from "./types.js";
import { stockAtPlaceSql } from "./shared.js";
import { allocateNumberInRange } from "./numberRange.js";
import { CartonStockWouldGoNegative, recordCartonStockMovement } from "./cartonStock.js";

export const SHOWROOM_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const SHOWROOM_MAX_PAGE_SIZE = 50;
/** The one showroom's place, as Stock Transfer names it. */
const SHOWROOM_LOCATION_ID = "SHOWROOM";

export type ShowroomRow = Record<string, unknown>;
export const showroomText = (value: unknown): string => (value == null ? "" : String(value));
export const showroomOptional = (value: unknown, most: number): string | null => showroomText(value).trim().slice(0, most) || null;
const nullable = (value: unknown): string | null => (value == null ? null : showroomText(value));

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

export interface ShowroomGatepassLineInput {
  readonly productVariantId: string;
  readonly cartons: number;
}

/** What the showroom holds of a variant: the same projection as the store's figure, at the showroom. */
const SHOWROOM_STOCK_SQL = stockAtPlaceSql(SITE_STOCK_LOCATION_TYPE.SHOWROOM);

export interface ShowroomGatepassSaveInput {
  /** The screen's id for this save: the gatepass's id, so a Save pressed twice saves one gatepass. */
  readonly requestId: string;
  readonly businessDate: string;
  readonly customerName?: string;
  readonly customerPhone?: string;
  readonly remarks?: string;
  readonly lines: readonly ShowroomGatepassLineInput[];
  readonly createdBy: string;
  readonly workstationId?: string;
}

export interface ShowroomGatepassLine {
  readonly id: string;
  readonly lineNo: number;
  readonly productVariantId: string;
  readonly article: string;
  readonly size: string;
  readonly color: string;
  /** The article and size's product group, as the factory gatepass shows it; null when it has none. */
  readonly groupName: string | null;
  readonly cartons: number;
  readonly storeQuantityAtCreation: number;
}

export interface ShowroomGatepass {
  readonly id: string;
  readonly gatepassNumber: number;
  readonly code: string;
  readonly status: ShowroomGatepassStatus;
  readonly businessDate: string;
  readonly customerName: string | null;
  readonly customerPhone: string | null;
  readonly totalCartons: number;
  readonly remarks: string | null;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly cancelledBy: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
  /** Its live bill, when it is billed. */
  readonly billId: string | null;
  readonly billCode: string | null;
  readonly lines: readonly ShowroomGatepassLine[];
}

export interface ShowroomGatepassPage {
  readonly gatepasses: readonly Omit<ShowroomGatepass, "lines">[];
  readonly total: number;
  readonly page: number;
  readonly pages: number;
}

interface CheckedLine {
  readonly variantId: string;
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly cartons: number;
  readonly held: number;
}

/** Each gatepass row read with its live bill, if any. */
const GATEPASS_SELECT = `SELECT g.*, b.id AS bill_id, b.bill_number AS bill_number
  FROM showroom_gatepasses g LEFT JOIN showroom_bills b ON b.gatepass_id = g.id AND b.status = 'SAVED'`;

function statusOf(row: ShowroomRow): ShowroomGatepassStatus {
  if (row.status === "CANCELLED") return SHOWROOM_GATEPASS_STATUS.CANCELLED;
  return row.bill_id == null ? SHOWROOM_GATEPASS_STATUS.OPEN : SHOWROOM_GATEPASS_STATUS.BILLED;
}

function gatepassOf(row: ShowroomRow): Omit<ShowroomGatepass, "lines"> {
  return {
    id: showroomText(row.id),
    gatepassNumber: Number(row.gatepass_number),
    code: formatShowroomGatepassCode(Number(row.gatepass_number)),
    status: statusOf(row),
    businessDate: showroomText(row.business_date),
    customerName: nullable(row.customer_name),
    customerPhone: nullable(row.customer_phone),
    totalCartons: Number(row.total_cartons),
    remarks: nullable(row.remarks),
    createdBy: showroomText(row.created_by),
    createdAt: showroomText(row.created_at),
    cancelledBy: nullable(row.cancelled_by),
    cancelledAt: nullable(row.cancelled_at),
    cancelReason: nullable(row.cancel_reason),
    billId: nullable(row.bill_id),
    billCode: row.bill_number == null ? null : formatShowroomBillCode(Number(row.bill_number)),
  };
}

const lineOf = (line: ShowroomRow): ShowroomGatepassLine => ({
  id: showroomText(line.id), lineNo: Number(line.line_no), productVariantId: showroomText(line.product_variant_id),
  article: showroomText(line.article), size: showroomText(line.size), color: showroomText(line.color),
  groupName: nullable(line.group_name), cartons: Number(line.cartons), storeQuantityAtCreation: Number(line.store_quantity_at_creation),
});

export const showroomGatepassMethods = {
  /** Saves a new gatepass and takes its cartons out of the showroom, in one transaction. */
  saveShowroomGatepass(this: SqliteDatabase, input: ShowroomGatepassSaveInput): { gatepass: ShowroomGatepass; duplicate: boolean } {
    if (!SHOWROOM_UUID.test(showroomText(input.requestId))) throw new ShowroomBillRefused("This gatepass could not be identified. Nothing was changed. Try again.");
    if (!isBusinessDate(input.businessDate)) throw new ShowroomBillRefused("Enter the gatepass date.");
    const by = showroomWho(input.createdBy);
    const duplicate = showroomTransaction(this, () => {
      if (this.db.prepare("SELECT 1 AS here FROM showroom_gatepasses WHERE id = ?").get(input.requestId)) return true;
      const lines = this.checkedShowroomLines(input.lines);
      const number = allocateNumberInRange(this, "showroomGatepass");
      const nowIso = new Date().toISOString();
      const workstation = this.db.prepare("SELECT workstation_code FROM workstations WHERE id = ?").get(showroomText(input.workstationId)) as ShowroomRow | undefined;
      const cartons = lines.reduce((sum, line) => sum + line.cartons, 0);
      this.db
        .prepare(
          `INSERT INTO showroom_gatepasses (id, gatepass_number, status, business_date, customer_name, customer_phone, total_cartons,
             remarks, created_by, created_at, workstation_code)
           VALUES (?, ?, 'SAVED', ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(input.requestId, number, input.businessDate, showroomOptional(input.customerName, 80), showroomOptional(input.customerPhone, 30),
          cartons, showroomOptional(input.remarks, 500), by, nowIso, workstation ? showroomText(workstation.workstation_code) : null);
      lines.forEach((line, index) => this.issueShowroomLine(input.requestId, index + 1, line, by, nowIso));
      return false;
    });
    return { gatepass: this.getShowroomGatepass(input.requestId), duplicate };
  },

  /** Cancels a gatepass with no live bill: each line's cartons back into the showroom. The gatepass stays, marked cancelled. */
  cancelShowroomGatepass(this: SqliteDatabase, input: { gatepassId: string; reason: string; cancelledBy: string }): ShowroomGatepass {
    const by = showroomWho(input.cancelledBy);
    const reason = showroomText(input.reason).trim();
    if (!reason) throw new ShowroomBillRefused("Give a reason for cancelling. Every computer shows it.");
    showroomTransaction(this, () => {
      const gatepass = this.getShowroomGatepass(input.gatepassId);
      if (gatepass.status === SHOWROOM_GATEPASS_STATUS.CANCELLED) throw new ShowroomBillRefused(`${gatepass.code} was already cancelled.`);
      if (gatepass.billCode) throw new ShowroomBillRefused(`${gatepass.code} is billed on ${gatepass.billCode}. Cancel the bill first.`);
      const nowIso = new Date().toISOString();
      for (const line of gatepass.lines) {
        recordCartonStockMovement(this.db, {
          variantId: line.productVariantId, eventType: CARTON_STOCK_EVENT_TYPE.SHOWROOM_GATEPASS_CANCEL, cartons: line.cartons,
          locationType: SITE_STOCK_LOCATION_TYPE.SHOWROOM, locationId: SHOWROOM_LOCATION_ID, createdBy: by, createdAt: nowIso,
          showroomGatepass: { gatepassId: gatepass.id, lineId: line.id },
        });
      }
      this.db
        .prepare("UPDATE showroom_gatepasses SET status = 'CANCELLED', cancelled_by = ?, cancelled_at = ?, cancel_reason = ? WHERE id = ? AND status = 'SAVED'")
        .run(by, nowIso, reason, gatepass.id);
    });
    return this.getShowroomGatepass(input.gatepassId);
  },

  /** A page of gatepasses, newest first; only those waiting for a bill when `openOnly`. */
  listShowroomGatepasses(this: SqliteDatabase, query: { page?: number; pageSize?: number; openOnly?: boolean }): ShowroomGatepassPage {
    const where = query.openOnly ? "WHERE g.status = 'SAVED' AND b.id IS NULL" : "";
    const total = Number((this.db.prepare(`SELECT COUNT(*) AS n FROM (${GATEPASS_SELECT} ${where})`).get() as ShowroomRow).n);
    const bounds = showroomPage(total, query);
    const rows = this.db
      .prepare(`${GATEPASS_SELECT} ${where} ORDER BY g.created_at DESC, g.gatepass_number DESC LIMIT ? OFFSET ?`)
      .all(bounds.pageSize, bounds.offset) as ShowroomRow[];
    return { gatepasses: rows.map(gatepassOf), total, page: bounds.page, pages: bounds.pages };
  },

  /** One gatepass with its lines and its live bill. */
  getShowroomGatepass(this: SqliteDatabase, gatepassId: string): ShowroomGatepass {
    const row = this.db.prepare(`${GATEPASS_SELECT} WHERE g.id = ?`).get(showroomText(gatepassId)) as ShowroomRow | undefined;
    if (!row) throw new ShowroomBillRefused("The gatepass was not found.");
    const lines = this.db
      .prepare(`SELECT l.*, pg.group_name FROM showroom_gatepass_lines l
        JOIN product_variants pv ON pv.id = l.product_variant_id
        LEFT JOIN article_sizes ass ON ass.id = pv.article_size_id
        LEFT JOIN product_groups pg ON pg.id = ass.product_group_id
        WHERE l.gatepass_id = ? ORDER BY l.line_no`)
      .all(showroomText(gatepassId)) as ShowroomRow[];
    return { ...gatepassOf(row), lines: lines.map(lineOf) };
  },

  /** One gatepass by its number, for ‹ › and the number box; null when there is none. */
  getShowroomGatepassByNumber(this: SqliteDatabase, gatepassNumber: number): ShowroomGatepass | null {
    const row = this.db.prepare("SELECT id FROM showroom_gatepasses WHERE gatepass_number = ?").get(Math.trunc(Number(gatepassNumber))) as ShowroomRow | undefined;
    return row ? this.getShowroomGatepass(showroomText(row.id)) : null;
  },

  /** What the showroom holds, colour by colour, in the factory gatepass screen's shape. Nothing reserved: it gives out at once. */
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
        groupName: nullable(row.group_name), storeQuantity: held, reservedQuantity: 0, reflectedQuantity: held,
      };
    });
  },

  /** @internal Every line checked: its cartons, its product, each product once, and what the showroom holds of it. */
  checkedShowroomLines(this: SqliteDatabase, lines: readonly ShowroomGatepassLineInput[]): CheckedLine[] {
    if (!Array.isArray(lines) || lines.length === 0) throw new ShowroomBillRefused("Enter at least one line.");
    if (lines.length > SHOWROOM_BILL_MAX_LINES) throw new ShowroomBillRefused(`One gatepass may hold at most ${SHOWROOM_BILL_MAX_LINES} lines.`);
    const seen = new Set<string>();
    return lines.map((line) => {
      const cartonsProblem = showroomCartonsProblem(Number(line.cartons));
      if (cartonsProblem) throw new ShowroomBillRefused(cartonsProblem);
      const variant = this.showroomVariant(showroomText(line.productVariantId));
      if (seen.has(variant.id)) throw new ShowroomBillRefused(`${variant.article} ${variant.size} ${variant.color} is entered twice. Enter each colour and size once.`);
      seen.add(variant.id);
      return { variantId: variant.id, article: variant.article, size: variant.size, color: variant.color, cartons: Number(line.cartons), held: variant.held };
    });
  },

  /** @internal An active product and what the showroom holds of it, or a refusal in the showroom's words. */
  showroomVariant(this: SqliteDatabase, variantId: string): { id: string; article: string; size: string; color: string; held: number } {
    const row = this.db
      .prepare(`SELECT pv.id, pv.article, pv.size, pv.color, ${SHOWROOM_STOCK_SQL} AS held FROM product_variants pv
                WHERE pv.id = ? AND pv.status = 'ACTIVE' AND pv.deleted_at IS NULL`)
      .get(variantId) as ShowroomRow | undefined;
    if (!row) throw new ShowroomBillRefused("A line names a product that is not in the Product List. Nothing was saved.");
    return { id: showroomText(row.id), article: showroomText(row.article), size: showroomText(row.size), color: showroomText(row.color), held: Number(row.held) };
  },

  /** @internal One line written and its cartons taken out of the showroom: refused, with nothing written, if it holds too few. */
  issueShowroomLine(this: SqliteDatabase, gatepassId: string, lineNo: number, line: CheckedLine, by: string, nowIso: string): void {
    const short = () => new ShowroomBillRefused(`The showroom does not hold enough ${line.article} ${line.size} ${line.color}. Nothing was saved.`);
    if (line.held < line.cartons) throw short();
    const lineId = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO showroom_gatepass_lines (id, gatepass_id, line_no, product_variant_id, article, size, color, cartons, store_quantity_at_creation)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(lineId, gatepassId, lineNo, line.variantId, line.article, line.size, line.color, line.cartons, line.held);
    try {
      recordCartonStockMovement(this.db, {
        variantId: line.variantId, eventType: CARTON_STOCK_EVENT_TYPE.SHOWROOM_GATEPASS_ISSUE, cartons: line.cartons,
        locationType: SITE_STOCK_LOCATION_TYPE.SHOWROOM, locationId: SHOWROOM_LOCATION_ID, createdBy: by, createdAt: nowIso,
        showroomGatepass: { gatepassId, lineId },
      });
    } catch (error) {
      if (error instanceof CartonStockWouldGoNegative) throw short();
      throw error;
    }
  },
};

export type ShowroomGatepassMethods = typeof showroomGatepassMethods;
