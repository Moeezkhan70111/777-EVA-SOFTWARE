import test from "node:test";
import assert from "node:assert/strict";
import {
  STOCK_TRANSFER_DIRECTION as DIRECTION,
  TRANSFER_SETTLEMENT as SETTLE,
  formatStockTransferCode,
  lineOutcome,
  receiveMoves,
  reverseMoves,
  sendMoves,
  settleMoves,
  transferCartonsProblem,
  type TransferMove,
} from "./stockTransfer.js";

// STOCK TRANSFER (docs/65 phase 3, owner's rules 17 Dec 2026). Every step's movements, and the one promise:
// the total of all places moves only by an extra or a write-off.

const total = (moves: readonly TransferMove[]): number => moves.reduce((sum, move) => sum + move.delta, 0);
const at = (moves: readonly TransferMove[]) => moves.map((move) => [move.locationType, move.delta, move.step]);

test("sending moves cartons from the sender into transit, and a return sends from the showroom", () => {
  assert.deepEqual(at(sendMoves(DIRECTION.TO_SHOWROOM, 50)), [["WAREHOUSE", -50, "SEND"], ["TRANSIT", 50, "SEND"]]);
  assert.deepEqual(at(sendMoves(DIRECTION.TO_FACTORY, 5)), [["SHOWROOM", -5, "SEND"], ["TRANSIT", 5, "SEND"]]);
  assert.equal(total(sendMoves(DIRECTION.TO_SHOWROOM, 50)), 0);
});

test("an edit or a cancel puts back exactly what was sent", () => {
  const both = [...sendMoves(DIRECTION.TO_SHOWROOM, 50), ...reverseMoves(DIRECTION.TO_SHOWROOM, 50)];
  for (const place of ["WAREHOUSE", "TRANSIT"]) {
    assert.equal(total(both.filter((move) => move.locationType === place)), 0, place);
  }
});

test("receiving fewer leaves the short in transit, and receiving more adds the extra to the receiver", () => {
  assert.deepEqual(at(receiveMoves(DIRECTION.TO_SHOWROOM, 50, 47)), [["TRANSIT", -47, "RECEIVE"], ["SHOWROOM", 47, "RECEIVE"]]);
  assert.deepEqual(lineOutcome(50, 47), { short: 3, extra: 0 });
  assert.deepEqual(at(receiveMoves(DIRECTION.TO_SHOWROOM, 50, 52)), [["TRANSIT", -50, "RECEIVE"], ["SHOWROOM", 50, "RECEIVE"], ["SHOWROOM", 2, "EXTRA"]]);
  assert.deepEqual(lineOutcome(50, 52), { short: 0, extra: 2 });
  assert.deepEqual(at(receiveMoves(DIRECTION.TO_SHOWROOM, 50, 0)), []);
  assert.equal(total(receiveMoves(DIRECTION.TO_SHOWROOM, 50, 47)), 0);
  assert.equal(total(receiveMoves(DIRECTION.TO_SHOWROOM, 50, 52)), 2, "only the extra changes the total");
});

test("a short is settled as received late, back to the sender, or written off", () => {
  assert.deepEqual(at(settleMoves(DIRECTION.TO_SHOWROOM, 3, SETTLE.RECEIVED_LATE)), [["TRANSIT", -3, "SETTLE"], ["SHOWROOM", 3, "SETTLE"]]);
  assert.deepEqual(at(settleMoves(DIRECTION.TO_SHOWROOM, 3, SETTLE.BACK_TO_SENDER)), [["TRANSIT", -3, "SETTLE"], ["WAREHOUSE", 3, "SETTLE"]]);
  assert.deepEqual(at(settleMoves(DIRECTION.TO_SHOWROOM, 3, SETTLE.WRITTEN_OFF)), [["TRANSIT", -3, "SETTLE"]]);
  assert.equal(total(settleMoves(DIRECTION.TO_SHOWROOM, 3, SETTLE.WRITTEN_OFF)), -3, "only a write-off lowers the total");
  assert.deepEqual(settleMoves(DIRECTION.TO_SHOWROOM, 0, SETTLE.WRITTEN_OFF), []);
});

test("cartons are whole and above zero, zero allowed only when counting what arrived", () => {
  assert.equal(transferCartonsProblem(5), null);
  assert.notEqual(transferCartonsProblem(0), null);
  assert.equal(transferCartonsProblem(0, true), null);
  assert.notEqual(transferCartonsProblem(1.5), null);
  assert.notEqual(transferCartonsProblem(-1, true), null);
  assert.notEqual(transferCartonsProblem(100_001), null);
  assert.equal(formatStockTransferCode(12), "ST-000012");
});
