import React, { useState } from "react";
import { copy } from "../../../config/copy";
import { ScanSessionEditor, type ScanSessionAction } from "./ScanSessionEditor";
import type { ScanSessionRef } from "./useScanSessionPackets";

// The Edit and Delete buttons of one scanned session in a list (Move in Receipts, Move out Issued), and the dialog
// they open. One component so both lists offer the same two actions, worded the same (R1).

interface ScanSessionActionsProps {
  session: ScanSessionRef;
  token?: string;
  /** No packets on it: nothing to edit or delete. */
  disabled?: boolean;
  onChanged: () => void;
}

export const ScanSessionActions: React.FC<ScanSessionActionsProps> = ({ session, token, disabled = false, onChanged }) => {
  const [action, setAction] = useState<ScanSessionAction | null>(null);
  return (
    <>
      <button type="button" className="btn btn-secondary btn-sm" aria-label={copy.scanReversal.editFor(session.code)} disabled={disabled} onClick={() => setAction("edit")}>
        {copy.scanReversal.edit}
      </button>
      <button type="button" className="btn btn-danger btn-sm" aria-label={copy.scanReversal.deleteFor(session.code)} disabled={disabled} onClick={() => setAction("delete")}>
        {copy.scanReversal.delete}
      </button>
      {action ? <ScanSessionEditor session={session} action={action} token={token} onClose={() => setAction(null)} onChanged={onChanged} /> : null}
    </>
  );
};
