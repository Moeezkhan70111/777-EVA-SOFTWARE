import React, { useMemo, useState } from "react";
import { useInfiniteCount } from "../../hooks/useInfiniteCount";
import { copy } from "../../config/copy";
import type { useLedgerArchive } from "../ledgerArchive/useLedgerArchive";
import { LedgerEquation } from "./LedgerEquation";
import { importedSums, ledgerTotals, periodSum } from "./ledgerFigures";
import { LedgerTable } from "./LedgerTable";
import { LedgerToolbar } from "./LedgerToolbar";
import type { CustomerLedgerData, LedgerEntry } from "./ledgerTypes";
import type { LedgerView } from "./useLedgerView";

// The ledger: the period's sum, the search and filter, and the one table, which draws more rows as it is scrolled
// (owner, 21 Dec 2026: no pages). The imported ledgers' files open
// from the header's Old ledgers menu (owner, 26 Nov 2026). One ledger (owner, 25 Nov 2026: "there is no old
// and new"): every sum and total here counts the imported rows and the ERP's entries together.

const text = copy.customerLedger;
const DETAILS_KEY = "customer-ledger.more-columns";

/** "More columns" is remembered on this computer: a convenience, so a storage that cannot be read just means "off". */
const readDetails = (): boolean => { try { return window.localStorage.getItem(DETAILS_KEY) === "1"; } catch { return false; } };
const saveDetails = (on: boolean) => { try { window.localStorage.setItem(DETAILS_KEY, on ? "1" : "0"); } catch { /* not kept */ } };

interface LedgerTabProps {
  /** The period button, shown in the toolbar beside what to show. */
  period: React.ReactNode;
  data: CustomerLedgerData;
  view: LedgerView;
  archive: ReturnType<typeof useLedgerArchive>;
  fromDate: string;
  /** Changes whenever what is listed changes, so the list starts again from the top. */
  resetKey: string;
  refreshing: boolean;
  toDate: string;
  onOpen: (entry: LedgerEntry) => void;
}

export const LedgerTab: React.FC<LedgerTabProps> = ({ period, data, view, archive, fromDate, toDate, resetKey, refreshing, onOpen }) => {
  const [details, setDetails] = useState(readDetails);
  const showDetails = (on: boolean) => { setDetails(on); saveDetails(on); };
  const rows = useInfiniteCount(view.timeline.length, `${resetKey}|${view.search}|${view.filter}`);
  const sum = useMemo(() => periodSum(data.closingBalance, ledgerTotals(data.entries), importedSums(archive.view.entries)), [data.closingBalance, data.entries, archive.view.entries]);
  const shown = useMemo(() => periodSum(0, ledgerTotals(view.liveEntries), importedSums(view.archivedEntries)), [view.liveEntries, view.archivedEntries]);
  const visible = view.timeline.slice(0, rows.count);
  return (
    <div className="cl-ledger-tab">
      <LedgerEquation sum={sum} closingBalance={data.closingBalance} />
      <LedgerToolbar period={period} search={view.search} onSearch={view.setSearch} filter={view.filter} onFilter={view.setFilter} details={details} onDetails={showDetails} />
      <LedgerTable items={visible} broughtForward={data.openingBalance} fromDate={fromDate} count={view.timeline.length} debit={shown.debit} credit={shown.credit} refreshing={refreshing} details={details}
        closingBalance={data.closingBalance} toDate={toDate} onOpen={onOpen} more={rows.hasMore ? { drawn: rows.count, onMore: rows.more } : undefined} />
      <div className="customer-ledger-footer cl-footer">
        <span className="cl-footer-count">{text.showing(rows.count ? 1 : 0, rows.count, view.timeline.length)}</span>
      </div>
    </div>
  );
};
