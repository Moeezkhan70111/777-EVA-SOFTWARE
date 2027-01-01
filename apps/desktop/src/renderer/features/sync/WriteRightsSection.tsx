import React, { useState } from "react";
import { copy } from "../../config/copy";
import { useNotifications } from "../../state/NotificationsContext";
import type { ConnectedComputer, ConnectedComputers } from "../../types/desktopApi";
import { DOMAIN_ICONS, PROFILE_ICONS } from "../auth/ProfileIcons";
import { MoveLeasesDialog } from "./MoveLeasesDialog";

// What the chosen computer may change (its leases), and on PC1 the button that makes it the writer of any right
// (cloud 068). The list shows on every computer; only the controller may move a right, and the cloud refuses anyone else.

const text = copy.connectedComputers;

export const WriteRightsSection: React.FC<{
  computer: ConnectedComputer;
  computers: readonly ConnectedComputer[];
  leases: ConnectedComputers["leases"];
  canMove: boolean;
  onChanged: () => void;
}> = ({ computer, computers, leases, canMove, onChanged }) => {
  const { push } = useNotifications();
  const [editing, setEditing] = useState(false);

  const moved = (allMoved: boolean) => {
    if (allMoved) push("success", text.moveSavedTitle(computer.label), text.moveSavedBody);
    onChanged();
  };

  return (
    <div className="prf-detail-section">
      <div className="prf-section-head">
        <span className="prf-small-label">{text.mayChange}</span>
        {canMove ? (
          <button type="button" className="btn btn-secondary prf-screens-btn" disabled={leases.length === 0} onClick={() => setEditing(true)}>
            <span className="prf-btn-icon">{PROFILE_ICONS.computer}</span>
            {text.moveButton}
          </button>
        ) : (
          <span className="prf-account-note">{text.moveOnlyPc1}</span>
        )}
      </div>
      {computer.domains.length === 0 ? (
        <p className="prf-muted-line">
          <span className="prf-btn-icon">{PROFILE_ICONS.readOnly}</span>
          {text.readOnly}
        </p>
      ) : (
        <ul className="prf-chip-row" aria-label={text.rightsLabel(computer.label)}>
          {computer.domains.map((domain) => (
            <li key={domain} className="prf-right">
              <span className="prf-right-icon">{DOMAIN_ICONS[domain]}</span>
              {text.domainTitle[domain]}
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <MoveLeasesDialog computer={computer} computers={computers} leases={leases} onMoved={moved} onClose={() => setEditing(false)} />
      ) : null}
    </div>
  );
};
