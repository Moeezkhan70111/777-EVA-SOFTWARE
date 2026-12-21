import React from "react";
import { copy } from "../../config/copy";
import { Modal } from "../../components/shared/Modal";
import { ProgressButton, type ProgressState } from "../../components/shared/ProgressButton";
import { PaymentEditor } from "./PaymentEditor";
import type { PaymentDraft } from "./usePaymentDraft";

// Taking the money (owner, 17 Dec 2026: "make receive payment and payment section a popup"): the payment rows, the
// change and the balance due in one focused dialog, as at a checkout counter. Saving a new bill opens it, and so does
// Receive payment on a saved bill that still owes. Cancel and Escape close it, nothing taken.

interface PaymentDialogProps {
  title: string;
  subtitle?: string;
  draft: PaymentDraft;
  /** What is owed before these payments, in paisa. */
  owedPaisa: number;
  /** Set when settling: what the bill had already taken. */
  alreadyPaidPaisa?: number;
  busy: boolean;
  confirmLabel: string;
  /** The confirm button's own progress, when the caller runs it (a new bill's save); else it follows busy. */
  confirmState?: ProgressState;
  /** The primary action needs at least one payment (a balance received), or none (a bill may save unpaid). */
  needsPayment: boolean;
  onConfirm: () => void;
  /** A second way through, such as saving the bill unpaid. */
  secondary?: { label: string; onClick: () => void };
  onClose: () => void;
}

export const PaymentDialog: React.FC<PaymentDialogProps> = ({
  title, subtitle, draft, owedPaisa, alreadyPaidPaisa, busy, confirmLabel, confirmState, needsPayment, onConfirm, secondary, onClose,
}) => {
  const ready = draft.valid && (!needsPayment || draft.settlement.receivedPaisa > 0);
  const footer = (
    <>
      {secondary ? <button type="button" className="btn btn-secondary" disabled={busy} onClick={secondary.onClick}>{secondary.label}</button> : null}
      <ProgressButton state={confirmState ?? (busy ? "busy" : "idle")} disabled={!ready} onClick={onConfirm} data-testid="payment-confirm"
        idleLabel={confirmLabel} busyLabel={copy.common.saving} doneLabel={copy.common.saved} />
    </>
  );
  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose} footer={footer} wide themed>
      <PaymentEditor draft={draft} owedPaisa={owedPaisa} alreadyPaidPaisa={alreadyPaidPaisa} disabled={busy} />
    </Modal>
  );
};
