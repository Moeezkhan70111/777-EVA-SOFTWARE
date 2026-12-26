import React, { useMemo } from "react";
import { copy } from "../../config/copy";
import type { Party } from "../../types/desktopApi";
import { PartyCard } from "../parties/PartyCard";
import { SearchSelect, type SelectOption } from "./SearchSelect";
import type { PartyBalanceState } from "../parties/usePartyBalance";

// Who the Gatepass is for (بل بنام), with the party's current balance once chosen, and the book's optional transport
// line (Bilty No. / Via / Remarks). One row (owner, 26 Dec 2026: "make it more compact"): the party search, then the
// three transport boxes beside it; the chosen party's code, city and balance on one thin line under the search.
//
//   [ ASHRAF CHAPPAL HYDERABAD        × ] [ Bilty No. (optional) ] [ Via (optional) ] [ Remarks (optional) ]
//     PTY-000025 · Hyderabad      Current balance Rs 12,000

export interface TransportFields {
  biltyNumber: string;
  transportVia: string;
  remarks: string;
}

interface PartySectionProps {
  parties: Party[];
  loading: boolean;
  partyId: string;
  party: Party | null;
  balance: PartyBalanceState;
  transport: TransportFields;
  onPartyChange: (id: string) => void;
  onTransportChange: (patch: Partial<TransportFields>) => void;
  /** Editing a billed gatepass: the party is the bill's and cannot change. */
  partyLocked?: boolean;
}

/** One optional transport box: named by its label, "Bilty No. (optional)" inside it. */
const TransportBox: React.FC<{ label: string; maxLength: number; value: string; onChange: (value: string) => void }> = ({ label, maxLength, value, onChange }) => (
  <input className="form-input" type="text" aria-label={label} placeholder={copy.gatepass.optionalField(label)} maxLength={maxLength}
    value={value} onChange={(event) => onChange(event.target.value)} />
);

export const PartySection: React.FC<PartySectionProps> = ({ parties, loading, partyId, party, balance, transport, onPartyChange, onTransportChange, partyLocked = false }) => {
  const options = useMemo<SelectOption[]>(
    () => parties.map((p) => ({ id: p.id, label: p.partyName, sub: [p.partyCode, p.city].filter(Boolean).join(" · ") })),
    [parties]
  );

  return (
    <section className="card gp-card gp-section" data-testid="gatepass-party-section">
      <h2 className="sr-only">{copy.gatepass.partySection}</h2>
      <div className="gp-party-row">
        <div className="gp-party-field">
          <SearchSelect
            id="gp-party"
            label={copy.gatepass.partyLabel}
            hideLabel
            placeholder={copy.gatepass.partyPlaceholder}
            options={options}
            value={partyId}
            onChange={onPartyChange}
            loading={loading}
            disabled={partyLocked}
            emptyText={parties.length === 0 ? copy.gatepass.partyEmpty : copy.gatepass.partyNoMatch}
            autoFocus
          />
          {partyLocked ? <p className="gp-note" data-testid="gatepass-party-locked">{copy.gatepass.partyLockedNote}</p> : null}
          {party && <PartyCard party={party} balance={balance} compact />}
        </div>
        <div className="gp-transport">
          <TransportBox label={copy.gatepass.biltyNumber} maxLength={60} value={transport.biltyNumber} onChange={(biltyNumber) => onTransportChange({ biltyNumber })} />
          <TransportBox label={copy.gatepass.transportVia} maxLength={120} value={transport.transportVia} onChange={(transportVia) => onTransportChange({ transportVia })} />
          <TransportBox label={copy.columns.remarks} maxLength={240} value={transport.remarks} onChange={(remarks) => onTransportChange({ remarks })} />
        </div>
      </div>
    </section>
  );
};
