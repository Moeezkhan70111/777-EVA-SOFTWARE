import React from "react";
import { copy } from "../../config/copy";

// THE SHOWROOM TICK ON A PARTY (owner, 20 Dec 2026, local 143). Written where PARTIES is held (PC1); a ticked customer
// shows in the showroom's Billing and its ledgers, and may buy there on credit, on its one ledger. A party of the LOCAL
// group is ticked by default (owner, 21 Dec 2026, local 144): byGroup says so, and switching it off is kept.

const text = copy.partyShowroom;

export const ShowroomAllowedField: React.FC<{ checked: boolean; byGroup?: boolean; disabled?: boolean; onChange: (checked: boolean) => void }> = ({ checked, byGroup = false, disabled = false, onChange }) => (
  <div className="form-group party-showroom-field">
    <span className="party-showroom-title">{text.title}</span>
    <label className={`party-showroom-option${checked ? " is-on" : ""}`}>
      <input type="checkbox" checked={checked} disabled={disabled} aria-describedby="party-showroom-hint" onChange={(event) => onChange(event.target.checked)} />
      <span className="party-showroom-box" aria-hidden="true">{checked ? "✓" : ""}</span>
      <span>{text.label}</span>
    </label>
    <p id="party-showroom-hint" className="party-showroom-hint">{byGroup ? text.localDefault : text.hint}</p>
  </div>
);
