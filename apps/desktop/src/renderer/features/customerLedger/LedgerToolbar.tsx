import React, { useRef } from "react";
import { SearchField } from "../../components/shared/SearchField";
import { copy } from "../../config/copy";
import { LEDGER_TYPE } from "./ledgerTypes";

// One compact bar (owner, 21 Dec 2026): which days and what to show side by side (proximity: the two choices that narrow
// the rows sit together), then the search and More columns. What to show is a row of named tabs, not a menu called
// "Filter" (recognition over recall). One ledger (owner, 25 Nov 2026): imported rows answer to the same choices as the ERP's own.

const text = copy.customerLedger;
export const ALL_FILTER = "ALL";
const FILTERS = [ALL_FILTER, LEDGER_TYPE.SALE, LEDGER_TYPE.CASH_RECEIPT, LEDGER_TYPE.CASH_PAYMENT, LEDGER_TYPE.SALE_RETURN] as const;
export type LedgerFilter = (typeof FILTERS)[number];

interface LedgerToolbarProps {
  /** Which days: the period button, from the page. */
  period: React.ReactNode;
  search: string;
  onSearch: (value: string) => void;
  filter: LedgerFilter;
  onFilter: (filter: LedgerFilter) => void;
  details: boolean;
  onDetails: (details: boolean) => void;
}

const FilterTabs: React.FC<{ filter: LedgerFilter; onFilter: (filter: LedgerFilter) => void }> = ({ filter, onFilter }) => (
  <div className="cl-filter-tabs" role="group" aria-label={text.showLabel}>
    {FILTERS.map((choice) => (
      <button key={choice} type="button" className="cl-filter-tab" aria-pressed={choice === filter} onClick={() => onFilter(choice)}>{text.filters[choice]}</button>
    ))}
  </div>
);

export const LedgerToolbar: React.FC<LedgerToolbarProps> = ({ period, search, onSearch, filter, onFilter, details, onDetails }) => {
  const searchRef = useRef<HTMLInputElement>(null);
  return (
    <div className="cl-toolbar">
      <div className="cl-toolbar-row">
        {period}
        <FilterTabs filter={filter} onFilter={onFilter} />
      </div>
      <div className="cl-toolbar-row">
      <SearchField value={search} onChange={onSearch} label={text.searchLabel} placeholder={text.searchPlaceholder} clearLabel={text.searchClear}
        shortcutHint={text.searchShortcut} inputRef={searchRef} />
      <button type="button" className="cl-switch-btn" aria-pressed={details} title={text.moreColumnsHint} onClick={() => onDetails(!details)}>
        <span className="cl-switch" aria-hidden="true" />{text.moreColumns}
      </button>
      </div>
    </div>
  );
};
