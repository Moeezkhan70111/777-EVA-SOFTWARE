import React from "react";
import { copy } from "../../config/copy";
import type { ConnectedComputer } from "../../types/desktopApi";
import { PROFILE_ICONS } from "../auth/ProfileIcons";
import type { ComputerPresence } from "./computerPresence";
import { SiteBadge } from "./SiteBadge";

// One computer in the Computers tab's row of tiles: its name, whether it is on, and two counts.
// Everything else waits in the detail card below, for the tile that is chosen (Progressive Disclosure).

const text = copy.connectedComputers;

export const PRESENCE_WORD: Record<ComputerPresence, string> = { ONLINE: text.online, OFFLINE: text.offline, NEVER: text.never };

export const ComputerTile: React.FC<{
  computer: ConnectedComputer;
  presence: ComputerPresence;
  selected: boolean;
  onSelect: () => void;
}> = ({ computer, presence, selected, onSelect }) => {
  const signedIn = computer.signedIn;
  return (
    <button
      type="button"
      className={`prf-tile${selected ? " is-selected" : ""}${computer.thisComputer ? " is-here" : ""}`}
      aria-pressed={selected}
      aria-label={text.openComputer(computer.label)}
      onClick={onSelect}
    >
      <span className="prf-tile-top">
        <span className="prf-tile-icon">{PROFILE_ICONS.computer}</span>
        {computer.site === null ? null : <SiteBadge site={computer.site} />}
        <span className="prf-presence-dot" data-presence={presence.toLowerCase()} title={PRESENCE_WORD[presence]} />
      </span>
      <strong className="prf-tile-name">{computer.label}</strong>
      <span className="prf-tile-presence">
        {PRESENCE_WORD[presence]}
        {computer.thisComputer ? ` · ${text.thisComputer}` : ""}
      </span>
      <span className="prf-tile-stats">
        <span>{Array.isArray(signedIn) ? text.tileSignedIn(signedIn.length) : text.tileUnknown}</span>
        <span>{computer.domains.length === 0 ? text.tileReadsOnly : text.tileRights(computer.domains.length)}</span>
      </span>
    </button>
  );
};
