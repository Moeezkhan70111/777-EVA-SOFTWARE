import React, { useState } from "react";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { copy } from "../../config/copy";

// A showroom step that needs a reason: cancelling a bill (the default words), reversing a payment or reopening a day.
// One dialog, a reason required, what happens said before it happens.

const text = copy.showroomBill;

interface CancelShowroomDialogProps {
  code: string;
  facts: ReadonlyArray<{ label: string; value: string }>;
  explain: string;
  /** Cancels with the typed reason; the reason it was refused, or null when done. */
  onCancel: (reason: string) => Promise<string | null>;
  onClose: () => void;
  /** Other words, for a step that is not a cancel. */
  words?: { title: string; confirm: string; busy: string; reasonLabel: string; reasonPlaceholder: string };
}

export const CancelShowroomDialog: React.FC<CancelShowroomDialogProps> = ({ code, facts, explain, onCancel, onClose, words }) => {
  const [reason, setReason] = useState("");
  return (
    <ConfirmDialog title={words?.title ?? text.cancelTitle(code)} facts={[...facts]} explain={explain} confirmLabel={words?.confirm ?? text.cancel}
      busyLabel={words?.busy ?? text.cancelling} tone="danger" onConfirm={() => onCancel(reason.trim())} onClose={onClose}>
      <label className="st-field">
        <span className="input-label">{words?.reasonLabel ?? text.cancelReasonLabel}</span>
        <input className="form-input" value={reason} placeholder={words?.reasonPlaceholder ?? text.cancelReasonPlaceholder} onChange={(event) => setReason(event.target.value)} />
      </label>
    </ConfirmDialog>
  );
};
