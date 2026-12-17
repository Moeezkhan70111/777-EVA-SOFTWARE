import React from "react";
import { copy } from "../../config/copy";
import { canSettle, dozensText } from "./stockTransferRules";
import type { Transfer, TransferLine } from "./stockTransferReply";

// A transfer's lines: what was sent, what arrived, and the difference in words (short, extra, or how a short was
// settled). Numbers tabular and right-aligned; a line's state never rests on colour alone (R18).

const text = copy.stockTransfer;

const Difference: React.FC<{ line: TransferLine; canSettleHere: boolean; onSettle: (line: TransferLine) => void }> = ({ line, canSettleHere, onSettle }) => {
  if (line.extra > 0) return <span className="st-flag">{text.extraBadge(dozensText(line.extra))}</span>;
  if (line.short === 0) return null;
  if (line.settlement) return <span className="st-settled">✓ {text.settled[line.settlement]} · {text.dozens(dozensText(line.short))}</span>;
  return (
    <span className="st-short">
      <span className="st-flag">{text.shortBadge(dozensText(line.short))}</span>
      {canSettleHere && canSettle(line) ? (
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onSettle(line)}>{text.settle}</button>
      ) : null}
    </span>
  );
};

interface TransferLinesTableProps {
  transfer: Transfer;
  canSettle: boolean;
  onSettle: (line: TransferLine) => void;
}

export const TransferLinesTable: React.FC<TransferLinesTableProps> = ({ transfer, canSettle: canSettleHere, onSettle }) => {
  const received = transfer.lines.reduce((sum, line) => sum + (line.cartonsReceived ?? 0), 0);
  const counted = transfer.lines.some((line) => line.cartonsReceived !== null);
  return (
    <div className="st-table-wrap">
      <table className="data-table st-table doc-table">
        <thead>
          <tr>
            <th scope="col">{text.articleColumn}</th>
            <th scope="col">{text.sizeColumn}</th>
            <th scope="col">{text.colorColumn}</th>
            <th scope="col" className="st-num">{text.sentColumn}</th>
            <th scope="col" className="st-num">{text.receivedColumn}</th>
            <th scope="col">{text.differenceColumn}</th>
          </tr>
        </thead>
        <tbody>
          {transfer.lines.map((line) => (
            <tr key={line.id}>
              <td>{line.article}</td>
              <td>{line.size}</td>
              <td>{line.color}</td>
              <td className="st-num">{dozensText(line.cartonsSent)}</td>
              <td className="st-num">{line.cartonsReceived === null ? text.notReceived : dozensText(line.cartonsReceived)}</td>
              <td><Difference line={line} canSettleHere={canSettleHere} onSettle={onSettle} /></td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>{text.totalsRow}</th>
            <td className="st-num">{dozensText(transfer.cartonsSent)}</td>
            <td className="st-num">{counted ? dozensText(received) : text.notReceived}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
};
