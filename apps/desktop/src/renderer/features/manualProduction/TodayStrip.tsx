import React, { useState } from "react";
import type { ProductionDayMark } from "@erp/domain";
import { KpiCard } from "../../components/dashboard/KpiCard";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { PolledRead } from "../../hooks/usePolledRead";
import { leaseRefusalText } from "../../../shared/leaseRefusal";
import { formatDayMonth, formatLongDate } from "../../utils/dates";
import { parseCompleteReply } from "../productionDay/productionDayReply";
import { ProductionStatusBox } from "../productionDay/ProductionStatusBox";
import { CountAsTodayButton } from "./CountAsTodayButton";
import type { DayProgress } from "./dayProgress";
import { dozensText } from "./manualProductionDraft";

// TODAY, ACROSS THE TOP OF THE PAGE, as three tiles in the Dashboard cards' look (owner, 25 Nov 2026: "too cluttered",
// so the same row as Carton Stock):
//
//   ┌ SAVED TODAY · 25 Nov ┐ ┌ MACHINES IN ──────── 1 / 3 ┐ ┌ [ ✓ Complete today's production ] ┐
//   │ 12 dozen  (blue)     │ │ ███████░░░░░░░             │ │  why not yet, or Production added │
//   └ 4 entries ───────────┘ └ Still to add: MACHINE 2 ───┘ └ Open Daily Production → ──────────┘
//
// Completing asks first, and is refused here while lines are still waiting in the list: they would be left out of a
// day that says it is all in. The main process refuses a day with nothing saved, and decides which day "today" is.
// The button keeps its id, so the list below can bring the operator back to it once every machine is in.
//
// AN EARLIER DAY (owner, 23 Dec 2026: "go back to 22 or 21 and complete that day too"): when the page shows an earlier
// production date, the strip is that day's -- its saved total, its machines, and "Complete production for 21 Dec".
// The main process checks the day, as it checks a Save for one.

const text = copy.manualProductionPage;
const earlier = text.earlierDay;

/** The strip's words, for today or for the earlier day shown. */
export const stripWords = (isToday: boolean, day: string) => ({
  savedLabel: isToday ? text.savedTodayLabel(day) : earlier.savedLabel(day),
  progressLabel: isToday ? text.progressLabel : earlier.progressLabel,
  completeButton: isToday ? text.completeButton : earlier.completeButton(day),
  completeTitle: isToday ? text.completeTitle : earlier.completeTitle(day),
  completeExplain: isToday ? text.completeExplain : earlier.completeExplain(day),
  completeWarning: isToday ? text.completeWarning : earlier.completeWarning,
  factSaved: isToday ? text.factSavedToday : earlier.factSaved,
  statusLabel: isToday ? undefined : earlier.statusLabel(day),
});

interface TodayStripProps {
  /** The mark of the day the page shows: today, or the earlier production date chosen. */
  today: PolledRead<{ date: string; mark: ProductionDayMark | null }>;
  /** The day the page shows (`YYYY-MM-DD`): what Complete marks, never read from the mark. */
  date: string;
  /** Whether the day shown is today. */
  isToday: boolean;
  savedCartons: number | null;
  savedEntries: number;
  unsavedLines: number;
  onOpenDaily?: () => void;
  /** Which machines have production saved today; null until both are read. */
  progress: DayProgress | null;
}

export const COMPLETE_BUTTON_ID = "mnp-complete-btn";

/** Daily Production's mark: three bars, as on its week strip. */
const ChartIcon: React.FC = () => (
  <span className="mnp-daily-link-icon" aria-hidden="true">
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 16V10M10 16V5M16 16v-8M3 17h14" /></svg>
  </span>
);

/** Why the day cannot be completed yet, or null. Lines still in the list would be left out of it. */
const whyNotYet = (unsavedLines: number, savedCartons: number | null): string | null => {
  if (unsavedLines > 0) return text.completeUnsaved(unsavedLines);
  if (!savedCartons) return text.completeNothing;
  return null;
};

