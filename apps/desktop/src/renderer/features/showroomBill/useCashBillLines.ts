import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cartonsToDozens, fromPaisa } from "@erp/domain";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { DesktopApi } from "../../types/desktopApi";
import { billTotals, rateForPriceType, withFigures, type BillLine, type EditableLineField, type PriceType } from "../billing/billLines";
import type { DraftArticle } from "../gatepass/gatepassDraft";
import type { ShowroomBill } from "./showroomBillReply";

// THE LINES OF A CASH BILL (owner, 17 Dec 2026: "user make bill by article size and colors. but bill does not show
// colors on it"; docs/65 step 4.2). The desk picks cartons by colour in the article's grid; the bill has one line per
// article and size, its quantity the sum of those colours. Its rate comes from the Product List. The less per pair is
// typed once for the whole bill and every line takes it; any line's less may then be changed on its own, and typing the
// bill's less again gives it to every line once more. B-TYPE never carries a less (withFigures).
//
// A saved bill is edited the same way (owner, 17 Dec 2026): its sizes and cartons stay as saved, its prices load here.
//
// A LEDGER PARTY'S BILL (owner, 20 Dec 2026, local 147): each line's less comes from the party's discount rules, read
// through the factory's own resolver at the Product List's rate, instead of the bill's typed less. A line may still be
// changed by hand.
//
// Nothing here is the last word: the main process checks every rate, less and carton again as the bill is saved.

/** One article and size on the bill: its cartons, from its colours. */
export interface BillSize {
  key: string;
  article: string;
  size: string;
  /** Any colour of it: the Product List's rate is read through it. */
  productVariantId: string;
  cartons: number;
}

/** The sizes of a bill being written: each article and size with at least one carton picked. */
export const sizesOfDraft = (articles: readonly DraftArticle[]): BillSize[] =>
  articles
    .filter((entry) => entry.total > 0)
    .map((entry) => ({ key: entry.key, article: entry.article, size: entry.size, productVariantId: entry.colours[0]?.productVariantId ?? "", cartons: entry.total }));

/** The sizes of a saved bill, its cartons as saved. */
export const sizesOfBill = (bill: ShowroomBill): BillSize[] =>
  bill.lines.map((line) => ({ key: `${line.article} ${line.size}`, article: line.article, size: line.size, productVariantId: line.productVariantId, cartons: line.cartons }));

/** What the desk changed on one line; null follows the Product List's rate or the bill's less. */
interface LineChoice {
  priceType: PriceType;
  pairRate: number | null;
  pairDisc: number | null;
}

const NORMAL_CHOICE: LineChoice = { priceType: "NORMAL", pairRate: null, pairDisc: null };

/**
 * The Product List's rate per pair for an article and size (any of its colours), in rupees, and its B price as the data
 * layer works it out within the article's set (owner, 25 Dec 2026: the set's 7/10 sets the deduction); null when none.
 */
const productListRate = async (api: DesktopApi, productVariantId: string): Promise<{ normal: number | null; bType: number | null }> => {
  const variant = await api.getSaleableVariant(productVariantId).catch(() => null);
  const normal = variant?.sellingPrice && variant.sellingPrice > 0 ? variant.sellingPrice : null;
  return { normal, bType: normal === null ? null : variant?.bTypePrice ?? null };
};

/** One article and size as a bill line. */
const lineFor = (entry: BillSize, normalRate: number | null, bTypeRate: number | null, choice: LineChoice, defaultLess: number): BillLine => {
  const typeRate = rateForPriceType(choice.priceType, normalRate, bTypeRate);
  return withFigures({
    clientId: entry.key,
    productVariantId: entry.productVariantId,
    article: entry.article,
    size: entry.size,
    priceType: choice.priceType,
    normalRate,
    dznQty: cartonsToDozens(entry.cartons),
    pairRate: choice.pairRate ?? (typeRate.ok ? typeRate.rate : 0),
    pairDisc: choice.pairDisc ?? defaultLess,
    discSource: "",
  });
};

/** Reads each article and size's rate once, as it is first picked: undefined while asked, null when there is none. */
const useProductListRates = (sizes: readonly BillSize[]) => {
  const api = useDesktopApi();
  const [rates, setRates] = useState<Record<string, number | null>>({});
  const [bRates, setBRates] = useState<Record<string, number | null>>({});
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const entry of sizes) {
      if (!entry.productVariantId || asked.current.has(entry.key)) continue;
      asked.current.add(entry.key);
      void productListRate(api, entry.productVariantId).then((rate) => {
        setBRates((prev) => ({ ...prev, [entry.key]: rate.bType }));
        setRates((prev) => ({ ...prev, [entry.key]: rate.normal }));
      });
    }
  }, [api, sizes]);
  return { rates, bRates };
};

