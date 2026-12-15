import React from "react";
import { copy } from "../../config/copy";
import type { LessLine, PartySummary } from "./partySummary";
import { parchaDozens, parchaRupees, summaryLines, type SummaryLine } from "./partySummaryLines";

// How the balance is made, line by line, read top to bottom (partySummaryLines: the PDF's and the spreadsheet's same
// lines). The two results, Balance and Net balance, stand out; the less is broken down by product group under its own
// line. When the sum does not come out at the ledger's balance it says so in words (never colour alone, R18).

const text = copy.partyParcha;

const LessRows: React.FC<{ less: readonly LessLine[] }> = ({ less }) => (
  <>
    <tr className="pp-less-head">
      <td /><td>{text.lessGroup}</td><td className="amount">{text.dozens}</td><td className="amount">{text.lessPerDozen}</td><td />
    </tr>
    {less.map((line) => (
      <tr key={`${line.group}-${String(line.perDozenPaisa)}`} className="pp-less">
        <td /><td>{line.group || text.noGroup}</td>
        <td className="amount">{parchaDozens(line.dozens)}</td>
        <td className="amount">{parchaRupees(line.perDozenPaisa)}</td>
        <td className="amount">{parchaRupees(line.amountPaisa)}</td>
      </tr>
    ))}
  </>
);

const Line: React.FC<{ item: SummaryLine }> = ({ item }) => (
  <>
    <tr className={item.total ? "pp-line is-total" : "pp-line"}>
      <td className="pp-sign" aria-hidden="true">{item.sign}</td>
      <td colSpan={3}>{item.label}</td>
      <td className="amount">{parchaRupees(item.paisa)}</td>
    </tr>
    {item.less && item.less.length > 0 && <LessRows less={item.less} />}
  </>
);

export const ParchaSummary: React.FC<{ summary: PartySummary; period: string }> = ({ summary, period }) => (
  <section className="cl-workspace card pp-box" aria-labelledby="pp-summary-title">
    <h2 id="pp-summary-title" className="cl-section-title">{text.title} <small className="pp-period">{period}</small></h2>
    <table className="customer-ledger-table pp-table pp-figures">
      <tbody>{summaryLines(summary).map((item) => <Line key={item.label} item={item} />)}</tbody>
    </table>
    {!summary.reconciles && <p className="pp-warning" role="alert">⚠ {text.notReconciled}</p>}
  </section>
);