const MachinesTile: React.FC<{ progress: DayProgress | null; label: string }> = ({ progress, label }) => {
  const total = progress ? progress.done.length + progress.missing.length : 0;
  const done = progress?.done.length ?? 0;
  const figure = text.progressFigure(done, total);
  return (
    <div className="mnp-tile mnp-machines-tile">
      <span className="mnp-tile-label">{label}</span>
      <strong className="mnp-tile-value">{done} / {total}</strong>
      <div className="mnp-progress-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={figure}>
        <span style={{ inlineSize: `${String(total ? Math.round((done / total) * 100) : 0)}%` }} />
      </div>
      {progress && total > 0 ? (
        <small className={progress.missing.length === 0 ? "mnp-progress-note is-done" : "mnp-progress-note"}>
          {progress.missing.length === 0 ? text.progressAllIn : text.progressMissing(progress.missing.map((machine) => machine.name).join(", "))}
        </small>
      ) : null}
    </div>
  );
};

export const TodayStrip: React.FC<TodayStripProps> = ({ today, date, isToday, savedCartons, savedEntries, unsavedLines, onOpenDaily, progress }) => {
  const api = useDesktopApi();
  const [confirming, setConfirming] = useState(false);
  // An earlier day only: whether it is the latest production, so Carton Stock counts it as today's (owner, 26 Dec 2026).
  const [countsAsToday, setCountsAsToday] = useState(false);
  const askCountsAsToday = !isToday && countsAsToday;
  const mark = today.value?.mark ?? null;
  const blocked = whyNotYet(unsavedLines, savedCartons);
  const words = stripWords(isToday, date ? formatDayMonth(date) : "");

  const complete = async (): Promise<string | null> => {
    try {
      const parsed = parseCompleteReply(await api.completeProductionDay(askCountsAsToday ? { date, countsForToday: true } : { date }), text.completeUnreachable);
      if (!parsed.ok) return parsed.reason;
      await today.reload();
      return null;
    } catch (error) {
      return leaseRefusalText(error) ?? text.completeUnreachable;
    }
  };

  return (
    <section className="mnp-overview" aria-label={text.todayLabel}>
      <KpiCard className="cs-summary cs-summary--hero" label={words.savedLabel}
        value={savedCartons === null ? copy.common.none : text.savedTodayValue(dozensText(savedCartons))} sub={text.savedTodayEntries(savedEntries)} />
      <MachinesTile progress={progress} label={words.progressLabel} />
      <div className="mnp-tile mnp-complete-tile">
        {mark ? (
          <>
            <ProductionStatusBox variant="card" mark={mark} loading={today.loading} error={today.error} cardLabel={words.statusLabel} />
            {isToday ? null : <CountAsTodayButton date={date} mark={mark} onCounted={today.reload} />}
          </>
        ) : (
          <>
            <button type="button" id={COMPLETE_BUTTON_ID} className="btn btn-success mnp-complete-btn" disabled={blocked !== null || today.loading} onClick={() => setConfirming(true)}
              aria-describedby={blocked ? "mnp-complete-why" : undefined}>
              ✓ {words.completeButton}
            </button>
            {blocked ? <span id="mnp-complete-why" className="mnp-note">{blocked}</span> : null}
            {isToday ? null : (
              <label className="mnp-counts-today" title={earlier.countsAsTodayHint}>
                <input type="checkbox" checked={countsAsToday} onChange={(event) => setCountsAsToday(event.target.checked)} />
                <span>{earlier.countsAsToday}</span>
              </label>
            )}
          </>
        )}
        {onOpenDaily ? (
          <button type="button" className="mnp-daily-link" onClick={onOpenDaily}>
            <ChartIcon />
            <span>{text.openDaily}</span>
            <span className="mnp-daily-link-arrow" aria-hidden="true">→</span>
          </button>
        ) : null}
      </div>
      {confirming ? (
        <ConfirmDialog
          title={words.completeTitle}
          facts={[
            { label: text.factDate, value: formatLongDate(date) },
            { label: words.factSaved, value: text.todaySaved(dozensText(savedCartons ?? 0), savedEntries) },
            ...(askCountsAsToday ? [{ label: earlier.factCountsAsToday, value: earlier.countsAsTodayYes }] : []),
          ]}
          explain={words.completeExplain}
          warning={words.completeWarning}
          confirmLabel={words.completeButton}
          busyLabel={text.completing}
          tone="primary"
          onConfirm={complete}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </section>
  );
};
