import React from "react";
import { copy } from "../../config/copy";
import type { GridTrailing } from "../../components/shared/SizeColourGrid";
import type { BillLine, EditableLineField } from "../billing/billLines";
import { ComputedCell, formatFigure, LineNumberInput } from "../billing/LineNumberInput";

// THE BILL INSIDE THE ARTICLE (owner, 18 Dec 2026: "it does not let us see the price of articles until we save ... merge
// the bill and gatepass"). Each size row of an article's colour grid carries its bill line at its end: the dozens from
// its colours, the Product List's rate per pair, the less per pair, and what the size comes to. The rate and the less are
// typed here; the figures are the bill line's own (useCashBillLines, withFigures), nothing is worked out twice.

const words = copy.billing;
const HEADERS = [words.dozens, words.pairRate, words.pairLess, words.lineTotal] as const;
/** The four columns' widths together (theme.css .sa-trail-0…3): they stay pinned on the right however many colours
 *  the article has (owner, 18 Dec 2026: "what if we have 10, 11 colours"), and only the colours scroll between Size
 *  and them. */
const PINNED_WIDTH = 336;
const cellClass = (index: number, extra = "") => `num sa-grid-trail sa-trail-${index}${index === 0 ? " sa-grid-trail--first" : ""}${extra}`;

interface SizePriceArgs {
  lines: readonly BillLine[];
  disabled: boolean;
  onFieldChange: (index: number, field: EditableLineField, value: number) => void;
}

/** The empty cells of a size with nothing picked yet: its price shows once a colour has dozens. */
const EmptyCells = () => (
  <>{HEADERS.map((header, index) => <td key={header} className={cellClass(index, " sa-grid-trail--empty")}>–</td>)}</>
);

const LineCells: React.FC<{ line: BillLine; index: number } & Omit<SizePriceArgs, "lines">> = ({ line, index, disabled, onFieldChange }) => {
  const name = `${line.article} ${line.size}`;
  return (
    <>
      <td className={cellClass(0)}><ComputedCell value={line.dznQty} /></td>
      <td className={cellClass(1)}>
        <LineNumberInput value={line.pairRate} label={`${words.pairRate} ${name}`} disabled={disabled} onChange={(value) => onFieldChange(index, "pairRate", value)} />
      </td>
      <td className={cellClass(2)}>
        <LineNumberInput value={line.pairDisc} label={`${words.pairLess} ${name}`} disabled={disabled || line.priceType === "B_TYPE"} onChange={(value) => onFieldChange(index, "pairDisc", value)} />
      </td>
      <td className={cellClass(3, " sa-grid-trail--total")}><ComputedCell value={line.total} strong /></td>
    </>
  );
};

/** One article's price columns, and what the article comes to. */
export const sizePriceColumns = ({ lines, disabled, onFieldChange }: SizePriceArgs, sizeKeys: readonly string[]): { trailing: GridTrailing; total: number } => {
  const indexOf = new Map(lines.map((line, index) => [line.clientId ?? "", index]));
  const keys = new Set(sizeKeys);
  const own = lines.filter((line) => keys.has(line.clientId ?? ""));
  const total = own.reduce((sum, line) => sum + line.total, 0);
  const dozens = own.reduce((sum, line) => sum + line.dznQty, 0);
  const renderCells = (size: { id: string }) => {
    const index = indexOf.get(size.id);
    const line = index === undefined ? undefined : lines[index];
    if (index === undefined || !line) return <EmptyCells />;
    return <LineCells line={line} index={index} disabled={disabled} onFieldChange={onFieldChange} />;
  };
  const footerCells = (
    <>
      <td className={cellClass(0, " gp-grid-total")}>{formatFigure(dozens)}</td>
      <td className={cellClass(1, " gp-grid-total")} />
      <td className={cellClass(2, " gp-grid-total")} />
      <td className={cellClass(3, " gp-grid-total sa-grid-trail--total")}><ComputedCell value={total} strong /></td>
    </>
  );
  return { trailing: { headers: HEADERS, renderCells, footerCells, pinnedWidth: PINNED_WIDTH }, total };
};
