// ONE DAY'S DISPATCH BY GATEPASS (owner, 30 Nov 2026: "make a page where I can see daily dispatch done through
// gatepasses"). What left on a day is that day's gatepasses: every gatepass dated that day that is neither cancelled
// nor deleted, with its party, its cartons and its bill when one was made from it; and the day's cartons by article,
// size and colour, added from the gatepasses' own lines (the snapshots the printed gatepass shows). Reads only.
//
// Quantities are cartons, as gatepass lines keep them; the screen shows dozens (cartonsToDozens, @erp/domain).
// (Not the scanning Daily Dispatch, which reads QR DISPATCHED events: carton QR scanning is on hold.)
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

export interface DispatchLine {
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly cartons: number;
}

export interface GatepassDispatchDay {
  readonly date: string;
  readonly gatepasses: readonly DispatchGatepass[];
  readonly lines: readonly DispatchLine[];
}

/** A gatepass that went: dated that day, not cancelled, not deleted. */
const WENT = "g.gatepass_date = ? AND g.deleted_at IS NULL AND g.status <> 'CANCELLED'";

export const gatepassDispatchDayMethods = {
  getGatepassDispatchDay(this: SqliteDatabase, date: string): GatepassDispatchDay {
    const day = String(date ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { date: day, gatepasses: [], lines: [] };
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
    const lines = this.db
      .prepare(
        `SELECT gl.article_snapshot AS article, gl.size_snapshot AS size, gl.color_snapshot AS color, SUM(gl.quantity) AS cartons
           FROM gatepass_lines gl JOIN gatepasses g ON g.id = gl.gatepass_id
          WHERE ${WENT}
          GROUP BY gl.article_snapshot, gl.size_snapshot, gl.color_snapshot
          ORDER BY gl.article_snapshot, gl.size_snapshot, gl.color_snapshot`
      )
      .all(day) as Row[];
    return {
      date: day,
      gatepasses: gatepasses.map((row) => ({
        id: String(row.id), gatepassNumber: Number(row.gatepass_number), status: String(row.status), partyName: String(row.party_name),
        city: row.city == null || String(row.city).trim() === "" ? null : String(row.city), cartons: Number(row.cartons ?? 0),
        articles: row.articles ? String(row.articles).split("|") : [], billNumber: row.bill_number == null ? null : String(row.bill_number),
      })),
      lines: lines.map((row) => ({ article: String(row.article), size: String(row.size), color: String(row.color), cartons: Number(row.cartons ?? 0) })),
    };
  },
};

export type GatepassDispatchDayMethods = typeof gatepassDispatchDayMethods;
