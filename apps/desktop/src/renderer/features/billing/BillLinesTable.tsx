import React from "react";
import { copy } from "../../config/copy";
import { StateView } from "../../components/shared/StateView";
import type { BillLine, EditableLineField, PriceType } from "./billLines";
import { ComputedCell, formatFigure, LineNumberInput } from "./LineNumberInput";

// The lines of the bill, one per article + size.
//
// The split that matters: WHAT went out — the articles, the sizes and the quantities — is
// the gatepass's, because that is the document the goods physically left on. WHAT IT IS
// WORTH — the rate, the price type and the "less" per pair — is not on the gatepass at all
// and is the desk's to set. So on a bill made from a gatepass the dozens are shown as a
// fact, not offered as a field, and no line can be taken off.
//
// The lock is only what the clerk sees; the rule itself is enforced on every line write in
// the data layer (assertBillLineMatchesGatepass), because a disabled input is not a rule.

interface BillLinesTableProps {
  lines: BillLine[];
  disabled?: boolean;
  /** The gatepass this bill must keep saying. Null when the bill was not made from one. */
  gatepassCode?: string | null;
  /** Where the quantities come from, when not a gatepass (the showroom's colours picked above): locks them as a gatepass does. */
  quantitySource?: QuantitySource | null;
  onFieldChange: (index: number, field: EditableLineField, value: number) => void;
  onPriceTypeChange: (index: number, priceType: PriceType) => void;
  /** A B bill: every line is B-type, so a B after the article stands in for the type dropdown (owner, 29 Dec 2026). */
  bBill?: boolean;
  onRemove: (index: number) => void;
}

/** A B line's A price or its set's 7/10 price, in a column of its own, so the B price can be checked against them. */
const CheckRateCell: React.FC<{ value: number | null; testId: string }> = ({ value, testId }) => (
  <td className="num" data-testid={testId}>
    {value === null ? <span className="bill-figure bill-figure--muted">—</span> : <ComputedCell value={value} muted />}
  </td>
);

/** The table's columns: a B bill swaps type, cartons and less for the two check rates. */
const headersFor = (bBill: boolean): Array<{ label: string; numeric?: boolean }> => {
  if (!bBill) return HEADERS;
  const kept = HEADERS.filter((header) => !B_BILL_HIDDEN.has(header.label));
  return [kept[0], ...B_CHECK_HEADERS, ...kept.slice(1)];
};

/** The words for locked quantities: the note above the table, its hint, and the line under each figure. */
export interface QuantitySource {
  title: string;
  hint: string;
  cell: string;
}

const gatepassSource = (code: string | null | undefined): QuantitySource | null =>
  code ? { title: copy.billing.quantityFromGatepass(code), hint: copy.billing.quantityLockedHint, cell: copy.billing.quantityLockedCell(code) } : null;

const TYPE_HEADER = copy.columns.type;
const CARTONS_HEADER = copy.billing.cartons;
/** A B bill has no type dropdown, no cartons and no less (owner, 29 Dec 2026). */
const B_BILL_HIDDEN = new Set<string>([TYPE_HEADER, CARTONS_HEADER, copy.billing.pairLess, copy.billing.totalLess]);
/** In their place, after the article: its A rate and its set's 7/10 rate, to check the B rate by. */
const B_CHECK_HEADERS: Array<{ label: string; numeric?: boolean }> = [
  { label: copy.billing.bNormalPrice, numeric: true },
  { label: copy.billing.bBasePrice, numeric: true },
];
const HEADERS: Array<{ label: string; numeric?: boolean }> = [
  { label: copy.billing.articleSize },
  { label: TYPE_HEADER },
  { label: copy.billing.dozens, numeric: true },
  { label: CARTONS_HEADER, numeric: true },
  { label: copy.billing.pairRate, numeric: true },
  { label: copy.columns.amount, numeric: true },
  { label: copy.billing.pairLess, numeric: true },
  { label: copy.billing.totalLess, numeric: true },
  { label: copy.billing.lineTotal, numeric: true },
  { label: "" },
];

const sourceLabel = (line: BillLine): string => (line.discSource ? copy.billing.discountSource[line.discSource] : "");

