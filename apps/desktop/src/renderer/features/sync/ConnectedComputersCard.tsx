import React, { useCallback, useState } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { usePolledRead } from "../../hooks/usePolledRead";
import { copy } from "../../config/copy";
import { StateView } from "../../components/shared/StateView";
import type { ConnectedComputers } from "../../types/desktopApi";
import { PROFILE_ICONS } from "../auth/ProfileIcons";
import { computerPresence } from "./computerPresence";
import { ComputerTile } from "./ComputerTile";
import { ComputerDetail } from "./ComputerDetail";

// Profile page, Computers tab (administrators): every computer syncing with the cloud. Two levels, so
// the tab reads at a glance (Hick, Progressive Disclosure): a row of small tiles -- name, on or off,
// two counts -- and one detail card for the chosen tile, which opens on this computer.
//
// Read when the tab opens, on Refresh, and every minute while the tab is open and the window is
// visible (usePolledRead; nothing is read while hidden or after the tab is left). Online means "reported
// within 20 minutes" (computerPresence), measured against the clock: read once and left open, the tab
// used to call a computer offline that was still reporting (owner, 22 Dec 2026: PC3 offline until
// Refresh). A refresh keeps the tiles on screen with a quiet busy state (Layout shift). On PC1 an
// administrator moves rights from the detail card (cloud 068); the cloud checks it.

const text = copy.connectedComputers;

/** How often the open tab re-reads the computers: well inside the 20-minute online window. */
export const COMPUTERS_POLL_MS = 60_000;

export const ConnectedComputersCard: React.FC = () => {
  const api = useDesktopApi();
  const read = useCallback(() => api.getConnectedComputers(), [api]);
  const { value: answer, loading, error, stale, reload } = usePolledRead(read, { intervalMs: COMPUTERS_POLL_MS, failed: text.failed });
  const [refreshing, setRefreshing] = useState(false);
  const busy = loading || refreshing;
  // A read that fails after a good one is said, as Refresh always did: presence on an old answer is what misled.
  const shownError = error ?? (stale ? text.failed : null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      await reload();
    } finally {
      setRefreshing(false);
    }
  }, [reload]);

  const now = Date.now();
  const computers = answer?.computers ?? null;
  const online = (computers ?? []).filter((computer) => computerPresence(computer.lastSeenAt, now) === "ONLINE").length;

  return (
    <section className="prf-panel" aria-labelledby="connected-computers-title" aria-busy={busy}>
      <div className="prf-panel-head">
        <div>
          <h2 className="prf-panel-title" id="connected-computers-title">{text.title}</h2>
          <p className="prf-panel-intro">
            {computers !== null && computers.length > 0 ? `${text.summary(computers.length, online)}. ` : ""}
            {text.intro}
          </p>
        </div>
        <button type="button" className="btn btn-secondary prf-head-btn" disabled={busy} onClick={() => void load()}>
          <span className="prf-btn-icon">{PROFILE_ICONS.refresh}</span>
          {text.refresh}
        </button>
      </div>
      <ComputersBody answer={answer} error={shownError} loading={busy} now={now} onReload={() => void load()} />
    </section>
  );
};

const ComputersBody: React.FC<{
  answer: ConnectedComputers | null;
  error: string | null;
  loading: boolean;
  now: number;
  onReload: () => void;
}> = ({ answer, error, loading, now, onReload }) => {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const computers = answer?.computers ?? null;
  if (error !== null) return <StateView kind="error" compact message={error} onRetry={onReload} />;
  if (answer === null || computers === null) return loading ? <StateView kind="loading" compact message={text.loading} /> : null;
  if (computers.length === 0) return <StateView kind="empty" compact title={text.empty} />;
  // The list arrives with this computer first, so it is the one shown until another is chosen.
  const chosen = computers.find((computer) => computer.deviceId === chosenId) ?? computers[0];
  return (
    <>
      <div className="prf-tile-row">
        {computers.map((computer) => (
          <ComputerTile
            key={computer.deviceId}
            computer={computer}
            presence={computerPresence(computer.lastSeenAt, now)}
            selected={computer.deviceId === chosen.deviceId}
            onSelect={() => setChosenId(computer.deviceId)}
          />
        ))}
      </div>
      <ComputerDetail
        key={chosen.deviceId}
        computer={chosen}
        presence={computerPresence(chosen.lastSeenAt, now)}
        canHide={answer.canHideScreens}
        canChangeSite={answer.canChangeSites}
        answer={answer}
        onChanged={onReload}
      />
    </>
  );
};
