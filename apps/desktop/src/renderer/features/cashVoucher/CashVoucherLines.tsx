import React, { useMemo } from "react";
import { fromPaisa } from "@erp/domain";
import { formatMoney } from "../../app/format";
import { copy } from "../../config/copy";
import type { Party } from "../../types/desktopApi";
import { CashVoucherLineRow } from "./CashVoucherLineRow";
import type { CashVoucherScreen } from "./useCashVoucher";

// THE VOUCHER'S PARTY LINES, one card (common region): the lines, "+ Add party" under the last one where the eye
// finishes (Fitts), and the totals under the amount columns they sum (proximity):
//
//   # │ Party              │ Mode  │ Description │ Received (Rs) │ Paid (Rs) │
//   1 │ MAMA CHAPPAL  Dr   │ Cash  │ …           │        10,000 │           │ ×
//     + Add party                                     Rs 10,000       Rs 0

const words = copy.cashVoucher;
const cols = words.columns;

const partyOption = (party: Party) => ({ value: party.id, label: party.partyName, detail: party.city ?? undefined, keywords: `${party.partyName} ${party.city ?? ""}` });

export const CashVoucherLines: React.FC<{ screen: CashVoucherScreen }> = ({ screen }) => {
  const options = useMemo(() => (screen.parties ?? []).map(partyOption), [screen.parties]);
  return (
    <section className="card cv-card" aria-labelledby="cv-lines-title">
      <h2 id="cv-lines-title" className="cv-card-title">{words.linesTitle}</h2>
      <div className="cv-table-wrap">
        <table className="cv-table">
          <thead>
            <tr><th className="cv-no">{cols.no}</th><th>{cols.party}</th><th>{cols.mode}</th><th>{cols.description}</th><th className="cv-num">{cols.received}</th><th className="cv-num">{cols.paid}</th><th><span className="sr-only">{cols.remove}</span></th></tr>
          </thead>
          <tbody>
            {screen.lines.map((line, position) => (
              <CashVoucherLineRow key={line.id} line={line} index={position + 1} partyOptions={options} balance={screen.balances[line.partyId]}
                onParty={(partyId) => screen.chooseParty(line.id, partyId)} onChange={(change) => screen.updateLine(line.id, change)} onRemove={() => screen.removeLine(line.id)} />
            ))}
          </tbody>
          <tfoot>
            <tr className="cv-total">
              <td colSpan={4}><button type="button" className="btn btn-secondary cv-add" onClick={screen.addLine}>{words.addLine}</button></td>
              <td className="cv-num" data-testid="cv-received">Rs {formatMoney(fromPaisa(screen.totals.receivedPaisa))}</td>
              <td className="cv-num" data-testid="cv-paid">Rs {formatMoney(fromPaisa(screen.totals.paidPaisa))}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
};
