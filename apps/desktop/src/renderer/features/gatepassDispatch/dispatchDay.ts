import { formatStockTransferCode } from "@erp/domain";
import type { ArticleSizeGroup } from "../reports/dailyReport";
import type { GatepassDispatchDay } from "../../types/desktopApi";

// One day's dispatch by gatepass, shaped for the page and for the daily sheet it prints (dailyReport.ts, shared with
// Daily Production and the scanning Daily Dispatch): the lines grouped by article and size with their colours under
// them, and the day's totals. Cartons throughout; dozens only where shown (cartonsToDozens in the shared formatters).

/** The day's lines as the daily sheet groups them: article + size, its colours, its total. */
export const groupsOf = (lines: GatepassDispatchDay["lines"]): ArticleSizeGroup[] => {
  const groups = new Map<string, ArticleSizeGroup>();
  for (const line of lines) {
    const key = `${line.article}__${line.size}`;
    const group = groups.get(key) ?? { article: line.article, size: line.size, colors: [], total: 0 };
    group.colors.push({ color: line.color, quantity: line.cartons });
    group.total += line.cartons;
    groups.set(key, group);
  }
  return [...groups.values()];
};

export interface DayTotals {
  /** Everything that left the factory: the gatepasses' cartons and those sent to the showroom. */
  readonly cartons: number;
  readonly gatepassCartons: number;
  readonly showroomCartons: number;
  readonly transfers: number;
  readonly gatepasses: number;
  readonly parties: number;
  readonly billed: number;
}

export const totalsOf = (day: GatepassDispatchDay): DayTotals => {
  const gatepassCartons = day.gatepasses.reduce((sum, gatepass) => sum + gatepass.cartons, 0);
  const showroomCartons = day.transfers.reduce((sum, transfer) => sum + transfer.cartons, 0);
  return { cartons: gatepassCartons + showroomCartons, gatepassCartons, showroomCartons, transfers: day.transfers.length, ...gatepassFigures(day) };
};

const gatepassFigures = (day: GatepassDispatchDay): Pick<DayTotals, "gatepasses" | "parties" | "billed"> => ({
  gatepasses: day.gatepasses.length,
  parties: new Set(day.gatepasses.map((gatepass) => gatepass.partyName)).size,
  billed: day.gatepasses.filter((gatepass) => gatepass.billNumber !== null).length,
});

/** The day before or after a YYYY-MM-DD day, in the calendar (no time zone arithmetic: dates only). */
export const shiftDay = (day: string, by: number): string => {
  const [year, month, date] = day.split("-").map(Number);
  const moved = new Date(Date.UTC(year, month - 1, date + by));
  return moved.toISOString().slice(0, 10);
};

/** How a gatepass number reads on this page and its sheet: GP-000041. */
export const gatepassCode = (number: number): string => `GP-${String(number).padStart(6, "0")}`;

const matches = (text: string, values: ReadonlyArray<string | null>): boolean =>
  values.some((value) => value !== null && value.toUpperCase().includes(text));

/**
 * The day narrowed to what a search names (owner, 21 Dec 2026): gatepasses by number, party, city, article or bill;
 * the article lines by article, size or colour. A blank search is the whole day. The day's figures are not narrowed.
 */
export const searchDay = (day: GatepassDispatchDay, search: string): GatepassDispatchDay => {
  const text = search.trim().toUpperCase();
  if (text === "") return day;
  return {
    date: day.date,
    gatepasses: day.gatepasses.filter((gatepass) =>
      matches(text, [gatepassCode(gatepass.gatepassNumber), gatepass.partyName, gatepass.city, gatepass.billNumber, ...gatepass.articles])),
    transfers: day.transfers.filter((transfer) => matches(text, [formatStockTransferCode(transfer.transferNumber), ...transfer.articles])),
    lines: day.lines.filter((line) => matches(text, [line.article, line.size, line.color])),
  };
};
