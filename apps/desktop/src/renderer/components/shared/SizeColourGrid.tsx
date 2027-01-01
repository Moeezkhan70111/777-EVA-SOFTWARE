import React, { useRef } from "react";
import { ColorSwatch } from "./ColorSwatch";
import { SidewaysScrollArea } from "./SidewaysScrollArea";

// ONE ARTICLE AS A GRID: sizes down the side, colours across, one cell for every colour of every size, so the whole
// article is typed at once (owner, 13 Nov 2026). Written for Stock Adjustment; shared when Manual Production needed
// the same grid (R1). This draws the table, pins the Size column while the colours scroll sideways, and moves
// between boxes: Arrow Up and Down go to the same colour on the size above or below, Arrow Left and Right to the
// colour beside it (owner, 21 Dec 2026), each past a gap with no box; Enter is the page's "add".
//
// WHAT IS IN A CELL is the page's own: `renderCell` returns the <td>. An input in it joins the keyboard moves by
// spreading the `box` it is given (data-row, data-column, onKeyDown).

/** Columns after the colours, one set per size, e.g. the showroom's price of each size (Cash Customer Billing). */
export interface GridTrailing {
  headers: readonly string[];
  /** The page's own <td>s for one size, as many as headers. */
  renderCells: (size: GridSize) => React.ReactNode;
  /** The page's own <td>s under them in the footer row, as many as headers. */
  footerCells?: React.ReactNode;
  /** Their width together when the page pins them to the right (position: sticky), so only the colours scroll. */
  pinnedWidth?: number;
}

interface GridStep {
  readonly rows: number;
  readonly columns: number;
}

/** Where each arrow key goes: rows are sizes, columns are colours. */
const ARROW_STEPS: Readonly<Partial<Record<string, GridStep>>> = {
  ArrowUp: { rows: -1, columns: 0 },
  ArrowDown: { rows: 1, columns: 0 },
  ArrowLeft: { rows: 0, columns: -1 },
  ArrowRight: { rows: 0, columns: 1 },
};

/** The pinned Size column's width, for the sideways-scroll fades. */
const SIZE_COLUMN_WIDTH = 96;

export interface GridSize {
  readonly id: string;
  readonly size: string;
}

/** What an input in a cell spreads to take part in the arrow keys and Enter. */
export interface GridBoxProps {
  "data-row": number;
  "data-column": number;
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
}

interface SizeColourGridProps {
  /** The table's accessible name, e.g. "SK6 quantities". */
  label: string;
  sizeHeader: string;
  sizes: readonly GridSize[];
  colours: readonly string[];
  /** Enter in any box. */
  onEnter: () => void;
  renderCell: (size: GridSize, colour: string, box: GridBoxProps) => React.ReactNode;
  /** Something beside a colour's name in its heading, e.g. a button that takes the colour off (Enter Orders). */
  renderColourAction?: (colour: string) => React.ReactNode;
  /** A last row under the sizes, e.g. each colour's total (Enter Orders). Its cells are the page's own <td>s. */
  footer?: { label: string; renderCell: (colour: string) => React.ReactNode };
  /** How a colour's name reads in its heading, e.g. in Urdu (ColourName, the order pages). The stored English by default. */
  renderColourName?: (colour: string) => React.ReactNode;
  trailing?: GridTrailing;
}

export const SizeColourGrid: React.FC<SizeColourGridProps> = ({ label, sizeHeader, sizes, colours, onEnter, renderCell, renderColourAction, footer, renderColourName, trailing }) => {
  const tableRef = useRef<HTMLTableElement>(null);

  /** The next box from (row, column) one step at a time, past cells without one; null at the edge. */
  const boxFrom = (row: number, column: number, step: GridStep): HTMLInputElement | null => {
    for (let r = row + step.rows, c = column + step.columns; r >= 0 && r < sizes.length && c >= 0 && c < colours.length; r += step.rows, c += step.columns) {
      const box = tableRef.current?.querySelector<HTMLInputElement>(`input[data-row="${String(r)}"][data-column="${String(c)}"]`);
      if (box) return box;
    }
    return null;
  };

  const keyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") { event.preventDefault(); onEnter(); return; }
    const step = ARROW_STEPS[event.key];
    if (step === undefined || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const { row, column } = event.currentTarget.dataset;
    const target = boxFrom(Number(row), Number(column), step);
    if (target) { event.preventDefault(); target.focus(); target.select(); }
  };

  return (
    <SidewaysScrollArea label={label} colourCount={colours.length} pinnedStart={SIZE_COLUMN_WIDTH} pinnedEnd={trailing?.pinnedWidth ?? 0}>
      <table ref={tableRef} className="data-table sa-grid">
        <thead>
          <tr>
            <th scope="col" className="sa-grid-size">{sizeHeader}</th>
            {colours.map((colour) => (
              <th scope="col" key={colour} className="sa-grid-colour">
                <span className="sa-grid-colour-name"><ColorSwatch color={colour} />{renderColourName ? renderColourName(colour) : colour}{renderColourAction?.(colour)}</span>
              </th>
            ))}
            {trailing?.headers.map((header, index) => <th scope="col" key={header} className={`sa-grid-trail sa-trail-${index}${index === 0 ? " sa-grid-trail--first" : ""} num`}>{header}</th>)}
          </tr>
        </thead>
        <tbody>
          {sizes.map((size, row) => (
            <tr key={size.id}>
              <th scope="row" className="sa-grid-size">{size.size}</th>
              {colours.map((colour, column) => (
                <React.Fragment key={colour}>{renderCell(size, colour, { "data-row": row, "data-column": column, onKeyDown: keyDown })}</React.Fragment>
              ))}
              {trailing?.renderCells(size)}
            </tr>
          ))}
        </tbody>
        {footer ? (
          <tfoot>
            <tr className="sa-grid-foot">
              <th scope="row" className="sa-grid-size">{footer.label}</th>
              {colours.map((colour) => (
                <React.Fragment key={colour}>{footer.renderCell(colour)}</React.Fragment>
              ))}
              {trailing?.footerCells}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </SidewaysScrollArea>
  );
};
