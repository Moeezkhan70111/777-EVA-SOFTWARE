import { describe, expect, it } from "vitest";
import { cartonsToDozens } from "@erp/domain";
import { buildStockGrid, rowKeyOf } from "../../utils/gatepassGrid";
import type { GatepassStockRow } from "../../types/desktopApi";
import { articleRowKeys, buildDraft, buildDraftFromDocument, checkQuantity, createBlocker, dozensText, groupArticles, inEnteredOrder, listArticleOptions } from "./gatepassDraft";

// SK6 in two sizes and three colours, SK12 in one size, one colour — out of order on
// purpose, so the draft's own ordering is what is asserted. RED 7/10 carries a reservation
// (Current 120, Reserved 20, Reflected 100) and NAVY 4/6 is fully reserved.
const stockRow = (productVariantId: string, article: string, color: string, size: string, storeQuantity: number, reservedQuantity = 0): GatepassStockRow => ({
  productVariantId,
  article,
  color,
  size,
  groupName: null,
  storeQuantity,
  reservedQuantity,
  reflectedQuantity: storeQuantity - reservedQuantity,
});

const STOCK: GatepassStockRow[] = [
  stockRow("v-sk12-black-46", "SK12", "BLACK", "4/6", 40),
  stockRow("v-sk6-red-710", "SK6", "RED", "7/10", 120, 20),
  stockRow("v-sk6-red-46", "SK6", "RED", "4/6", 50),
  stockRow("v-sk6-blue-710", "SK6", "BLUE", "7/10", 80),
  stockRow("v-sk6-navy-46", "SK6", "NAVY", "4/6", 15, 15),
  stockRow("v-sk6-green-710", "SK6", "GREEN", "7/10", 0),
];

const grid = buildStockGrid(STOCK);
const SK6_710 = rowKeyOf("SK6", "7/10");
const SK6_46 = rowKeyOf("SK6", "4/6");
const SK12_46 = rowKeyOf("SK12", "4/6");

describe("checkQuantity", () => {
  // Owner, 23 Nov 2026: the desk types DOZENS; the value is the cartons that are stored (1 dozen = 2 cartons).
  // A gatepass of SK46 11/13 BLACKGREY 5 is 5 dozen: 10 cartons, billed as 5 dozen.
  it("reads dozens and gives cartons: 5 is 10 cartons, a half dozen is one carton", () => {
    expect(checkQuantity("")).toEqual({ value: 0, error: null });
    expect(checkQuantity("0")).toEqual({ value: 0, error: null });
    expect(checkQuantity("5")).toEqual({ value: 10, error: null });
    expect(checkQuantity(" 7 ")).toEqual({ value: 14, error: null });
    expect(checkQuantity("2.5")).toEqual({ value: 5, error: null });
    expect(checkQuantity("0.5")).toEqual({ value: 1, error: null });
  });

  it("refuses text, negatives and anything smaller than half a dozen, and allows more than the store holds", () => {
    expect(checkQuantity("abc").error).toMatch(/in dozens/i);
    expect(checkQuantity("-1").error).toMatch(/negative/i);
    expect(checkQuantity("2.25").error).toMatch(/halves/i);
    expect(checkQuantity("0.3").error).toMatch(/halves/i);
    // Owner, 12 Nov 2026: a gatepass may take more than the store holds; production makes it up later.
    expect(checkQuantity("11")).toEqual({ value: 22, error: null });
  });

  it("writes cartons back as the dozens they are", () => {
    expect([dozensText(10), dozensText(5), dozensText(1), dozensText(0)]).toEqual(["5", "2.5", "0.5", "0"]);
    expect(checkQuantity(dozensText(7)).value).toBe(7);
  });
});

