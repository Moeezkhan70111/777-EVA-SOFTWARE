import { describe, expect, it } from "vitest";
import { buildColorDictionary } from "@erp/domain";
import { copy } from "../../config/copy";
import { buildStockSheet, parseStockSheetReply, sheetColourName, type StockSheetRow } from "./stockSheet";
import { buildStockSheetFailureHtml, buildStockSheetHtml, kindColumns } from "./stockSheetPrint";

// The Dana Stock Sheet (owner's paper sheet, 2 Dec 2026): a banner per ARTICLE found in the data, a table per kind
// (EVA, EVR) under it, every material exactly once, checked before it is believed (R25), never adding units together.
// No article, kind or colour is named in the code: these tests make up ones the store has never had.

const row = (overrides: Partial<StockSheetRow>): StockSheetRow => ({
  id: "i", path: ["EVA"], colour: "BLACK", colourUrdu: "", article: "SPECIAL", size: "", quantity: 0, unitCode: "BAG", ...overrides,
});

const rows = [
  row({ id: "1", path: ["EVA"], article: "SPECIAL", colour: "BLACK", quantity: 38 }),
  row({ id: "2", path: ["EVR"], article: "SPECIAL", colour: "NEVY", quantity: 48 }),
  row({ id: "3", path: ["EVA"], article: "SPECIAL", colour: "ALPHA RED", quantity: 5 }),
  row({ id: "4", path: ["EVR"], article: "ZETA NEW", colour: "BLACK", quantity: 7 }), // an article only in EVR, never seen before
  row({ id: "5", path: ["EVA"], article: "FAST", colour: "SKIN", quantity: 0 }), // EVA only, empty
  row({ id: "6", path: ["EVA"], article: "", colour: "MIX", quantity: 31 }), // no article
  row({ id: "7", path: ["EVA"], article: "VOTS REDUCER", colour: "", quantity: 2 }), // no colour
];

const titles = (sheet: ReturnType<typeof buildStockSheet>) => sheet.sections.map((section) => [section.banner, section.tables.map((table) => table.title)]);

describe("buildStockSheet", () => {
  it("makes a banner per article in the data, A to Z, with UNCLASSIFIED last, and only the kinds each has", () => {
    expect(titles(buildStockSheet(rows, "DANA"))).toEqual([
      ["FAST", ["EVA"]],
      ["SPECIAL", ["EVA", "EVR"]],
      ["VOTS REDUCER", ["EVA"]],
      ["ZETA NEW", ["EVR"]],
      [copy.kindStock.sheetUnclassified, ["EVA"]],
    ]);
  });

  it("puts every material in exactly one table, colours A to Z, and the totals reconcile", () => {
    const sheet = buildStockSheet(rows, "DANA");
    const placed = sheet.sections.flatMap((section) => section.tables.flatMap((table) => table.rows.map((r) => r.id)));
    expect([...placed].sort()).toEqual(rows.map((r) => r.id).sort());
    const special = sheet.sections.find((section) => section.banner === "SPECIAL");
    expect(special?.tables[0]?.rows.map((r) => r.colour)).toEqual(["ALPHA RED", "BLACK"]);
    expect(special?.tables.map((table) => table.totals)).toEqual([[{ unitCode: "BAG", quantity: 43 }], [{ unitCode: "BAG", quantity: 48 }]]);
    expect(special?.totals).toEqual([{ unitCode: "BAG", quantity: 91 }]);
    expect(sheet.kindTotals).toEqual([{ title: "EVA", totals: [{ unitCode: "BAG", quantity: 76 }] }, { title: "EVR", totals: [{ unitCode: "BAG", quantity: 55 }] }]);
    expect(sheet.totals).toEqual([{ unitCode: "BAG", quantity: 131 }]);
  });

  it("files a material with no article but two categories deep under its first category, and never adds two units", () => {
    const sheet = buildStockSheet([row({ article: "", path: ["LASTING", "EVA"], quantity: 3 }), row({ id: "k", article: "", path: [], quantity: 25, unitCode: "KG" })], "DANA");
    expect(titles(sheet)).toEqual([["LASTING", ["EVA"]], [copy.kindStock.sheetUnclassified, ["DANA"]]]);
    expect(sheet.totals).toEqual([{ unitCode: "BAG", quantity: 3 }, { unitCode: "KG", quantity: 25 }]);
  });
});

