import test from "node:test";
import assert from "node:assert/strict";
import { settleShowroomPayments, showroomCountedCashProblem, showroomRefundSplit, showroomMethodDays, showroomPaidState, showroomPaymentStatusOnReceipt, showroomReasonProblem } from "./showroomPayment.js";

// The showroom's payment arithmetic (owner, 17-18 Dec 2026), one source for the screen and the data layer: other methods
// first, cash last, cash over what is owed is change; unconfirmed online money is not yet paid.

test("cash over what is owed is change, and only what the bill took is kept", () => {
  const settled = settleShowroomPayments(660_000, [{ method: "CASH", amountPaisa: 700_000 }]);
  assert.deepEqual([settled.receivedPaisa, settled.changePaisa, settled.duePaisa], [660_000, 40_000, 0]);
  assert.deepEqual(settled.payments, [{ method: "CASH", amountPaisa: 660_000, tenderedPaisa: 700_000, details: {} }]);
});

test("other methods are taken first, then cash covers the rest; they may never be more than what is owed", () => {
  const split = settleShowroomPayments(660_000, [{ method: "CASH", amountPaisa: 500_000 }, { method: "BANK", amountPaisa: 200_000, details: { bankAccountTitle: " HBL 777 ", referenceNo: "dropped" } }]);
  assert.deepEqual(split.payments.map((payment) => [payment.method, payment.amountPaisa, payment.details]), [["BANK", 200_000, { bankAccountTitle: "HBL 777" }], ["CASH", 460_000, {}]]);
  assert.equal(split.changePaisa, 40_000);
  assert.match(settleShowroomPayments(100, [{ method: "CARD", amountPaisa: 101 }]).problem ?? "", /Only cash can give change/);
});

test("a short payment leaves the rest due; each checked method needs its one detail; amounts are whole paisa above 0", () => {
  assert.equal(settleShowroomPayments(1_000, [{ method: "CARD", amountPaisa: 400 }]).duePaisa, 600);
  assert.match(settleShowroomPayments(1_000, [{ method: "ONLINE", amountPaisa: 400 }]).problem ?? "", /reference number/);
  assert.match(settleShowroomPayments(1_000, [{ method: "BANK", amountPaisa: 400 }]).problem ?? "", /account title/);
  assert.match(settleShowroomPayments(1_000, [{ method: "CHEQUE", amountPaisa: 400, details: { bankAccountTitle: "HBL" } }]).problem ?? "", /cheque number/);
  assert.match(settleShowroomPayments(1_000, [{ method: "CHEQUE", amountPaisa: 400, details: { chequeNumber: "12", chequeDate: "tomorrow" } }]).problem ?? "", /cheque date/);
  assert.equal(settleShowroomPayments(1_000, [{ method: "CHEQUE", amountPaisa: 400, details: { chequeNumber: "12", chequeDate: "2026-12-20" } }]).problem, null);
  assert.equal(showroomPaymentStatusOnReceipt("CHEQUE"), "UNCONFIRMED");
  assert.match(settleShowroomPayments(1_000, [{ method: "CASH", amountPaisa: 0 }]).problem ?? "", /more than 0/);
  assert.match(settleShowroomPayments(1_000, [{ method: "CASH", amountPaisa: 1.5 }]).problem ?? "", /more than 0/);
  assert.deepEqual(settleShowroomPayments(1_000, []).duePaisa, 1_000);
});

test("unconfirmed money covers a bill but does not pay it", () => {
  assert.equal(showroomPaidState(1_000, 1_000), "PAID");
  assert.equal(showroomPaidState(1_000, 400, 600), "AWAITING");
  assert.equal(showroomPaidState(1_000, 0, 400), "PART_PAID");
  assert.equal(showroomPaidState(1_000, 0, 0), "UNPAID");
});

test("a day's methods: money in less money out, every method listed", () => {
  const days = showroomMethodDays({ CASH: 1_000 }, { CASH: 300, ONLINE: 50 });
  assert.deepEqual(days.map((day) => [day.method, day.netPaisa]), [["CASH", 700], ["BANK", 0], ["CHEQUE", 0], ["ONLINE", -50], ["CARD", 0]]);
});

test("a reason is always given, and drawer cash is whole paisa, 0 or more", () => {
  assert.ok(showroomReasonProblem("  "));
  assert.equal(showroomReasonProblem("typed 5000 for 500"), null);
  assert.ok(showroomCountedCashProblem(-1));
  assert.ok(showroomCountedCashProblem(100, -1));
  assert.equal(showroomCountedCashProblem(100, 0), null);
});

test("a cancelled bill gives back what stands, split by how it goes back; reversed money is not given back again", () => {
  const split = showroomRefundSplit([
    { method: "CASH", amountPaisa: 100, status: "CONFIRMED" }, { method: "CARD", amountPaisa: 20, status: "CONFIRMED" },
    { method: "BANK", amountPaisa: 30, status: "CONFIRMED" }, { method: "ONLINE", amountPaisa: 5, status: "UNCONFIRMED" },
    { method: "CASH", amountPaisa: 999, status: "REVERSED" },
  ]);
  assert.deepEqual(split, { cashPaisa: 100, cardPaisa: 20, onlinePaisa: 30, pendingPaisa: 5, totalPaisa: 155 });
});

test("the rest let go settles the bill but is not money, nor given back; it may not be more than is left", () => {
  const settled = settleShowroomPayments(660_000, [{ method: "REST", amountPaisa: 160_000 }, { method: "CASH", amountPaisa: 500_000 }]);
  assert.deepEqual([settled.receivedPaisa, settled.letGoPaisa, settled.duePaisa, settled.problem], [500_000, 160_000, 0, null]);
  assert.deepEqual(settled.payments.map((payment) => payment.method), ["CASH", "REST"]);
  assert.equal(showroomPaymentStatusOnReceipt("REST"), "CONFIRMED");
  assert.match(settleShowroomPayments(660_000, [{ method: "CASH", amountPaisa: 600_000 }, { method: "REST", amountPaisa: 160_000 }]).problem ?? "", /more than what is left/);
  assert.match(settleShowroomPayments(660_000, [{ method: "REST", amountPaisa: 1 }, { method: "REST", amountPaisa: 1 }]).problem ?? "", /once/);
  assert.equal(showroomRefundSplit([{ method: "REST", amountPaisa: 160_000, status: "CONFIRMED" }]).totalPaisa, 0);
  assert.ok(!showroomMethodDays({ REST: 5 }, {}).some((day) => day.method === "REST"));
});
