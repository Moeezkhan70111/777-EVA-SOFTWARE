import React, { useMemo } from "react";
import { DateRangeMenu, type DateRangePreset } from "../../components/shared/DateRangeMenu";
import { copy } from "../../config/copy";
import { toIsoDate } from "../../utils/dates";
import { LEDGER_PERIOD, periodStart, type LedgerPeriod } from "./ledgerPeriods";

// The ledger's period: one button that reads the range in words and opens the usual four (Hick's law: four, not a
// calendar) with From and To under them (owner, 21 Dec 2026: one compact bar, the shared DateRangeMenu).

const text = copy.customerLedger;
const PERIODS: readonly LedgerPeriod[] = [LEDGER_PERIOD.MONTH, LEDGER_PERIOD.QUARTER, LEDGER_PERIOD.YEAR, LEDGER_PERIOD.ALL];

interface PeriodBarProps {
  fromDate: string;
  toDate: string;
  onFrom: (date: string) => void;
  onTo: (date: string) => void;
}

export const PeriodBar: React.FC<PeriodBarProps> = ({ fromDate, toDate, onFrom, onTo }) => {
  const today = toIsoDate();
  const presets = useMemo<DateRangePreset[]>(
    () => PERIODS.map((period) => ({ id: period, label: text.periods[period], range: { from: periodStart(period, today), to: today } })),
    [today]
  );
  return (
    <div className="cl-period">
      <DateRangeMenu value={{ from: fromDate, to: toDate }} presets={presets}
        onChange={(range) => { if (range.from) onFrom(range.from); if (range.to) onTo(range.to); }} />
    </div>
  );
};
