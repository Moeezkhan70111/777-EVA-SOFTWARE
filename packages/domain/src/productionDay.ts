// A DAY OF PRODUCTION, as the Daily Production page reads it, and the mark that says the day is all entered (docs/48).
//
//   THE DAY     every live Manual Production entry of one business day (Asia/Karachi), added up: per machine, and
//               every machine together, each as the same Size x Colour matrix Carton Stock draws (cartonStockMatrix).
//   THE MARK    "Complete today's production" writes one record for the day (local 109). It moves no stock. It says
//               the day's figures are in, which Carton Stock shows as Production added on every computer.
//
// Pure: the data layer reads the rows, this arranges them. Voided entries are never among the rows.

import { buildCartonStockMatrix, CARTON_STOCK_MOST_SHOWN, type CartonMatrixArticle } from "./cartonStockMatrix.js";
import { businessDateOf, businessDayStartIso } from "./contractorLedger.js";
import { roundQuantity } from "./machineProgram.js";

/** The most lines one Save of the Manual Production page may carry. */
export const MANUAL_PRODUCTION_MOST_LINES = 300;

/** How far back Manual Production may be entered, in days (owner, 15 Dec 2026: production added for a past date). */
export const MANUAL_PRODUCTION_MOST_DAYS_BACK = 31;

export type ManualProductionMoment = { ok: true; date: string; iso: string } | { ok: false; reason: string };

/**
 * The moment a Save of Manual Production is filed at (owner, 15 Dec 2026: "if user wanna add production in past it
 * should be added by date"). No date, or today, is now. A past date is that day at the same time of day as now, so the
 * entry falls inside that business day (Asia/Karachi) and joins that day's machine program. A future date, a date more
 * than MANUAL_PRODUCTION_MOST_DAYS_BACK days back, or one that is not a real `YYYY-MM-DD`, is refused with the reason.
 */
export const manualProductionMoment = (date: string, nowIso: string): ManualProductionMoment => {
  const today = businessDateOf(nowIso);
  const day = String(date ?? "").trim();
  if (!day || day === today) return { ok: true, date: today, iso: nowIso };
  const start = businessDayStartIso(day);
  const todayStart = businessDayStartIso(today);
  const earliestStart = businessDayStartIso(today, -MANUAL_PRODUCTION_MOST_DAYS_BACK);
  if (!start || !todayStart || !earliestStart || businessDateOf(start) !== day) return { ok: false, reason: "Choose a valid production date." };
  if (day > today) return { ok: false, reason: "Production cannot be entered for a future date." };
  if (start < earliestStart) return { ok: false, reason: `Production can be entered at most ${String(MANUAL_PRODUCTION_MOST_DAYS_BACK)} days back.` };
  const timeOfDay = Date.parse(nowIso) - Date.parse(todayStart);
  return { ok: true, date: day, iso: new Date(Date.parse(start) + timeOfDay).toISOString() };
};

/** The same day is the same record on every computer. */
export const productionDayId = (date: string): string => `production-day:${date}`;

/** The day, marked complete: when, by whom, and what it held then. */
export interface ProductionDayMark {
  date: string;
  completedAt: string;
  completedBy: string;
  cartons: number;
  entries: number;
  /**
   * The day it also counts as today's production for (local 141, owner 26 Dec 2026): set when "Count as today's
   * production" was ticked on completing an earlier day. Null or missing: it counts only as its own day.
   */
  countsFor?: string | null;
}

/** One machine, article, size and colour of the day, added up. */
export interface ProductionDayLine {
  machineName: string;
  article: string;
  size: string;
  color: string;
  cartons: number;
  entries: number;
}

export interface ProductionDayMachine {
  machineName: string;
  cartons: number;
  entries: number;
  articles: CartonMatrixArticle[];
}

export interface ProductionDayView {
  date: string;
  /** Null until the day is marked complete. */
  completed: ProductionDayMark | null;
  totalCartons: number;
  entries: number;
  machines: ProductionDayMachine[];
  /** Every machine together: one matrix per article. */
  articles: CartonMatrixArticle[];
}

const naturally = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true });

const matricesOf = (lines: readonly ProductionDayLine[]): CartonMatrixArticle[] =>
  buildCartonStockMatrix(
    lines.map((line) => ({ article: line.article, size: line.size, color: line.color, series: "", quantity: line.cartons })),
    { pageSize: CARTON_STOCK_MOST_SHOWN }
  ).articles;

const sum = (lines: readonly ProductionDayLine[], pick: (line: ProductionDayLine) => number): number =>
  roundQuantity(lines.reduce((total, line) => total + pick(line), 0));

export function buildProductionDay(date: string, lines: readonly ProductionDayLine[], completed: ProductionDayMark | null): ProductionDayView {
  const names = [...new Set(lines.map((line) => line.machineName))].sort(naturally);
  const machines = names.map((machineName) => {
    const own = lines.filter((line) => line.machineName === machineName);
    return { machineName, cartons: sum(own, (line) => line.cartons), entries: sum(own, (line) => line.entries), articles: matricesOf(own) };
  });
  return {
    date,
    completed,
    totalCartons: sum(lines, (line) => line.cartons),
    entries: sum(lines, (line) => line.entries),
    machines,
    articles: matricesOf(lines),
  };
}
