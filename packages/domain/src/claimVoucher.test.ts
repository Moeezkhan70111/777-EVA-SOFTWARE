import test from "node:test";
import assert from "node:assert/strict";
import { claimLineAmountPaisa, claimLineProblem, claimTotalPaisa } from "./claimVoucher.js";

// Owner, 28 Nov 2026: "article1 rate is 550 less is 30 and 2 pairs are claim: (550 − 30) × 2".
test("a claim line is (rate − less) × pairs, in paisa", () => {
  assert.equal(claimLineAmountPaisa({ pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 }), 104_000);
  assert.equal(claimTotalPaisa([{ pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 }, { pairs: 1, ratePaisa: 42_000, lessPaisa: 0 }]), 146_000);
});

test("a line is refused, in words, when it cannot be claimed", () => {
  assert.equal(claimLineProblem({ pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 }), null);
  assert.match(claimLineProblem({ pairs: 0, ratePaisa: 55_000, lessPaisa: 0 }) ?? "", /whole number above 0/);
  assert.match(claimLineProblem({ pairs: 1.5, ratePaisa: 55_000, lessPaisa: 0 }) ?? "", /whole number/);
  assert.match(claimLineProblem({ pairs: 1, ratePaisa: 0, lessPaisa: 0 }) ?? "", /rate must be above 0/);
  assert.match(claimLineProblem({ pairs: 1, ratePaisa: 55_000, lessPaisa: 55_000 }) ?? "", /smaller than the pair rate/);
  assert.match(claimLineProblem({ pairs: 1, ratePaisa: 55_000, lessPaisa: -1 }) ?? "", /below 0/);
});
