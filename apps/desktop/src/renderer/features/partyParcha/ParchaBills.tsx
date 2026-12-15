import React from "react";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import type { PartySummary } from "./partySummary";
import { parchaDozens, parchaRupees } from "./partySummaryLines";

// The period's bills, one row each, oldest first, with their total (the old report's left-hand list). The Customer
// Ledger's table look (R1): same classes, amounts right-aligned in tabular figures.

const text = copy.partyParcha;

export const ParchaBills: React.FC<{ summary: PartySummary }> = ({ summary }) => (
  <section className="cl-workspace card pp-box" aria-labelledby="pp-bills-title">
    <h2 id="pp-bills-title" className="cl-section-title">{text.billsTitle}</h2>
    <div className="customer-ledger-table-wrap">
      <table className="customer-ledger-table pp-table">
        <thead>
          <tr><th className="amount">#</th><th>{text.date}</th><th>{text.billNo}</th><th className="amount">{text.dozens}</th><th className="amount">{text.amount}</th></tr>
        </thead>
        <tbody>
          {summary.bills.length === 0 && <tr><td colSpan={5} className="customer-ledger-empty">{text.noBills}</td></tr>}
          {summary.bills.map((bill, index) => (
            <tr key={`${bill.date}-${bill.billNumber}-${String(index)}`}>
              <td className="amount">{index + 1}</td>
              <td>{formatDate(bill.date, bill.date)}</td>
              <td>{bill.billNumber || "-"}</td>
              <td className="amount">{parchaDozens(bill.dozens)}</td>
              <td className="amount">{parchaRupees(bill.amountPaisa)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="customer-ledger-total-row">
            <td colSpan={3}>{text.total(summary.bills.length)}</td>
            <td className="amount">{parchaDozens(summary.billDozens)}</td>
            <td className="amount">{parchaRupees(summary.billPaisa)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  </section>
);
