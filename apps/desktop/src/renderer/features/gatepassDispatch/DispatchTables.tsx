import React from "react";
import { formatDozens } from "../../app/format";
import { copy } from "../../config/copy";
import type { ArticleSizeGroup } from "../reports/dailyReport";
import { formatStockTransferCode } from "@erp/domain";
import type { DispatchGatepass, DispatchTransfer } from "../../types/desktopApi";
import { gatepassCode as code } from "./dispatchDay";

// The day's two tables, each in its own card (common region):
//
//   GATEPASSES   GP-000041 │ MAMA CHAPPAL · Karachi │ SK6, SK12 │ 12 dz │ Bill 200004      a row opens the gatepass
//   BY ARTICLE   SK6 · 7/10 │ BLACK 10 · NAVY 2                       │ 12 dz           colours as chips, the total last
//
// Dozens through the shared formatter (formatDozens, cartons in), tabular and right-aligned. Billed or not is said in
// words, never by colour alone.

const words = copy.gatepassDispatch;

export const GatepassTable: React.FC<{ gatepasses: readonly DispatchGatepass[]; totalCartons: number; onOpen?: (id: string) => void }> = ({ gatepasses, totalCartons, onOpen }) => (
  <section className="card gd-card" aria-labelledby="gd-gatepasses">
    <h2 id="gd-gatepasses" className="gd-card-title">{words.gatepassesTitle}</h2>
    <div className="gd-table-wrap">
      <table className="gd-table">
        <thead><tr><th>{words.columns.gatepass}</th><th>{words.columns.party}</th><th>{words.columns.articles}</th><th className="gd-num">{words.columns.dozens}</th><th>{words.columns.bill}</th></tr></thead>
        <tbody>
          {gatepasses.map((gatepass) => (
            <tr key={gatepass.id}>
              <td>{onOpen ? <button type="button" className="gd-link" onClick={() => onOpen(gatepass.id)} aria-label={words.openGatepass(code(gatepass.gatepassNumber))}>{code(gatepass.gatepassNumber)}</button> : code(gatepass.gatepassNumber)}</td>
              <td><span className="gd-party">{gatepass.partyName}</span>{gatepass.city ? <span className="gd-city">{gatepass.city}</span> : null}</td>
              <td className="gd-articles">{gatepass.articles.join(", ")}</td>
              <td className="gd-num">{formatDozens(gatepass.cartons)}</td>
              <td>{gatepass.billNumber ? <span className="gd-bill is-billed">✓ {words.billed(gatepass.billNumber)}</span> : <span className="gd-bill">{words.notBilled}</span>}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={3}>{words.total}</td><td className="gd-num" data-testid="gd-total">{formatDozens(totalCartons)}</td><td /></tr></tfoot>
      </table>
    </div>
  </section>
);

/** The day's cartons sent to the showroom (owner, 1 Jan 2027): not sales, so no party and no bill; received or in transit in words. */
export const TransferTable: React.FC<{ transfers: readonly DispatchTransfer[]; totalCartons: number }> = ({ transfers, totalCartons }) => (
  <section className="card gd-card" aria-labelledby="gd-transfers">
    <h2 id="gd-transfers" className="gd-card-title">{words.transfersTitle}</h2>
    <div className="gd-table-wrap">
      <table className="gd-table">
        <thead><tr><th>{words.columns.transfer}</th><th>{words.columns.articles}</th><th className="gd-num">{words.columns.dozens}</th><th>{words.columns.status}</th></tr></thead>
        <tbody>
          {transfers.map((transfer) => (
            <tr key={transfer.id}>
              <td>{formatStockTransferCode(transfer.transferNumber)}</td>
              <td className="gd-articles">{transfer.articles.join(", ")}</td>
              <td className="gd-num">{formatDozens(transfer.cartons)}</td>
              <td>{transfer.received ? <span className="gd-bill is-billed">✓ {words.received}</span> : <span className="gd-bill">{words.inTransit}</span>}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={2}>{words.total}</td><td className="gd-num" data-testid="gd-transfer-total">{formatDozens(totalCartons)}</td><td /></tr></tfoot>
      </table>
    </div>
  </section>
);

export const ArticleTable: React.FC<{ groups: readonly ArticleSizeGroup[] }> = ({ groups }) => (
  <section className="card gd-card" aria-labelledby="gd-articles">
    <h2 id="gd-articles" className="gd-card-title">{words.articlesTitle}</h2>
    <div className="gd-table-wrap">
      <table className="gd-table">
        <thead><tr><th>{words.columns.article}</th><th>{words.columns.colours}</th><th className="gd-num">{words.columns.dozens}</th></tr></thead>
        <tbody>
          {groups.map((group) => (
            <tr key={`${group.article}-${group.size}`}>
              <td><span className="gd-party">{group.article}</span><span className="gd-city">{group.size}</span></td>
              <td><span className="gd-chips">{group.colors.map((row) => <span key={row.color} className="gd-chip">{row.color} <b>{formatDozens(row.quantity)}</b></span>)}</span></td>
              <td className="gd-num">{formatDozens(group.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </section>
);
