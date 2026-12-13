import React from "react";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import type { PendingSupplierBill } from "../../types/desktopApi";
import { formatDate } from "../../utils/dates";
import type { Loaded } from "./usePendingSupplierBills";

// The Pending tab: every delivery the store received from a supplier that has no bill yet, newest first. A ready one
// opens its bill; one still waiting (the session is open, or the hand voucher can still change today) says why.

const words = copy.pendingSupplierBills;

const Status: React.FC<{ row: PendingSupplierBill }> = ({ row }) =>
  row.wait ? <span className="sb-wait">{words.wait[row.wait]}</span> : <span className="sb-ready">{words.ready}</span>;

const Row: React.FC<{ row: PendingSupplierBill; onOpen: (row: PendingSupplierBill) => void }> = ({ row, onOpen }) => {
  const ready = row.wait === null;
  return (
    <tr className={ready ? "doc-row" : "doc-row sb-row-waiting"} onClick={ready ? () => onOpen(row) : undefined}>
      <td>
        <button type="button" className="cb-name" aria-label={words.openRow(row.code)} disabled={!ready}
          onClick={(event) => { event.stopPropagation(); onOpen(row); }}>
          {row.code}
        </button>
      </td>
      <td>{row.partyName}</td>
      <td className="doc-num">{formatDate(row.date)}</td>
      <td className="doc-num">{row.materials}</td>
      <td className="doc-col-wide doc-num">{row.packets ?? <span className="doc-muted">—</span>}</td>
      <td><Status row={row} /></td>
    </tr>
  );
};

const Table: React.FC<{ rows: readonly PendingSupplierBill[]; refreshing: boolean; onOpen: (row: PendingSupplierBill) => void }> = ({ rows, refreshing, onOpen }) => (
  <div className={refreshing ? "doc-table-wrap card is-refreshing" : "doc-table-wrap card"} aria-busy={refreshing || undefined}>
    <table className="data-table doc-table" aria-label={words.pendingLabel}>
      <thead>
        <tr>
          <th scope="col">{words.columns.delivery}</th>
          <th scope="col">{words.columns.supplier}</th>
          <th scope="col" className="doc-num">{words.columns.received}</th>
          <th scope="col" className="doc-num">{words.columns.materials}</th>
          <th scope="col" className="doc-col-wide doc-num">{words.columns.packets}</th>
          <th scope="col">{words.columns.status}</th>
        </tr>
      </thead>
      <tbody>{rows.map((row) => <Row key={`${row.kind}:${row.id}`} row={row} onOpen={onOpen} />)}</tbody>
    </table>
  </div>
);

export const PendingDeliveriesPanel: React.FC<{ pending: Loaded<PendingSupplierBill[]>; onOpen: (row: PendingSupplierBill) => void }> = ({ pending, onOpen }) => {
  const rows = pending.value;
  if (pending.error && rows === null) return <StateView kind="error" title={words.failed} message={pending.error} onRetry={pending.reload} />;
  if (rows === null) return <StateView kind="loading" message={words.loading} />;
  if (rows.length === 0) return <StateView kind="empty" title={words.emptyTitle} hint={words.emptyHint} />;
  return (
    <>
      {pending.error ? <StateView kind="error" compact message={pending.error} onRetry={pending.reload} /> : null}
      <Table rows={rows} refreshing={pending.loading} onOpen={onOpen} />
    </>
  );
};
