import React, { useMemo, useRef, useState } from "react";
import { fromPaisa, toPaisa } from "@erp/domain";
import { useInfiniteCount } from "../../hooks/useInfiniteCount";
import { SearchField } from "../../components/shared/SearchField";
import { copy } from "../../config/copy";
import type { useLedgerArchive } from "../ledgerArchive/useLedgerArchive";
import { archivedMatches, mergeLedgerTimeline, summarizeArchive } from "../ledgerArchive/unifiedLedger";
import { amountText, looseMatches } from "../customerLedger/looseSearch";
import { SupplierEquation } from "./SupplierEquation";
import { SupplierLedgerTable, supplierTypeLabel, type SupplierLedgerEntry } from "./SupplierLedgerTable";
import type { SupplierLedgerData } from "./useSupplierLedger";

// The supplier's ledger for the period: its sum, the search and named filters, the one table, and its pages, laid out
// as on the Customer Ledger (R1: the same classes, the same order).

const text = copy.supplierLedger;
const ledgerText = copy.customerLedger;
const FILTERS = ["ALL", "PURCHASE", "CASH_PAYMENT", "CASH_RECEIPT", "CLAIM", "ARCHIVED"] as const;
type Filter = (typeof FILTERS)[number];

const matches = (entry: SupplierLedgerEntry, query: string): boolean => looseMatches([
  entry.voucherNumber, entry.description, entry.modeOfTransfer ?? "", supplierTypeLabel(entry.voucherType), amountText(entry.debitAmount), amountText(entry.creditAmount),
], query);

const sumOf = (entries: readonly SupplierLedgerEntry[], side: "debitAmount" | "creditAmount") =>
  fromPaisa(entries.reduce((sum, entry) => sum + toPaisa(entry[side]), 0));

interface Props {
  /** The period button, beside what to show (one compact bar, as the customer ledger). */
  period: React.ReactNode;
  data: SupplierLedgerData;
  archive: ReturnType<typeof useLedgerArchive>;
  fromDate: string;
  toDate: string;
  resetKey: string;
  refreshing: boolean;
  onOpenBill: (voucherId: string) => void;
}

export const SupplierLedgerTab: React.FC<Props> = ({ period, data, archive, fromDate, toDate, resetKey, refreshing, onOpenBill }) => {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("ALL");
  const searchRef = useRef<HTMLInputElement>(null);

  const live = useMemo(() => (filter === "ARCHIVED" ? [] : data.entries.filter((entry) => matches(entry, search) && (filter === "ALL" || entry.voucherType === filter))), [data.entries, search, filter]);
  const archived = useMemo(() => (filter === "ALL" || filter === "ARCHIVED" ? archive.view.entries.filter((entry) => archivedMatches(entry, search)) : []), [archive.view.entries, search, filter]);
  const timeline = useMemo(() => mergeLedgerTimeline(live, archived), [live, archived]);
  const archiveSummary = useMemo(() => summarizeArchive(archived), [archived]);
  const rows = useInfiniteCount(timeline.length, `${resetKey}|${search}|${filter}`);

  return (
    <div className="cl-ledger-tab">
      <SupplierEquation entries={data.entries} openingBalance={data.openingBalance} closingBalance={data.closingBalance} />
      <div className="cl-toolbar">
        <div className="cl-toolbar-row">
          {period}
          <div className="cl-filter-tabs" role="group" aria-label={ledgerText.showLabel}>
            {FILTERS.map((choice) => (
              <button key={choice} type="button" className="cl-filter-tab" aria-pressed={choice === filter} onClick={() => setFilter(choice)}>{text.filters[choice]}</button>
            ))}
          </div>
        </div>
        <div className="cl-toolbar-row">
          <SearchField value={search} onChange={setSearch} label={ledgerText.searchLabel} placeholder={ledgerText.searchPlaceholder} clearLabel={ledgerText.searchClear}
            shortcutHint={ledgerText.searchShortcut} inputRef={searchRef} />
        </div>
      </div>
      {archive.view.entries.length > 0 ? <p className="field-help">{text.archivedNote}</p> : null}
      <SupplierLedgerTable openingBalance={data.openingBalance} closingBalance={data.closingBalance} fromDate={fromDate} toDate={toDate}
        timeline={timeline.slice(0, rows.count)} liveCount={live.length} archiveSummary={archiveSummary}
        totals={{ debit: sumOf(live, "debitAmount"), credit: sumOf(live, "creditAmount") }} refreshing={refreshing} onOpenBill={onOpenBill}
        more={rows.hasMore ? { drawn: rows.count, onMore: rows.more } : undefined} />
      <div className="customer-ledger-footer cl-footer">
        <span className="cl-footer-count">{ledgerText.showing(rows.count ? 1 : 0, rows.count, timeline.length)}</span>
      </div>
    </div>
  );
};
