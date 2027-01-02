import { compareSizeRows, type KindSheetLayout } from "./kindStock";
import { byColour, type SheetSection, type SheetTotal, type StockSheet, type StockSheetRow } from "./stockSheet";

// THE SHEET AS THE STORE'S OWN PDFs LAY IT OUT (owner, 2 Jan 2027: their Dana, Khaali Carton, Dye and Chemical sheets are
// the look for every stock sheet). One table per article: a row per colour (or size), a column per kind, then its totals.
//
//   ██████████████ FAST ██████████████        ██████ SKECHERS ██████
//   COLOUR        EVA        EVR              SIZE        IN STORE
//   BLACK       46 BAG     36 BAG             1/3        223 BUNDLE
//   NAVY        27 BAG        —               ██ GROUP TOTAL: 589 BUNDLE ██
//   ██ TABLE TOTAL ██ 211 BAG ██ 160 BAG ██
//
// Only the arrangement is made here; the figures stay the sheet's own (stockSheet.ts), so screen and paper agree.

/** One row of an article's table: the row's name (from its first material) and what each kind column holds. */
export interface GroupRow {
  key: string;
  row: StockSheetRow;
  cells: Array<StockSheetRow | null>;
}

export interface SheetGroup {
  title: string;
  /** The kind columns (EVA, EVR), the same across every article; one column when the sheet has one kind. */
  columns: string[];
  rows: GroupRow[];
  /** Each column's total, in the columns' order. */
  columnTotals: SheetTotal[][];
  totals: SheetTotal[];
}

/** The same colour and size, or the same part (REDUCER), is one row across the kinds. */
const rowKey = (row: StockSheetRow): string => `${row.part ? "part" : "colour"}|${row.colour}|${row.size}`;

const groupOf = (section: SheetSection, columns: readonly string[], order: (a: StockSheetRow, b: StockSheetRow) => number): SheetGroup => {
  const byKey = new Map<string, GroupRow>();
  columns.forEach((column, index) => {
    const table = section.tables.find((candidate) => candidate.title === column);
    for (const row of table?.rows ?? []) {
      const key = rowKey(row);
      const found = byKey.get(key) ?? { key, row, cells: columns.map(() => null) };
      found.cells[index] = row;
      byKey.set(key, found);
    }
  });
  const columnTotals = columns.map((column) => section.tables.find((table) => table.title === column)?.totals ?? []);
  return { title: section.banner, columns: [...columns], rows: Array.from(byKey.values()).sort((a, b) => order(a.row, b.row)), columnTotals, totals: section.totals };
};

/**
 * Every article's table, then the plain stocks (COMPOUND COLOR), each with its own kinds as columns. An article's
 * columns are the whole sheet's kinds, so EVA is always in the same place.
 */
export const sheetGroups = (sheet: StockSheet, layout: KindSheetLayout): SheetGroup[] => {
  const order = layout.rowsAreSizes ? compareSizeRows : byColour;
  const kinds = sheet.kindTotals.map((kind) => kind.title);
  const articles = sheet.sections.filter((section) => !section.compact).map((section) => groupOf(section, kinds, order));
  const plain = sheet.sections.filter((section) => section.compact).map((section) => groupOf(section, section.tables.map((table) => table.title), order));
  return [...articles, ...plain];
};