describe("the owner's case, 23 Nov 2026", () => {
  it("a gatepass of SK46 11/13 BLACKGREY 5 is 5 dozen: 10 cartons leave stock and the bill says 5 dozen", () => {
    const sk46 = buildStockGrid([stockRow("v-sk46-bg-1113", "SK46", "BLACKGREY", "11/13", 0)]);
    const draft = buildDraft(sk46, [rowKeyOf("SK46", "11/13")], { "v-sk46-bg-1113": "5" });
    // What is stored and leaves stock: 10 cartons, so In Store goes to -10 cartons, which is -5 dozen.
    expect(draft.lines).toEqual([{ productVariantId: "v-sk46-bg-1113", quantity: 10, reflectedStockSeen: 0 }]);
    expect(draft.articles[0].colours[0].after).toBe(-10);
    expect(cartonsToDozens(draft.articles[0].colours[0].after)).toBe(-5);
    // The bill folds the gatepass's cartons into dozens the same way (sales.ts gatepassBillQuantities).
    expect(cartonsToDozens(draft.lines[0].quantity)).toBe(5);
    expect(dozensText(draft.total)).toBe("5");
  });
});

describe("buildStockGrid", () => {
  it("keeps Current Stock, Reserved and Reflected Stock apart per colour, caps the input at Reflected Stock, and keeps a fully reserved colour on the grid", () => {
    const red = grid.rows.find((r) => r.key === SK6_710)!.cells.RED;
    expect(red).toEqual({ productVariantId: "v-sk6-red-710", currentStock: 120, reserved: 20, reflected: 100, available: 100 });
    const navy = grid.rows.find((r) => r.key === SK6_46)!.cells.NAVY;
    expect(navy).toEqual({ productVariantId: "v-sk6-navy-46", currentStock: 15, reserved: 15, reflected: 0, available: 0 });
    // Nothing physically In Store: on the grid all the same, so it can go on a gatepass (owner, 12 Nov 2026).
    expect(grid.rows.find((r) => r.key === SK6_710)!.cells.GREEN).toEqual({ productVariantId: "v-sk6-green-710", currentStock: 0, reserved: 0, reflected: 0, available: 0 });
    // Over-committed (a free move-out took stock a gatepass still owes): the input allows nothing, the figure stays honest.
    const over = buildStockGrid([stockRow("v-x", "SK6", "RED", "7/10", 2, 3)]).rows[0].cells.RED;
    expect(over).toMatchObject({ currentStock: 2, reserved: 3, reflected: -1, available: 0 });
  });
});

