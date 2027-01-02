import { describe, expect, it } from "vitest";
import { STOCK_KIND, buildColorDictionary } from "@erp/domain";
import { copy } from "../../config/copy";
import { KIND_STOCK_TEXT, buildKindSheet } from "./kindStock";
import type { StockSheetRow } from "./stockSheet";
import { buildStockSheetHtml } from "./stockSheetPrint";

// Khaali Carton (owner, 1 Jan 2027): the empty cartons drawn as the Dana Stock Sheet is, a banner per article and a
// row per size. The store files a carton's size where a dana's colour goes (no colour attribute), so the sheet reads
// that column as a size: in the store's size order, in English, headed with the size.

const layout = KIND_STOCK_TEXT[STOCK_KIND.EMPTY_CARTON];
const carton = (id: string, article: string, size: string, quantity: number): StockSheetRow => ({
  id, path: [], colour: size, colourUrdu: "", article, size: "", quantity, unitCode: "BUNDLE",
});
const rows = [
  carton("1", "AIRMAX", "1/3", 4),
  carton("2", "AIRMAX", "7/10", 10),
  carton("3", "AIRMAX", "4/6", 6),
  carton("4", "AIRMAX", "10/12", 2),
  carton("5", "DC1", "6/9 LADIES", 3),
];

describe("the Khaali Carton sheet", () => {
  it("is a banner per article with one CARTON table, its sizes in the store's order", () => {
    const sheet = buildKindSheet(rows, layout);
    expect(sheet.sections.map((section) => section.banner)).toEqual(["AIRMAX", "DC1"]);
    const [airmax] = sheet.sections;
    expect(airmax?.tables.map((table) => table.title)).toEqual([copy.kindStock.cartonTableName]);
    expect(airmax?.tables[0]?.rows.map((row) => row.colour)).toEqual(["10/12", "7/10", "4/6", "1/3"]);
    expect(sheet.totals).toEqual([{ unitCode: "BUNDLE", quantity: 25 }]);
  });

  it("prints under its own title, headed with the size, the sizes in English", () => {
    const html = buildStockSheetHtml({ sheet: buildKindSheet(rows, layout), colours: buildColorDictionary([]), takenAt: new Date("2027-01-01T08:00:00Z"), layout });
    expect(html).toContain(copy.kindStock.cartonSheetTitle);
    expect(html).not.toContain(copy.kindStock.sheetTitle);
    expect(html).toContain(`>${copy.kindStock.sheetSize}<`);
    expect(html).toContain(`<td class="name">7/<wbr>10</td>`);
    expect(html).toContain(`<th>${copy.kindStock.sheetQuantity}</th>`);
    expect(html).toContain(copy.kindStock.sheetGroupTotal("22 BUNDLE"));
    expect(html).toContain(`<div class="groups two">`);
  });

  it("leaves Dana's sheet as it was: colours in Urdu under the colour heading", () => {
    const dana = KIND_STOCK_TEXT[STOCK_KIND.DANA];
    const html = buildStockSheetHtml({ sheet: buildKindSheet([{ ...carton("9", "VOTS", "BLACK", 5), path: ["EVA"] }], dana), colours: buildColorDictionary([]), takenAt: new Date() });
    expect(html).toContain(copy.kindStock.sheetTitle);
    expect(html).toContain(`>${copy.kindStock.sheetColour}<`);
    expect(html).toContain(`class="name ur"`);
  });
});
