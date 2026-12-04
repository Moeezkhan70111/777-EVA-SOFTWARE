import test from "node:test";
import assert from "node:assert/strict";
import { claimDescriptionProblem, claimLineAmountPaisa, claimLineProblem, claimTotalPaisa, describedClaimLine } from "./claimVoucher.js";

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

// Owner, 3 Dec 2026: a claim is not always pairs; sometimes it is a description and an amount.
test("a described line is its amount, as one pair with no less, and is refused in words when it cannot be claimed", () => {
  assert.deepEqual(describedClaimLine(250_000), { pairs: 1, ratePaisa: 250_000, lessPaisa: 0 });
  assert.equal(claimLineAmountPaisa(describedClaimLine(250_000)), 250_000);
  assert.equal(claimLineProblem(describedClaimLine(250_000)), null);
  assert.equal(claimDescriptionProblem("Freight on returned cartons", 250_000), null);
  assert.match(claimDescriptionProblem("   ", 250_000) ?? "", /Write what is being claimed/);
  assert.match(claimDescriptionProblem("x".repeat(201), 250_000) ?? "", /At most 200/);
  assert.match(claimDescriptionProblem("Freight", 0) ?? "", /above 0/);
  assert.match(claimDescriptionProblem("Freight", 12.5) ?? "", /above 0/);
  assert.match(claimDescriptionProblem("Freight", 100_000_001) ?? "", /too high/);
});
