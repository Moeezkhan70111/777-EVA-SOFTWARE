import React, { useRef } from "react";
import { DateRangeMenu, type DateRange } from "../../components/shared/DateRangeMenu";
import { SearchField } from "../../components/shared/SearchField";
import { copy } from "../../config/copy";

// Which bills Showroom Sales shows (owner, 21 Dec 2026), on one row: the search, one button for the days (its menu
// holds the usual ranges and a custom From → To), and the two money checks as chips that say ✓ when on. The money
// checks are about money taken at the counter, so a list of credit sales does not offer them.

const text = copy.cashBillList;

export type { DateRange };

interface CashBillFiltersProps {
  search: string;
  range: DateRange;
  due: boolean;
  awaiting: boolean;
  /** The money checks apply: false for credit sales, which take no money at the counter. */
  moneyChecks: boolean;
  onSearch: (value: string) => void;
  onRange: (range: DateRange) => void;
  onDue: (due: boolean) => void;
  onAwaiting: (awaiting: boolean) => void;
}

const Chip: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => (
  <button type="button" className="cbf-chip" aria-pressed={on} onClick={onClick}>
    <span className="cbf-chip-mark" aria-hidden="true">{on ? "✓" : ""}</span>{children}
  </button>
);

export const CashBillFilters: React.FC<CashBillFiltersProps> = (props) => {
  const searchRef = useRef<HTMLInputElement>(null);
  return (
    <section className="cl-customer card cb-filters cbf" aria-label={text.filtersLabel}>
      <SearchField value={props.search} onChange={props.onSearch} label={text.searchLabel} placeholder={text.searchPlaceholder} clearLabel={text.searchClear}
        shortcutHint={text.searchShortcut} inputRef={searchRef} />
      <div className="cbf-row">
        <DateRangeMenu value={props.range} onChange={props.onRange} />
        {props.moneyChecks ? (
          <div className="cbf-chips" role="group" aria-label={text.showOnlyTitle}>
            <Chip on={props.due} onClick={() => props.onDue(!props.due)}>{text.dueOnly}</Chip>
            <Chip on={props.awaiting} onClick={() => props.onAwaiting(!props.awaiting)}>{text.awaitingOnly}</Chip>
          </div>
        ) : null}
      </div>
    </section>
  );
};
