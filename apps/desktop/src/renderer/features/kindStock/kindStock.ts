import { STOCK_KIND, compareSizes, type ColorDictionary, type StockKind } from "@erp/domain";
import { copy } from "../../config/copy";
import { formatQuantity } from "../rawMaterial/rawMaterial";
import { buildStockSheet, sheetColourName, type StockSheet, type StockSheetRow } from "./stockSheet";

// The words on each kind's stock page, and a balance as the store says it. The sheet it shows is read and checked in
// stockSheet.ts (R25).

/** "1,200 DOZEN": a balance as the store says it. */
export const quantityLabel = (quantity: number, unitCode: string): string =>
  `${Number(formatQuantity(quantity)).toLocaleString()} ${unitCode}`.trim();

/** How one kind's sheet reads: its words, and what its rows are. */
export interface KindSheetLayout {
  title: string;
  emptyTitle: string;
  emptyHint: string;
  search: string;
  /** The printed sheet's heading. */
  sheetTitle: string;
  /** A table's name when its materials sit straight in the kind's category (DANA's are always filed under EVA, EVR). */
  tableName: string;
  /** The first column's heading: the colour (dana), or the size (cartons). */
  rowHeading: string;
  /** Cartons (owner, 1 Jan 2027): a row is a size, in the store's size order, written in English; dana's is a colour in Urdu. */
  rowsAreSizes: boolean;
}

const text = copy.kindStock;

/** Dana's sheet, and the one every kind reads as unless it says otherwise. */
const DANA_LAYOUT: KindSheetLayout = {
  title: copy.nav.items.danaStock.label,
  emptyTitle: text.danaEmptyTitle,
  emptyHint: text.danaEmptyHint,
  search: text.search,
  sheetTitle: text.sheetTitle,
  tableName: STOCK_KIND.DANA,
  rowHeading: text.sheetColour,
  rowsAreSizes: false,
};

export const KIND_STOCK_TEXT: Record<StockKind, KindSheetLayout> = {
  [STOCK_KIND.UPPER]: { ...DANA_LAYOUT, title: copy.nav.items.upperStock.label, emptyTitle: text.upperEmptyTitle, emptyHint: text.upperEmptyHint, tableName: STOCK_KIND.UPPER },
  [STOCK_KIND.DANA]: DANA_LAYOUT,
  [STOCK_KIND.EMPTY_CARTON]: {
    title: copy.nav.items.emptyCarton.label,
    emptyTitle: text.cartonEmptyTitle,
    emptyHint: text.cartonEmptyHint,
    search: text.cartonSearch,
    sheetTitle: text.cartonSheetTitle,
    tableName: text.cartonTableName,
    rowHeading: text.sheetSize,
    rowsAreSizes: true,
  },
};

/** The default layout, for callers that draw Dana's sheet without naming a kind. */
export const DEFAULT_SHEET_LAYOUT = DANA_LAYOUT;

/** A carton sheet's rows in the store's size order (10/12, 7/10, 4/6, 1/3, then by number). */
export const compareSizeRows = (a: { colour: string }, b: { colour: string }): number => compareSizes(a.colour, b.colour);

/** A row's name on the sheet: a carton's size as the store wrote it, a dana's colour in Urdu (sheetColourName). */
export const sheetRowName = (row: StockSheetRow, colours: ColorDictionary, layout: KindSheetLayout): string =>
  layout.rowsAreSizes ? row.colour : sheetColourName(row, colours);

/** One kind's whole sheet, grouped and ordered as that kind reads. */
export const buildKindSheet = (rows: readonly StockSheetRow[], layout: KindSheetLayout): StockSheet =>
  layout.rowsAreSizes ? buildStockSheet(rows, layout.tableName, compareSizeRows) : buildStockSheet(rows, layout.tableName);
