import React from "react";
import { fromPaisa } from "@erp/domain";
import { formatDate, formatMoney } from "../../app/format";
import { copy } from "../../config/copy";
import type { ClaimItem, ClaimVoucher } from "../../types/desktopApi";

// A saved claim, as it stands: when, every customer and their part, every line and the total. Edit (owner, 9 Dec 2026)
// puts it back in the form under its own number; Cancel claim takes it off every ledger. Both are in the top bar.

const words = copy.claimVoucher;
const cols = words.columns;
const rs = (paisa: number): string => formatMoney(fromPaisa(paisa));

/** One saved line: its customer, then an article and its pairs, or what was claimed in words (owner, 3 Dec 2026). */
const ItemRow: React.FC<{ item: ClaimItem; index: number }> = ({ item, index }) =>
  item.description ? (
    <tr><td>{index + 1}</td><td>{item.partyName}</td><td colSpan={4} className="claim-description">{item.description}</td><td className="claim-amount">{rs(item.amountPaisa)}</td></tr>
  ) : (
    <tr>
      <td>{index + 1}</td><td>{item.partyName}</td><td>{item.article} · {item.size}</td><td className="claim-num">{item.pairs}</td>
      <td className="claim-num">{rs(item.ratePaisa)}</td><td className="claim-num">{rs(item.lessPaisa)}</td><td className="claim-amount">{rs(item.amountPaisa)}</td>
    </tr>
  );

/** Each customer and what goes on their ledger; one customer reads as before, just the name. */
const Customers: React.FC<{ claim: ClaimVoucher }> = ({ claim }) => {
  if (claim.customers.length <= 1) return <>{claim.partyName}</>;
  return (
    <ul className="claim-customers">
      {claim.customers.map((customer) => <li key={customer.partyId}>{customer.partyName} · Rs. {rs(customer.amountPaisa)}</li>)}
    </ul>
  );
};

export const ClaimView: React.FC<{ claim: ClaimVoucher }> = ({ claim }) => (
  <>
    <section className="cash-voucher-card cash-voucher-header-card claim-head" aria-label={words.viewing(claim.voucherNumber)}>
      <dl className="claim-facts">
        <div><dt>{words.voucherNo}</dt><dd>{claim.voucherNumber}</dd></div>
        <div><dt>{words.date}</dt><dd>{formatDate(claim.voucherDate)}</dd></div>
        <div><dt>{claim.customers.length > 1 ? words.customers : words.customer}</dt><dd><Customers claim={claim} /></dd></div>
        <div><dt>{words.remarks}</dt><dd>{claim.remarks || "–"}</dd></div>
      </dl>
      <p className="field-help">{words.viewingNote}</p>
    </section>
    <section className="cash-voucher-card cash-voucher-amount-card">
      <div className="cash-voucher-section-title">{words.linesTitle}</div>
      <div className="cash-party-table-wrap claim-table-wrap">
        <table className="cash-party-table claim-table">
          <thead><tr><th>{cols.no}</th><th>{cols.customer}</th><th>{cols.article}</th><th>{cols.pairs}</th><th>{cols.rate}</th><th>{cols.less}</th><th>{cols.amount}</th></tr></thead>
          <tbody>
            {claim.items.map((item, index) => <ItemRow key={`${item.partyId}-${item.article}-${item.size}-${index}`} item={item} index={index} />)}
            <tr className="cash-party-total claim-total"><td colSpan={6}>{words.total}</td><td data-testid="claim-total">Rs. {rs(claim.totalPaisa)}</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </>
);
