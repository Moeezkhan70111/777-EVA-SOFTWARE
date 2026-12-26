// A day of production, and the mark that says it is all entered (local migration 109, docs/48).
//
//   WRITE  completeProductionDay   "Complete today's production": one row for the day, written once
//   READ   productionDayMark       is this day marked complete (the Manual Production strip, Daily Production)
//   READ   todaysProductionMark    today's mark, or an earlier day's ticked to count as today (Carton Stock's card)
//   READ   productionDayView       the day's live Manual Production, per machine and together (Daily Production)
//
// THE MARK MOVES NO STOCK. Every carton is already in the figure through its own entry and movement. The mark only
// says the day's figures are in. It is written on the computer that records production (the carton lease; the IPC
// write path checks it), and reaches the others as the PRODUCTION_DAY leased record (masterCapture.ts).
//
// TODAY, OR AN EARLIER DAY THE PAGE SHOWS (owner, 23 Dec 2026: "go back to 22 or 21 and complete that day too"). The
// day the screen asks for is checked here by manualProductionMoment, the rule a Save for an earlier day already
// follows: not in the future, at most MANUAL_PRODUCTION_MOST_DAYS_BACK days back; no day asked is today, from the
// clock. A day with no live entry cannot be marked: "Production added" must never be said of a day nothing was added
// to. Marking twice returns the first.
// Entries made or voided after the mark are not written back to it: the day is always read from the entries.
//
// These methods are merged onto SqliteDatabase (see sqliteDatabase.ts, "Feature modules").

import {
  buildProductionDay,
  businessDayStartIso,
  businessToday,
  manualProductionMoment,
  productionDayId,
  type ProductionDayLine,
  type ProductionDayMark,
  type ProductionDayView,
} from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import { LIVE_MANUAL_ENTRY_SQL } from "./manualProduction.js";

type Row = Record<string, unknown>;

const text = (value: unknown): string => (value == null ? "" : String(value));

const toMark = (row: Row): ProductionDayMark => ({
  date: text(row.business_date),
  completedAt: text(row.completed_at),
  completedBy: text(row.completed_by),
  cartons: Number(row.cartons ?? 0),
  entries: Number(row.entries ?? 0),
  countsFor: row.counts_for_date == null ? null : text(row.counts_for_date),
});

const MARK_COLUMNS = "business_date, completed_at, completed_by, cartons, entries, counts_for_date";

/** The UTC window of a business day, or null when the date is not a `YYYY-MM-DD`. */
const dayWindow = (date: string): { fromIso: string; toIso: string } | null => {
  const fromIso = businessDayStartIso(date);
  const toIso = businessDayStartIso(date, 1);
  return fromIso && toIso ? { fromIso, toIso } : null;
};

export interface CompleteProductionDayResult {
  mark: ProductionDayMark;
  /** True when the day was already marked: nothing was written. */
  duplicate: boolean;
}

