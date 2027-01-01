// Calendar arithmetic for the date picker: plain `YYYY-MM-DD` business dates, counted as whole days in UTC so no
// timezone ever shifts a day. "Today" itself comes from toIsoDate (Asia/Karachi) in utils/dates.ts.

const DAY_MS = 86_400_000;

const toUtc = (iso: string): number => {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
};

const fromUtc = (time: number): string => new Date(time).toISOString().slice(0, 10);

export const isIsoDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(toUtc(value));

export const addDaysIso = (iso: string, days: number): string => fromUtc(toUtc(iso) + days * DAY_MS);

/** The same day in another month, held to that month's last day (31 Jan + 1 month = 28/29 Feb). */
export const addMonthsIso = (iso: string, months: number): string => {
  const [year, month, day] = iso.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1 + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return fromUtc(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, last)));
};

/** The same day in the given year and month (1-12), held to that month's last day. */
export const withYearMonthIso = (iso: string, year: number, month: number): string => {
  const [fromYear, fromMonth] = iso.split("-").map(Number);
  return addMonthsIso(iso, (year - fromYear) * 12 + (month - fromMonth));
};

export const sameMonthIso = (a: string, b: string): boolean => a.slice(0, 7) === b.slice(0, 7);

/** Six weeks of days, Monday first, covering the month `iso` falls in. */
export const monthGridIso = (iso: string): string[] => {
  const first = `${iso.slice(0, 7)}-01`;
  const weekday = (new Date(toUtc(first)).getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  const start = addDaysIso(first, -weekday);
  return Array.from({ length: 42 }, (_, index) => addDaysIso(start, index));
};

/** `December 2026` */
export const monthTitleIso = (iso: string): string =>
  new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(toUtc(iso)));

/** `Saturday 19 December 2026`: a day's spoken name. */
export const dayNameIso = (iso: string): string =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(toUtc(iso)));

export const inRangeIso = (iso: string, min?: string, max?: string): boolean => (!min || iso >= min) && (!max || iso <= max);
