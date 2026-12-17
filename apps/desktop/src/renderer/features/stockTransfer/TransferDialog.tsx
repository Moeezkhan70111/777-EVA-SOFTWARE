import React, { useState } from "react";
import { ActionMenu } from "../../components/shared/ActionMenu";
import { Modal } from "../../components/shared/Modal";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { formatDate, formatDateTime } from "../../utils/dates";
import { CancelTransferDialog, SettleShortDialog } from "./TransferDecisions";
import { ReceiveForm } from "./ReceiveForm";
import { TransferLinesTable } from "./TransferLinesTable";
import { StatusBadge } from "./TransferList";
import { transferActions, type MayWrite } from "./stockTransferRules";
import type { Transfer, TransferLine } from "./stockTransferReply";
import { useTransfer, type TransferWrites } from "./useStockTransfers";

// ONE TRANSFER: its lines as sent and as received, and the steps this computer may take on it. One dialog at a time:
// receiving, cancelling and settling replace the view rather than stack on it, so Escape always closes what shows.

const text = copy.stockTransfer;

type Mode = { kind: "view" } | { kind: "receive" } | { kind: "cancel" } | { kind: "settle"; line: TransferLine };

interface TransferDialogProps {
  transferId: string;
  writes: TransferWrites;
  mayWrite: MayWrite;
  onClose: () => void;
  onEdit: (transfer: Transfer) => void;
}

/** Who sent it and when, and what happened since, one line each. */
const History: React.FC<{ transfer: Transfer }> = ({ transfer }) => (
  <ul className="st-history">
    <li>{text.sentLine(transfer.sentBy, formatDateTime(transfer.sentAt))}</li>
    {transfer.editedAt ? <li>{text.editedLine(formatDateTime(transfer.editedAt))}</li> : null}
    {transfer.receivedBy && transfer.receivedAt ? <li>{text.receivedLine(transfer.receivedBy, formatDateTime(transfer.receivedAt))}</li> : null}
    {transfer.cancelledAt ? <li>{text.cancelledLine(formatDateTime(transfer.cancelledAt), transfer.cancelReason ?? "")}</li> : null}
    {transfer.remarks ? <li>{transfer.remarks}</li> : null}
  </ul>
);

const View: React.FC<{ transfer: Transfer; mayWrite: MayWrite; onClose: () => void; onMode: (mode: Mode) => void; onEdit: () => void }> = ({
  transfer, mayWrite, onClose, onMode, onEdit,
}) => {
  const actions = transferActions(transfer, mayWrite);
  const menu = [
    ...(actions.edit ? [{ id: "edit", label: text.edit, onSelect: onEdit }] : []),
    ...(actions.cancel ? [{ id: "cancel", label: text.cancel, danger: true, onSelect: () => onMode({ kind: "cancel" }) }] : []),
  ];
  return (
    <Modal title={transfer.code} subtitle={`${text.directions[transfer.direction]} · ${formatDate(transfer.businessDate)}`} onClose={onClose}
      wide themed dismissLabel={text.close}
      headerAction={menu.length > 0 ? <ActionMenu label={text.actionsLabel(transfer.code)} compact groups={[{ label: "", items: menu }]} /> : undefined}
      footer={actions.receive ? <button type="button" className="btn btn-primary" onClick={() => onMode({ kind: "receive" })}>{text.receive}</button> : null}>
      <div className="st-detail-head">
        <StatusBadge transfer={transfer} />
        <History transfer={transfer} />
      </div>
      <TransferLinesTable transfer={transfer} canSettle={actions.settle} onSettle={(line) => onMode({ kind: "settle", line })} />
    </Modal>
  );
};

export const TransferDialog: React.FC<TransferDialogProps> = ({ transferId, writes, mayWrite, onClose, onEdit }) => {
  const [mode, setMode] = useState<Mode>({ kind: "view" });
  const loaded = useTransfer(transferId);
  const transfer = loaded.value;
  const back = () => setMode({ kind: "view" });

  if (transfer === null) {
    return (
      <Modal title={text.listLabel} onClose={onClose} themed dismissLabel={text.close}>
        {loaded.error ? <StateView kind="error" message={loaded.error} onRetry={() => void loaded.reload()} /> : <StateView kind="loading" message={text.loading} />}
      </Modal>
    );
  }
  if (mode.kind === "receive") return <ReceiveForm transfer={transfer} writes={writes} onClose={back} />;
  if (mode.kind === "cancel") return <CancelTransferDialog transfer={transfer} writes={writes} onClose={back} />;
  if (mode.kind === "settle") return <SettleShortDialog transfer={transfer} line={mode.line} writes={writes} onClose={back} />;
  return <View transfer={transfer} mayWrite={mayWrite} onClose={onClose} onMode={setMode} onEdit={() => onEdit(transfer)} />;
};
