import React, { useEffect, useRef, useState } from "react";
import { formatMoney } from "../../app/format";
import { Pager } from "../../components/shared/Pager";
import { SearchField } from "../../components/shared/SearchField";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import type { PurchaseVoucherListRow } from "../../types/desktopApi";
import { formatDate } from "../../utils/dates";
import { BILLED_PAGE_SIZE, useBilledSupplierBills } from "./usePendingSupplierBills";

// The Billed tab: every purchase bill, newest first, 25 a page (R20). A row opens the bill to change its prices or
// delete it (deleting sends its delivery back to Pending). Bills made by hand before this page say so.

const words = copy.pendingSupplierBills;

const Row: React.FC<{ row: PurchaseVoucherListRow; onOpen: (id: string) => void }> = ({ row, onOpen }) => (
  <tr className="doc-row" onClick={() => onOpen(row.id)}>
    <td>
      <button type="button" className="cb-name" aria-label={words.openBill(row.voucherNumber)} onClick={(event) => { event.stopPropagation(); onOpen(row.id); }}>
        {row.voucherNumber}
      </button>
    </td>
    <td>{row.partyName}</td>
    <td className="doc-num">{formatDate(row.voucherDate)}</td>
    <td className="doc-col-wide">{row.sourceCode ?? <span className="doc-muted">{words.byHand}</span>}</td>
    <td className="doc-num"><strong>{formatMoney(row.totalAmount)}</strong></td>
  </tr>
);

const Table: React.FC<{ rows: readonly PurchaseVoucherListRow[]; refreshing: boolean; onOpen: (id: string) => void }> = ({ rows, refreshing, onOpen }) => (
  <div className={refreshing ? "doc-table-wrap card is-refreshing" : "doc-table-wrap card"} aria-busy={refreshing || undefined}>
    <table className="data-table doc-table" aria-label={words.billedLabel}>
      <thead>
        <tr>
          <th scope="col">{words.columns.bill}</th>
          <th scope="col">{words.columns.supplier}</th>
          <th scope="col" className="doc-num">{words.columns.date}</th>
          <th scope="col" className="doc-col-wide">{words.columns.delivery}</th>
          <th scope="col" className="doc-num">{words.columns.amount}</th>
        </tr>
      </thead>
      <tbody>{rows.map((row) => <Row key={row.id} row={row} onOpen={onOpen} />)}</tbody>
    </table>
  </div>
);

export const BilledBillsPanel: React.FC<{ onOpen: (id: string) => void }> = ({ onOpen }) => {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const searchRef = useRef<HTMLInputElement>(null);
  const billed = useBilledSupplierBills(search, page);
  const list = billed.value;
  const pages = list ? Math.max(1, Math.ceil(list.total / BILLED_PAGE_SIZE)) : 1;

  useEffect(() => setPage(1), [search]);

  const body = () => {
    if (billed.error && list === null) return <StateView kind="error" title={words.billedFailed} message={billed.error} onRetry={billed.reload} />;
    if (list === null) return <StateView kind="loading" message={words.billedLoading} />;
    if (list.total === 0 && !search.trim()) return <StateView kind="empty" title={words.billedEmptyTitle} hint={words.billedEmptyHint} />;
    if (list.total === 0) return <StateView kind="empty" title={words.noMatchTitle} hint={words.noMatchHint} />;
    return <Table rows={list.rows} refreshing={billed.loading} onOpen={onOpen} />;
  };

  return (
    <>
      {billed.error && list !== null ? <StateView kind="error" compact message={billed.error} onRetry={billed.reload} /> : null}
      <div className="claim-list-toolbar">
        <SearchField value={search} onChange={setSearch} label={words.searchLabel} placeholder={words.searchPlaceholder} clearLabel={words.searchClear}
          shortcutHint={words.searchShortcut} inputRef={searchRef} />
      </div>
      {body()}
      {pages > 1 ? <Pager page={page} pages={pages} onPage={setPage} numbered /> : null}
    </>
  );
};
