import React, { useState } from "react";
import { copy } from "../../config/copy";
import { formatDateTime, formatRelative } from "../../utils/dates";
import type { ConnectedComputer } from "../../types/desktopApi";
import { DOMAIN_ICONS, PROFILE_ICONS } from "../auth/ProfileIcons";
import { AccountScreens } from "./AccountScreens";
import { HiddenScreensSection } from "./HiddenScreensSection";
import { SiteSection } from "./SiteSection";
import { PRESENCE_WORD } from "./ComputerTile";
import type { ComputerPresence } from "./computerPresence";

// The chosen computer, in full: what it may change, and who is signed in on it. Each account's screens
// open one account at a time, under its row, so the card never grows more than one list at once.

const text = copy.connectedComputers;

export const ComputerDetail: React.FC<{
  computer: ConnectedComputer;
  presence: ComputerPresence;
  canHide: boolean;
  canChangeSite: boolean;
  onChanged: () => void;
}> = ({ computer, presence, canHide, canChangeSite, onChanged }) => (
  <section className="prf-detail" aria-label={text.detailLabel(computer.label)}>
    <header className="prf-detail-head">
      <span className="prf-tile-icon">{PROFILE_ICONS.computer}</span>
      <div className="prf-detail-who">
        <h3 className="prf-detail-name">
          {computer.label}
          {computer.thisComputer ? <span className="badge badge-info">{text.thisComputer}</span> : null}
        </h3>
        <p className="prf-presence" data-presence={presence.toLowerCase()}>
          <span className="prf-presence-dot" data-presence={presence.toLowerCase()} aria-hidden="true" />
          <span className="prf-presence-word">{PRESENCE_WORD[presence]}</span>
          <span title={computer.lastSeenAt === null ? undefined : formatDateTime(computer.lastSeenAt)}>
            {computer.lastSeenAt === null ? text.neverSeen : text.lastSeen(formatRelative(computer.lastSeenAt))}
          </span>
        </p>
      </div>
    </header>
    <div className="prf-detail-section">
      <span className="prf-small-label">{text.mayChange}</span>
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
    </div>
    <SiteSection computer={computer} canChange={canChangeSite} onChanged={onChanged} />
    <SignedInSection computer={computer} />
    <HiddenScreensSection computer={computer} canHide={canHide} onChanged={onChanged} />
  </section>
);

const SignedInSection: React.FC<{ computer: ConnectedComputer }> = ({ computer }) => {
  const [open, setOpen] = useState<string | null>(null);
  const accounts = computer.signedIn;
  if (!Array.isArray(accounts)) {
    return (
      <div className="prf-detail-section">
        <span className="prf-small-label">{text.signedInHeading}</span>
        <p className="prf-muted-line">{text.signedInUnknown}</p>
      </div>
    );
  }
  return (
    <div className="prf-detail-section">
      <span className="prf-small-label">{text.signedInTitle(accounts.length)}</span>
      {accounts.length === 0 ? (
        <p className="prf-muted-line">
          <span className="prf-btn-icon">{PROFILE_ICONS.user}</span>
          {text.nobodySignedIn}
        </p>
      ) : (
        <ul className="prf-account-list" aria-label={text.signedInLabel(computer.label)}>
          {accounts.map((account) => (
            <li key={account.username} className={`prf-account${account.active ? " is-active" : ""}`}>
              <div className="prf-account-head">
                <span className="prf-account-avatar" aria-hidden="true">{account.username.slice(0, 2).toUpperCase()}</span>
                <span className="prf-account-name">{account.username}</span>
                {account.active ? <span className="badge badge-ok">● {text.onScreen}</span> : null}
                <AccountScreensToggle
                  screens={account.screens}
                  open={open === account.username}
                  onToggle={() => setOpen(open === account.username ? null : account.username)}
                />
              </div>
              {open === account.username && account.screens !== undefined ? (
                <AccountScreens username={account.username} computerLabel={computer.label} screens={account.screens} />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const AccountScreensToggle: React.FC<{ screens: string[] | undefined; open: boolean; onToggle: () => void }> = ({ screens, open, onToggle }) => {
  if (screens === undefined) return <span className="prf-account-note">{text.screensUnknown}</span>;
  if (screens.length === 0) return <span className="prf-account-note">{text.noScreens}</span>;
  return (
    <button type="button" className="btn btn-secondary prf-screens-btn" aria-expanded={open} onClick={onToggle}>
      {open ? text.hideScreens : text.screensButton(screens.length)}
    </button>
  );
};
