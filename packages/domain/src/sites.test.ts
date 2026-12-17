import test from "node:test";
import assert from "node:assert/strict";
import { SITE, SITE_STOCK_VIEWS, STOCK_VIEW, readStockView, showroomStockView, siteOf, stockLocationTypesOf } from "./sites.js";

test("a showroom computer sees its own cartons and those on the road, nothing of the factory's", () => {
  assert.deepEqual(SITE_STOCK_VIEWS.SHOWROOM, ["SHOWROOM", "TRANSIT"]);
  assert.equal(SITE_STOCK_VIEWS.FACTORY.length, 4);
  assert.equal(showroomStockView("TRANSIT"), STOCK_VIEW.TRANSIT);
  assert.equal(showroomStockView("FACTORY"), STOCK_VIEW.SHOWROOM);
  assert.equal(showroomStockView("ALL"), STOCK_VIEW.SHOWROOM);
});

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
