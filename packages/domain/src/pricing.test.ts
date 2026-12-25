import test from "node:test";
import assert from "node:assert/strict";
import { bTypeBasePaisa, bTypePricesOfSet, computeBTypePrice } from "./pricing.js";

// The B rule (owner, 25 Dec 2026): 7/10 (or 6/9, 7/11) sets the deduction for the whole set; else the highest price.

test("the bands, on the size's own price when it is its own base", () => {
  const cases: Array<[number, number]> = [[400, 250], [499, 349], [500, 330], [550, 380], [599, 429], [600, 400], [630, 430], [660, 460]];
  for (const [normal, expected] of cases) {
    const result = computeBTypePrice(normal, normal);
    assert.equal(result.ok && result.price, expected, `${normal}`);
  }
});

test("7/10 sets the deduction for every size: 7/10 at 660, 4/6 at 550 gives 4/6 B 350, not 380", () => {
  const prices = bTypePricesOfSet([{ size: "7/10", price: 660 }, { size: "4/6", price: 550 }, { size: "1/3", price: 480 }]);
  assert.equal(prices.get("7/10"), 460);
  assert.equal(prices.get("4/6"), 350);
  assert.equal(prices.get("1/3"), 280);
});

test("6/9 and 7/11 count as 7/10", () => {
  assert.equal(bTypeBasePaisa([{ size: "4/6", pricePaisa: 70000 }, { size: "6/9", pricePaisa: 52000 }]), 52000);
  assert.equal(bTypeBasePaisa([{ size: "4/6", pricePaisa: 70000 }, { size: "7/11", pricePaisa: 45000 }]), 45000);
  assert.equal(bTypeBasePaisa([{ size: "6/9", pricePaisa: 52000 }, { size: "7/10", pricePaisa: 61000 }]), 61000);
});

test("with no 7/10, the highest price is the base", () => {
  const prices = bTypePricesOfSet([{ size: "8/10", price: 520 }, { size: "11/13", price: 610 }, { size: "1/3", price: 450 }]);
  assert.equal(prices.get("11/13"), 410);
  assert.equal(prices.get("8/10"), 320);
  assert.equal(prices.get("1/3"), 250);
});

test("never from a missing or invalid NORMAL price, and never zero or below", () => {
  for (const bad of [null, undefined, NaN, Infinity, 0, -50]) assert.equal(computeBTypePrice(bad, 600).ok, false);
  assert.equal(computeBTypePrice(150, 650).ok, false);
  assert.equal(bTypePricesOfSet([{ size: "7/10", price: null }, { size: "4/6", price: 550 }]).get("4/6"), 380);
});