/**
 * A party's rule less per pair for each article and size, at the Product List's rate: undefined while asked. Asked again
 * whenever the party changes. Empty for a walk-in.
 */
const usePartyRuleLess = (partyId: string, sizes: readonly BillSize[], rates: Record<string, number | null>) => {
  const api = useDesktopApi();
  const [rules, setRules] = useState<{ partyId: string; less: Record<string, number> }>({ partyId: "", less: {} });
  useEffect(() => {
    if (!partyId) return;
    let current = true;
    const wanted = sizes.filter((entry) => entry.productVariantId && typeof rates[entry.key] === "number");
    void Promise.all(wanted.map(async (entry) => {
      const found = await api.resolveProductDiscountWithPrice(partyId, entry.productVariantId, rates[entry.key] ?? 0).catch(() => null);
      return [entry.key, found?.discountPerPair ?? 0] as const;
    })).then((pairs) => { if (current) setRules({ partyId, less: Object.fromEntries(pairs) }); });
    return () => { current = false; };
  }, [api, partyId, sizes, rates]);
  return rules.partyId === partyId ? rules.less : {};
};

export const useCashBillLines = (sizes: readonly BillSize[], partyId = "") => {
  const { rates, bRates } = useProductListRates(sizes);
  const ruleLess = usePartyRuleLess(partyId, sizes, rates);
  const [choices, setChoices] = useState<Record<string, LineChoice>>({});
  const [billLess, setBillLessValue] = useState(0);

  const lines = useMemo(
    () => sizes.map((entry) => lineFor(entry, rates[entry.key] ?? null, bRates[entry.key] ?? null, choices[entry.key] ?? NORMAL_CHOICE, partyId ? ruleLess[entry.key] ?? 0 : billLess)),
    [sizes, rates, bRates, choices, billLess, partyId, ruleLess]
  );
  const totals = useMemo(() => billTotals(lines), [lines]);
  /** Lines still waiting for their rate, and those the Product List has none for. */
  const pricing = sizes.some((entry) => !(entry.key in rates) || (partyId !== "" && typeof rates[entry.key] === "number" && !(entry.key in ruleLess)));
  const missingRate = sizes.filter((entry) => rates[entry.key] === null).map((entry) => entry.key);

  const choose = (index: number, patch: Partial<LineChoice>) => {
    const key = lines[index]?.clientId;
    if (key) setChoices((prev) => ({ ...prev, [key]: { ...(prev[key] ?? NORMAL_CHOICE), ...patch } }));
  };

  /** The quantity comes from the colours: only the rate and the less are typed on a line. */
  const changeField = (index: number, field: EditableLineField, value: number) => {
    if (field === "pairRate") choose(index, { pairRate: value });
    if (field === "pairDisc") choose(index, { pairDisc: value });
  };

  /** NORMAL takes the Product List's rate again, B-TYPE the set's B price; false when B-TYPE cannot be had. */
  const changePriceType = (index: number, priceType: PriceType): boolean => {
    const line = lines[index];
    if (!line || !rateForPriceType(priceType, line.normalRate, bRates[line.clientId ?? ""] ?? null).ok) return false;
    choose(index, { priceType, pairRate: null });
    return true;
  };

  /** The bill's less: every line takes it, whatever was typed on a line before. */
  const setBillLess = (value: number) => {
    setBillLessValue(value);
    setChoices((prev) => Object.fromEntries(Object.entries(prev).map(([key, choice]) => [key, { ...choice, pairDisc: null }])));
  };

  const reset = useCallback(() => {
    setChoices({});
    setBillLessValue(0);
  }, []);

  /** A saved bill's own prices, to edit them: each line's type, rate and less as saved, and the bill's less. */
  const loadSaved = useCallback((bill: ShowroomBill) => {
    const saved = bill.lines.map((line) => [
      `${line.article} ${line.size}`,
      { priceType: line.priceType, pairRate: fromPaisa(line.pairRatePaisa), pairDisc: fromPaisa(line.lessPerPairPaisa) },
    ]);
    setChoices(Object.fromEntries(saved));
    setBillLessValue(fromPaisa(bill.billLessPerPairPaisa));
  }, []);

  return { lines, totals, billLess, pricing, missingRate, changeField, changePriceType, setBillLess, reset, loadSaved };
};

export type CashBillLines = ReturnType<typeof useCashBillLines>;
