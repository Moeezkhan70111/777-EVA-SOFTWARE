import React from "react";
import { copy } from "../../config/copy";
import { formatDateTime } from "../../utils/dates";
import { MEMBER_STATUS } from "./types";
import type { Member } from "./types";
import { PROFILE_ICONS } from "../auth/ProfileIcons";

// One person in the Profile page's People list. The whole row opens the person (Fitts); an
// administrator's row does not open. Status is said in words beside its colour (R18).

const text = copy.profilePage;

/** The list's label: the role, except for someone whose access ended -- that is said in words. */
export const memberLabel = (member: Member): string => {
  if (member.role === "ADMIN") return "Admin";
  if (member.accessStatus === MEMBER_STATUS.REVOKED) return copy.auth.statusRevoked;
  if (member.accessStatus === MEMBER_STATUS.REJECTED) return copy.auth.statusRejected;
  return (member.roleName ?? member.jobRole) || member.accessStatus;
};

const STATUS_LOOK: Record<string, { tone: string; mark: string }> = {
  [MEMBER_STATUS.APPROVED]: { tone: "badge-ok", mark: "✓" },
  [MEMBER_STATUS.PENDING]: { tone: "badge-warn", mark: "⏳" },
  [MEMBER_STATUS.REJECTED]: { tone: "badge-err", mark: "✕" },
  [MEMBER_STATUS.REVOKED]: { tone: "badge-err", mark: "✕" },
};

export const MemberRow: React.FC<{ member: Member; onOpen: () => void }> = ({ member, onOpen }) => {
  const look = STATUS_LOOK[member.accessStatus] ?? { tone: "badge-muted", mark: "" };
  const extra = (member.additionalPermissions ?? []).length;
  const isAdmin = member.role === "ADMIN";
  return (
    <button type="button" className="prf-row" onClick={onOpen} disabled={isAdmin}>
      <span className={`prf-row-avatar${member.accessStatus === MEMBER_STATUS.PENDING ? " is-waiting" : ""}`} aria-hidden="true">
        {member.username.slice(0, 2).toUpperCase()}
      </span>
      <span className="prf-row-main">
        <span className="prf-row-title">
          <strong>{member.username}</strong>
          <span className="prf-row-role">{memberLabel(member)}</span>
        </span>
        <span className="prf-row-meta">
          {member.lastLoginAt ? text.lastLogin(formatDateTime(member.lastLoginAt)) : text.neverLoggedIn}
          {extra > 0 ? <span className="badge badge-info">{text.extraScreens(extra)}</span> : null}
        </span>
      </span>
      <span className={`badge ${look.tone} prf-row-status`}>
        {look.mark} {text.status[member.accessStatus] ?? member.accessStatus}
      </span>
      {isAdmin ? null : <span className="prf-row-chevron">{PROFILE_ICONS.open}</span>}
    </button>
  );
};
