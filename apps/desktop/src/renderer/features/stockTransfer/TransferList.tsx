import React from "react";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import type { Loaded } from "../../hooks/useLoaded";
import { formatDate } from "../../utils/dates";
import { dozensText, type TransferTab } from "./stockTransferRules";
import type { Transfer, TransferPage } from "./stockTransferReply";

// The transfers of one tab, newest first: each a row that opens it. A short or an extra is said in words beside its
// status, never by colour alone (R18), so open work stands out (Zeigarnik).

const text = copy.stockTransfer;

const StatusBadge: React.FC<{ transfer: Transfer }> = ({ transfer }) => (
  <span className={`st-status st-status--${transfer.status.toLowerCase()}`}>
    <span aria-hidden="true">{text.statusIcon[transfer.status]}</span> {text.statuses[transfer.status]}
  </span>
);

const Row: React.FC<{ transfer: Transfer; onOpen: (id: string) => void }> = ({ transfer, onOpen }) => (
  <li>
    <button type="button" className="st-row" aria-label={text.open(transfer.code)} onClick={() => onOpen(transfer.id)}>
      <span className="st-row-main">
        <span className="st-code">{transfer.code}</span>
        <span className="st-direction">{text.directions[transfer.direction]}</span>
      </span>
      <span className="st-row-facts">
        <span className="st-date">{formatDate(transfer.businessDate)}</span>
        <span className="st-lines">{text.lineCount(transfer.lines.length)}</span>
        <span className="st-cartons">{text.dozens(dozensText(transfer.cartonsSent))}</span>
      </span>
      <span className="st-row-state">
        <StatusBadge transfer={transfer} />
        {transfer.shortOpen > 0 ? <span className="st-flag">{text.shortBadge(dozensText(transfer.shortOpen))}</span> : null}
        {transfer.extra > 0 ? <span className="st-flag">{text.extraBadge(dozensText(transfer.extra))}</span> : null}
      </span>
    </button>
  </li>
);

interface TransferListProps {
  tab: TransferTab;
  list: Loaded<TransferPage>;
  onOpen: (id: string) => void;
}

export const TransferList: React.FC<TransferListProps> = ({ tab, list, onOpen }) => {
  const { transfers } = list.value;
  if (list.error) return <StateView kind="error" message={list.error} onRetry={() => void list.reload()} />;
  if (list.loading && transfers.length === 0) return <StateView kind="loading" message={text.loading} />;
  if (transfers.length === 0) return <StateView kind="empty" title={text.emptyTitle[tab]} hint={text.emptyHint} />;
  return (
    <ul className="st-list" aria-label={text.listLabel} aria-busy={list.loading}>
      {transfers.map((transfer) => <Row key={transfer.id} transfer={transfer} onOpen={onOpen} />)}
    </ul>
  );
};

export { StatusBadge };
