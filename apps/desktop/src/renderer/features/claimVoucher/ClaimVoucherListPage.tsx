import React, { useEffect, useRef, useState } from "react";
import { fromPaisa } from "@erp/domain";
import { formatWholeMoney } from "../../app/format";
import type { AppRoute } from "../../app/routes";
import { Pager } from "../../components/shared/Pager";
import { SearchField } from "../../components/shared/SearchField";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import type { ClaimVoucherListRow } from "../../types/desktopApi";
import { formatDate } from "../../utils/dates";
import { CLAIM_LIST_PAGE_SIZE, useClaimVoucherList } from "./useClaimVoucherList";

// CLAIM VOUCHERS (owner, 9 Dec 2026: "add claim vouchers page to see all the vouchers"), in the Customer Balance's look:
//
//   Claim Vouchers                                                   [ + New Claim ]
//   [ Search claims  / ]                                  12 claims · Rs. 45,300 claimed
//   Claim no. | Date | Customers | Lines | Remarks | Claim (Rs.)       a row opens the claim (Edit and Cancel are there)
//
// Newest number first, 25 a page (R20). The search is the main process's: the number, any customer on the claim, an
// article or description claimed, or the remarks. Cancelled claims are not listed.

const text = copy.claimVoucherList;
const rupees = (paisa: number) => `Rs. ${formatWholeMoney(fromPaisa(paisa))}`;

const Row: React.FC<{ row: ClaimVoucherListRow; onOpen: (id: string) => void }> = ({ row, onOpen }) => (
  <tr className="doc-row" onClick={() => onOpen(row.id)}>
    <td>
      <button type="button" className="cb-name" aria-label={text.openRow(row.voucherNumber)} onClick={(event) => { event.stopPropagation(); onOpen(row.id); }}>
        #{row.voucherNumber}
      </button>
    </td>
    <td className="doc-num">{formatDate(row.voucherDate)}</td>
    <td>{row.customers.join(", ")}</td>
    <td className="doc-col-wide doc-num">{row.lineCount}</td>
    <td className="doc-col-wide">{row.remarks || <span className="doc-muted">—</span>}</td>
    <td className="doc-num"><strong>{formatWholeMoney(fromPaisa(row.totalPaisa))}</strong></td>
  </tr>
);

const Table: React.FC<{ rows: readonly ClaimVoucherListRow[]; refreshing: boolean; onOpen: (id: string) => void }> = ({ rows, refreshing, onOpen }) => (
  <div className={refreshing ? "doc-table-wrap card is-refreshing" : "doc-table-wrap card"} aria-busy={refreshing || undefined}>
    <table className="data-table doc-table" aria-label={text.tableLabel}>
      <thead>
        <tr>
          <th scope="col">{text.columns.number}</th>
          <th scope="col" className="doc-num">{text.columns.date}</th>
          <th scope="col">{text.columns.customers}</th>
          <th scope="col" className="doc-col-wide doc-num">{text.columns.lines}</th>
          <th scope="col" className="doc-col-wide">{text.columns.remarks}</th>
          <th scope="col" className="doc-num">{text.columns.amount}</th>
        </tr>
      </thead>
      <tbody>{rows.map((row) => <Row key={row.id} row={row} onOpen={onOpen} />)}</tbody>
    </table>
  </div>
);

interface ClaimVoucherListPageProps {
  onNavigate: (route: AppRoute, id?: string) => void;
}

export const ClaimVoucherListPage: React.FC<ClaimVoucherListPageProps> = ({ onNavigate }) => {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const searchRef = useRef<HTMLInputElement>(null);
  const claims = useClaimVoucherList(search, page);
  const list = claims.list;
  const pages = list ? Math.max(1, Math.ceil(list.total / CLAIM_LIST_PAGE_SIZE)) : 1;
  const open = (id: string) => onNavigate("claim-voucher", id);
  const newClaim = () => onNavigate("claim-voucher");

  useEffect(() => setPage(1), [search]);

  const body = () => {
    if (claims.error && list === null) return <StateView kind="error" title={text.failed} message={claims.error} onRetry={claims.reload} />;
    if (list === null) return <StateView kind="loading" message={text.loading} />;
    if (list.total === 0 && !search.trim()) return <StateView kind="empty" title={text.emptyTitle} hint={text.emptyHint} action={{ label: text.newClaim, onClick: newClaim }} />;
    if (list.total === 0) return <StateView kind="empty" title={text.noMatchTitle} hint={text.noMatchHint} />;
    return <Table rows={list.rows} refreshing={claims.loading} onOpen={open} />;
  };

  return (
    <div className="page doc-themed cl-page claim-list-page">
      <header className="cl-head">
        <div className="cl-head-title"><h1>{text.title}</h1></div>
        <div className="cl-head-actions">
          <button type="button" className="btn btn-primary" onClick={newClaim}>{text.newClaim}</button>
        </div>
      </header>
      {claims.error && list !== null ? <StateView kind="error" compact message={claims.error} onRetry={claims.reload} /> : null}
      <div className="claim-list-toolbar">
        <SearchField value={search} onChange={setSearch} label={text.searchLabel} placeholder={text.searchPlaceholder} clearLabel={text.searchClear}
          shortcutHint={text.searchShortcut} inputRef={searchRef} />
        {list && list.total > 0 ? <p className="claim-list-summary" role="status">{text.summary(list.total, rupees(list.totalPaisa))}</p> : null}
      </div>
      {body()}
      {pages > 1 ? <Pager page={page} pages={pages} onPage={setPage} numbered /> : null}
    </div>
  );
};
