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
  settlementFrom,
  transferOrderProblem,
  writerSite,
  transferStepLease,
  transferStepPermission,
  type TransferMove,
  type TransferOrderState,
  type TransferStep,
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

test("each step has one writer: the sender sends, edits and cancels, the receiver receives, the factory settles", () => {
  assert.equal(writerSite(DIRECTION.TO_SHOWROOM, "SEND"), "FACTORY");
  assert.equal(writerSite(DIRECTION.TO_SHOWROOM, "RECEIVE"), "SHOWROOM");
  assert.equal(writerSite(DIRECTION.TO_SHOWROOM, "EXTRA"), "SHOWROOM");
  assert.equal(writerSite(DIRECTION.TO_FACTORY, "SEND"), "SHOWROOM");
  assert.equal(writerSite(DIRECTION.TO_FACTORY, "CANCEL"), "SHOWROOM");
  assert.equal(writerSite(DIRECTION.TO_FACTORY, "RECEIVE"), "FACTORY");
  assert.equal(writerSite(DIRECTION.TO_FACTORY, "SETTLE"), "FACTORY");
  assert.equal(settlementFrom(DIRECTION.TO_SHOWROOM, "SHOWROOM"), SETTLE.RECEIVED_LATE);
  assert.equal(settlementFrom(DIRECTION.TO_SHOWROOM, "WAREHOUSE"), SETTLE.BACK_TO_SENDER);
  assert.equal(settlementFrom(DIRECTION.TO_FACTORY, null), SETTLE.WRITTEN_OFF);
});

/** Runs steps through the order rule, as the cloud does, and says where each was refused. */
function run(steps: Array<[TransferStep, number]>): string[] {
  let state: TransferOrderState | null = null;
  return steps.map(([step, revision]) => {
    const verdict = transferOrderProblem(state, step, revision);
    if (verdict.problem !== null) return verdict.problem;
    state = verdict.next;
    return "ok";
  });
}

test("the cloud's order: sent lines, then an edit, then the new revision received and settled", () => {
  assert.deepEqual(
    run([["SEND", 1], ["SEND", 1], ["REVERSE", 1], ["REVERSE", 1], ["SEND", 2], ["RECEIVE", 2], ["EXTRA", 2], ["SETTLE", 2]]),
    ["ok", "ok", "ok", "ok", "ok", "ok", "ok", "ok"]
  );
});

test("whichever reaches the cloud first stands: an edit beats an older receipt, a receipt beats a later edit or cancel", () => {
  assert.deepEqual(run([["SEND", 1], ["REVERSE", 1], ["RECEIVE", 1]]), ["ok", "ok", "TRANSFER_CLOSED"]);
  assert.deepEqual(run([["SEND", 1], ["REVERSE", 1], ["SEND", 2], ["RECEIVE", 1]]), ["ok", "ok", "ok", "STALE_REVISION"]);
  assert.deepEqual(run([["SEND", 1], ["RECEIVE", 1], ["REVERSE", 1]]), ["ok", "ok", "ALREADY_RECEIVED"]);
  assert.deepEqual(run([["SEND", 1], ["RECEIVE", 1], ["CANCEL", 1]]), ["ok", "ok", "ALREADY_RECEIVED"]);
  assert.deepEqual(run([["SEND", 1], ["CANCEL", 1], ["RECEIVE", 1]]), ["ok", "ok", "TRANSFER_CLOSED"]);
  assert.deepEqual(run([["SEND", 1], ["SETTLE", 1]]), ["ok", "TRANSFER_CLOSED"]);
  assert.deepEqual(run([["RECEIVE", 1]]), ["UNKNOWN_TRANSFER"]);
  assert.deepEqual(run([["SEND", 1], ["SEND", 2]]), ["ok", "STALE_REVISION"], "a new revision only after the old one is put back");
});

test("a step is written under its writer's lease", () => {
  assert.equal(transferStepLease(DIRECTION.TO_SHOWROOM, "SEND"), "CARTON_STOCK");
  assert.equal(transferStepLease(DIRECTION.TO_SHOWROOM, "RECEIVE"), "SHOWROOM_STOCK");
  assert.equal(transferStepLease(DIRECTION.TO_FACTORY, "CANCEL"), "SHOWROOM_STOCK");
  assert.equal(transferStepLease(DIRECTION.TO_FACTORY, "SETTLE"), "CARTON_STOCK");
});

test("the showroom's steps need the Showroom permission, the factory's an administrator", () => {
  assert.equal(transferStepPermission(DIRECTION.TO_FACTORY, "SEND"), "showroom");
  assert.equal(transferStepPermission(DIRECTION.TO_SHOWROOM, "RECEIVE"), "showroom");
  assert.equal(transferStepPermission(DIRECTION.TO_SHOWROOM, "SEND"), "carton-stock");
  assert.equal(transferStepPermission(DIRECTION.TO_FACTORY, "SETTLE"), "carton-stock", "only the factory settles");
});
