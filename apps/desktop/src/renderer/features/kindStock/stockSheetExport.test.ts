import { describe, expect, it } from "vitest";
import { STOCK_KIND, buildColorDictionary } from "@erp/domain";
import { copy } from "../../config/copy";
import { cartonStockCsv } from "../cartonStock/cartonStockExport";
import { KIND_STOCK_TEXT, buildKindSheet } from "./kindStock";
import type { StockSheetRow } from "./stockSheet";
import { stockSheetCsv } from "./stockSheetExport";

// The Excel downloads (owner, 1 Jan 2027): every material once, under its article and kind, with the sheet's totals;
// Carton Stock in dozens, leaving out what holds nothing.

const row = (id: string, overrides: Partial<StockSheetRow>): StockSheetRow => ({
  id, path: ["EVA"], colour: "BLACK", colourUrdu: "", article: "VOTS", size: "", quantity: 1, unitCode: "BAG", ...overrides,
});
const takenAt = new Date("2027-01-01T08:00:00Z");
const text = copy.stockExport;

describe("Dana Stock as Excel", () => {
  it("is a line per material with its Urdu colour, then the total per unit", () => {
    const layout = KIND_STOCK_TEXT[STOCK_KIND.DANA];
    const sheet = buildKindSheet([row("1", { quantity: 5 }), row("2", { path: ["EVR"], colour: "RED", colourUrdu: "لال", quantity: 3 })], layout);
    const csv = stockSheetCsv(sheet, layout, buildColorDictionary([]), takenAt);
    expect(csv.preamble?.[0]).toBe(copy.kindStock.sheetTitle);
    expect(csv.headers).toEqual([text.article, text.kind, text.colour, text.colourUrdu, text.size, text.quantity, text.unit]);
    expect(csv.rows).toEqual([
      ["VOTS", "EVA", "BLACK", "", "", 5, "BAG"],
      ["VOTS", "EVR", "RED", "لال", "", 3, "BAG"],
      [text.total, "", "", "", "", 8, "BAG"],
    ]);
  });
});

describe("Khaali Carton as Excel", () => {
  it("is a line per article and size, in the store's size order", () => {
    const layout = KIND_STOCK_TEXT[STOCK_KIND.EMPTY_CARTON];
    const carton = (id: string, size: string, quantity: number) => row(id, { path: [], article: "AIRMAX", colour: size, quantity, unitCode: "BUNDLE" });
    const csv = stockSheetCsv(buildKindSheet([carton("1", "4/6", 6), carton("2", "7/10", 10)], layout), layout, buildColorDictionary([]), takenAt);
    expect(csv.preamble?.[0]).toBe(copy.kindStock.cartonSheetTitle);
    expect(csv.headers).toEqual([text.article, text.kind, text.size, text.quantity, text.unit]);
    expect(csv.rows).toEqual([
      ["AIRMAX", copy.kindStock.cartonTableName, "7/10", 10, "BUNDLE"],
      ["AIRMAX", copy.kindStock.cartonTableName, "4/6", 6, "BUNDLE"],
      [text.total, "", "", 16, "BUNDLE"],
    ]);
  });
});

describe("Carton Stock as Excel", () => {
  it("is a line per article, size and colour holding cartons, in dozens, then the total", () => {
    const csv = cartonStockCsv({
      totalCartons: 36,
      articles: [{ key: "k", article: "SK12", colours: ["BLACK", "NAVY"], colourTotals: [24, 12], total: 36,
        rows: [{ key: "a", size: "7/10", quantities: [24, 0], total: 24 }, { key: "b", size: "4/6", quantities: [0, 12], total: 12 }] }],
    }, ["Factory"], takenAt);
    expect(csv.headers).toEqual([text.article, text.size, text.colour, text.dozens]);
    // 2 cartons are a dozen: 24 cartons are 12 dozen.
    expect(csv.rows).toEqual([["SK12", "7/10", "BLACK", 12], ["SK12", "4/6", "NAVY", 6], [text.total, "", "", 18]]);
  });
});
