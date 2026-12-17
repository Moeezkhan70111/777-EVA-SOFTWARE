import React, { useState } from "react";
import { Modal } from "../../components/shared/Modal";
import { copy } from "../../config/copy";
import { checkReceipt, countsAsSent, dozensText, type ReceiptCheck } from "./stockTransferRules";
import type { Transfer } from "./stockTransferReply";
import type { TransferWrites } from "./useStockTransfers";

// RECEIVING A TRANSFER: every line counted. The counts start as sent (Default Effect), so a transfer that arrived whole
// is one press; only a line that came short or extra is typed. What the counts add up to shows as they are typed, in
// words. Every line counted 0 is refused here and by the main process: the sender cancels instead.

const text = copy.stockTransfer;

/** What the counts add up to, in words. */
const summaryOf = (check: ReceiptCheck): string => {
  if (check.nothing) return `⚠ ${text.nothingArrived}`;
  if (check.short === 0 && check.extra === 0) return `✓ ${text.receiveSummaryExact}`;
  return `⚠ ${text.receiveSummary(dozensText(check.short), dozensText(check.extra))}`;
};

interface ReceiveFormProps {
  transfer: Transfer;
  writes: TransferWrites;
  onClose: () => void;
}

export const ReceiveForm: React.FC<ReceiveFormProps> = ({ transfer, writes, onClose }) => {
  const [typed, setTyped] = useState<Record<string, string>>(() => countsAsSent(transfer));
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const check = checkReceipt(transfer, typed);
  const ready = check.problems.size === 0 && !check.nothing && !busy;

  const receive = async () => {
    if (!ready) return;
    setBusy(true);
    const result = await writes.receive(transfer, [...check.counts]);
    setBusy(false);
    if (result.ok) onClose();
    else setRefusal(result.reason);
  };

  return (
    <Modal title={text.receiveTitle(transfer.code)} subtitle={text.directions[transfer.direction]} onClose={onClose} wide themed
      footer={<button type="button" className="btn btn-primary" disabled={!ready} onClick={() => void receive()}>{busy ? text.receiving : text.confirmReceive}</button>}>
      <p className="st-hint">{text.receiveHint}</p>
      <div className="st-table-wrap">
        <table className="data-table st-table doc-table">
          <thead>
            <tr>
              <th scope="col">{text.articleColumn}</th>
              <th scope="col">{text.sizeColumn}</th>
              <th scope="col">{text.colorColumn}</th>
              <th scope="col" className="st-num">{text.sentColumn}</th>
              <th scope="col" className="st-num">{text.receivedColumn}</th>
            </tr>
          </thead>
          <tbody>
            {transfer.lines.map((line) => {
              const problem = check.problems.get(line.id);
              const inputId = `st-count-${line.id}`;
              return (
                <tr key={line.id}>
                  <td>{line.article}</td>
                  <td>{line.size}</td>
                  <td>{line.color}</td>
                  <td className="st-num">{dozensText(line.cartonsSent)}</td>
                  <td className="st-num">
                    <input id={inputId} className="form-input st-count" inputMode="decimal" autoComplete="off" value={typed[line.id] ?? ""}
                      aria-label={text.countFor(line.article, line.size, line.color)} aria-invalid={problem !== undefined}
                      aria-describedby={problem ? `${inputId}-problem` : undefined}
                      onChange={(event) => setTyped((current) => ({ ...current, [line.id]: event.target.value }))} />
                    {problem ? <span id={`${inputId}-problem`} className="st-problem" role="alert">⚠ {problem}</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="st-summary" role="status">
        {summaryOf(check)}
      </p>
      {refusal ? <p className="mpr-outcome is-refused" role="alert">{refusal}</p> : null}
    </Modal>
  );
};
