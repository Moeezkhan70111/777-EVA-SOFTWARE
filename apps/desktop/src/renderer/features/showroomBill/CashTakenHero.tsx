import React from "react";
import { fromPaisa, pairsToDozens } from "@erp/domain";
import { formatWholeMoney } from "../../app/format";
import { copy } from "../../config/copy";
import type { ShowroomBillTotals } from "./showroomBillReply";

// THE CASH TAKEN: Cash Bills' one figure, alone in the blue (von Restorff, docs/56), in the Customer Balance hero's look
// (cl-hero, R1). Net after the less, over the saved bills the search and dates match; cancelled ones never count.

interface CashTakenHeroProps {
  totals: ShowroomBillTotals;
  period: string;
  refreshing: boolean;
}

const text = copy.cashBillList;

export const CashTakenHero: React.FC<CashTakenHeroProps> = ({ totals, period, refreshing }) => (
  <section className="cl-hero cash-bill-hero" aria-label={text.takenLabel} aria-busy={refreshing || undefined}>
    <span className="cl-hero-label">{text.takenLabel} <small>{period}</small></span>
    <strong className="cl-hero-figure" data-testid="cash-taken">Rs. {formatWholeMoney(fromPaisa(totals.netPaisa))}</strong>
    <p className="cl-hero-note">{text.takenNote(totals.bills, pairsToDozens(totals.pairs))}</p>
  </section>
);
