import React, { useState } from "react";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useNotifications } from "../../state/NotificationsContext";
import type { ConnectedComputer } from "../../types/desktopApi";
import { NAV_ICONS } from "../navigation/NavIcons";
import { navEntryFor } from "../navigation/navCatalogue";
import { PROFILE_ICONS } from "../auth/ProfileIcons";
import { HideScreensDialog } from "./HideScreensDialog";

// The chosen computer's hidden pages, and on PC1 the button that changes them (cloud 062). The list
// shows on every computer; only the controller may change it, and the cloud refuses anyone else.

const text = copy.connectedComputers;

export const HiddenScreensSection: React.FC<{ computer: ConnectedComputer; canHide: boolean; onChanged: () => void }> = ({
  computer,
  canHide,
  onChanged,
}) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  const [editing, setEditing] = useState(false);
  const hidden = computer.hiddenScreens;

  const save = async (screens: string[]): Promise<string | null> => {
    try {
      const reply = await api.setComputerHiddenScreens(computer.deviceId, screens);
      if (!reply.accepted) return reply.reason ?? text.saveFailed;
      push("success", text.savedTitle(computer.label), text.savedBody);
      onChanged();
      return null;
    } catch (cause) {
      return cause instanceof Error && cause.message ? cause.message : text.saveFailed;
    }
  };

  if (hidden === null) {
    return (
      <div className="prf-detail-section">
        <span className="prf-small-label">{text.hiddenTitle}</span>
        <p className="prf-muted-line">{text.hiddenUnknown}</p>
      </div>
    );
  }
  return (
    <div className="prf-detail-section">
      <div className="prf-section-head">
        <span className="prf-small-label">{hidden.length === 0 ? text.hiddenTitle : text.hiddenTitleCount(hidden.length)}</span>
        {canHide ? (
          <button type="button" className="btn btn-secondary prf-screens-btn" onClick={() => setEditing(true)}>
            <span className="prf-btn-icon">{PROFILE_ICONS.readOnly}</span>
            {hidden.length === 0 ? text.hideButton : text.editHiddenButton}
          </button>
        ) : (
          <span className="prf-account-note">{text.hideOnlyPc1}</span>
        )}
      </div>
      {hidden.length === 0 ? (
        <p className="prf-muted-line">{text.hiddenNone}</p>
      ) : (
        <>
          <ul className="prf-chip-row" aria-label={text.hiddenLabel(computer.label)}>
            {hidden.map((route) => {
              const entry = navEntryFor(route);
              return (
                <li key={route} className="prf-hidden-chip">
                  {entry ? <span className="prf-right-icon" aria-hidden="true">{NAV_ICONS[entry.item.icon]}</span> : null}
                  {entry?.item.label ?? text.unknownScreen(route)}
                </li>
              );
            })}
          </ul>
          <p className="prf-muted-line prf-small-note">{text.hiddenNote}</p>
        </>
      )}
      {editing ? (
        <HideScreensDialog computerLabel={computer.label} initial={hidden} onSave={save} onClose={() => setEditing(false)} />
      ) : null}
    </div>
  );
};
