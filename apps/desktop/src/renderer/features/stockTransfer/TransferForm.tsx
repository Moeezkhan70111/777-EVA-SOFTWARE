import React, { useState } from "react";
import type { StockTransferDirection } from "@erp/domain";
import { Modal } from "../../components/shared/Modal";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { toIsoDate } from "../../utils/dates";
import { TransferEntryGrid } from "./TransferEntryGrid";
import { dozensText } from "./stockTransferRules";
import type { Transfer } from "./stockTransferReply";
import { draftProblem, linesOfTransfer, linesToSend, mergeLines, totalCartons, type DraftLine } from "./transferDraft";
import type { TransferWrites, WriteResult } from "./useStockTransfers";

// A NEW TRANSFER, OR A SENT ONE'S LINES CHANGED. Choose an article, type dozens in its grid, add them; the lines gather
// below with their total, and Send (or Save changes) is the one primary action. An edit keeps its date and remarks:
// only the lines change, under the next revision (docs/65).

const text = copy.stockTransfer;

interface TransferFormProps {
  /** The transfer whose lines are changed, or null for a new one. */
  editing: Transfer | null;
  direction: StockTransferDirection;
  writes: TransferWrites;
  onClose: () => void;
  /** Saved: the success message for the page. */
  onDone: (message: string) => void;
}

const DraftLines: React.FC<{ lines: readonly DraftLine[]; onRemove: (key: string) => void }> = ({ lines, onRemove }) => {
  if (lines.length === 0) return <StateView kind="empty" compact title={text.noLinesTitle} hint={text.noLinesHint} />;
  return (
    <div className="st-table-wrap">
      <table className="data-table st-table doc-table">
        <thead>
          <tr>
            <th scope="col">{text.articleColumn}</th>
            <th scope="col">{text.sizeColumn}</th>
            <th scope="col">{text.colorColumn}</th>
            <th scope="col" className="st-num">{text.sentColumn}</th>
            <th scope="col"><span className="sr-only">{text.remove}</span></th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.key}>
              <td>{line.article}</td>
              <td>{line.size}</td>
              <td>{line.color}</td>
              <td className="st-num">{dozensText(line.cartons)}</td>
              <td>
                <button type="button" className="btn btn-ghost btn-sm" aria-label={text.removeLine(line.article, line.size, line.color)} onClick={() => onRemove(line.key)}>
                  {text.remove}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>{text.totalsRow}</th>
            <td className="st-num">{dozensText(totalCartons(lines))}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
};

export const TransferForm: React.FC<TransferFormProps> = ({ editing, direction, writes, onClose, onDone }) => {
  const [lines, setLines] = useState<DraftLine[]>(() => (editing ? linesOfTransfer(editing) : []));
  const [businessDate, setBusinessDate] = useState(toIsoDate());
  const [remarks, setRemarks] = useState("");
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const problem = draftProblem(lines);

  const save = async () => {
    if (problem !== null || busy) return;
    setBusy(true);
    setRefusal(null);
    const result: WriteResult = editing
      ? await writes.edit(editing, linesToSend(lines))
      : await writes.send({ direction, businessDate, remarks: remarks.trim(), lines: linesToSend(lines) });
    setBusy(false);
    if (!result.ok) setRefusal(result.reason);
    else onDone(editing ? text.edited(result.transfer.code) : text.sent(result.transfer.code));
  };

  const action = editing ? text.saveEdit : text.send[direction];
  return (
    <Modal title={editing ? text.formTitleEdit(editing.code) : text.formTitleNew} subtitle={text.directions[direction]} onClose={onClose} wide="xl" themed
      footer={<button type="button" className="btn btn-primary" disabled={problem !== null || busy} onClick={() => void save()}>{busy ? text.sending : action}</button>}>
      {editing ? null : (
        <div className="st-form-head">
          <label className="st-field">
            <span className="input-label">{text.dateLabel}</span>
            <input className="form-input" type="date" value={businessDate} onChange={(event) => setBusinessDate(event.target.value)} />
          </label>
          <label className="st-field st-remarks">
            <span className="input-label">{text.remarksLabel}</span>
            <input className="form-input" value={remarks} placeholder={text.remarksPlaceholder} onChange={(event) => setRemarks(event.target.value)} />
          </label>
        </div>
      )}
      <TransferEntryGrid direction={direction} onAdd={(added) => setLines((current) => mergeLines(current, added))} />
      <h3 className="st-subtitle">{text.linesTitle}</h3>
      <DraftLines lines={lines} onRemove={(key) => setLines((current) => current.filter((line) => line.key !== key))} />
      {refusal ? <p className="mpr-outcome is-refused" role="alert">{refusal}</p> : null}
    </Modal>
  );
};
