// The showroom's cash customer bill: a walk-in's sale at the showroom (owner, 17 Dec 2026; docs/65 phase 4 step 4.2).
//
// ONE BILL, ONE STEP (owner, 17 Dec 2026: "our current 100% final system design for a walk in cash customer"). The
// desk picks articles by size and colour, and saving the bill, SHRMBILL-00001, takes those cartons out of the
// showroom's stock. The bill shows one line per article and size, never the colours. Cancelling a bill puts its
// cartons back. The customer pays cash: no party, no ledger, no cash book (allowed parties come in phase 5).
//
// THE LESS (owner, 17 Dec 2026): typed once for the bill, every line takes it, and any one line's less may then be
// changed on its own. Each line is at a rate per pair (the Product List's NORMAL rate, or B-TYPE derived from it, as
// on a factory bill) less its less per pair. A B-TYPE line carries no less.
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

export const SHOWROOM_BILL_MAX_LINES = 200;
export const SHOWROOM_BILL_MAX_CARTONS = 10_000;

/** SHRMBILL-00001: the showroom's bills never look like the factory's SV- bills (owner). */
export const formatShowroomBillCode = (billNumber: number): string => `SHRMBILL-${String(billNumber).padStart(5, "0")}`;

/** Which showroom sales a list shows (owner, 21 Dec 2026): every one, the walk-ins' cash sales, or the parties' credit sales. */
export const SHOWROOM_SALE_KIND = { ALL: "ALL", CASH: "CASH", CREDIT: "CREDIT" } as const;
export type ShowroomSaleKind = (typeof SHOWROOM_SALE_KIND)[keyof typeof SHOWROOM_SALE_KIND];
export const isShowroomSaleKind = (value: unknown): value is ShowroomSaleKind =>
  typeof value === "string" && Object.values(SHOWROOM_SALE_KIND).some((kind) => kind === value);

/** A sale's number on the Customer Ledger (owner, 21 Dec 2026): FAC-5 from the factory, SHR-7 from the showroom.
 *  Short, the same shape, and the site in its prefix, so the two series never read alike. */
export const LEDGER_SALE_PREFIX = { FACTORY: "FAC", SHOWROOM: "SHR" } as const;
export const formatLedgerSaleNumber = (site: keyof typeof LEDGER_SALE_PREFIX, number: number | string): string => `${LEDGER_SALE_PREFIX[site]}-${number}`;

/** Why a line's cartons cannot be sold; null when they can. */
export function showroomCartonsProblem(cartons: number): string | null {
  if (!Number.isInteger(cartons) || cartons <= 0) return "Type how many dozens, in half dozens.";
  if (cartons > SHOWROOM_BILL_MAX_CARTONS) return "That is more than one bill can carry.";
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
