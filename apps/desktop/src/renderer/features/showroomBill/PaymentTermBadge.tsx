import React from "react";
import { copy } from "../../config/copy";

// Cash or Credit at the bill's top right (owner, 21 Dec 2026), in place of a note: a walk-in pays at the counter,
// a ledger party buys on credit and pays at the factory. Words and colour together (R18).

const text = copy.showroomBill.terms;

export const PaymentTermBadge: React.FC<{ onCredit: boolean }> = ({ onCredit }) => {
  const term = onCredit ? "CREDIT" : "CASH";
  return (
    <span className={`sr-term sr-term-${term.toLowerCase()}`} title={text.hints[term]} data-testid="payment-term">
      <span className="sr-term-dot" aria-hidden="true" />{text.labels[term]}
    </span>
  );
};
