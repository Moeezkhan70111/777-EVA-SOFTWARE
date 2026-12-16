import React from "react";
import { copy } from "../../config/copy";
import { NAV_ICONS } from "../navigation/NavIcons";
import { navEntryFor } from "../navigation/navCatalogue";

// The screens one account can open on one computer, grouped by the sidebar's sections, each with the
// sidebar's own icon and name (Similarity). A screen this version does not know (a newer computer's)
// is still listed, by id.

const text = copy.connectedComputers;

interface ScreenGroup {
  key: string;
  label: string;
  screens: Array<{ id: string; label: string; icon: React.ReactNode }>;
}

/** The screens grouped by sidebar section, in the order they arrived. */
function groupScreens(screens: readonly string[]): ScreenGroup[] {
  const groups = new Map<string, ScreenGroup>();
  for (const id of screens) {
    const entry = navEntryFor(id);
    const key = entry?.section.id ?? "other";
    const group = groups.get(key) ?? { key, label: entry?.section.label ?? "", screens: [] };
    group.screens.push({ id, label: entry?.item.label ?? text.unknownScreen(id), icon: entry ? NAV_ICONS[entry.item.icon] : null });
    groups.set(key, group);
  }
  return [...groups.values()];
}

export const AccountScreens: React.FC<{ username: string; computerLabel: string; screens: readonly string[] }> = ({
  username,
  computerLabel,
  screens,
}) => (
  <div className="prf-screens-groups" role="group" aria-label={text.screensLabel(username, computerLabel)}>
    {groupScreens(screens).map((group) => (
      <div key={group.key} className="prf-screens-group">
        {group.label ? <span className="prf-group-label">{group.label}</span> : null}
        <ul className="prf-chip-row">
          {group.screens.map((screen) => (
            <li key={screen.id} className="prf-screen-chip">
              {screen.icon ? <span className="prf-right-icon" aria-hidden="true">{screen.icon}</span> : null}
              {screen.label}
            </li>
          ))}
        </ul>
      </div>
    ))}
  </div>
);
