import { colorToUrdu, type ColorDictionary } from "@erp/domain";
import { copy } from "../../config/copy";

// THE DANA STOCK SHEET's figures: the whole of one kind, grouped like the paper sheet the store keeps (owner's photo,
// 2 Dec 2026): a banner per ARTICLE, a small table per kind under it (EVA, EVR), colour / size / quantity, a total per
// table, per article, per kind, and one at the foot. This file checks the reply (R25) and groups it; stockSheetPrint.ts
// draws it. Nothing names an article, a kind or a colour: every one comes from the data, so a new article or colour in
// Product Master is on the next sheet. The balances are the data layer's; nothing here works one out, it only adds
// them up per unit, never across units.
//
// Where a material goes:
//   its ARTICLE attribute          -> that article's banner; its table is its categories under the top (EVA)
//   no article, filed two deep     -> the first category is its banner (a store that files articles as categories)
//   no article otherwise           -> UNCLASSIFIED, last; still counted, never left off
//
// Owner, 3 Dec 2026: a REDUCER or EXPANDER is a part of its article, not an article: "FAST EXPENDER" is a row of FAST,
// written as the colour EXPANDER (after the real colours), however the store spelt it. And a stock that is not a shoe
// article at all (COMPOUND COLOR) is a plain table of its own at the end, not a big article.

export interface StockSheetRow {
  id: string;
  path: string[];
  colour: string;
  colourUrdu: string;
  /** The article attribute, or "" (local data before 2 Dec 2026 sends none, read as ""). */
  article: string;
  size: string;
  quantity: number;
  unitCode: string;
  /** A part of its article (REDUCER, EXPANDER) shown as a colour: written after the real colours. */
  part?: boolean;
}

export interface SheetTotal {
  unitCode: string;
  quantity: number;
}

/** One small table: "EVA" under its article. */
export interface SheetTable {
  title: string;
  rows: StockSheetRow[];
  totals: SheetTotal[];
}

/** An article's banner, its tables, and what the article holds in all of them. */
export interface SheetSection {
  banner: string;
  /** Not a shoe article (COMPOUND COLOR): a plain table at the end of the sheet, not a big article. */
  compact: boolean;
  tables: SheetTable[];
  totals: SheetTotal[];
}

