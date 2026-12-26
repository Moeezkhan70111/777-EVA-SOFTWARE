import React, { useMemo } from "react";
import { formatWholeMoney } from "../../app/format";
import { copy } from "../../config/copy";
import type { Party } from "../../types/desktopApi";
import { formatBalance } from "../parties/PartyCard";
import { SearchSelect, type SelectOption } from "./SearchSelect";
import type { PartyBalanceState } from "../parties/usePartyBalance";

// Who the Gatepass is for (بل بنام), in one compact row (owner, 26 Dec 2026): the party search, then the bill-book
// number the clerk types (kept with the gatepass and written on its bill, local 142), the party's current balance and
// its balance limit. The chosen party's code and city sit on one thin line under the search.
//
//   [ ASHRAF CHAPPAL HYDERABAD      × ] [ Book No.     ] [ CURRENT BALANCE ] [ LIMIT         ]
//     PTY-000025 · Hyderabad                              Rs 12,000          Rs 500,000
//
// Bilty No., Via and Remarks are no longer asked for here. A gatepass that has them keeps them, and an edit sends them
// back unchanged.

export interface TransportFields {
  bookNumber: string;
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

const text = copy.gatepass;

/** A read-only figure in the row: its small label over its value. */
const Fact: React.FC<{ label: string; value: string; testId?: string }> = ({ label, value, testId }) => (
  <div className="gp-fact">
    <span className="gp-fact-label">{label}</span>
    <strong className="gp-fact-value" data-testid={testId}>{value}</strong>
  </div>
);

const limitText = (party: Party | null): string => {
  if (!party) return copy.common.none;
  return party.balanceLimit == null ? text.noLimit : `Rs ${formatWholeMoney(party.balanceLimit)}`;
};

export const PartySection: React.FC<PartySectionProps> = ({ parties, loading, partyId, party, balance, transport, onPartyChange, onTransportChange, partyLocked = false }) => {
  const options = useMemo<SelectOption[]>(
    () => parties.map((p) => ({ id: p.id, label: p.partyName, sub: [p.partyCode, p.city].filter(Boolean).join(" · ") })),
    [parties]
  );

  return (
    <section className="card gp-card gp-section" data-testid="gatepass-party-section">
      <h2 className="sr-only">{text.partySection}</h2>
      <div className="gp-party-row">
        <div className="gp-party-field">
          <SearchSelect
            id="gp-party"
            label={text.partyLabel}
            hideLabel
            placeholder={text.partyPlaceholder}
            options={options}
            value={partyId}
            onChange={onPartyChange}
            loading={loading}
            disabled={partyLocked}
            emptyText={parties.length === 0 ? text.partyEmpty : text.partyNoMatch}
            autoFocus
          />
          {partyLocked ? <p className="gp-note" data-testid="gatepass-party-locked">{text.partyLockedNote}</p> : null}
          {party ? <p className="gp-party-meta gp-party-line" data-testid="party-card">{[party.partyCode, party.city].filter(Boolean).join(" · ")}</p> : null}
        </div>
        <div className="gp-party-facts">
          {/* The party search's own look (owner, 26 Dec 2026): its name in the empty box, moving up small once typed in. */}
          <div className="gp-book">
            <input id="gp-book" className="form-input" type="text" placeholder=" " maxLength={40} value={transport.bookNumber}
              onChange={(event) => onTransportChange({ bookNumber: event.target.value })} />
            <label htmlFor="gp-book">{text.bookNumber}</label>
          </div>
          {/* Not shown at all off the Accounts holder: a balance there would be wrong (ledgerVisibility.ts). */}
          {balance.status === "hidden" ? null : (
            <Fact label={copy.parties.currentBalance} value={party ? formatBalance(balance) : copy.common.none} testId="party-balance" />
          )}
          <Fact label={text.limit} value={limitText(party)} testId="party-limit" />
        </div>
      </div>
    </section>
  );
};
