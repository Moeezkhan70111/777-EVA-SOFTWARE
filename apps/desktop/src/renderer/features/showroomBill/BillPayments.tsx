import React, { useState } from "react";
import { SHOWROOM_METHOD_DETAILS, fromPaisa } from "@erp/domain";
import { formatMoney } from "../../app/format";
import { copy } from "../../config/copy";
import { useNotifications } from "../../state/NotificationsContext";
import type { ShowroomPaymentDraft } from "../../types/desktopApi";
import { formatDate } from "../../utils/dates";
import { CancelShowroomDialog } from "./CancelShowroomDialog";
import { PaymentDialog } from "./PaymentDialog";
import type { ShowroomBill, ShowroomBillPayment } from "./showroomBillReply";
import { usePaymentDraft } from "./usePaymentDraft";
import { useShowroomWrites } from "./useShowroomBills";

// A saved cash bill's payments (owner, 17-18 Dec 2026): every payment it took with its state, Confirm on online money
// still waiting (on the showroom's computer, or on PC1 by an administrator), Reverse on a payment standing (a typo, or
// online money that never arrived; the showroom's computer only), and Receive payment while money is still due. Each
// action is offered only where the main process allows it; it checks everything again.

const text = copy.showroomPayment;
const rs = (paisa: number) => `Rs. ${formatMoney(fromPaisa(paisa))}`;
const STATUS_BADGE = { CONFIRMED: "badge-ok", UNCONFIRMED: "badge-warn", REFUNDED: "badge-err", REVERSED: "badge-err" } as const;
const STATUS_MARK = { CONFIRMED: "✓", UNCONFIRMED: "⏳", REFUNDED: "↩", REVERSED: "↺" } as const;
const STATE_BADGE = { PAID: "badge-ok", AWAITING: "badge-info", PART_PAID: "badge-warn", UNPAID: "badge-err", ON_ACCOUNT: "badge-info" } as const;

/** The bill's state of payment, in words and colour (R18). */
export const PaidStateBadge: React.FC<{ bill: ShowroomBill }> = ({ bill }) =>
  bill.status === "CANCELLED" ? null : <span className={`badge ${STATE_BADGE[bill.paidState]}`}>{text.states[bill.paidState]}</span>;

/** What each payment row may offer. */
export interface PaymentPowers {
  take: boolean;
  confirm: boolean;
  reverse: boolean;
}

export const NO_POWERS: PaymentPowers = { take: false, confirm: false, reverse: false };

/** Its details in the cash voucher's words, in its method's order: "Bank / account title: HBL 777 · …". */
const detailsText = (payment: ShowroomBillPayment): string | null => {
  const parts = SHOWROOM_METHOD_DETAILS[payment.method]
    .filter((detail) => payment.details[detail])
    .map((detail) => {
      const value = payment.details[detail]!;
      return `${copy.cashVoucher.detail[detail]}: ${detail === "chequeDate" ? formatDate(value, value) : value}`;
    });
  return parts.length ? parts.join(" · ") : null;
};

/** The quiet line under a payment: its details, change, who took it when, who confirmed it, and why it was undone. */
const factsOf = (payment: ShowroomBillPayment): string => {
  const change = payment.tenderedPaisa !== null && payment.tenderedPaisa > payment.amountPaisa
    ? text.handed(formatMoney(fromPaisa(payment.tenderedPaisa)), formatMoney(fromPaisa(payment.tenderedPaisa - payment.amountPaisa)))
    : null;
  const confirmed = payment.needsConfirm && payment.confirmedBy ? text.confirmedWhere(payment.confirmedBy, payment.confirmedSite ?? "") : null;
  const voided = payment.voidReason && payment.voidDate ? text.voidNote(payment.voidReason, formatDate(payment.voidDate, payment.voidDate), payment.voidBy ?? "") : null;
  return [payment.method === "REST" ? text.letGoNote : null, detailsText(payment), change, text.receivedOn(formatDate(payment.businessDate, payment.businessDate), payment.receivedBy), confirmed, voided]
    .filter(Boolean).join(" · ");
};

interface PaymentItemProps {
  payment: ShowroomBillPayment;
  powers: PaymentPowers;
  busy: boolean;
  onConfirm: (id: string) => void;
  onReverse: (payment: ShowroomBillPayment) => void;
}

const PaymentItem: React.FC<PaymentItemProps> = ({ payment, powers, busy, onConfirm, onReverse }) => {
  const method = text.methods[payment.method];
  const amount = formatMoney(fromPaisa(payment.amountPaisa));
  const standing = payment.status === "CONFIRMED" || payment.status === "UNCONFIRMED";
  return (
    <li className={standing ? "sr-pay-item" : "sr-pay-item is-refunded"}>
      <span className="sr-pay-item-main">
        <strong>{method}</strong>
        <span className="doc-num">{rs(payment.amountPaisa)}</span>
        <span className={`badge ${STATUS_BADGE[payment.status]}`}>{STATUS_MARK[payment.status]} {text.statuses[payment.status]}</span>
      </span>
      <span className="sr-pay-item-facts">{factsOf(payment)}</span>
      <span className="sr-pay-item-actions">
        {powers.confirm && payment.status === "UNCONFIRMED" ? (
          <button type="button" className="btn btn-secondary" disabled={busy} aria-label={text.confirmLabel(method, amount)} onClick={() => onConfirm(payment.id)}>{text.confirm}</button>
        ) : null}
        {powers.reverse && standing ? (
          <button type="button" className="btn btn-ghost" disabled={busy} aria-label={text.reverseLabel(method, amount)} onClick={() => onReverse(payment)}>{text.reverse}</button>
        ) : null}
      </span>
    </li>
  );
};