describe("buildDraft", () => {
  it("keeps articles in the order they were added, colours in natural order, and keeps colours with no store stock", () => {
    const draft = buildDraft(grid, [SK12_46, SK6_710], {});
    expect(draft.articles.map((a) => a.key)).toEqual([SK12_46, SK6_710]);
    expect(draft.articles[1].colours.map((c) => [c.colour, c.currentStock, c.reserved, c.reflected, c.available])).toEqual([
      ["BLUE", 80, 0, 80, 80],
      ["GREEN", 0, 0, 0, 0],
      ["RED", 120, 20, 100, 100],
    ]);
    expect(draft.total).toBe(0);
    expect(draft.lines).toEqual([]);
  });

  it("adds up per article and overall, counts only colours with cartons, and sends lines in document order with the Reflected Stock seen", () => {
    const draft = buildDraft(grid, [SK12_46, SK6_710, SK6_46], {
      // Typed in dozens; every figure below is the cartons stored.
      "v-sk6-red-710": "25",
      "v-sk6-blue-710": "10",
      "v-sk12-black-46": "2.5",
      "v-sk6-red-46": "0",
    });
    const sk6 = draft.articles.find((a) => a.key === SK6_710)!;
    expect(sk6.total).toBe(70);
    expect(sk6.selectedCount).toBe(2);
    expect(draft.articles.find((a) => a.key === SK6_46)!.total).toBe(0);
    expect(draft.articleCount).toBe(2);
    expect(draft.colourCount).toBe(3);
    expect(draft.total).toBe(75);
    expect(draft.errorCount).toBe(0);
    // Articles as they were entered (SK12 before SK6, owner 23 Dec 2026), then size, then colour.
    expect(draft.lines).toEqual([
      { productVariantId: "v-sk12-black-46", quantity: 5, reflectedStockSeen: 40 },
      { productVariantId: "v-sk6-blue-710", quantity: 20, reflectedStockSeen: 80 },
      { productVariantId: "v-sk6-red-710", quantity: 50, reflectedStockSeen: 100 },
    ]);
  });

  it("allows more than the store holds, sends it, and says what the In Store figure will be (owner, 12 Nov 2026)", () => {
    // RED 7/10: 120 In Store (20 of them reserved). 121 goes on the gatepass and takes In Store to -1,
    // the figure Carton Stock will show.
    const draft = buildDraft(grid, [SK6_710], { "v-sk6-red-710": "60.5", "v-sk6-blue-710": "5" });
    const red = draft.articles[0].colours.find((c) => c.colour === "RED")!;
    expect(red.check).toEqual({ value: 121, error: null });
    expect(red.after).toBe(-1);
    expect(draft.articles[0].colours.find((c) => c.colour === "BLUE")!.after).toBe(70);
    expect(draft.errorCount).toBe(0);
    expect(draft.total).toBe(131);
    expect(draft.lines).toEqual([
      { productVariantId: "v-sk6-blue-710", quantity: 10, reflectedStockSeen: 80 },
      { productVariantId: "v-sk6-red-710", quantity: 121, reflectedStockSeen: 100 },
    ]);
    // Exactly what is In Store leaves it at 0.
    expect(buildDraft(grid, [SK6_710], { "v-sk6-red-710": "60" }).articles[0].colours.find((c) => c.colour === "RED")!.after).toBe(0);
    // A fully reserved colour can take cartons too, and goes below zero past what it holds.
    const navy = buildDraft(grid, [SK6_46], { "v-sk6-navy-46": "8" }).articles[0].colours.find((c) => c.colour === "NAVY")!;
    expect([navy.check.error, navy.after]).toEqual([null, -1]);
    // A colour with nothing In Store goes below zero by every carton.
    expect(buildDraft(grid, [SK6_710], { "v-sk6-green-710": "1.5" }).articles[0].colours.find((c) => c.colour === "GREEN")!.after).toBe(-3);
  });

  it("ignores an added key the store no longer holds", () => {
    const draft = buildDraft(grid, [rowKeyOf("SK99", "1/2")], {});
    expect(draft.articles).toEqual([]);
  });
});

describe("createBlocker", () => {
  it("wants a party, then no errors, then at least one line", () => {
    const empty = buildDraft(grid, [SK6_710], {});
    expect(createBlocker(empty, "")).toBe("Select a party first.");
    expect(createBlocker(empty, "p-1")).toBe("Add an article and enter at least one quantity.");
    const bad = buildDraft(grid, [SK6_710], { "v-sk6-red-710": "1.25" });
    expect(createBlocker(bad, "p-1")).toBe("Fix the highlighted quantities first.");
    // More than the store holds is not an error: it blocks nothing (owner, 12 Nov 2026).
    expect(createBlocker(buildDraft(grid, [SK6_710], { "v-sk6-red-710": "999" }), "p-1")).toBeNull();
    const good = buildDraft(grid, [SK6_710], { "v-sk6-red-710": "1" });
    expect(createBlocker(good, "p-1")).toBeNull();
  });
});

