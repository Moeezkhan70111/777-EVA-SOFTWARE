import React, { useEffect } from "react";
import { copy } from "../../config/copy";
import { formatWholeMoney } from "../../app/format";
import { formatDate } from "../../utils/dates";
import type { CashVoucher } from "../../types/desktopApi";
import { typeLabel } from "./LedgerRows";
import type { LedgerType } from "./ledgerTypes";

// A cash voucher opened from the ledger, read only, with Edit and Print. A sale opens in SavedBillDialog (21 Dec 2026).

const fmtDate = (value: string) => formatDate(value, value);
const fmtNum = formatWholeMoney;
const Detail: React.FC<{ label: string; value: string }> = ({ label, value }) => <div><span>{label}</span><strong>{value}</strong></div>;

const CashLineDetails: React.FC<{ line: NonNullable<CashVoucher["lines"]>[number] }> = ({ line }) => {
  const fields = [
    ["Description", line.description],
    ["Bank / Account Title", line.bankAccountTitle],
    ["Cheque Number", line.chequeNumber],
    ["Cheque Date", line.chequeDate],
    ["Online From", line.onlineFrom],
    ["Online To", line.onlineTo],
    ["Reference Number", line.referenceNo],
  ].filter(([, value]) => value);
  return <>{fields.map(([label, value]) => <span key={label}><small>{label}</small>{value}</span>)}</>;
};

export const VoucherDetail: React.FC<{ voucher: CashVoucher; type: LedgerType; onClose: () => void; onEdit?: () => void }> = ({ voucher, type, onClose, onEdit }) => {
  useEffect(() => { const handler = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); }; document.addEventListener("keydown", handler); return () => document.removeEventListener("keydown", handler); }, [onClose]);
  const cash = voucher;
  const number = `${type === "CASH_RECEIPT" ? "RV" : "PV"}-${String(cash.voucherNumber).padStart(5, "0")}`;
  const cashAmount = cash.lines && cash.lines.length > 0 ? cash.lines.reduce((sum, line) => sum + (line.receiptAmount || line.paymentAmount || 0), 0) : (cash.receiptAmount || cash.paymentAmount);
  return <div className="customer-ledger-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><div className={`customer-ledger-modal ${type === "CASH_RECEIPT" ? "receipt" : type === "CASH_PAYMENT" ? "payment" : "sale"}`} role="dialog" aria-modal="true"><div className="customer-ledger-modal-header"><div><span>{typeLabel(type)}</span><h2>{number}</h2></div><div className="customer-ledger-modal-header-actions">{onEdit && <button type="button" className="customer-ledger-print" onClick={onEdit}>✎ <span>{copy.actions.edit}</span></button>}<button type="button" className="customer-ledger-print" onClick={() => window.print()}>▣ <span>{copy.actions.print}</span></button><button type="button" onClick={onClose} aria-label="Close voucher">×</button></div></div><div className="customer-ledger-detail-grid"><Detail label={copy.columns.date} value={fmtDate(voucher.voucherDate)} /><Detail label={copy.columns.party} value={voucher.partyName} /><Detail label="Transaction" value={typeLabel(type)} /><Detail label={copy.columns.amount} value={`Rs. ${fmtNum(cashAmount)}`} /><Detail label="Mode of Transfer" value={cash.modeOfTransfer || cash.lines?.[0]?.modeOfTransfer || "Not recorded"} /><Detail label={copy.columns.description} value={cash.description || "-"} /></div>{cash.lines && <div className="customer-ledger-modal-lines"><h3>Voucher details</h3>{cash.lines.map((line, index) => <div className="customer-ledger-modal-line" key={`${line.partyId}-${index}`}><strong>{line.partyName}</strong><div className="customer-ledger-modal-line-fields"><CashLineDetails line={line} /></div><b>{line.modeOfTransfer || "Not recorded"}</b><em>Rs. {fmtNum(line.receiptAmount || line.paymentAmount)}</em></div>)}</div>}</div></div>;
};
