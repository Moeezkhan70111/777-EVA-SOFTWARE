// B-TYPE price is derived from the authoritative NORMAL price (article_sizes.selling_price_paisa).
// This is the single reusable source for the rule — do not duplicate it elsewhere.
//
// THE RULE (owner, 25 Dec 2026, replacing the per-size rule):
//   One size of the article sets the deduction for its whole set: 7/10 (6/9 and 7/11 count as 7/10). An article with
//   none of those takes its highest NORMAL price as the base.
//     base below 500        → every size's B is its NORMAL − 150
//     base 500 to 599       → NORMAL − 170
//     base 600 and above    → NORMAL − 200
//   e.g. 7/10 at 660 and 4/6 at 550: 7/10 B = 460, 4/6 B = 550 − 200 = 350 (not − 170), because 7/10 is the base.
//
// Worked in integer paisa (R15). A B price is never invented from a missing or invalid NORMAL price, and never made
// zero or below.

import { fromPaisa, toPaisa } from "./money.js";

export type BTypePriceResult =
  | { ok: true; price: number }
  | { ok: false; reason: "NOT_CALCULABLE" };

/** The sizes that set an article's B deduction, in the order they are looked for. */
export const B_TYPE_BASE_SIZES: readonly string[] = ["7/10", "6/9", "7/11"];

const RUPEES = 100;
const BAND_LOW_FROM_PAISA = 500 * RUPEES;
const BAND_HIGH_FROM_PAISA = 600 * RUPEES;

/** What comes off every size's NORMAL price, in paisa, for the article's base price in paisa. */
export function bTypeDeductionPaisa(basePaisa: number): number {
  if (basePaisa >= BAND_HIGH_FROM_PAISA) return 200 * RUPEES;
  if (basePaisa >= BAND_LOW_FROM_PAISA) return 170 * RUPEES;
  return 150 * RUPEES;
}

const validPaisa = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

const sizeKey = (size: string): string => size.replace(/\s+/g, "");

/**
 * The base price of an article's set, in paisa: its 7/10 (else 6/9, else 7/11) NORMAL price; with none of those, its
 * highest NORMAL price. Null when no size has a valid price.
 */
export function bTypeBasePaisa(sizes: ReadonlyArray<{ size: string; pricePaisa: number | null | undefined }>): number | null {
  for (const baseSize of B_TYPE_BASE_SIZES) {
    const match = sizes.find((entry) => sizeKey(entry.size) === baseSize && validPaisa(entry.pricePaisa));
    if (match && validPaisa(match.pricePaisa)) return match.pricePaisa;
  }
  const prices = sizes.map((entry) => entry.pricePaisa).filter(validPaisa);
  return prices.length > 0 ? Math.max(...prices) : null;
}

/** A size's B price in paisa, from its NORMAL price and its article's base price (both paisa). */
export function computeBTypePricePaisa(normalPaisa: number | null | undefined, basePaisa: number | null | undefined): BTypePriceResult {
  if (!validPaisa(normalPaisa)) return { ok: false, reason: "NOT_CALCULABLE" };
  const base = validPaisa(basePaisa) ? basePaisa : normalPaisa;
  const price = normalPaisa - bTypeDeductionPaisa(base);
  return price > 0 ? { ok: true, price } : { ok: false, reason: "NOT_CALCULABLE" };
}

/**
 * The same in rupees, for screens that hold rupees: a size's B price from its NORMAL price and its article's base price.
 * Pass the base the article's set gives (bTypeBasePaisa); a missing base falls back to the size's own price.
 */
export function computeBTypePrice(normalPrice: number | null | undefined, basePrice: number | null | undefined): BTypePriceResult {
  if (typeof normalPrice !== "number" || !Number.isFinite(normalPrice) || normalPrice <= 0) return { ok: false, reason: "NOT_CALCULABLE" };
  const base = typeof basePrice === "number" && Number.isFinite(basePrice) && basePrice > 0 ? toPaisa(basePrice) : null;
  const result = computeBTypePricePaisa(toPaisa(normalPrice), base);
  return result.ok ? { ok: true, price: fromPaisa(result.price) } : result;
}

/** Every size's B price (rupees) in one article's set, by size. */
export function bTypePricesOfSet(sizes: ReadonlyArray<{ size: string; price: number | null }>): Map<string, number | null> {
  const base = bTypeBasePaisa(sizes.map((entry) => ({ size: entry.size, pricePaisa: entry.price === null ? null : toPaisa(entry.price) })));
  const prices = new Map<string, number | null>();
  for (const entry of sizes) {
    const result = computeBTypePrice(entry.price, base === null ? null : fromPaisa(base));
    prices.set(entry.size, result.ok ? result.price : null);
  }
  return prices;
}
