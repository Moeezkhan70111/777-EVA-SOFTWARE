import React, { useState } from "react";
import { ConfirmDialog } from "../../../components/shared/ConfirmDialog";
import { StateView } from "../../../components/shared/StateView";
import { copy } from "../../../config/copy";
import { formatDateTime } from "../../../utils/dates";
import { useNotifications } from "../../../state/NotificationsContext";
import { formatQuantity } from "../../rawMaterial/rawMaterial";
import { useScanSessionPackets, type ScanSessionRef, type SessionPacket } from "./useScanSessionPackets";

// EDIT AND DELETE A SCANNED SESSION (owner, 15 Dec 2026, local 139), one dialog for Move in receipts and Move out.
//
//   edit     tick the packets that should not be on it; they are taken back
//   delete   every packet on it is taken back
//
// The data layer decides what can be taken back and says why not; this only asks and shows the answer.

const words = copy.scanReversal;

export type ScanSessionAction = "edit" | "delete";

interface ScanSessionEditorProps {
  session: ScanSessionRef;
  action: ScanSessionAction;
  token?: string;
  onClose: () => void;
  /** After packets were taken back, so the list can read the session again. */
  onChanged: () => void;
}

const PacketChecklist: React.FC<{ packets: SessionPacket[]; chosen: Set<string>; onToggle: (eventId: string) => void }> = ({ packets, chosen, onToggle }) => (
  <div className="table-container ssr-packets">
    <table className="data-table">
      <thead>
        <tr>
          <th scope="col" aria-label={words.edit} />
          <th scope="col">{words.columns.qr}</th>
          <th scope="col">{words.columns.material}</th>
          <th scope="col" className="ssr-num">{words.columns.quantity}</th>
          <th scope="col">{words.columns.time}</th>
        </tr>
      </thead>
      <tbody>
        {packets.map((packet) => (
          <tr key={packet.eventId}>
            <td>
              <input
                type="checkbox"
                className="ssr-check"
                aria-label={words.selectPacket(packet.qrId)}
                checked={chosen.has(packet.eventId)}
                onChange={() => onToggle(packet.eventId)}
              />
            </td>
            <td className="cell-mono">{packet.qrId}</td>
            <td>{packet.itemDisplayName}</td>
            <td className="ssr-num">
              {formatQuantity(packet.quantity)} {packet.unitCode}
            </td>
            <td>{formatDateTime(packet.at)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const ScanSessionEditor: React.FC<ScanSessionEditorProps> = ({ session, action, token, onClose, onChanged }) => {
  const { packets, loading, error, reverse } = useScanSessionPackets(session, token);
  const { push } = useNotifications();
  const [chosen, setChosen] = useState<Set<string>>(new Set());

  const toggle = (eventId: string) =>
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(eventId)) next.delete(eventId);
      else next.add(eventId);
      return next;
    });

  const confirm = async (): Promise<string | null> => {
    if (loading || error) return error ?? words.loading;
    if (packets.length === 0) return words.empty;
    if (action === "edit" && chosen.size === 0) return words.chooseOne;
    const reply = await reverse(action === "edit" ? [...chosen] : null);
    if (!reply.accepted) return reply.reason;
    push("success", words.done(reply.reversed, session.code));
    onChanged();
    return null;
  };

  const editing = action === "edit";
  return (
    <ConfirmDialog
      title={editing ? words.editTitle(session.code) : words.deleteTitle(session.code)}
      facts={[
        { label: words.party, value: session.partyName ?? "—" },
        { label: words.day, value: formatDateTime(session.startedAt) },
        { label: words.packets, value: loading ? "…" : String(packets.length) },
      ]}
      explain={editing ? words.explainEdit[session.direction] : words.explainDelete[session.direction]}
      warning={words.warning}
      confirmLabel={editing ? words.removeSelected(chosen.size) : words.deleteFor(session.code)}
      busyLabel={words.working}
      tone="danger"
      onConfirm={confirm}
      onClose={onClose}
    >
      {loading ? <StateView kind="loading" compact message={words.loading} /> : null}
      {error ? <StateView kind="error" compact message={error} /> : null}
      {!loading && !error && packets.length === 0 ? <StateView kind="empty" compact title={words.empty} /> : null}
      {editing && !loading && !error && packets.length > 0 ? <PacketChecklist packets={packets} chosen={chosen} onToggle={toggle} /> : null}
    </ConfirmDialog>
  );
};
