import React from "react";
import { fromPaisa } from "@erp/domain";
import { formatMoney } from "../../app/format";
import { copy } from "../../config/copy";
import { billTotalPaisa, lineAmountPaisa, type BillLineDraft } from "./supplierBillDraft";

// The materials of one delivery: what the store received is fixed; only each material's price is typed. The amount and
// the bill's total follow the prices as they are typed, in paisa (R15).

const words = copy.supplierBill;
const cols = words.columns;
const amountText = (paisa: number | null): string => (paisa === null ? "—" : formatMoney(fromPaisa(paisa)));

const LineRow: React.FC<{ line: BillLineDraft; onPrice: (key: string, price: string) => void }> = ({ line, onPrice }) => (
  <tr className="sb-line">
    <td className="sb-material">{line.name}</td>
    <td className="sb-num">{line.quantity.toLocaleString()}</td>
    <td>{line.unitCode || "—"}</td>
    <td className="sb-price-cell">
      <input className="form-input sb-price" inputMode="decimal" aria-label={words.priceLabel(line.name)} placeholder="0"
        value={line.price} onChange={(event) => onPrice(line.key, event.target.value)} />
    </td>
    <td className="sb-num sb-amount">{amountText(lineAmountPaisa(line))}</td>
  </tr>
);

export const SupplierBillLines: React.FC<{ lines: readonly BillLineDraft[]; onPrice: (key: string, price: string) => void }> = ({ lines, onPrice }) => (
  <div className="cash-party-table-wrap sb-lines-wrap">
    <table className="cash-party-table sb-lines" aria-label={words.linesLabel}>
      <thead>
        <tr><th className="sb-col-material">{cols.material}</th><th className="sb-num">{cols.quantity}</th><th>{cols.unit}</th><th className="sb-num">{cols.price}</th><th className="sb-num">{cols.amount}</th></tr>
      </thead>
      <tbody>{lines.map((line) => <LineRow key={line.key} line={line} onPrice={onPrice} />)}</tbody>
      <tfoot>
        <tr className="cash-party-total sb-total"><td colSpan={4}>{words.total}</td><td className="sb-num" data-testid="supplier-bill-total">Rs. {amountText(billTotalPaisa(lines))}</td></tr>
      </tfoot>
    </table>
  </div>
);