interface SavedBillPaymentsProps {
  bill: ShowroomBill;
  powers: PaymentPowers;
  busy: boolean;
  onReceive?: (payments: ShowroomPaymentDraft[]) => Promise<boolean>;
  onConfirm?: (paymentId: string) => void;
  /** Reverses with the typed reason: the reason it was refused, or null when done. */
  onReverse?: (paymentId: string, reason: string) => Promise<string | null>;
}

/** What a saved bill took, and the rest received while money is due. */
export const SavedBillPayments: React.FC<SavedBillPaymentsProps> = ({ bill, powers, busy, onReceive, onConfirm, onReverse }) => {
  const draft = usePaymentDraft(bill.duePaisa);
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState(false);
  const [reversing, setReversing] = useState<ShowroomBillPayment | null>(null);
  const canTake = powers.take && bill.status === "SAVED" && bill.duePaisa > 0 && onReceive !== undefined;
  const receive = async () => {
    if (!onReceive) return;
    setSending(true);
    try { if (await onReceive(draft.toSend())) { draft.reset(); setOpen(false); } } finally { setSending(false); }
  };
  const nothing = !powers.take && !powers.confirm && !powers.reverse;
  return (
    <section className="card gp-card gp-section" aria-labelledby="sr-paid-title">
      <div className="gp-section-head-row">
        <h2 className="gp-section-title" id="sr-paid-title">{text.history}</h2>
        <PaidStateBadge bill={bill} />
      </div>
      {bill.payments.length === 0 ? <p className="bill-field-hint">{text.noPayments}</p> : (
        <ul className="sr-pay-list">
          {bill.payments.map((payment) => (
            <PaymentItem key={payment.id} payment={payment} powers={{ ...powers, reverse: powers.reverse && bill.status === "SAVED" }} busy={busy}
              onConfirm={(id) => onConfirm?.(id)} onReverse={setReversing} />
          ))}
        </ul>
      )}
      {bill.status === "SAVED" && bill.duePaisa > 0 ? (
        <div className="sr-pay-receive">
          <p className="sr-pay-due"><strong>{text.due}</strong> {rs(bill.duePaisa)}</p>
          {canTake ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => setOpen(true)}>{text.receiveTitle}</button> : null}
        </div>
      ) : null}
      {open ? (
        <PaymentDialog title={text.receiveTitle} subtitle={bill.code} draft={draft} owedPaisa={bill.duePaisa} alreadyPaidPaisa={bill.paidPaisa + bill.unconfirmedPaisa}
          busy={busy || sending} confirmLabel={sending ? text.receiving : text.receive} needsPayment onConfirm={() => void receive()} onClose={() => setOpen(false)} />
      ) : null}
      {reversing && onReverse ? (
        <CancelShowroomDialog code={bill.code} explain={text.reverseExplain}
          facts={[{ label: text.methods[reversing.method], value: rs(reversing.amountPaisa) }]}
          words={{ title: text.reverseTitle(bill.code), confirm: text.reverse, busy: text.reversing, reasonLabel: text.reverseReasonLabel, reasonPlaceholder: text.reverseReasonPlaceholder }}
          onCancel={async (reason) => { const refused = await onReverse(reversing.id, reason); if (refused === null) setReversing(null); return refused; }}
          onClose={() => setReversing(null)} />
      ) : null}
      {nothing && bill.status === "SAVED" ? <p className="bill-field-hint">{text.readOnlyNote}</p> : null}
    </section>
  );
};

/** Receive, Confirm and Reverse on a saved bill: each answer shown, and the bill as the main process now has it handed back. */
export const useSavedPaymentActions = (onUpdated: (bill: ShowroomBill) => void, onReceived?: (bill: ShowroomBill) => void) => {
  const writes = useShowroomWrites();
  const { push } = useNotifications();
  const [busy, setBusy] = useState(false);
  const receive = async (billId: string, payments: ShowroomPaymentDraft[]): Promise<boolean> => {
    const result = await writes.receivePayment(billId, payments);
    if (!result.ok) { push("error", copy.toast.failed, result.reason); return false; }
    if (onReceived) onReceived(result.value);
    else push("success", copy.toast.updated, text.receivedToast(result.value.code));
    onUpdated(result.value);
    return true;
  };
  const confirm = async (paymentId: string) => {
    setBusy(true);
    try {
      const result = await writes.confirmPayment(paymentId);
      if (!result.ok) { push("error", copy.toast.failed, result.reason); return; }
      push("success", copy.toast.updated, text.confirmed);
      onUpdated(result.value);
    } finally { setBusy(false); }
  };
  const reverse = async (paymentId: string, reason: string): Promise<string | null> => {
    const result = await writes.reversePayment(paymentId, reason);
    if (!result.ok) return result.reason;
    push("success", copy.toast.updated, text.reversedToast(result.value.code));
    onUpdated(result.value);
    return null;
  };
  return { busy, receive, confirm, reverse };
};