export interface StockSheet {
  sections: SheetSection[];
  /** Each kind across every article (EVA, EVR), A to Z: they add up to the grand total. */
  kindTotals: Array<{ title: string; totals: SheetTotal[]; materials: number }>;
  totals: SheetTotal[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isRow = (value: unknown): value is Omit<StockSheetRow, "article"> & { article?: unknown } =>
  isRecord(value) &&
  typeof value.id === "string" &&
  Array.isArray(value.path) &&
  value.path.every((name) => typeof name === "string") &&
  typeof value.colour === "string" &&
  typeof value.colourUrdu === "string" &&
  (value.article === undefined || typeof value.article === "string") &&
  typeof value.size === "string" &&
  typeof value.quantity === "number" &&
  Number.isFinite(value.quantity) &&
  typeof value.unitCode === "string";

export type SheetReply = { ok: true; rows: StockSheetRow[] } | { ok: false; reason: string };

/** The main process's answer. Anything malformed is a failure: a sheet with rows missing would be printed and believed. */
export const parseStockSheetReply = (reply: unknown): SheetReply => {
  if (!isRecord(reply)) return { ok: false, reason: copy.kindStock.unreadable };
  if (reply.accepted !== true) return { ok: false, reason: typeof reply.reason === "string" ? reply.reason : copy.kindStock.unreadable };
  const { rows } = reply;
  if (!Array.isArray(rows) || !rows.every(isRow)) return { ok: false, reason: copy.kindStock.unreadable };
  return { ok: true, rows: rows.map((row) => ({ ...row, article: typeof row.article === "string" ? row.article : "" })) };
};

/** Adds quantities up per unit, never across units, in the order the units first appear. */
export const totalsByUnit = (rows: readonly StockSheetRow[]): SheetTotal[] => {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.unitCode, (totals.get(row.unitCode) ?? 0) + row.quantity);
  return Array.from(totals, ([unitCode, quantity]) => ({ unitCode, quantity }));
};

/** The last word of an article name that makes it a part of the article before it, as the store spells it. */
const ARTICLE_PARTS: ReadonlyArray<{ written: readonly string[]; shown: string }> = [
  { written: ["REDUCER", "REDUSER"], shown: "REDUCER" },
  { written: ["EXPANDER", "EXPENDER"], shown: "EXPANDER" },
];

/** A word in an article's name that makes it a stock of its own, drawn as a plain table at the end. */
const END_ARTICLE_WORDS: readonly string[] = ["COMPOUND"];

const wordsOf = (name: string): string[] => name.trim().toUpperCase().split(/\s+/).filter(Boolean);

/** "FAST EXPENDER" -> FAST and its EXPANDER; anything else is an article of its own. */
export const splitArticle = (article: string): { article: string; part: string | null } => {
  const words = wordsOf(article);
  const last = words.at(-1) ?? "";
  const part = ARTICLE_PARTS.find((candidate) => candidate.written.includes(last));
  return part && words.length > 1 ? { article: words.slice(0, -1).join(" "), part: part.shown } : { article: article.trim(), part: null };
};

const isEndArticle = (banner: string): boolean => wordsOf(banner).some((word) => END_ARTICLE_WORDS.includes(word));

/** A part's row as its article's row: the part written where the colour goes, before the colour it has. */
const asArticleRow = (row: StockSheetRow): StockSheetRow => {
  const { article, part } = splitArticle(row.article);
  if (part === null) return row;
  return { ...row, article, colour: [part, row.colour].filter(Boolean).join(" "), colourUrdu: "", part: true };
};

/** Where a row goes: its article's banner and its kind's table (see the head of the file). */
export const placeOf = (row: StockSheetRow, kindName: string): { banner: string; table: string; unclassified: boolean } => {
  const article = row.article.trim();
  if (article) return { banner: article, table: row.path.join(" — ") || kindName, unclassified: false };
  if (row.path.length >= 2) return { banner: row.path[0] ?? kindName, table: row.path.slice(1).join(" — "), unclassified: false };
  return { banner: copy.kindStock.sheetUnclassified, table: row.path.join(" — ") || kindName, unclassified: true };
};

const byName = (a: string, b: string): number => a.localeCompare(b, "en");
/** A colour's rows A to Z; a material with no colour after them. */
const byColourOnly = (a: StockSheetRow, b: StockSheetRow): number => (a.colour ? (b.colour ? byName(a.colour, b.colour) : -1) : b.colour ? 1 : 0);
/** Colours A to Z, then the article's parts (REDUCER, EXPANDER). */
export const byColour = (a: StockSheetRow, b: StockSheetRow): number => Number(Boolean(a.part)) - Number(Boolean(b.part)) || byColourOnly(a, b);

/** How a table's rows are ordered: by colour (dana), or by size (cartons, kindStock.ts compareSizeRows). */
export type RowOrder = (a: StockSheetRow, b: StockSheetRow) => number;

const tablesOf = (groups: Map<string, StockSheetRow[]>, order: RowOrder): SheetTable[] =>
  Array.from(groups)
    .sort(([a], [b]) => byName(a, b))
    .map(([title, rows]) => {
      const sorted = [...rows].sort(order);
      return { title, rows: sorted, totals: totalsByUnit(sorted) };
    });

/** Every kind's rows across every article, A to Z. */
const kindTotalsOf = (sections: readonly SheetSection[]): StockSheet["kindTotals"] => {
  const byKind = new Map<string, StockSheetRow[]>();
  for (const table of sections.flatMap((section) => section.tables)) byKind.set(table.title, [...(byKind.get(table.title) ?? []), ...table.rows]);
  return Array.from(byKind).sort(([a], [b]) => byName(a, b)).map(([title, rows]) => ({ title, totals: totalsByUnit(rows), materials: rows.length }));
};

/** Groups the store into article banners and kind tables, A to Z, UNCLASSIFIED last. Every row lands in exactly one table. */
export const buildStockSheet = (rows: readonly StockSheetRow[], kindName: string, order: RowOrder = byColour): StockSheet => {
  const sections = new Map<string, { unclassified: boolean; tables: Map<string, StockSheetRow[]> }>();
  for (const row of rows.map(asArticleRow)) {
    const place = placeOf(row, kindName);
    const section = sections.get(place.banner) ?? { unclassified: place.unclassified, tables: new Map<string, StockSheetRow[]>() };
    section.tables.set(place.table, [...(section.tables.get(place.table) ?? []), row]);
    sections.set(place.banner, section);
  }
  // Articles A to Z, then the plain tables at the end, then UNCLASSIFIED.
  const rank = (banner: string, unclassified: boolean): number => (unclassified ? 2 : isEndArticle(banner) ? 1 : 0);
  const ordered = Array.from(sections).sort(([a, x], [b, y]) => rank(a, x.unclassified) - rank(b, y.unclassified) || byName(a, b));
  const built = ordered.map(([banner, section]) => {
    const tables = tablesOf(section.tables, order);
    return { banner, compact: rank(banner, section.unclassified) === 1, tables, totals: totalsByUnit(tables.flatMap((table) => table.rows)) };
  });
  return { sections: built, kindTotals: kindTotalsOf(built), totals: totalsByUnit(rows) };
};

/**
 * The rows a search keeps (Dana Stock page, 17 Dec 2026): every word found in the article, the kind, the colour (English
 * or Urdu) or the size. The page builds the sheet from these rows, so every table and total on screen is the search's
 * own; the printed sheet is always the whole store.
 */
export const filterSheetRows = (rows: readonly StockSheetRow[], search: string, colours: ColorDictionary): StockSheetRow[] => {
  const words = search.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((row) => {
    const haystack = [row.article, ...row.path, row.colour, row.colourUrdu, colorToUrdu(row.colour, colours) ?? "", row.size].join(" ").toUpperCase();
    return words.every((word) => haystack.includes(word));
  });
};

/** The article heading a row is drawn under ("FAST EXPENDER" under FAST, no article under UNCLASSIFIED). */
export const sheetBannerOf = (row: StockSheetRow, kindName: string): string => placeOf(asArticleRow(row), kindName).banner;

/** One article's rows, for the Dana Stock page's article filter; "" keeps every row. */
export const filterSheetByArticle = (rows: readonly StockSheetRow[], article: string, kindName: string): StockSheetRow[] =>
  article === "" ? [...rows] : rows.filter((row) => sheetBannerOf(row, kindName) === article);

/** The colour as the store writes it on the sheet: the Urdu typed on the material, else the shared colour list's, else English. */
export const sheetColourName = (row: StockSheetRow, colours: ColorDictionary): string =>
  row.colourUrdu || colorToUrdu(row.colour, colours) || row.colour;
