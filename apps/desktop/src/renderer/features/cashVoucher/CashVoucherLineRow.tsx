import React from "react";
import { formatWholeMoney } from "../../app/format";
import { SearchableCombobox, type SearchableComboboxOption } from "../../components/shared/SearchableCombobox";
import { copy } from "../../config/copy";
import { MODE_DETAILS, TRANSFER_MODES, lineProblem, type VoucherLine } from "./cashVoucherDraft";

// ONE PARTY LINE OF THE VOUCHER: who, how the money moved, what it was for, and the amount received from them or paid
// to them (one side only). The party is chosen from the searchable list (docs/56: never a bare select for parties);
// their balance shows under them, in words (Dr: they owe us, Cr: we owe them). A mode that needs more (bank, cheque,
// online) shows its fields on a line of their own, under the row (progressive disclosure). A line that cannot be saved
// says why under it.

const words = copy.cashVoucher;

interface CashVoucherLineRowProps {
  line: VoucherLine;
  index: number;
  partyOptions: SearchableComboboxOption[];
  balance: number | undefined;
  onParty: (partyId: string) => void;
  onChange: (change: Partial<VoucherLine>) => void;
  onRemove: () => void;
}

const balanceText = (balance: number): string =>
  balance === 0 ? words.balanceNil : words.balance(formatWholeMoney(Math.abs(balance)), balance > 0 ? words.dr : words.cr);

const Details: React.FC<{ line: VoucherLine; index: number; onChange: (change: Partial<VoucherLine>) => void }> = ({ line, index, onChange }) => {
  const fields = MODE_DETAILS[line.modeOfTransfer] ?? [];
  if (fields.length === 0) return null;
  return (
    <tr className="cv-details-row">
      <td />
      <td colSpan={6}>
        <div className="cv-details">
          {fields.map((field) => (
            <label key={field} className="cv-detail">
              <span>{words.detail[field]}</span>
              <input className="form-input" type={field === "chequeDate" ? "date" : "text"} value={line[field]} aria-label={`${words.detail[field]} ${index}`}
                onChange={(event) => onChange({ [field]: event.target.value })} />
            </label>
          ))}
        </div>
      </td>
    </tr>
  );
};

export const CashVoucherLineRow: React.FC<CashVoucherLineRowProps> = ({ line, index, partyOptions, balance, onParty, onChange, onRemove }) => {
  const problem = lineProblem(line);
  const problemId = `cv-line-problem-${line.id}`;
  const setMode = (modeOfTransfer: string) =>
    onChange({ modeOfTransfer, bankAccountTitle: "", chequeNumber: "", chequeDate: "", onlineFrom: "", onlineTo: "", referenceNo: "" });
  return (
    <>
      <tr className={problem ? "cv-line has-error" : "cv-line"}>
        <td className="cv-no">{index}</td>
        <td className="cv-party">
          <SearchableCombobox value={line.partyId} options={partyOptions} placeholder={words.partyPlaceholder} searchPlaceholder={words.partySearch}
            ariaLabel={words.partyOf(index)} onChange={onParty} dropdown />
          {line.partyId && balance !== undefined ? <span className="cv-balance">{balanceText(balance)}</span> : null}
        </td>
        <td>
          <select className="form-input" value={line.modeOfTransfer} aria-label={words.modeOf(index)} onChange={(event) => setMode(event.target.value)}>
            {TRANSFER_MODES.map((mode) => <option key={mode} value={mode}>{words.modes[mode]}</option>)}
          </select>
        </td>
        <td><input className="form-input" value={line.description} placeholder={words.descriptionPlaceholder} aria-label={words.descriptionOf(index)} onChange={(event) => onChange({ description: event.target.value })} /></td>
        <td><input className="form-input cv-amount" inputMode="decimal" value={line.receiptAmount} placeholder="0" aria-label={words.receivedOf(index)} aria-invalid={Boolean(problem)} aria-describedby={problem ? problemId : undefined}
          onChange={(event) => onChange({ receiptAmount: event.target.value })} /></td>
        <td><input className="form-input cv-amount" inputMode="decimal" value={line.paymentAmount} placeholder="0" aria-label={words.paidOf(index)} aria-invalid={Boolean(problem)} aria-describedby={problem ? problemId : undefined}
          onChange={(event) => onChange({ paymentAmount: event.target.value })} /></td>
        <td><button type="button" className="cv-remove" aria-label={words.removeLine(index)} title={words.removeLine(index)} onClick={onRemove}>×</button></td>
      </tr>
      <Details line={line} index={index} onChange={onChange} />
      {problem ? <tr className="cv-problem-row"><td /><td colSpan={6}><span id={problemId} role="alert">⚠ {problem}</span></td></tr> : null}
    </>
  );
};
