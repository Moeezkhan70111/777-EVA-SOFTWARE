import React, { useCallback, useEffect, useState } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";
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
// Read when the tab opens and on Refresh, never polled. A refresh keeps the tiles on screen with a
// quiet busy state (Layout shift). It shows rights and grants none: the owner moves a lease in the cloud.

const text = copy.connectedComputers;

export const ConnectedComputersCard: React.FC = () => {
  const api = useDesktopApi();
  const [answer, setAnswer] = useState<ConnectedComputers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const reply = await api.getConnectedComputers();
      if (reply.accepted) setAnswer(reply.value);
      else setError(reply.reason ?? text.failed);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : text.failed);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const now = Date.now();
  const computers = answer?.computers ?? null;
  const online = (computers ?? []).filter((computer) => computerPresence(computer.lastSeenAt, now) === "ONLINE").length;

  return (
    <section className="prf-panel" aria-labelledby="connected-computers-title" aria-busy={loading}>
      <div className="prf-panel-head">
        <div>
          <h2 className="prf-panel-title" id="connected-computers-title">{text.title}</h2>
          <p className="prf-panel-intro">
            {computers !== null && computers.length > 0 ? `${text.summary(computers.length, online)}. ` : ""}
            {text.intro}
          </p>
        </div>
        <button type="button" className="btn btn-secondary prf-head-btn" disabled={loading} onClick={() => void load()}>
          <span className="prf-btn-icon">{PROFILE_ICONS.refresh}</span>
          {text.refresh}
        </button>
      </div>
      <ComputersBody answer={answer} error={error} loading={loading} now={now} onReload={() => void load()} />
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
        onChanged={onReload}
      />
    </>
  );
};
