import React from "react";
import { copy } from "../../config/copy";

// THE SHOWROOM TICK ON A PARTY (owner, 20 Dec 2026, local 143). Written where PARTIES is held (PC1); a ticked customer
// shows in the showroom's Cash Customer Billing and may buy there on credit, on its one ledger.

const text = copy.partyShowroom;

export const ShowroomAllowedField: React.FC<{ checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }> = ({ checked, disabled = false, onChange }) => (
  <div className="form-group party-showroom-field">
    <span className="party-showroom-title">{text.title}</span>
    <label className={`party-showroom-option${checked ? " is-on" : ""}`}>
      <input type="checkbox" checked={checked} disabled={disabled} aria-describedby="party-showroom-hint" onChange={(event) => onChange(event.target.checked)} />
      <span className="party-showroom-box" aria-hidden="true">{checked ? "✓" : ""}</span>
      <span>{text.label}</span>
    </label>
    <p id="party-showroom-hint" className="party-showroom-hint">{text.hint}</p>
  </div>
);
