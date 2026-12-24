import React, { useCallback, useEffect, useState } from "react";
import { copy } from "../../../config/copy";
import { StateView } from "../../../components/shared/StateView";
import { useDesktopApi } from "../../../hooks/useDesktopApi";
import { formatTime, toIsoDate } from "../../../utils/dates";
import type { RawMaterialIssueSessionRow } from "../../../types/desktopApi";
import { useNotifications } from "../../../state/NotificationsContext";
import { printIssueSlip } from "../../rawMaterial/issueSlip";
import { printAndAnnounce } from "../../rawMaterial/storeVoucher";
import { StorePrintButton } from "../StorePrintButton";
import { STORE_DIRECTION } from "@erp/domain";
import { ScanSessionActions } from "../scanReversal/ScanSessionActions";

// ISSUED — every issue session started on one day (today unless another is chosen), on every computer, as Receipts
// lists every receiving session (owner, 0.3.9). Each says who its packets went to and how many, whether it is still
// open, and offers its slip again, and Edit and Delete on any day (owner, 15 Dec 2026, local 139).

const text = copy.storePage.issuedToday;

interface IssuedTodayProps {
  /** Changes whenever this computer's own session moves, so the list follows it. */
  refreshKey: string;
  /** Printed on the slip as who printed it. */
  username?: string;
}

/** Prints a past session's slip again, from its stored summary. */
const useReprint = (username?: string) => {
  const api = useDesktopApi();
  const { push } = useNotifications();
  return useCallback(
    (sessionId: string): Promise<boolean> =>
      printAndAnnounce(async () => {
        const summary = await api.getRawMaterialIssueSessionSummary(sessionId);
        return summary ? printIssueSlip(summary, username) : null;
      }, push),
    [api, push, username]
  );
};

const useIssuedOn = (day: string, refreshKey: string) => {
  const api = useDesktopApi();
  const [rows, setRows] = useState<RawMaterialIssueSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await api.listRawMaterialIssueSessions({ dateFrom: day, dateTo: day }));
    } catch {
      setError(text.failed);
    } finally {
      setLoading(false);
    }
  }, [api, day]);
  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);
  return { rows, loading, error, reload };
};

const IssuedRow: React.FC<{ row: RawMaterialIssueSessionRow; onReprint: (sessionId: string) => Promise<boolean>; onChanged: () => void }> = ({ row, onReprint, onChanged }) => (
  <li className="sp-issued-row">
    <span className="sp-issued-code">{row.session.code}</span>
    <span>{row.partyName ?? text.noParty}</span>
    <span>{copy.storeStation.packets(row.packets)}</span>
    <span>
      {row.session.status === "OPEN" ? text.open : text.closed} · {formatTime(row.session.startedAt)}
    </span>
    <StorePrintButton className="btn btn-secondary btn-sm" aria-label={text.reprintFor(row.session.code)} disabled={row.packets === 0}
      onPrint={() => onReprint(row.session.id)} label={copy.storeStation.reprintSlip} />
    <span className="sp-issued-actions">
      <ScanSessionActions
        session={{ direction: STORE_DIRECTION.OUT, sessionId: row.session.id, code: row.session.code, partyName: row.partyName, startedAt: row.session.startedAt }}
        disabled={row.packets === 0}
        onChanged={onChanged}
      />
    </span>
  </li>
);

export const IssuedToday: React.FC<IssuedTodayProps> = ({ refreshKey, username }) => {
  const [day, setDay] = useState(() => toIsoDate());
  const { rows, loading, error, reload } = useIssuedOn(day, refreshKey);
  const reprint = useReprint(username);
  const onReprint = (sessionId: string) => reprint(sessionId);
  return (
    <section aria-labelledby="sp-issued-title">
      <h2 id="sp-issued-title" className="section-label">
        {text.title}
      </h2>
      <p className="field-help">{text.line}</p>
      <div className="form-group sp-issued-day">
        <label className="input-label" htmlFor="sp-issued-day">
          {text.dayLabel}
        </label>
        <input id="sp-issued-day" type="date" className="form-input" value={day} max={toIsoDate()} onChange={(event) => setDay(event.target.value || toIsoDate())} />
      </div>
      {loading && rows.length === 0 ? <StateView kind="loading" compact message={text.loading} /> : null}
      {error ? <StateView kind="error" compact message={error} onRetry={() => void reload()} /> : null}
      {!loading && !error && rows.length === 0 ? <StateView kind="empty" compact title={text.empty} hint={text.emptyHint} /> : null}
      {rows.length > 0 ? (
        <ul className="sp-issued-list">
          {rows.map((row) => (
            <IssuedRow key={row.session.id} row={row} onReprint={onReprint} onChanged={() => void reload()} />
          ))}
        </ul>
      ) : null}
    </section>
  );
};
