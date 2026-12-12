import React from "react";
import { CLAIM_LINE_KIND, MAX_CLAIM_DESCRIPTION_LENGTH, fromPaisa } from "@erp/domain";
import { formatMoney } from "../../app/format";
import { SearchableCombobox, type SearchableComboboxOption } from "../../components/shared/SearchableCombobox";
import { copy } from "../../config/copy";
import type { ClaimDraftLine, LineCheck } from "./claimDraft";

// The claim's lines being written, in the cash voucher's table (owner, 28 Nov 2026: "in the style of cash voucher"):
//
//   # │ Customer │ Article · size │ Pairs │ Rate / pair │ Less / pair │ Claim   an article line: (rate − less) × pairs
//   # │ Customer │ What is claimed, in words                         │ [ amount ]   a described line (owner, 3 Dec 2026)
//   Total claim                                            Rs 1,430      the figure the customer is credited
//
// Each line names its customer (owner, 9 Dec 2026: several customers on one claim); a new line starts with the header's.
// The rate and the less arrive from the size and the line's customer, and stay editable. A line that cannot be claimed says
// why in words under it (claimDraft.ts, the domain's one rule).

const words = copy.claimVoucher;
const cols = words.columns;

interface ClaimLinesTableProps {
  lines: readonly ClaimDraftLine[];
  checks: readonly LineCheck[];
  sizeOptions: SearchableComboboxOption[];
  customerOptions: SearchableComboboxOption[];
  totalPaisa: number;
  onSize: (key: string, articleSizeId: string) => void;
  onCustomer: (key: string, partyId: string) => void;
  onChange: (key: string, change: Partial<ClaimDraftLine>) => void;
  onRemove: (key: string) => void;
}

type CellsProps = { line: ClaimDraftLine; check: LineCheck; index: number; described: string | undefined } & Pick<ClaimLinesTableProps, "sizeOptions" | "onSize" | "onChange">;

const amountText = (paisa: number | null): string => (paisa === null ? "–" : formatMoney(fromPaisa(paisa)));

/** Article · size, pairs, rate, less, and what they come to. */
const ArticleCells: React.FC<CellsProps> = ({ line, check, index, described, sizeOptions, onSize, onChange }) => (
  <>
    <td>
      <SearchableCombobox value={line.articleSizeId} options={sizeOptions} placeholder={words.articlePlaceholder} searchPlaceholder={words.articleSearch}
        ariaLabel={`${cols.article} ${index}`} onChange={(value) => onSize(line.key, value)} dropdown />
    </td>
    <td><input aria-label={`${cols.pairs} ${index}`} inputMode="numeric" value={line.pairs} placeholder="0" aria-invalid={Boolean(check.problem)} aria-describedby={described}
      onChange={(event) => onChange(line.key, { pairs: event.target.value })} /></td>
    <td><input aria-label={`${cols.rate} ${index}`} inputMode="decimal" value={line.rate} placeholder="0" aria-describedby={described}
      onChange={(event) => onChange(line.key, { rate: event.target.value })} /></td>
    <td><input aria-label={`${cols.less} ${index}`} inputMode="decimal" value={line.less} placeholder="0" aria-describedby={described}
      onChange={(event) => onChange(line.key, { less: event.target.value })} /></td>
    <td className="claim-amount" data-testid={`claim-amount-${index}`}>{amountText(check.amountPaisa)}</td>
  </>
);

/** What is claimed in words, across the article's columns, and the amount typed where the claim goes. */
const DescribedCells: React.FC<CellsProps> = ({ line, check, index, described, onChange }) => (
  <>
    <td colSpan={4} className="claim-description">
      <input aria-label={`${cols.description} ${index}`} value={line.description} placeholder={words.descriptionPlaceholder} maxLength={MAX_CLAIM_DESCRIPTION_LENGTH}
        aria-invalid={Boolean(check.problem)} aria-describedby={described} onChange={(event) => onChange(line.key, { description: event.target.value })} />
    </td>
    <td data-testid={`claim-amount-${index}`}>
      <input aria-label={`${cols.amount} ${index}`} inputMode="decimal" value={line.amount} placeholder="0" aria-invalid={Boolean(check.problem)} aria-describedby={described}
        onChange={(event) => onChange(line.key, { amount: event.target.value })} />
    </td>
  </>
);

const LineRow: React.FC<{ line: ClaimDraftLine; check: LineCheck; index: number } & Omit<ClaimLinesTableProps, "lines" | "checks" | "totalPaisa">> = ({
  line, check, index, onRemove, customerOptions, onCustomer, ...rest
}) => {
  const problemId = `claim-line-problem-${line.key}`;
  const described = check.problem ? problemId : undefined;
  const Cells = line.kind === CLAIM_LINE_KIND.DESCRIPTION ? DescribedCells : ArticleCells;
  return (
    <>
      <tr className={check.problem ? "claim-line has-error" : "claim-line"}>
        <td>{index}</td>
        <td className="claim-customer">
          <SearchableCombobox value={line.partyId} options={customerOptions} placeholder={words.lineCustomerPlaceholder} searchPlaceholder={words.customerSearch}
            ariaLabel={`${cols.customer} ${index}`} onChange={(value) => onCustomer(line.key, value)} dropdown />
        </td>
        <Cells line={line} check={check} index={index} described={described} {...rest} />
        <td><button type="button" className="cash-delete-line" aria-label={words.removeLine(index)} title={words.removeLine(index)} onClick={() => onRemove(line.key)}>×</button></td>
      </tr>
      {check.problem ? (
        <tr className="claim-line-problem"><td colSpan={8}><span id={problemId} role="alert">⚠ {check.problem}</span></td></tr>
      ) : null}
    </>
  );
};

export const ClaimLinesTable: React.FC<ClaimLinesTableProps> = ({ lines, checks, totalPaisa, ...rest }) => (
  <div className="cash-party-table-wrap claim-table-wrap">
    <table className="cash-party-table claim-table">
      <thead>
        <tr><th>{cols.no}</th><th>{cols.customer}</th><th>{cols.article}</th><th>{cols.pairs}</th><th>{cols.rate}</th><th>{cols.less}</th><th>{cols.amount}</th><th><span className="sr-only">{cols.remove}</span></th></tr>
      </thead>
      <tbody>
        {lines.map((line, position) => (
          <LineRow key={line.key} line={line} check={checks[position] ?? { amountPaisa: null, problem: null, item: null }} index={position + 1} {...rest} />
        ))}
        <tr className="cash-party-total claim-total"><td colSpan={6}>{words.total}</td><td data-testid="claim-total">Rs. {formatMoney(fromPaisa(totalPaisa))}</td><td /></tr>
      </tbody>
    </table>
  </div>
);
