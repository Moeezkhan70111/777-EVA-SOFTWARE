import React, { useState } from "react";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { copy } from "../../config/copy";

// Cancelling a showroom gatepass or bill: one dialog, a reason required, what happens said before it happens.

const text = copy.showroomBill;

interface CancelShowroomDialogProps {
  code: string;
  facts: ReadonlyArray<{ label: string; value: string }>;
  explain: string;
  /** Cancels with the typed reason; the reason it was refused, or null when done. */
  onCancel: (reason: string) => Promise<string | null>;
  onClose: () => void;
}

export const CancelShowroomDialog: React.FC<CancelShowroomDialogProps> = ({ code, facts, explain, onCancel, onClose }) => {
  const [reason, setReason] = useState("");
  return (
    <ConfirmDialog title={text.cancelTitle(code)} facts={[...facts]} explain={explain} confirmLabel={text.cancel}
      busyLabel={text.cancelling} tone="danger" onConfirm={() => onCancel(reason.trim())} onClose={onClose}>
      <label className="st-field">
        <span className="input-label">{text.cancelReasonLabel}</span>
        <input className="form-input" value={reason} placeholder={text.cancelReasonPlaceholder} onChange={(event) => setReason(event.target.value)} />
      </label>
    </ConfirmDialog>
  );
};
