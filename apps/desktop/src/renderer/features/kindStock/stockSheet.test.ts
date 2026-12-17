import { describe, expect, it } from "vitest";
import { buildColorDictionary } from "@erp/domain";
import { BRAND_PRINT_COLOURS } from "../../config/branding";
import { copy } from "../../config/copy";
import { buildStockSheet, filterSheetByArticle, filterSheetRows, parseStockSheetReply, sheetColourName, type StockSheetRow } from "./stockSheet";
import { buildStockSheetHtml, kindColumns } from "./stockSheetPrint";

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
  it("makes a banner per article in the data, A to Z, with UNCLASSIFIED last, and only the kinds each has (VOTS REDUCER is a row of VOTS)", () => {
    expect(titles(buildStockSheet(rows, "DANA"))).toEqual([
      ["FAST", ["EVA"]],
      ["SPECIAL", ["EVA", "EVR"]],
      ["VOTS", ["EVA"]],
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
    expect(sheet.kindTotals).toEqual([{ title: "EVA", totals: [{ unitCode: "BAG", quantity: 76 }], materials: 5 }, { title: "EVR", totals: [{ unitCode: "BAG", quantity: 55 }], materials: 2 }]);
    expect(sheet.totals).toEqual([{ unitCode: "BAG", quantity: 131 }]);
  });

  it("files a material with no article but two categories deep under its first category, and never adds two units", () => {
    const sheet = buildStockSheet([row({ article: "", path: ["LASTING", "EVA"], quantity: 3 }), row({ id: "k", article: "", path: [], quantity: 25, unitCode: "KG" })], "DANA");
    expect(titles(sheet)).toEqual([["LASTING", ["EVA"]], [copy.kindStock.sheetUnclassified, ["DANA"]]]);
    expect(sheet.totals).toEqual([{ unitCode: "BAG", quantity: 3 }, { unitCode: "KG", quantity: 25 }]);
  });

  // Owner, 3 Dec 2026: a reducer or expander is a row of its article, however it is spelt; COMPOUND a plain table at the end.
  it("writes a REDUCER or EXPANDER as a row of its article, after its colours, and puts COMPOUND COLOR after the articles", () => {
    const sheet = buildStockSheet([
      row({ id: "a", article: "FAST", colour: "SKIN", quantity: 72 }),
      row({ id: "b", article: "FAST EXPENDER", colour: "NATURAL", quantity: 5 }),
      row({ id: "c", article: "FAST REDUSER", colour: "", quantity: 7 }),
      row({ id: "d", article: "COMPOUND COLOR", colour: "BLACK", quantity: 281 }),
      row({ id: "e", article: "ZULU", colour: "RED", quantity: 1 }),
      row({ id: "f", article: "REDUCER", colour: "RED", quantity: 2 }), // a part alone is an article of its own
    ], "DANA");
    expect(sheet.sections.map((section) => [section.banner, section.compact])).toEqual([["FAST", false], ["REDUCER", false], ["ZULU", false], ["COMPOUND COLOR", true]]);
    expect(sheet.sections[0]?.tables[0]?.rows.map((r) => [r.colour, r.part ?? false])).toEqual([["SKIN", false], ["EXPANDER NATURAL", true], ["REDUCER", true]]);
    expect(sheet.sections[0]?.totals).toEqual([{ unitCode: "BAG", quantity: 84 }]);
    expect(sheet.totals).toEqual([{ unitCode: "BAG", quantity: 368 }]);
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
    expect(buildStockSheetHtml({ sheet: buildStockSheet([row({ colour: "" })], "DANA"), colours, takenAt: new Date() })).toContain(`<td class="colour blank">—</td>`);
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

  it("sets two articles side by side, COMPOUND COLOR as a plain table at the end, in the logo's blue", () => {
    const sheet = buildStockSheet([...rows, row({ id: "z", article: "COMPOUND COLOR", colour: "BLACK", quantity: 281 })], "DANA");
    const page = buildStockSheetHtml({ sheet, colours, takenAt: new Date() });
    expect(page.match(/<div class="pair[ "]/g)).toHaveLength(3); // FAST + SPECIAL, VOTS + ZETA NEW, UNCLASSIFIED + an empty place
    expect(page).toContain(`<div class="end-tables"><section class="compact">`);
    expect(page).not.toContain(`<div class="article-head">COMPOUND COLOR</div>`);
    expect(page.indexOf(`<section class="compact">`)).toBeGreaterThan(page.indexOf(`<div class="article-head">ZETA NEW</div>`));
    expect(page).toContain(BRAND_PRINT_COLOURS.blue);
    expect(page).not.toContain("#2f2f2f");
  });

  it("escapes names, and carries no button of its own (it prints from the in-app preview)", () => {
    const escaped = buildStockSheetHtml({ sheet: buildStockSheet([row({ article: "<b>X</b>" })], "DANA"), colours, takenAt: new Date() });
    expect(escaped).toContain("&lt;b&gt;X&lt;/b&gt;");
    expect(escaped).not.toContain("<button");
  });
});

describe("filterSheetByArticle", () => {
  it("keeps one article's rows, a part (VOTS REDUCER) with its article, and everything for none", () => {
    const ids = (article: string) => filterSheetByArticle(rows, article, "DANA").map((kept) => kept.id);
    expect(ids("")).toEqual(rows.map((kept) => kept.id));
    expect(ids("SPECIAL")).toEqual(["1", "2", "3"]);
    expect(ids("VOTS")).toEqual(["7"]);
    expect(ids(copy.kindStock.sheetUnclassified)).toEqual(["6"]);
  });
});

describe("filterSheetRows", () => {
  it("keeps the rows whose article, kind, colour (English or Urdu) or size hold every word; nothing typed keeps all", () => {
    const urdu = buildColorDictionary([{ englishName: "BLACK", urduName: "کالا" }]);
    const ids = (search: string) => filterSheetRows(rows, search, urdu).map((kept) => kept.id);
    expect(ids("")).toEqual(rows.map((kept) => kept.id));
    expect(ids("special")).toEqual(["1", "2", "3"]);
    expect(ids("special black")).toEqual(["1"]);
    expect(ids("evr")).toEqual(["2", "4"]);
    expect(ids("کالا")).toEqual(["1", "4"]);
    expect(ids("nothing like it")).toEqual([]);
  });
});
