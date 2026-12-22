import React, { useState } from "react";
import { STORE_DIRECTION, STORE_PURPOSE, type StoreDirection } from "@erp/domain";
import type { AppRoute } from "../../../app/routes";
import { copy } from "../../../config/copy";
import { TabStrip } from "../../../components/shared/TabStrip";
import { QrJourneyPage } from "../../../pages/QrJourneyPage";
import { RawMaterialSection } from "../../rawMaterial/RawMaterialSection";
import type { useRawMaterialLookups } from "../../rawMaterial/useRawMaterialLookups";
import { ManualEntry } from "../sections/ManualEntry";
import { RETURN_TABS, allowedTabs, shownTab, type ReturnTab, type StoreAccess } from "./storeTabs";

// BOTH RETURNS' work area: By hand | Stock | QR Journey. Scanning is on the rail.
//   Return Move In (owner, 21 Dec 2026): a contractor brings back what was moved out to them (ScanInRail, kind RETURN).
//   Return Move Out (owner, 22 Dec 2026): material goes back to its supplier (ScanOutRail, kind SUPPLIER_RETURN).
// A return only records the movement: no ledger, no supplier bill, no Machine Program.

interface ReturnWorkAreaProps {
  /** IN: Return Move In, from a contractor. OUT: Return Move Out, to a supplier. */
  direction: StoreDirection;
  token: string;
  username?: string;
  isAdmin: boolean;
  access: StoreAccess;
  lookups: ReturnType<typeof useRawMaterialLookups>;
  onNavigate: (route: AppRoute) => void;
}

export const ReturnWorkArea: React.FC<ReturnWorkAreaProps> = ({ direction, token, username, isAdmin, access, lookups, onNavigate }) => {
  const [chosen, setChosen] = useState<ReturnTab>("byHand");
  const allowed = allowedTabs(RETURN_TABS, access);
  const tab = shownTab(chosen, allowed) ?? "byHand";
  const sections = direction === STORE_DIRECTION.OUT ? copy.storePage.returningOutSections : copy.storePage.returningSections;

  const pane = (() => {
    if (tab === "journey") return <QrJourneyPage username={username} />;
    if (tab === "stock") {
      return (
        <RawMaterialSection
          tab="stock"
          lookups={lookups}
          username={username}
          isAdmin={isAdmin}
          canRemoveMaterial={access.removeMaterial}
          onGenerateLabels={() => undefined}
          onLabelsItemConsumed={() => undefined}
          onNavigate={onNavigate}
        />
      );
    }
    return <ManualEntry direction={direction} purpose={STORE_PURPOSE.RETURN} token={token} username={username} />;
  })();

  return (
    <div className="sp-work sp-work--returning">
      <TabStrip items={allowed.map((entry) => ({ id: entry.id, label: entry.label }))} active={tab} onSelect={setChosen} label={sections} />
      <section className="sp-work-pane" aria-label={sections}>
        {pane}
      </section>
    </div>
  );
};
