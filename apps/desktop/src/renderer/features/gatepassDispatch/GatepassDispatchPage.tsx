import React, { useMemo, useRef, useState } from "react";
import { formatDozens } from "../../app/format";
import { SearchField } from "../../components/shared/SearchField";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { loadLogoDataUrl, openPrintDocumentAsync } from "../../platform/print";
import { useNotifications } from "../../state/NotificationsContext";
import { formatReportDate, renderDailyReportHtml } from "../reports/dailyReport";
import { toIsoDate } from "../../utils/dates";
import { ArticleTable, GatepassTable, TransferTable } from "./DispatchTables";
import { groupsOf, searchDay, shiftDay, totalsOf } from "./dispatchDay";
import { useGatepassDispatchDay } from "./useGatepassDispatchDay";

// GATEPASS DISPATCH (owner, 30 Nov 2026: "make a page where I can see daily dispatch done through gatepasses"):
//
//   Gatepass Dispatch     ‹ [ 30 Nov 2026 ] ›  Today                            [ Print / PDF ]
//   ┌ Dispatched  142 dz ┐ ┌ Gatepasses 6 ┐ ┌ Parties 5 ┐ ┌ Billed 4 of 6 ┐     the day's figure first, alone
//   GATEPASSES   each gatepass that went that day, its party, articles, dozens and bill; a click opens it
//   BY ARTICLE   the day's dozens by article and size, colours under each
//
// What left is the day's gatepasses that were neither cancelled nor deleted (getGatepassDispatchDay). Not the
// scanning Daily Dispatch, which reads QR dispatch scans (on hold). The day prints as the daily sheet Daily Production
// and Daily Dispatch print (dailyReport.ts).

const words = copy.gatepassDispatch;

interface GatepassDispatchPageProps {
  token: string;
  /** Opens a gatepass on the Gatepass screen; absent where it may not be opened. */
  onOpenGatepass?: (gatepassId: string) => void;
}

const DayBar: React.FC<{ date: string; onDate: (date: string) => void }> = ({ date, onDate }) => {
  const today = toIsoDate();
  return (
    <div className="gd-daybar">
      <button type="button" className="gd-step" aria-label={words.previousDay} title={words.previousDay} onClick={() => onDate(shiftDay(date, -1))}>‹</button>
      <label className="sr-only" htmlFor="gd-date">{words.day}</label>
      <input id="gd-date" type="date" className="gd-date" value={date} max={today} onChange={(event) => { if (event.target.value) onDate(event.target.value); }} />
      <button type="button" className="gd-step" aria-label={words.nextDay} title={words.nextDay} disabled={date >= today} onClick={() => onDate(shiftDay(date, 1))}>›</button>
      <button type="button" className="btn btn-secondary gd-today" disabled={date === today} onClick={() => onDate(today)}>{words.today}</button>
    </div>
  );
};

export const GatepassDispatchPage: React.FC<GatepassDispatchPageProps> = ({ token, onOpenGatepass }) => {
  const [date, setDate] = useState(() => toIsoDate());
  const state = useGatepassDispatchDay(token, date);
  const { push } = useNotifications();
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => (state.day ? searchDay(state.day, search) : null), [state.day, search]);
  const groups = useMemo(() => groupsOf(state.day?.lines ?? []), [state.day]);
  const shownGroups = useMemo(() => groupsOf(shown?.lines ?? []), [shown]);
  const totals = useMemo(() => (state.day ? totalsOf(state.day) : null), [state.day]);

  const print = () => {
    const opened = openPrintDocumentAsync(loadLogoDataUrl().then((logoDataUrl) =>
      renderDailyReportHtml({ title: words.sheetTitle, dateLabel: words.sheetDateLabel, date, groups, emptyText: words.emptyTitle(formatReportDate(date)), logoDataUrl })));
    if (!opened) push("error", copy.toast.popupBlocked, copy.common.popupBlocked);
  };

  // The tables, narrowed by the search; a table with nothing left is not drawn.
  const results = () => {
    if (!shown) return null;
    if (shown.gatepasses.length === 0 && shown.transfers.length === 0 && shownGroups.length === 0) {
      return <StateView kind="empty" title={words.noMatchTitle(search.trim())} hint={words.noMatchHint} />;
    }
    const shownTotals = totalsOf(shown);
    return (
      <>
        {shown.gatepasses.length > 0 ? <GatepassTable gatepasses={shown.gatepasses} totalCartons={shownTotals.gatepassCartons} onOpen={onOpenGatepass} /> : null}
        {shown.transfers.length > 0 ? <TransferTable transfers={shown.transfers} totalCartons={shownTotals.showroomCartons} /> : null}
        {shownGroups.length > 0 ? <ArticleTable groups={shownGroups} /> : null}
      </>
    );
  };

  const body = () => {
    if (state.error && !state.day) return <StateView kind="error" message={state.error} onRetry={state.reload} />;
    if (!state.day || !totals) return <StateView kind="loading" />;
    if (totals.gatepasses === 0 && totals.transfers === 0) return <StateView kind="empty" title={words.emptyTitle(formatReportDate(date))} hint={words.emptyHint} />;
    return (
      <>
        <dl className="gd-figures">
          <div className="card gd-figure gd-figure--main"><dt>{words.dispatched}</dt><dd data-testid="gd-dispatched">{formatDozens(totals.cartons)} <small>{words.dz}</small></dd></div>
          <div className="card gd-figure"><dt>{words.gatepasses}</dt><dd>{totals.gatepasses}</dd></div>
          <div className="card gd-figure"><dt>{words.parties}</dt><dd>{totals.parties}</dd></div>
          <div className="card gd-figure"><dt>{words.billedLabel}</dt><dd>{words.billedOf(totals.billed, totals.gatepasses)}</dd></div>
          {totals.transfers > 0 ? <div className="card gd-figure"><dt>{words.toShowroom}</dt><dd>{formatDozens(totals.showroomCartons)} <small>{words.dz}</small></dd></div> : null}
        </dl>
        <SearchField value={search} onChange={setSearch} label={words.searchLabel} placeholder={words.searchPlaceholder} clearLabel={words.searchClear}
          shortcutHint={words.searchShortcut} inputRef={searchRef} />
        {results()}
      </>
    );
  };

  return (
    <div className="page doc-themed cl-page gd-page">
      <header className="cl-head">
        <div className="cl-head-title gd-title"><h1>{words.title}</h1><DayBar date={date} onDate={setDate} /></div>
        <div className="cl-head-actions">
          <button type="button" className="btn btn-secondary" disabled={!totals || (totals.gatepasses === 0 && totals.transfers === 0)} onClick={print}>{words.print}</button>
        </div>
      </header>
      <div className="gd-body" aria-busy={state.loading || undefined}>{body()}</div>
    </div>
  );
};
