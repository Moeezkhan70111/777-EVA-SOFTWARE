import React from "react";
import { LoadMoreRows } from "../../components/shared/LoadMoreRows";
import { copy } from "../../config/copy";
import { formatWholeMoney } from "../../app/format";
import { formatDate } from "../../utils/dates";
import { ArchivedLedgerRow, archiveAmount } from "../ledgerArchive/ArchivedLedgerRow";
import type { ArchiveSummary, LedgerTimelineItem } from "../ledgerArchive/unifiedLedger";
import { balancePosition } from "../customerLedger/ledgerFigures";

// The Supplier Ledger's table (docs/53), in the Customer Ledger's look: the live entries and the old software's
// archived rows in one date order. Archived rows are shown for reference and never add to the live balance, so they
// keep their own total line. The table ends on the closing balance: the last thing read is the answer. A purchase
// bill's number opens the bill (Pending Supplier Bills, 13 Dec 2026).

export type SupplierLedgerType = "PURCHASE" | "CASH_PAYMENT" | "CASH_RECEIPT" | "CLAIM" | "OPENING_BALANCE";

export interface SupplierLedgerEntry {
  voucherId: string;
  voucherNumber: string;
  voucherDate: string;
  voucherType: SupplierLedgerType;
  description: string;
  modeOfTransfer?: string;
  debitAmount: number;
  creditAmount: number;
  balance: number;
}

const TYPE_LABEL: Record<SupplierLedgerType, string> = {
  PURCHASE: "Purchase",
  CASH_PAYMENT: "Payment",
  CASH_RECEIPT: "Receipt",
  CLAIM: copy.contractorLedger.claim,
  OPENING_BALANCE: copy.openingBalance.ledgerRow,
};
export const supplierTypeLabel = (type: SupplierLedgerType): string => TYPE_LABEL[type] ?? type;

const TYPE_CLASS: Record<SupplierLedgerType, string> = { PURCHASE: "sale", CASH_PAYMENT: "cash_payment", CASH_RECEIPT: "cash_receipt", CLAIM: "sale_return", OPENING_BALANCE: "opening" };

const fmt = formatWholeMoney;
const dash = "-";
const archiveText = copy.ledgerArchive;
const ledgerText = copy.customerLedger;
const text = copy.supplierLedger;
const COLUMNS = 7;

interface Props {
  openingBalance: number;
  closingBalance: number;
  fromDate: string;
  toDate: string;
  timeline: readonly LedgerTimelineItem<SupplierLedgerEntry>[];
  liveCount: number;
  archiveSummary: ArchiveSummary;
  totals: { debit: number; credit: number };
  refreshing: boolean;
  onOpenBill: (voucherId: string) => void;
  /** More rows to come as the reader scrolls (infinite scroll, as the customer ledger). */
  more?: { drawn: number; onMore: () => void };
}

const TypeBadge: React.FC<{ type: SupplierLedgerType }> = ({ type }) => (
  <span className={`customer-ledger-type customer-ledger-type-${TYPE_CLASS[type]}`}><span className="customer-ledger-type-dot" />{supplierTypeLabel(type)}</span>
);

const LiveRow: React.FC<{ entry: SupplierLedgerEntry; onOpenBill: (voucherId: string) => void }> = ({ entry, onOpenBill }) => {
  const isBill = entry.voucherType === "PURCHASE";
  return (
    <tr className="customer-ledger-row" onClick={isBill ? () => onOpenBill(entry.voucherId) : undefined}>
      <td>{formatDate(entry.voucherDate, entry.voucherDate)}</td>
      <td>
        {isBill
          ? <button type="button" className="customer-ledger-voucher cl-voucher-open" aria-label={text.openBill(entry.voucherNumber)} onClick={(event) => { event.stopPropagation(); onOpenBill(entry.voucherId); }}>{entry.voucherNumber}</button>
          : <span className="customer-ledger-voucher">{entry.voucherNumber}</span>}
      </td>
      <td><TypeBadge type={entry.voucherType} /></td>
      <td>{entry.description || entry.modeOfTransfer || dash}</td>
      <td className="amount debit">{entry.debitAmount ? fmt(entry.debitAmount) : dash}</td>
      <td className="amount credit">{entry.creditAmount ? fmt(entry.creditAmount) : dash}</td>
      <td className="amount balance">{fmt(entry.balance)}</td>
    </tr>
  );
};

