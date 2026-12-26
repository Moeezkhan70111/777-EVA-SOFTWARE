import React, { useState } from "react";
import type { ProductionDayMark } from "@erp/domain";
import { ProgressButton, useProgress } from "../../components/shared/ProgressButton";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { leaseRefusalText } from "../../../shared/leaseRefusal";
import { toIsoDate } from "../../utils/dates";
import { parseCompleteReply } from "../productionDay/productionDayReply";

// AN EARLIER DAY ALREADY COMPLETED, MADE TODAY'S PRODUCTION (owner, 26 Dec 2026). The tick beside Complete is gone once
// a day is completed, so a day completed without it (or before the tick existed) is counted here instead. The main
// process writes the tick onto the day's mark, which travels as before. Once it counts, the button gives way to a note.

const text = copy.manualProductionPage.earlierDay;

interface CountAsTodayButtonProps {
  /** The earlier day shown, already completed. */
  date: string;
  mark: ProductionDayMark;
  onCounted: () => Promise<void> | void;
}

export const CountAsTodayButton: React.FC<CountAsTodayButtonProps> = ({ date, mark, onCounted }) => {
  const api = useDesktopApi();
  const progress = useProgress();
  const [problem, setProblem] = useState<string | null>(null);
  if (mark.countsFor === toIsoDate()) return <span className="mnp-note mnp-counts-today-note">✓ {text.countsAsTodayDone}</span>;

  const count = async (): Promise<boolean> => {
    setProblem(null);
    try {
      const parsed = parseCompleteReply(await api.completeProductionDay({ date, countsForToday: true }), copy.manualProductionPage.completeUnreachable);
      if (!parsed.ok) {
        setProblem(parsed.reason);
        return false;
      }
      return true;
    } catch (error) {
      setProblem(leaseRefusalText(error) ?? copy.manualProductionPage.completeUnreachable);
      return false;
    }
  };

  return (
    <>
      <ProgressButton type="button" className="btn btn-secondary mnp-counts-today-btn" state={progress.state}
        idleLabel={text.countsAsToday} busyLabel={text.countingAsToday} doneLabel={text.countedAsToday}
        title={text.countsAsTodayHint} onClick={() => void progress.run(count, () => void onCounted())} />
      {problem ? <span className="sa-problem" role="alert">⚠ {problem}</span> : null}
    </>
  );
};
