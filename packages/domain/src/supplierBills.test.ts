import test from "node:test";
import assert from "node:assert/strict";
import { formatReceivingSessionCode, isSupplierBillSourceKind, supplierBillPricesProblem } from "./supplierBills.js";

test("a session is written the way the store prints it", () => {
  assert.equal(formatReceivingSessionCode(123), "RMI-000123");
  assert.equal(formatReceivingSessionCode(1000001), "RMI-1000001");
});

test("a bill comes from a receiving session or a hand voucher, and nothing else", () => {
  assert.equal(isSupplierBillSourceKind("RECEIVING_SESSION"), true);
  assert.equal(isSupplierBillSourceKind("HAND_VOUCHER"), true);
  assert.equal(isSupplierBillSourceKind("GATEPASS"), false);
});

test("every material needs a sensible price", () => {
  assert.equal(supplierBillPricesProblem(["a", "b"], { a: 12.5, b: 0 }), null);
  assert.equal(supplierBillPricesProblem(["a", "b"], { a: 12.5 }), "Enter a price for every material.");
  assert.equal(supplierBillPricesProblem(["a"], { a: Number.NaN }), "Enter a price for every material.");
  assert.equal(supplierBillPricesProblem(["a"], { a: "5" }), "Enter a price for every material.");
  assert.equal(supplierBillPricesProblem(["a"], { a: -1 }), "A price cannot be below zero.");
  assert.equal(supplierBillPricesProblem(["a"], { a: 12.345 }), "A price can have at most two decimal places.");
  assert.equal(supplierBillPricesProblem(["a"], { a: 1e9 }), "That price is too large. Check the number.");
});