export const productionDayMethods = {
  /** Marks a day's production complete: today, or the earlier `date` asked. Throws a readable reason when refused. */
  /**
   * `countsForToday` (owner, 26 Dec 2026): an earlier day completed as the latest production also counts as today's,
   * for Carton Stock's card. Asked of a day already marked, it is written onto that mark. Ignored for today itself.
   */
  completeProductionDay(this: SqliteDatabase, input: { completedBy: string | null; date?: string | null; countsForToday?: boolean }): CompleteProductionDayResult {
    const completedBy = text(input.completedBy).trim();
    if (!completedBy) throw new Error("Sign in again before completing the day's production.");
    const moment = manualProductionMoment(text(input.date), new Date().toISOString());
    if (!moment.ok) throw new Error(moment.reason);
    const date = moment.date;
    const today = businessToday();
    const isToday = date === today;
    const countsFor = input.countsForToday === true && !isToday ? today : null;
    const window = dayWindow(date);
    if (!window) throw new Error("Today's date could not be read. Check this computer's clock.");

    this.db.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      const already = this.productionDayMark(date);
      if (already) {
        const mark = countsFor !== null && already.countsFor !== countsFor ? this.markCountsFor(date, countsFor) ?? already : already;
        this.db.exec("COMMIT");
        return { mark, duplicate: true };
      }
      const totals = this.db
        .prepare(
          `SELECT COUNT(*) AS entries, COALESCE(SUM(cartons), 0) AS cartons
           FROM manual_production_entries WHERE entry_ts >= ? AND entry_ts < ? AND ${LIVE_MANUAL_ENTRY_SQL}`
        )
        .get(window.fromIso, window.toIso) as Row;
      const entries = Number(totals.entries ?? 0);
      if (entries === 0) {
        throw new Error(isToday
          ? "No production has been saved today. Save the production first, then complete the day."
          : "No production has been saved on this day. Save the production first, then complete the day.");
      }
      const nowIso = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO production_days (id, business_date, completed_at, completed_by, cartons, entries, counts_for_date, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(productionDayId(date), date, nowIso, completedBy, Number(totals.cartons ?? 0), entries, countsFor, nowIso, nowIso);
      this.db.exec("COMMIT");
      return { mark: { date, completedAt: nowIso, completedBy, cartons: Number(totals.cartons ?? 0), entries, countsFor }, duplicate: false };
    } catch (error) {
      try { this.db.exec("ROLLBACK"); } catch { /* ignore missing transaction state */ }
      throw error;
    }
  },

  /** The day's mark, or null while the day is not marked complete (or the date is not one). */
  productionDayMark(this: SqliteDatabase, date: string): ProductionDayMark | null {
    const row = this.db
      .prepare(`SELECT ${MARK_COLUMNS} FROM production_days WHERE business_date = ? LIMIT 1`)
      .get(text(date).trim()) as Row | undefined;
    return row ? toMark(row) : null;
  },

  /** Writes onto a marked day that it counts as `countsFor`'s production; inside the caller's transaction. */
  markCountsFor(this: SqliteDatabase, date: string, countsFor: string): ProductionDayMark | null {
    this.db
      .prepare("UPDATE production_days SET counts_for_date = ?, updated_at = ? WHERE business_date = ?")
      .run(countsFor, new Date().toISOString(), date);
    return this.productionDayMark(date);
  },

  /**
   * Today's production for Carton Stock's card: today's own mark, else the newest earlier day ticked to count as
   * today's. Null while neither is there.
   */
  todaysProductionMark(this: SqliteDatabase, today: string): ProductionDayMark | null {
    const day = text(today).trim();
    const row = this.db
      .prepare(
        `SELECT ${MARK_COLUMNS} FROM production_days WHERE business_date = ? OR counts_for_date = ?
         ORDER BY CASE WHEN business_date = ? THEN 0 ELSE 1 END, business_date DESC LIMIT 1`
      )
      .get(day, day, day) as Row | undefined;
    return row ? toMark(row) : null;
  },

  /** One business day's live Manual Production, added up. Null when the date is not a `YYYY-MM-DD`. */
  productionDayView(this: SqliteDatabase, date: string): ProductionDayView | null {
    const day = text(date).trim();
    const window = dayWindow(day);
    if (!window) return null;
    const rows = this.db
      .prepare(
        `SELECT machine_name, article, size, color, SUM(cartons) AS cartons, COUNT(*) AS entries
         FROM manual_production_entries
         WHERE entry_ts >= ? AND entry_ts < ? AND ${LIVE_MANUAL_ENTRY_SQL}
         GROUP BY machine_name, article, size, color`
      )
      .all(window.fromIso, window.toIso) as Row[];
    const lines: ProductionDayLine[] = rows.map((row) => ({
      machineName: text(row.machine_name),
      article: text(row.article),
      size: text(row.size),
      color: text(row.color),
      cartons: Number(row.cartons ?? 0),
      entries: Number(row.entries ?? 0),
    }));
    return buildProductionDay(day, lines, this.productionDayMark(day));
  },
};

export type ProductionDayMethods = typeof productionDayMethods;
