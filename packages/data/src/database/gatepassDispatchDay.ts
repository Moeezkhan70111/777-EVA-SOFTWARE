// ONE DAY'S DISPATCH BY GATEPASS (owner, 30 Nov 2026: "make a page where I can see daily dispatch done through
// gatepasses"). What left on a day is that day's gatepasses: every gatepass dated that day that is neither cancelled
// nor deleted, with its party, its cartons and its bill when one was made from it; and the day's cartons by article,
// size and colour, added from the gatepasses' own lines (the snapshots the printed gatepass shows). Reads only.
//
// Quantities are cartons, as gatepass lines keep them; the screen shows dozens (cartonsToDozens, @erp/domain).
// (Not the scanning Daily Dispatch, which reads QR DISPATCHED events: carton QR scanning is on hold.)
//
// Cartons sent to the showroom leave the factory too (owner, 1 Jan 2027): the day's Stock Transfers to the showroom
// that are not cancelled are listed with the gatepasses, and their lines (the transfer's current revision) are added
// into the day's cartons by article, size and colour.
//
// These methods are merged onto SqliteDatabase (see sqliteDatabase.ts, "Feature modules").

import type { SqliteDatabase } from "../sqliteDatabase.js";

type Row = Record<string, unknown>;

export interface DispatchGatepass {
  readonly id: string;
  readonly gatepassNumber: number;
  readonly status: string;
  readonly partyName: string;
  readonly city: string | null;
  readonly cartons: number;
  readonly articles: readonly string[];
  /** The sale voucher made from this gatepass, or null while it is not billed. */
  readonly billNumber: string | null;
}

/** A Stock Transfer to the showroom sent on the day: not a sale, so no party and no bill. */
export interface DispatchTransfer {
  readonly id: string;
  readonly transferNumber: number;
  readonly cartons: number;
  readonly articles: readonly string[];
  /** The showroom has received it (a RECEIVE movement of its current revision); otherwise it is in transit. */
  readonly received: boolean;
}

export interface DispatchLine {
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly cartons: number;
}

export interface GatepassDispatchDay {
  readonly date: string;
  readonly gatepasses: readonly DispatchGatepass[];
  readonly transfers: readonly DispatchTransfer[];
  readonly lines: readonly DispatchLine[];
}

/** A gatepass that went: dated that day, not cancelled, not deleted. */
const WENT = "g.gatepass_date = ? AND g.deleted_at IS NULL AND g.status <> 'CANCELLED'";
/** A transfer that went to the showroom: dated that day, not cancelled. Its lines are those of its current revision. */
const SENT = "t.business_date = ? AND t.direction = 'TO_SHOWROOM' AND t.status <> 'CANCELLED'";
const CURRENT_LINE = "tl.transfer_id = t.id AND tl.revision = t.revision";

export const gatepassDispatchDayMethods = {
  getGatepassDispatchDay(this: SqliteDatabase, date: string): GatepassDispatchDay {
    const day = String(date ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { date: day, gatepasses: [], transfers: [], lines: [] };
    const gatepasses = this.db
      .prepare(
        `SELECT g.id, g.gatepass_number, g.status, p.party_name, p.city,
                (SELECT COALESCE(SUM(gl.quantity), 0) FROM gatepass_lines gl WHERE gl.gatepass_id = g.id) AS cartons,
                (SELECT GROUP_CONCAT(article, '|') FROM (SELECT DISTINCT gl.article_snapshot AS article FROM gatepass_lines gl WHERE gl.gatepass_id = g.id ORDER BY gl.article_snapshot)) AS articles,
                (SELECT sv.voucher_number FROM sale_vouchers sv WHERE sv.gatepass_id = g.id AND sv.deleted_at IS NULL AND sv.status <> 'CANCELLED' ORDER BY sv.created_at LIMIT 1) AS bill_number
           FROM gatepasses g JOIN parties p ON p.id = g.party_id
          WHERE ${WENT}
          ORDER BY g.gatepass_number`
      )
      .all(day) as Row[];
    const transfers = this.db
      .prepare(
        `SELECT t.id, t.transfer_number,
                (SELECT COALESCE(SUM(tl.cartons_sent), 0) FROM stock_transfer_lines tl WHERE ${CURRENT_LINE}) AS cartons,
                (SELECT GROUP_CONCAT(article, '|') FROM (SELECT DISTINCT tl.article FROM stock_transfer_lines tl WHERE ${CURRENT_LINE} ORDER BY tl.article)) AS articles,
                EXISTS (SELECT 1 FROM carton_stock_events e WHERE e.transfer_id = t.id AND e.transfer_revision = t.revision AND e.transfer_step = 'RECEIVE') AS received
           FROM stock_transfers t
          WHERE ${SENT}
          ORDER BY t.transfer_number`
      )
      .all(day) as Row[];
    const lines = this.db
      .prepare(
        `SELECT article, size, color, SUM(cartons) AS cartons FROM (
            SELECT gl.article_snapshot AS article, gl.size_snapshot AS size, gl.color_snapshot AS color, gl.quantity AS cartons
              FROM gatepass_lines gl JOIN gatepasses g ON g.id = gl.gatepass_id
             WHERE ${WENT}
            UNION ALL
            SELECT tl.article, tl.size, tl.color, tl.cartons_sent
              FROM stock_transfer_lines tl JOIN stock_transfers t ON ${CURRENT_LINE}
             WHERE ${SENT}
          )
          GROUP BY article, size, color
          ORDER BY article, size, color`
      )
      .all(day, day) as Row[];
    return {
      date: day,
      gatepasses: gatepasses.map((row) => ({
        id: String(row.id), gatepassNumber: Number(row.gatepass_number), status: String(row.status), partyName: String(row.party_name),
        city: row.city == null || String(row.city).trim() === "" ? null : String(row.city), cartons: Number(row.cartons ?? 0),
        articles: row.articles ? String(row.articles).split("|") : [], billNumber: row.bill_number == null ? null : String(row.bill_number),
      })),
      transfers: transfers.map((row) => ({
        id: String(row.id), transferNumber: Number(row.transfer_number), cartons: Number(row.cartons ?? 0),
        articles: row.articles ? String(row.articles).split("|") : [], received: Number(row.received) === 1,
      })),
      lines: lines.map((row) => ({ article: String(row.article), size: String(row.size), color: String(row.color), cartons: Number(row.cartons ?? 0) })),
    };
  },
};

export type GatepassDispatchDayMethods = typeof gatepassDispatchDayMethods;
