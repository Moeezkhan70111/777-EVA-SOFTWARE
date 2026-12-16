import React from "react";
import { copy } from "../../config/copy";
import { PROFILE_ICONS } from "./ProfileIcons";

// The top of the Profile page: who is signed in, and the two things anyone does here. Log out is set
// apart from Change password, so the frequent action is never a slip away from the final one (Fitts).

const text = copy.profilePage;

export const ProfileHero: React.FC<{
  username: string;
  isAdmin: boolean;
  onChangePassword: () => void;
  onLogout: () => void;
}> = ({ username, isAdmin, onChangePassword, onLogout }) => (
  <section className="prf-hero" aria-labelledby="profile-name">
    <span className="prf-avatar" aria-hidden="true">
      {username.slice(0, 2).toUpperCase()}
    </span>
    <div className="prf-hero-who">
      <span className="prf-small-label">{text.eyebrow}</span>
      <h1 className="prf-hero-name" id="profile-name">{username}</h1>
      <span className="prf-hero-meta">
        <span className={`badge ${isAdmin ? "badge-info" : "badge-muted"}`}>
          <span className="prf-badge-icon">{isAdmin ? PROFILE_ICONS.role : PROFILE_ICONS.user}</span>
          {isAdmin ? text.adminRole : text.memberRole}
        </span>
        <span className="prf-hero-note">{text.signedInAs}</span>
      </span>
    </div>
    <div className="prf-hero-actions">
      <button type="button" className="btn btn-primary prf-hero-btn" onClick={onChangePassword}>
        <span className="prf-btn-icon">{PROFILE_ICONS.key}</span>
        {text.changePassword}
      </button>
      <button type="button" className="btn btn-secondary prf-hero-btn prf-logout" onClick={onLogout}>
        <span className="prf-btn-icon">{PROFILE_ICONS.logout}</span>
        {text.logout}
      </button>
    </div>
  </section>
);
