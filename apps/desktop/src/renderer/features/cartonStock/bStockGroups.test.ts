import { describe, expect, it } from "vitest";
import { bArticleGroups } from "./bStockData";

// B Maal grouped by article (owner, 1 Jan 2027): A to Z, sizes in the store's order, each article's total with its minus.

describe("bArticleGroups", () => {
  it("puts each article's sizes under it in the store's size order, and adds them up", () => {
    const groups = bArticleGroups([
      { article: "SK6", size: "4/6", cartons: 4 },
      { article: "AIRMAX", size: "7/10", cartons: -2 },
      { article: "SK6", size: "10/12", cartons: 6 },
      { article: "SK6", size: "7/10", cartons: 10 },
    ]);
    expect(groups.map((group) => [group.article, group.rows.map((row) => row.size), group.cartons])).toEqual([
      ["AIRMAX", ["7/10"], -2],
      ["SK6", ["10/12", "7/10", "4/6"], 20],
    ]);
  });
});
