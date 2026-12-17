import React, { useState } from "react";
import { TRANSFER_SETTLEMENT, type TransferSettlement } from "@erp/domain";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import { dozensText } from "./stockTransferRules";
import type { Transfer, TransferLine } from "./stockTransferReply";
import type { TransferWrites } from "./useStockTransfers";

// The two decisions on a transfer that need a word from the person: why it is cancelled, and what happened to a short.
// Both on the shared ConfirmDialog; a refusal keeps it open with the reason (docs/56 Peak-End: calm, says how to fix).

const text = copy.stockTransfer;

interface DecisionProps {
  transfer: Transfer;
  writes: TransferWrites;
  onClose: () => void;
}

export const CancelTransferDialog: React.FC<DecisionProps> = ({ transfer, writes, onClose }) => {
  const [reason, setReason] = useState("");
  const facts = [
    { label: text.directions[transfer.direction], value: formatDate(transfer.businessDate) },
    { label: text.sentColumn, value: dozensText(transfer.cartonsSent) },
  ];
  const confirm = async (): Promise<string | null> => {
    const result = await writes.cancel(transfer, reason.trim());
    return result.ok ? null : result.reason;
  };
  return (
    <ConfirmDialog title={text.cancelTitle(transfer.code)} facts={facts} explain={text.cancelExplain} confirmLabel={text.cancel}
      busyLabel={text.cancelling} tone="danger" onConfirm={confirm} onClose={onClose}>
      <label className="st-field">
        <span className="input-label">{text.cancelReasonLabel}</span>
        <input className="form-input" value={reason} placeholder={text.cancelReasonPlaceholder} onChange={(event) => setReason(event.target.value)} />
      </label>
    </ConfirmDialog>
  );
};

const SETTLEMENTS: readonly TransferSettlement[] = Object.values(TRANSFER_SETTLEMENT);

export const SettleShortDialog: React.FC<DecisionProps & { line: TransferLine }> = ({ transfer, line, writes, onClose }) => {
  // No default: every choice moves stock differently, so the person picks one (docs/56 Default Effect).
  const [choice, setChoice] = useState<TransferSettlement | null>(null);
  const facts = [
    { label: transfer.code, value: text.directions[transfer.direction] },
    { label: text.differenceColumn, value: text.shortBadge(dozensText(line.short)) },
  ];
  const confirm = async (): Promise<string | null> => {
    if (choice === null) return text.settleLabel;
    const result = await writes.settle(transfer, line.id, choice);
    return result.ok ? null : result.reason;
  };
  return (
    <ConfirmDialog title={text.settleTitle(line.article, line.size, line.color)} facts={facts} explain={text.settleExplain(dozensText(line.short))}
      confirmLabel={text.settle} busyLabel={text.settling} tone="primary" onConfirm={confirm} onClose={onClose}>
      <fieldset className="st-choices">
        <legend className="input-label">{text.settleLabel}</legend>
        {SETTLEMENTS.map((settlement) => (
          <label key={settlement} className="st-choice">
            <input type="radio" name="st-settlement" value={settlement} checked={choice === settlement} onChange={() => setChoice(settlement)} />
            {text.settleChoices[settlement]}
          </label>
        ))}
      </fieldset>
    </ConfirmDialog>
  );
};