describe("one article, every size at once (owner, 25 Nov 2026)", () => {
  it("offers each article once, not each article + size", () => {
    expect(listArticleOptions(grid)).toEqual([
      { id: "SK6", label: "SK6" },
      { id: "SK12", label: "SK12" },
    ]);
  });

  it("puts every size of a picked article on the draft, article by article", () => {
    expect(articleRowKeys(grid, ["SK12", "SK6"])).toEqual([SK12_46, SK6_46, SK6_710]);
  });

  it("gathers the sizes back into one card per article: sizes in order, every colour of any size, its totals", () => {
    const draft = buildDraft(grid, articleRowKeys(grid, ["SK6"]), { "v-sk6-red-710": "5", "v-sk6-navy-46": "1" });
    const [sk6] = groupArticles(draft.articles);
    expect(sk6?.article).toBe("SK6");
    expect(sk6?.sizes.map((entry) => entry.size)).toEqual(["4/6", "7/10"]);
    // NAVY is made only in 4/6, BLUE and GREEN only in 7/10: all are columns; a size without one shows no box there.
    expect(sk6?.colours).toEqual(["BLUE", "GREEN", "NAVY", "RED"]);
    expect([sk6?.selectedCount, sk6?.total]).toEqual([2, 12]);
  });
});

describe("buildDraftFromDocument", () => {
  it("shows a stored document in the draft's shape: article + size cards, colours in natural order, stock at creation, move-out progress, no errors", () => {
    const draft = buildDraftFromDocument({
      lines: [
        { id: "l1", lineNo: 1, productVariantId: "v-sk12-black-46", groupName: null, article: "SK12", color: "BLACK", size: "4/6", quantity: 30, storeQuantityAtCreation: 40, dispatchedFromStoreQuantity: 0, issuedDirectlyQuantity: 0, outstandingQuantity: 30 },
        { id: "l2", lineNo: 2, productVariantId: "v-sk6-red-710", groupName: null, article: "SK6", color: "RED", size: "7/10", quantity: 50, storeQuantityAtCreation: 120, dispatchedFromStoreQuantity: 50, issuedDirectlyQuantity: 0, outstandingQuantity: 0 },
        { id: "l3", lineNo: 3, productVariantId: "v-sk6-blue-710", groupName: null, article: "SK6", color: "BLUE", size: "7/10", quantity: 20, storeQuantityAtCreation: 80, dispatchedFromStoreQuantity: 5, issuedDirectlyQuantity: 0, outstandingQuantity: 15 },
      ],
    });
    // In the stored line order (SK12 was entered first), never A to Z.
    expect(draft.articles.map((a) => [a.key, a.total, a.selectedCount])).toEqual([
      [SK12_46, 30, 1],
      [SK6_710, 70, 2],
    ]);
    expect(draft.articles[1].colours.map((c) => [c.colour, c.currentStock, c.text, c.check, c.progress])).toEqual([
      // The stored 20 cartons read as the 10 dozen they are.
      ["BLUE", 80, "10", { value: 20, error: null }, { dispatchedFromStore: 5, issuedDirectly: 0, outstanding: 15 }],
      ["RED", 120, "25", { value: 50, error: null }, { dispatchedFromStore: 50, issuedDirectly: 0, outstanding: 0 }],
    ]);
    expect(draft.total).toBe(100);
    expect(draft.articleCount).toBe(2);
    expect(draft.colourCount).toBe(3);
    expect(draft.errorCount).toBe(0);
  });
});

describe("inEnteredOrder (owner, 23 Dec 2026: the bill follows the order the articles were entered)", () => {
  it("keeps HR1, HR4, HR5, HR2 as entered, with each article's sizes in size order", () => {
    const entries = [
      { article: "HR1", size: "7/10" }, { article: "HR1", size: "4/6" },
      { article: "HR4", size: "4/6" }, { article: "HR5", size: "4/6" },
      { article: "HR2", size: "7/10" }, { article: "HR2", size: "4/6" },
    ];
    expect(inEnteredOrder(entries).map((e) => `${e.article} ${e.size}`)).toEqual([
      "HR1 4/6", "HR1 7/10", "HR4 4/6", "HR5 4/6", "HR2 4/6", "HR2 7/10",
    ]);
  });
});
