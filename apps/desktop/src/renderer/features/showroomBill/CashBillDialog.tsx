import React from "react";
import { copy } from "../../config/copy";
import { SavedBillDialog } from "../billing/SavedBillDialog";
import { NO_POWERS, SavedBillPayments, useSavedPaymentActions } from "./BillPayments";
import { PaymentTermBadge } from "./PaymentTermBadge";
import { billLinesOf, customerFacts } from "./showroomAdapters";
import type { ShowroomBill } from "./showroomBillReply";

// A showroom bill read on a factory computer (owner, 17 Dec 2026), in the same window as a factory sale voucher
// (owner, 21 Dec 2026). Nothing on it is changed here: only the showroom's computer edits or cancels a bill. A cash
// bill shows its payments under the totals; a credit bill is on the party's ledger.

interface CashBillDialogProps {
  bill: ShowroomBill;
  /** An administrator at the factory (PC1) confirms the showroom's online payments (owner, 18 Dec 2026). */
  canConfirm: boolean;
  onUpdated: (bill: ShowroomBill) => void;
  onPrint: (bill: ShowroomBill) => void;
  onClose: () => void;
}

const CancelledNotice: React.FC<{ bill: ShowroomBill }> = ({ bill }) => (
  <div className="gp-alert gp-alert--warn" role="status">
    <strong>✕ {copy.showroomBill.statuses.CANCELLED}</strong> {bill.cancelReason ? `— ${bill.cancelReason}. ` : ""}{copy.showroomBill.cancelledBillNote}
  </div>
);

export const CashBillDialog: React.FC<CashBillDialogProps> = ({ bill, canConfirm, onUpdated, onPrint, onClose }) => {
  const payments = useSavedPaymentActions(onUpdated);
  const customer = customerFacts(bill);
  const onCredit = Boolean(bill.partyId);
  return (
    <SavedBillDialog site="SHOWROOM" code={bill.code} date={bill.businessDate} buyer={[customer.partyName, customer.city].filter(Boolean).join(" · ")}
      badges={<PaymentTermBadge onCredit={onCredit} />}
      lines={billLinesOf(bill)} bookNo={bill.bookNo} remarks={bill.remarks}
      notice={bill.status === "CANCELLED" ? <CancelledNotice bill={bill} /> : null}
      onPrint={() => onPrint(bill)} onClose={onClose}>
      {onCredit ? null : <SavedBillPayments bill={bill} powers={canConfirm ? { ...NO_POWERS, confirm: true } : NO_POWERS} busy={payments.busy} onConfirm={(id) => void payments.confirm(id)} />}
    </SavedBillDialog>
  );
};
