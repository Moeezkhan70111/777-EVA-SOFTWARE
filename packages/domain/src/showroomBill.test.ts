import test from "node:test";
import assert from "node:assert/strict";
import {
  formatShowroomBillCode,
  formatShowroomGatepassCode,
  showroomBillTotals,
  showroomCartonsProblem,
  showroomLessProblem,
  showroomPriceTypeProblem,
  showroomLineAmountPaisa,
  showroomStockWorth,
} from "./showroomBill.js";
import { CARTON_STOCK_EVENT_TYPE, cartonStockDelta, isShowroomGatepassMovement } from "./cartonStock.js";

// The showroom's cash bill (owner, 17 Dec 2026): SHRMBILL codes, (rate − less) × pairs in paisa, never a less above the rate.

test("showroom codes never look like the factory's", () => {
  assert.equal(formatShowroomBillCode(1), "SHRMBILL-00001");
  assert.equal(formatShowroomBillCode(300012), "SHRMBILL-300012");
  assert.equal(formatShowroomGatepassCode(1), "SHRMGP-0000001");
});

test("a line is (rate − less) × pairs, in paisa", () => {
  // 4 cartons = 2 dozen = 24 pairs, at Rs 550 less Rs 20.
  assert.equal(showroomLineAmountPaisa(55_000, 2_000, 4), 24 * 53_000);
  const totals = showroomBillTotals([{ cartons: 4, ratePaisa: 55_000, lessPaisa: 2_000 }, { cartons: 2, ratePaisa: 48_000, lessPaisa: 2_000 }]);
  assert.deepEqual(totals, { pairs: 36, grossPaisa: 24 * 55_000 + 12 * 48_000, lessTotalPaisa: 36 * 2_000, netPaisa: 24 * 53_000 + 12 * 46_000 });
});

test("the less is 0 or more and never above the rate; an article with no rate cannot be sold", () => {
  assert.equal(showroomLessProblem(0, 55_000), null);
  assert.equal(showroomLessProblem(55_000, 55_000), null);
  assert.match(showroomLessProblem(55_001, 55_000) ?? "", /more than/);
  assert.match(showroomLessProblem(-1, 55_000) ?? "", /0 or more/);
  assert.match(showroomLessProblem(0, 0) ?? "", /has none/);
  assert.equal(showroomPriceTypeProblem("B_TYPE", 0), null);
  assert.match(showroomPriceTypeProblem("B_TYPE", 100) ?? "", /no less/);
  assert.match(showroomPriceTypeProblem("C", 0) ?? "", /NORMAL or B-TYPE/);
});

test("cartons are whole and positive", () => {
  assert.equal(showroomCartonsProblem(3), null);
  assert.notEqual(showroomCartonsProblem(0), null);
  assert.notEqual(showroomCartonsProblem(1.5), null);
});

test("a sale takes cartons out of the showroom and its cancel puts them back", () => {
  assert.equal(cartonStockDelta(CARTON_STOCK_EVENT_TYPE.SHOWROOM_GATEPASS_ISSUE, 4), -4);
  assert.equal(cartonStockDelta(CARTON_STOCK_EVENT_TYPE.SHOWROOM_GATEPASS_CANCEL, 4), 4);
  assert.equal(isShowroomGatepassMovement("SHOWROOM_GATEPASS_ISSUE"), true);
  assert.equal(isShowroomGatepassMovement("GATEPASS_ISSUE"), false);
});

test("the showroom's worth is cartons × pairs × the Product List's rate, an unpriced carton counted apart", () => {
  assert.deepEqual(showroomStockWorth([{ cartons: 4, ratePaisa: 55_000 }, { cartons: 2, ratePaisa: null }, { cartons: 1, ratePaisa: 0 }]),
    { worthPaisa: 24 * 55_000, cartons: 7, unpricedCartons: 3 });
  assert.deepEqual(showroomStockWorth([]), { worthPaisa: 0, cartons: 0, unpricedCartons: 0 });
});
