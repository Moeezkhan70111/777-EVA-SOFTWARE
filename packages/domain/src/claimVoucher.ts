import { MAX_CLAIM_RATE_PAISA } from "./partyClaims.js";

// A CUSTOMER'S CLAIM VOUCHER (owner, 28 Nov 2026: "make claim voucher. make it in the style of cash voucher ... i select
// article how many pairs and it calculates the claim ... (rate − less) × pairs"). The customer sent back faulty pairs:
// each line is an article in one size, how many pairs, the pair rate and the customer's less per pair, and the claim
// is (rate − less) × pairs. Money only (owner, 28 Nov 2026): nothing comes back into stock. It is credited to the
// customer like a receipt, so every balance already counts it (a cash voucher of kind CLAIM, local 127).
//
// Everything in integer paisa (R15). Not the Claims screen of docs/55: those are contractors' claims from the store.

/** What a cash voucher is: money that moved, or a customer's claim. */
export const CASH_VOUCHER_KIND = { CASH: "CASH", CLAIM: "CLAIM" } as const;
export type CashVoucherKind = (typeof CASH_VOUCHER_KIND)[keyof typeof CASH_VOUCHER_KIND];

/** How a claim shows in the ledger and on its voucher, where a cash voucher says Cash or Cheque. */
export const CLAIM_MODE_OF_TRANSFER = "Claim";

/** More pairs than this on one line is a typing mistake. */
export const MAX_CLAIM_PAIRS = 100_000;

/** One claim line as the voucher holds it. */
export interface ClaimLine {
  readonly pairs: number;
  readonly ratePaisa: number;
  readonly lessPaisa: number;
}

/** (rate − less) × pairs, in paisa. */
export const claimLineAmountPaisa = (line: ClaimLine): number => (line.ratePaisa - line.lessPaisa) * line.pairs;

/** The claim: every line added, in paisa. */
export const claimTotalPaisa = (lines: readonly ClaimLine[]): number => lines.reduce((sum, line) => sum + claimLineAmountPaisa(line), 0);

/** Why a line cannot be claimed, in words, or null. The voucher screen and the database ask the same question. */
export const claimLineProblem = (line: ClaimLine): string | null => {
  if (!Number.isInteger(line.pairs) || line.pairs <= 0) return "Pairs must be a whole number above 0.";
  if (line.pairs > MAX_CLAIM_PAIRS) return `At most ${MAX_CLAIM_PAIRS.toLocaleString("en-US")} pairs on one line.`;
  if (!Number.isInteger(line.ratePaisa) || line.ratePaisa <= 0) return "The pair rate must be above 0.";
  if (line.ratePaisa > MAX_CLAIM_RATE_PAISA) return "That pair rate is too high. Check it.";
  if (!Number.isInteger(line.lessPaisa) || line.lessPaisa < 0) return "The less cannot be below 0.";
  if (line.lessPaisa >= line.ratePaisa) return "The less must be smaller than the pair rate.";
  return null;
};

// A CLAIM IN WORDS (owner, 3 Dec 2026: "it is not necessary that claim is always of pairs. sometimes it just requires a
// manual description"). A line can say what was claimed in the person's own words, with the amount. It is held as one
// "pair" at that amount, with no less, so every line is still (rate − less) × pairs: one formula for the total, the
// ledger and the database's own check.

/** What a claim line is: an article and its pairs, or a description with an amount. */
export const CLAIM_LINE_KIND = { PAIRS: "PAIRS", DESCRIPTION: "DESCRIPTION" } as const;
export type ClaimLineKind = (typeof CLAIM_LINE_KIND)[keyof typeof CLAIM_LINE_KIND];

/** Longer than this is a paragraph, not a ledger line. */
export const MAX_CLAIM_DESCRIPTION_LENGTH = 200;

/** The most one described line can be: Rs 1,000,000. A larger figure is a typing mistake. */
export const MAX_CLAIM_DESCRIPTION_AMOUNT_PAISA = 100_000_000;

/** A described line as the voucher holds it: one "pair" at the amount, nothing less. */
export const describedClaimLine = (amountPaisa: number): ClaimLine => ({ pairs: 1, ratePaisa: amountPaisa, lessPaisa: 0 });

/** Why a described line cannot be claimed, in words, or null. The voucher screen and the database ask the same question. */
export const claimDescriptionProblem = (description: string, amountPaisa: number): string | null => {
  const text = description.trim();
  if (text === "") return "Write what is being claimed.";
  if (text.length > MAX_CLAIM_DESCRIPTION_LENGTH) return `At most ${MAX_CLAIM_DESCRIPTION_LENGTH} letters in a description.`;
  if (!Number.isInteger(amountPaisa) || amountPaisa <= 0) return "The amount must be above 0.";
  if (amountPaisa > MAX_CLAIM_DESCRIPTION_AMOUNT_PAISA) return "That amount is too high. Check it.";
  return null;
};
