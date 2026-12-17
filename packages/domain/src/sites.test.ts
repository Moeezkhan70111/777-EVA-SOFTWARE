import test from "node:test";
import assert from "node:assert/strict";
import { SITE, STOCK_VIEW, readStockView, siteOf, stockLocationTypesOf } from "./sites.js";

// SITES (docs/65). Anything that names no site is the factory, and the factory's cartons are the store's
// WAREHOUSE rows that every factory figure already reads, so the showroom's never mix into them.

test("anything but the showroom is the factory", () => {
  assert.equal(siteOf("SHOWROOM"), SITE.SHOWROOM);
  assert.equal(siteOf("FACTORY"), SITE.FACTORY);
  assert.equal(siteOf(null), SITE.FACTORY);
  assert.equal(siteOf("showroom"), SITE.FACTORY);
});

test("each view adds up its own sites' rows, and an unknown view is the factory's", () => {
  assert.deepEqual(stockLocationTypesOf(STOCK_VIEW.FACTORY), ["WAREHOUSE"]);
  assert.deepEqual(stockLocationTypesOf(STOCK_VIEW.SHOWROOM), ["SHOWROOM"]);
  assert.deepEqual(stockLocationTypesOf(STOCK_VIEW.ALL), ["WAREHOUSE", "SHOWROOM", "TRANSIT"], "every carton the company has");
  assert.deepEqual(stockLocationTypesOf(STOCK_VIEW.TRANSIT), ["TRANSIT"]);
  assert.equal(readStockView("ALL"), STOCK_VIEW.ALL);
  assert.equal(readStockView("GATE"), STOCK_VIEW.FACTORY);
  assert.equal(readStockView(undefined), STOCK_VIEW.FACTORY);
});