describe("parseStockSheetReply", () => {
  it("accepts a well-formed reply, reads a missing article as none, and refuses anything else", () => {
    expect(parseStockSheetReply({ accepted: true, kind: "DANA", rows })).toEqual({ ok: true, rows });
    const { article: _dropped, ...older } = rows[0] as StockSheetRow;
    expect(parseStockSheetReply({ accepted: true, rows: [older] })).toEqual({ ok: true, rows: [{ ...older, article: "" }] });
    expect(parseStockSheetReply({ accepted: false, reason: "No permission" })).toEqual({ ok: false, reason: "No permission" });
    expect(parseStockSheetReply({ accepted: true, rows: [{ ...rows[0], quantity: "40" }] }).ok).toBe(false);
    expect(parseStockSheetReply(null).ok).toBe(false);
  });
});

describe("the sheet on paper", () => {
  const colours = buildColorDictionary([{ englishName: "BLACK", urduName: "سیاہ" }]);
  const html = buildStockSheetHtml({ sheet: buildStockSheet(rows, "DANA"), colours, takenAt: new Date("2026-12-02T08:00:00Z") });

  it("writes colours in Urdu: the material's own first, then the colour list, else English", () => {
    expect(sheetColourName(row({ colourUrdu: "کالا" }), colours)).toBe("کالا");
    expect(sheetColourName(row({}), colours)).toBe("سیاہ");
    expect(sheetColourName(row({ colour: "ZEBRA" }), colours)).toBe("ZEBRA");
  });

  // Owner, 2 Dec 2026: the company logo, centred headings, a big heading per article with EVA and EVR side by side under
  // it, each with its own table, the kind never written beside the colours; no size column.
  it("carries the logo, the title and date in a head every page repeats, a heading per article, its kinds, and the grand total", () => {
    const withLogo = buildStockSheetHtml({ sheet: buildStockSheet(rows, "DANA"), colours, takenAt: new Date(), logoDataUrl: "data:image/png;base64,AAAA" });
    expect(withLogo).toContain(`<img src="data:image/png;base64,AAAA"`);
    for (const text of ["DANA STOCK SHEET", "02 Dec 2026", "<thead><tr><td>", `<div class="article-head">SPECIAL</div>`, `<div class="article-head">ZETA NEW</div>`, `<div class="kind-head">EVA</div>`, `<div class="kind-head">EVR</div>`, "رنگ", "تعداد", "سیاہ", ">TOTAL<", ">131<", ">43<", copy.kindStock.sheetUnclassified]) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain("SPECIAL EVA");
    expect(html).not.toContain("سائز");
    expect(html).not.toContain(" BAG");
    expect(html).not.toContain("print-actions\"><button");
  });

  it("leaves an empty count blank, shows a dash for no colour, and writes a size after the colour when there is one", () => {
    expect(html).toContain(`<td class="colour blank">—</td>`);
    const withSize = buildStockSheetHtml({ sheet: buildStockSheet([row({ size: "1.65", quantity: 0 })], "DANA"), colours, takenAt: new Date() });
    expect(withSize).toContain(`سیاہ<span class="size">1.65</span></td><td class="qty"></td>`);
  });

  it("puts each kind in its own column under every article, empty where the article has none of it", () => {
    const sheet = buildStockSheet(rows, "DANA");
    const titles = (article: string) => kindColumns(sheet.sections.find((section) => section.banner === article)!, ["EVA", "EVR"]).map((table) => table?.title ?? null);
    expect(titles("SPECIAL")).toEqual(["EVA", "EVR"]);
    expect(titles("ZETA NEW")).toEqual([null, "EVR"]);
    expect(titles("FAST")).toEqual(["EVA", null]);
  });

  it("escapes names, offers the print button only in the print window, and says why when the stock could not be read", () => {
    const escaped = buildStockSheetHtml({ sheet: buildStockSheet([row({ article: "<b>X</b>" })], "DANA"), colours, takenAt: new Date(), printButton: true });
    expect(escaped).toContain("&lt;b&gt;X&lt;/b&gt;");
    expect(escaped).toContain("print-actions");
    expect(buildStockSheetFailureHtml("No permission")).toContain("No permission");
  });
});
