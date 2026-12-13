import React from "react";
import { fromPaisa, toPaisa } from "@erp/domain";
import { formatWholeMoney } from "../../app/format";
import { copy } from "../../config/copy";
import type { SupplierLedgerEntry } from "./SupplierLedgerTable";

// The period as one sum, as on the Customer Ledger, in a supplier's direction: brought forward + purchases (credit) −
// payments and claims (debit) = what we owe. The balance is the main process's; the sums are added in paisa (R15).

const text = copy.supplierLedger;
const words = copy.customerLedger;

const Term: React.FC<{ sign?: string; label: string; value: number; note?: string; total?: boolean }> = ({ sign, label, value, note, total }) => (
  <div className={total ? "cl-eq-term is-total" : "cl-eq-term"}>
    {sign && <span className="cl-eq-sign" aria-hidden="true">{sign}</span>}
    <span className="cl-eq-label">{label}</span>
    <strong className="cl-eq-value">{value < 0 ? "−" : ""}{formatWholeMoney(Math.abs(value))}</strong>
    {note && <small>{note}</small>}
  </div>
);

export const SupplierEquation: React.FC<{ entries: readonly SupplierLedgerEntry[]; openingBalance: number; closingBalance: number }> = ({ entries, openingBalance, closingBalance }) => {
  const credited = entries.filter((entry) => entry.creditAmount > 0);
  const debited = entries.filter((entry) => entry.debitAmount > 0);
  const credit = fromPaisa(credited.reduce((sum, entry) => sum + toPaisa(entry.creditAmount), 0));
  const debit = fromPaisa(debited.reduce((sum, entry) => sum + toPaisa(entry.debitAmount), 0));
  return (
    <section className="cl-equation" aria-label={words.equationLabel}>
      <Term label={words.broughtForward} value={openingBalance} />
      <Term sign="+" label={text.purchases} value={credit} note={words.entryCount(credited.length)} />
      <Term sign="−" label={text.payments} value={debit} note={words.entryCount(debited.length)} />
      <Term sign="=" label={words.balance} value={closingBalance} total />
    </section>
  );
};
