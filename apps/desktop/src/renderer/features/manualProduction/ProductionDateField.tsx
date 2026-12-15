import React from "react";
import { MANUAL_PRODUCTION_MOST_DAYS_BACK } from "@erp/domain";
import { copy } from "../../config/copy";
import { formatDate, isoDateDaysAgo, toIsoDate } from "../../utils/dates";

// THE PRODUCTION DATE (owner, 15 Dec 2026): at the top of Manual Production, before the machine, so the day is chosen
// first. Today by default; any earlier day up to MANUAL_PRODUCTION_MOST_DAYS_BACK back, never a later one (the data
// layer checks it again). The whole list is saved for the day shown here.

const text = copy.manualProductionPage;

/** The production date: today by default; any day up to MANUAL_PRODUCTION_MOST_DAYS_BACK back, never a later one. */
export const ProductionDateField: React.FC<{ date: string; disabled: boolean; onDate: (date: string) => void }> = ({ date, disabled, onDate }) => {
  const today = toIsoDate();
  return (
    <section className="card mnp-card form-group mnp-date">
      <label htmlFor="mnp-date">{text.dateLabel}</label>
      <input id="mnp-date" type="date" className="form-input" value={date} max={today} min={isoDateDaysAgo(MANUAL_PRODUCTION_MOST_DAYS_BACK)} disabled={disabled}
        aria-describedby="mnp-date-hint" onChange={(event) => onDate(event.target.value || today)} />
      <p id="mnp-date-hint" className="mnp-date-hint">{date === today ? text.dateHint(MANUAL_PRODUCTION_MOST_DAYS_BACK) : text.pastDateNote(formatDate(date))}</p>
    </section>
  );
};

