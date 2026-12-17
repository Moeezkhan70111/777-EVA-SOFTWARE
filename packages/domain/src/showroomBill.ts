// Showroom gatepass and cash bill: a walk-in customer's sale at the showroom (owner, 17 Dec 2026; docs/65 phase 4 step 4.2).
//
// GATEPASS, THEN BILL, as at the factory (owner, 17 Dec 2026: "make it gatepass -> bill"). The gatepass, SHRMGP-0000001,
// takes its cartons out of the showroom's stock as it is saved. The bill, SHRMBILL-00001, is made from one gatepass:
// its lines are the gatepass's, priced. A bill moves no stock. Cancelling a bill leaves the cartons out and the
// gatepass ready to bill again. A gatepass is cancelled, its cartons back in, only while it has no live bill. The
// customer pays cash: no party, no ledger, no cash book (allowed parties come in phase 5).
//
// THE SAME SCREENS AS THE FACTORY (owner, 17 Dec 2026), for cash: the bill is one line per article and size, in
// dozens, its quantity the gatepass's, each line at a rate per pair (the Product List's NORMAL rate, or B-TYPE derived
// from it, or typed) less a "less" per pair, as on a factory bill. No party, so no discount rules: the less is typed.
//
// THE MONEY, IN PAISA (R15):
//
//   line amount = rate × pairs       line less = less × pairs       line total = amount − less
//
// The printed bill never shows the less (owner, the same rule as factory bills): it prints the lines and the total
// before the less.

import { cartonsToPairs } from "./units.js";

export const SHOWROOM_BILL_STATUS = {
  SAVED: "SAVED",
  CANCELLED: "CANCELLED",
} as const;

export type ShowroomBillStatus = (typeof SHOWROOM_BILL_STATUS)[keyof typeof SHOWROOM_BILL_STATUS];

/** A gatepass as the showroom sees it: waiting for its bill, billed, or cancelled (its cartons back in). */
export const SHOWROOM_GATEPASS_STATUS = {
  OPEN: "OPEN",
  BILLED: "BILLED",
  CANCELLED: "CANCELLED",
} as const;

export type ShowroomGatepassStatus = (typeof SHOWROOM_GATEPASS_STATUS)[keyof typeof SHOWROOM_GATEPASS_STATUS];

export const SHOWROOM_BILL_MAX_LINES = 200;
export const SHOWROOM_BILL_MAX_CARTONS = 10_000;

/** SHRMBILL-00001: the showroom's bills never look like the factory's SV- bills (owner). */
export const formatShowroomBillCode = (billNumber: number): string => `SHRMBILL-${String(billNumber).padStart(5, "0")}`;

/** SHRMGP-0000001: the showroom's gatepasses. */
export const formatShowroomGatepassCode = (gatepassNumber: number): string => `SHRMGP-${String(gatepassNumber).padStart(7, "0")}`;

/** Why a line's cartons cannot be sold; null when they can. */
export function showroomCartonsProblem(cartons: number): string | null {
  if (!Number.isInteger(cartons) || cartons <= 0) return "Type how many dozens, in half dozens.";
  if (cartons > SHOWROOM_BILL_MAX_CARTONS) return "That is more than one gatepass can carry.";
  return null;
}

export const SHOWROOM_PRICE_TYPE = { NORMAL: "NORMAL", B_TYPE: "B_TYPE" } as const;
export type ShowroomPriceType = (typeof SHOWROOM_PRICE_TYPE)[keyof typeof SHOWROOM_PRICE_TYPE];

/** Why the less cannot be taken off a rate; null when it can. The less is per pair, never more than the rate. */
export function showroomLessProblem(lessPaisa: number, ratePaisa: number): string | null {
  if (!Number.isInteger(ratePaisa) || ratePaisa <= 0) return "Enter a rate per pair: this article has none.";
  if (!Number.isInteger(lessPaisa) || lessPaisa < 0) return "The less is rupees per pair, 0 or more.";
  if (lessPaisa > ratePaisa) return "The less is more than the rate.";
  return null;
}

/** As on a factory bill, a B-TYPE line never carries a less. */
export function showroomPriceTypeProblem(priceType: string, lessPaisa: number): string | null {
  if (priceType !== SHOWROOM_PRICE_TYPE.NORMAL && priceType !== SHOWROOM_PRICE_TYPE.B_TYPE) return "A line is NORMAL or B-TYPE.";
  if (priceType === SHOWROOM_PRICE_TYPE.B_TYPE && lessPaisa !== 0) return "A B-TYPE line carries no less.";
  return null;
}

/** One line's amount in paisa: (rate − less) × pairs. */
export function showroomLineAmountPaisa(ratePaisa: number, lessPaisa: number, cartons: number): number {
  return (ratePaisa - lessPaisa) * cartonsToPairs(cartons);
}

export interface ShowroomBillLineFigure {
  readonly cartons: number;
  readonly ratePaisa: number;
  readonly lessPaisa: number;
}

/** The bill's figures: pairs, what it comes to at the rates (gross), the less taken off, and the net. */
export function showroomBillTotals(lines: readonly ShowroomBillLineFigure[]) {
  let pairs = 0;
  let grossPaisa = 0;
  let netPaisa = 0;
  for (const line of lines) {
    pairs += cartonsToPairs(line.cartons);
    grossPaisa += showroomLineAmountPaisa(line.ratePaisa, 0, line.cartons);
    netPaisa += showroomLineAmountPaisa(line.ratePaisa, line.lessPaisa, line.cartons);
  }
  return { pairs, grossPaisa, lessTotalPaisa: grossPaisa - netPaisa, netPaisa };
}

/** What the showroom holds is worth, for the owner (docs/65 decisions): cartons × pairs × the Product List's rate. */
export interface ShowroomWorth {
  /** Every carton that has a rate, at that rate. */
  readonly worthPaisa: number;
  readonly cartons: number;
  /** Cartons of an article and size with no rate: left out of the worth, and said so. */
  readonly unpricedCartons: number;
}

export const showroomStockWorth = (rows: ReadonlyArray<{ cartons: number; ratePaisa: number | null }>): ShowroomWorth =>
  rows.reduce<ShowroomWorth>((sum, row) => {
    const priced = row.ratePaisa !== null && row.ratePaisa > 0;
    return {
      worthPaisa: sum.worthPaisa + (priced ? cartonsToPairs(row.cartons) * (row.ratePaisa ?? 0) : 0),
      cartons: sum.cartons + row.cartons,
      unpricedCartons: sum.unpricedCartons + (priced ? 0 : row.cartons),
    };
  }, { worthPaisa: 0, cartons: 0, unpricedCartons: 0 });