export const BillLinesTable: React.FC<BillLinesTableProps> = ({ lines, disabled, gatepassCode, quantitySource, onFieldChange, onPriceTypeChange, bBill = false, onRemove }) => {
  if (lines.length === 0) {
    return <StateView kind="empty" compact title={copy.billing.noLinesOnBill} />;
  }

  const source = quantitySource ?? gatepassSource(gatepassCode);
  const locked = source !== null;

  return (
    <div className="bill-lines-scroll">
      {locked ? (
        <p className="bill-lines-locked-note">
          <strong>{source.title}</strong>
          <span>{source.hint}</span>
        </p>
      ) : null}
      <table className="gp-table bill-lines" data-testid="bill-lines">
        <thead>
          <tr>
            {headersFor(bBill).map((header, index) => (
              <th key={index} className={header.numeric ? "num" : undefined} scope="col">
                {header.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => {
            const name = `${line.article} ${line.size}`;
            const isBType = line.priceType === "B_TYPE";
            return (
              // A line with no rate shows red until one is typed (owner, 28 Dec 2026).
              <tr key={line.id ?? `${line.productVariantId}-${index}`} className={line.pairRate > 0 ? undefined : "is-no-rate"} data-testid="bill-line">
                <td>
                  <span className="bill-line-article">
                    {line.article}
                    {bBill ? <span className="bill-line-b" title={copy.billing.priceTypeBType}>{copy.billing.bMark}</span> : null}
                  </span>
                  <span className="bill-line-size">{line.size}</span>
                </td>
                {bBill ? <CheckRateCell value={line.normalRate} testId="bill-line-a-rate" /> : null}
                {bBill ? <CheckRateCell value={line.bBaseRate ?? null} testId="bill-line-base-rate" /> : null}
                {bBill ? null : (
                <td>
                  <select
                    className="bill-type-select"
                    aria-label={copy.billing.priceTypeLabel(line.article, line.size)}
                    value={line.priceType}
                    disabled={disabled}
                    onChange={(event) => onPriceTypeChange(index, event.target.value === "B_TYPE" ? "B_TYPE" : "NORMAL")}
                  >
                    <option value="NORMAL">{copy.billing.priceTypeNormal}</option>
                    <option value="B_TYPE">{copy.billing.priceTypeBType}</option>
                  </select>
                </td>
                )}
                <td className="num">
                  {locked ? (
                    <>
                      <ComputedCell value={line.dznQty} strong />
                      <span className="bill-line-hint">{source.cell}</span>
                    </>
                  ) : (
                    <LineNumberInput value={line.dznQty} onChange={(value) => onFieldChange(index, "dznQty", value)} label={`${copy.billing.dozens} ${name}`} disabled={disabled} />
                  )}
                </td>
                {bBill ? null : <td className="num"><ComputedCell value={line.unitQty} muted /></td>}
                <td className="num">
                  <LineNumberInput value={line.pairRate} onChange={(value) => onFieldChange(index, "pairRate", value)} label={`${copy.billing.pairRate} ${name}`} disabled={disabled} />
                  {line.pairRate > 0 ? <span className="bill-line-hint">{copy.billing.perDozen(formatFigure(line.dznRate))}</span> : <span className="bill-line-hint bill-line-no-rate">⚠ {copy.billing.noRate}</span>}
                </td>
                <td className="num"><ComputedCell value={line.amount} /></td>
                {bBill ? null : (
                <td className="num">
                  <LineNumberInput value={line.pairDisc} onChange={(value) => onFieldChange(index, "pairDisc", value)} label={`${copy.billing.pairLess} ${name}`} disabled={disabled || isBType} />
                  {!isBType && (
                    <span className="bill-line-hint">
                      {sourceLabel(line) && <span className="bill-less-source">{sourceLabel(line)} · </span>}
                      {copy.billing.perDozen(formatFigure(line.dznDisc))}
                    </span>
                  )}
                </td>
                )}
                {bBill ? null : <td className="num"><ComputedCell value={line.totalDisc} muted /></td>}
                <td className="num"><ComputedCell value={line.total} strong /></td>
                <td>
                  {locked ? null : (
                    <button type="button" className="gp-icon-btn gp-icon-btn--danger" aria-label={copy.billing.removeLine(line.article, line.size)} disabled={disabled} onClick={() => onRemove(index)}>
                      ✕
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
