import React from "react";
import { copy } from "../../config/copy";
import { describePerm } from "./permissions";
import { PROFILE_ICONS } from "../auth/ProfileIcons";

// One role in the Profile page's Roles list: its name, who uses it, how they sign in, and the first
// few screens it opens. Edit is the frequent action; Delete is small, apart, and refused while the
// role is in use (Fitts). The sign-in rule is said in words, not by colour alone (R18).

const text = copy.profilePage;
const SHOWN_SCREENS = 4;

export interface RoleRowData {
  code: string;
  name: string;
  description: string | null;
  permissions: string[];
  memberCount: number;
  loginPolicy?: "ALWAYS_LOGGED_IN" | "DAILY_LOGIN";
}

export const RoleRow: React.FC<{ role: RoleRowData; onEdit: () => void; onDelete: () => void }> = ({ role, onEdit, onDelete }) => {
  const daily = role.loginPolicy === "DAILY_LOGIN";
  const hidden = role.permissions.length - SHOWN_SCREENS;
  return (
    <div className="prf-role">
      <span className="prf-tile-icon" aria-hidden="true">{PROFILE_ICONS.role}</span>
      <div className="prf-row-main">
        <span className="prf-row-title">
          <strong>{role.name}</strong>
          <span className="badge badge-muted">{text.roleMembers(role.memberCount)}</span>
          <span className={`badge ${daily ? "badge-warn" : "badge-ok"}`}>{daily ? text.dailyLogin : text.alwaysLoggedIn}</span>
        </span>
        <span className="prf-row-meta">{role.description || text.noDescription}</span>
        {role.permissions.length === 0 ? (
          <span className="prf-row-meta">{text.noScreens}</span>
        ) : (
          <span className="prf-screens">
            {role.permissions.slice(0, SHOWN_SCREENS).map((code) => (
              <span key={code} className="prf-screen">{describePerm(code)}</span>
            ))}
            {hidden > 0 ? <span className="prf-screen is-more">{text.moreScreens(hidden)}</span> : null}
          </span>
        )}
      </div>
      <div className="prf-role-actions">
        <button type="button" className="btn btn-secondary prf-icon-btn" aria-label={text.editRole(role.name)} onClick={onEdit}>
          <span className="prf-btn-icon">{PROFILE_ICONS.edit}</span>
          {copy.actions.edit}
        </button>
        <button
          type="button"
          className="btn btn-ghost prf-icon-btn prf-delete"
          aria-label={text.deleteRole(role.name)}
          title={role.memberCount > 0 ? text.roleInUse : undefined}
          disabled={role.memberCount > 0}
          onClick={onDelete}
        >
          <span className="prf-btn-icon">{PROFILE_ICONS.delete}</span>
        </button>
      </div>
    </div>
  );
};
