import React, { useCallback, useEffect, useState } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { copy } from "../../config/copy";
import { StateView } from "../../components/shared/StateView";
import { formatDateTime, formatRelative } from "../../utils/dates";
import type { ConnectedComputer } from "../../types/desktopApi";

// Profile page, administrators only: every computer syncing with the cloud and the write rights
// (leases) each holds. Read when the page opens and on Refresh, never polled. It shows rights; it
// grants none -- the owner moves a lease in the cloud.

const text = copy.connectedComputers;

export const ConnectedComputersCard: React.FC = () => {
  const api = useDesktopApi();
  const [computers, setComputers] = useState<ConnectedComputer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const reply = await api.getConnectedComputers();
      if (reply.accepted) setComputers(reply.value);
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

  return (
    <section className="card cloud-accounts-card connected-computers" aria-labelledby="connected-computers-title">
      <div className="connected-computers-head">
        <h2 className="card-title" id="connected-computers-title">{text.title}</h2>
        <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => void load()}>
          {text.refresh}
        </button>
      </div>
      <p className="text-small text-muted">{text.intro}</p>
      <ComputerList computers={computers} error={error} loading={loading} onRetry={() => void load()} />
    </section>
  );
};

const ComputerList: React.FC<{
  computers: ConnectedComputer[] | null;
  error: string | null;
  loading: boolean;
  onRetry: () => void;
}> = ({ computers, error, loading, onRetry }) => {
  if (loading) return <StateView kind="loading" compact message={text.loading} />;
  if (error !== null) return <StateView kind="error" compact message={error} onRetry={onRetry} />;
  if (computers === null || computers.length === 0) return <StateView kind="empty" compact title={text.empty} />;
  return (
    <ul className="connected-computers-list">
      {computers.map((computer) => (
        <ComputerRow key={computer.deviceId} computer={computer} />
      ))}
    </ul>
  );
};

const ComputerRow: React.FC<{ computer: ConnectedComputer }> = ({ computer }) => (
  <li className="connected-computer">
    <div className="connected-computer-head">
      <strong>{computer.label}</strong>
      {computer.thisComputer ? <span className="badge badge-info">{text.thisComputer}</span> : null}
      <span className="text-small text-muted" title={computer.lastSeenAt === null ? undefined : formatDateTime(computer.lastSeenAt)}>
        {computer.lastSeenAt === null ? text.neverSeen : text.lastSeen(formatRelative(computer.lastSeenAt))}
      </span>
    </div>
    {computer.domains.length === 0 ? (
      <p className="text-small text-muted">{text.readOnly}</p>
    ) : (
      <ul className="connected-computer-rights" aria-label={text.rightsLabel(computer.label)}>
        {computer.domains.map((domain) => (
          <li key={domain} className="badge badge-ok">✓ {text.domainTitle[domain]}</li>
        ))}
      </ul>
    )}
  </li>
);
