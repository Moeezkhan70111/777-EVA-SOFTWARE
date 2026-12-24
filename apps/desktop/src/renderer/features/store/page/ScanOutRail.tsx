import React, { useCallback, useState } from "react";
import { ISSUE_SESSION_KIND, type IssueSessionKind } from "@erp/domain";
import { copy } from "../../../config/copy";
import { RawMaterialOutputPage } from "../../../pages/RawMaterialOutputPage";
import { ScanRailHeader } from "./ScanRailHeader";
import { StorePrintButton } from "../StorePrintButton";
import type { StationStatus } from "./stationStatus";

// ISSUING's scan panel — Scan Out (0.3.7, with the 0.3.8 party badges and the party-locked session;
// 1 Nov 2026 look, as Move in): Ready / Not Ready beside its name, the party, READY TO SCAN with
// Start session inside it, then the party, End session and the session card once one is open, with
// Print slip in the head. A machine program sheet scanned into it opens the program; its open
// session is what a program batch rides onto the same slip.

interface ScanOutRailProps {
  token: string;
  username?: string;
  hidden: boolean;
  active: boolean;
  /** Where its session stands, as it last reported it. */
  status: StationStatus;
  onStatus: (status: StationStatus) => void;
  /** Move Out only: a scanned program sheet opens the program. Return Move Out has none. */
  onMachineProgramScan?: (code: string) => void;
  /** Move Out to a contractor (the default), or Return Move Out to a supplier (owner, 22 Dec 2026). */
  kind?: IssueSessionKind;
}

export const ScanOutRail: React.FC<ScanOutRailProps> = ({ token, username, hidden, active, status, onStatus, onMachineProgramScan, kind = ISSUE_SESSION_KIND.ISSUE }) => {
  const title = kind === ISSUE_SESSION_KIND.SUPPLIER_RETURN ? copy.supplierReturn.railTitle : copy.moveOut.scanTitle;
  // The station's own print action, while it has a slip to print; it prints, the head shows the button.
  const [printSlip, setPrintSlip] = useState<(() => Promise<boolean>) | null>(null);
  // Wrapped, because handing setState a function would run it as an updater instead of storing it.
  const onPrintSlip = useCallback((print: (() => Promise<boolean>) | null) => setPrintSlip(() => print), []);

  return (
    <aside className="sp-rail sp-rail--out si-scan mo-scan" aria-label={title} hidden={hidden}>
      <ScanRailHeader
        title={title}
        ready={status.open}
        actions={
          printSlip ? (
            <StorePrintButton className="btn btn-primary si-scan-print" onPrint={printSlip} label={copy.store.printReceipt} />
          ) : null
        }
      />
      <RawMaterialOutputPage
        token={token}
        username={username}
        embedded
        active={active}
        onStatus={onStatus}
        onMachineProgramScan={onMachineProgramScan}
        onPrintSlip={onPrintSlip}
        kind={kind}
      />
    </aside>
  );
};
