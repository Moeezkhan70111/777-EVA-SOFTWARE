import React from "react";
import { copy } from "../../../config/copy";
import { TabStrip } from "../../../components/shared/TabStrip";
import { QrJourneyPage } from "../../../pages/QrJourneyPage";

// RETURN's work area (owner, 21 Dec 2026): the QR Journey, so the storekeeper can look a packet up while the contractor
// is at the counter — its supplier, every Move Out and who it went to, and every return and who brought it back.
// The scanning itself is on the rail (ScanInRail with kind RETURN).

interface ReturnWorkAreaProps {
  token: string;
  username?: string;
}

export const ReturnWorkArea: React.FC<ReturnWorkAreaProps> = ({ username }) => (
  <div className="sp-work sp-work--returning">
    <TabStrip items={[{ id: "journey", label: copy.storePage.tabs.qrJourney }]} active="journey" onSelect={() => undefined} label={copy.storePage.returningSections} />
    <section className="sp-work-pane" aria-label={copy.storePage.returningSections}>
      <QrJourneyPage username={username} />
    </section>
  </div>
);
