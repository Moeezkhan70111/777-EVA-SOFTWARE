import React from "react";
import { fromPaisa } from "@erp/domain";
import { formatDate, formatMoney } from "../../app/format";
import { copy } from "../../config/copy";
import type { ClaimItem, ClaimVoucher } from "../../types/desktopApi";

// A saved claim, as it was made: who, when, every line and the total. Never edited (claimVouchers.ts): cancelled and
// made again instead, from the top bar.

const words = copy.claimVoucher;
const cols = words.columns;
const rs = (paisa: number): string => formatMoney(fromPaisa(paisa));

/** One saved line: an article and its pairs, or what was claimed in words (owner, 3 Dec 2026) across the article's columns. */
const ItemRow: React.FC<{ item: ClaimItem; index: number }> = ({ item, index }) =>
  item.description ? (
    <tr><td>{index + 1}</td><td colSpan={4} className="claim-description">{item.description}</td><td className="claim-amount">{rs(item.amountPaisa)}</td></tr>
  ) : (
    <tr>
      <td>{index + 1}</td><td>{item.article} · {item.size}</td><td className="claim-num">{item.pairs}</td>
      <td className="claim-num">{rs(item.ratePaisa)}</td><td className="claim-num">{rs(item.lessPaisa)}</td><td className="claim-amount">{rs(item.amountPaisa)}</td>
    </tr>
  );

export const ClaimView: React.FC<{ claim: ClaimVoucher }> = ({ claim }) => (
  <>
    <section className="cash-voucher-card cash-voucher-header-card claim-head" aria-label={words.viewing(claim.voucherNumber)}>
      <dl className="claim-facts">
        <div><dt>{words.voucherNo}</dt><dd>{claim.voucherNumber}</dd></div>
        <div><dt>{words.date}</dt><dd>{formatDate(claim.voucherDate)}</dd></div>
        <div><dt>{words.customer}</dt><dd>{claim.partyName}</dd></div>
        <div><dt>{words.remarks}</dt><dd>{claim.remarks || "–"}</dd></div>
      </dl>
      <p className="field-help">{words.viewingNote}</p>
    </section>
    <section className="cash-voucher-card cash-voucher-amount-card">
      <div className="cash-voucher-section-title">{words.linesTitle}</div>
      <div className="cash-party-table-wrap claim-table-wrap">
        <table className="cash-party-table claim-table">
          <thead><tr><th>{cols.no}</th><th>{cols.article}</th><th>{cols.pairs}</th><th>{cols.rate}</th><th>{cols.less}</th><th>{cols.amount}</th></tr></thead>
          <tbody>
            {claim.items.map((item, index) => <ItemRow key={`${item.article}-${item.size}-${index}`} item={item} index={index} />)}
            <tr className="cash-party-total claim-total"><td colSpan={5}>{words.total}</td><td data-testid="claim-total">Rs. {rs(claim.totalPaisa)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </>
);