const BroughtForwardRow: React.FC<{ amount: number; fromDate: string }> = ({ amount, fromDate }) => (
  <tr className="opening-row">
    <td>{formatDate(fromDate, fromDate)}</td><td>OB</td>
    <td><span className="customer-ledger-type customer-ledger-type-opening"><span className="customer-ledger-type-dot" />{ledgerText.broughtForward}</span></td>
    <td>{ledgerText.broughtForwardRow}</td>
    <td className="amount">{amount < 0 ? fmt(Math.abs(amount)) : dash}</td>
    <td className="amount">{amount > 0 ? fmt(amount) : dash}</td>
    <td className="amount">{fmt(amount)}</td>
  </tr>
);

const Footer: React.FC<Props> = ({ closingBalance, toDate, liveCount, archiveSummary, totals }) => {
  const position = balancePosition(closingBalance);
  return (
    <tfoot>
      <tr className="customer-ledger-total-row">
        <td colSpan={4}>{archiveSummary.rows > 0 ? archiveText.liveTotals(liveCount) : ledgerText.totalRow(liveCount)}</td>
        <td className="amount debit">{fmt(totals.debit)}</td><td className="amount credit">{fmt(totals.credit)}</td><td className="amount balance">{dash}</td>
      </tr>
      {archiveSummary.rows > 0 && (
        <tr className="customer-ledger-total-row ledger-archived-total">
          <td colSpan={4}>{archiveText.archivedTotals(archiveSummary.rows)}</td>
          <td className="amount debit">{archiveAmount(archiveSummary.debitPaisa)}</td>
          <td className="amount credit">{archiveAmount(archiveSummary.creditPaisa)}</td>
          <td className="amount balance">{archiveText.archived}</td>
        </tr>
      )}
      <tr className="cl-closing-row" data-position={position}>
        <td colSpan={6}>{ledgerText.closingRow(formatDate(toDate, toDate))} · {text.position[position]}</td>
        <td className="amount balance">{fmt(Math.abs(closingBalance))}</td>
      </tr>
    </tfoot>
  );
};

export const SupplierLedgerTable: React.FC<Props> = (props) => (
  <div className={props.refreshing ? "customer-ledger-table-wrap is-refreshing" : "customer-ledger-table-wrap"} aria-busy={props.refreshing || undefined}>
    <table className="customer-ledger-table sl-table">
      <thead><tr>
        <th>{copy.columns.date}</th><th>Voucher No.</th><th>{copy.columns.type}</th><th>{copy.columns.description}</th>
        <th className="amount">Debit (Rs.)</th><th className="amount">Credit (Rs.)</th><th className="amount">Balance (Rs.)</th>
      </tr></thead>
      <tbody>
        {props.openingBalance !== 0 && <BroughtForwardRow amount={props.openingBalance} fromDate={props.fromDate} />}
        {props.timeline.length === 0 && <tr><td colSpan={COLUMNS} className="customer-ledger-empty">{archiveText.empty}</td></tr>}
        {props.timeline.map((item) => item.kind === "archived"
          ? <ArchivedLedgerRow key={`archived-${item.entry.id}`} entry={item.entry} compact />
          : <LiveRow key={`${item.entry.voucherId}-${item.entry.voucherType}`} entry={item.entry} onOpenBill={props.onOpenBill} />)}
        {props.more && <LoadMoreRows columns={COLUMNS} drawn={props.more.drawn} label={ledgerText.loadingMore} onMore={props.more.onMore} />}
      </tbody>
      <Footer {...props} />
    </table>
  </div>
);
