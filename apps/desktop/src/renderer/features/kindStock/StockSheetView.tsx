import React from "react";
import type { ColorDictionary } from "@erp/domain";
import { copy } from "../../config/copy";
import { DEFAULT_SHEET_LAYOUT, sheetRowName, type KindSheetLayout } from "./kindStock";
import { sheetGroups, type SheetGroup } from "./sheetGroups";
import { type StockSheet, type StockSheetRow } from "./stockSheet";
import { sheetCount, sheetTotalText } from "./stockSheetPrint";

// A STOCK SHEET ON SCREEN (owner, 17 Dec 2026: "same as it is as our pdf"; 2 Jan 2027: the store's own PDFs are the
// look): the printed sheet (stockSheetPrint.ts) in the app's tokens. Each article a navy bar, its table of colours (or
// sizes) with a column per kind, then its TABLE TOTAL row, or a GROUP TOTAL bar when the sheet has one kind; the grand
// total last. The arrangement and figures are the print's own (sheetGroups, sheetCount, sheetTotalText), so screen and
// paper can never disagree. Read-only: stock moves on the Store page, where every movement is scanned.

const text = copy.kindStock;

interface Shown {
  colours: ColorDictionary;
  layout: KindSheetLayout;
}

const NameCell: React.FC<{ row: StockSheetRow; shown: Shown }> = ({ row, shown }) => {
  const size = row.size ? <span className="dss-size">{row.size}</span> : null;
  if (!row.colour) return <td className="dss-name dss-muted"><span aria-hidden="true">—</span>{size}</td>;
  // A part of the article (REDUCER, EXPANDER) and a carton's size are English; a dana's colour is written in Urdu.
  if (row.part || shown.layout.rowsAreSizes) return <td className="dss-name">{row.colour}{size}</td>;
  return <td className="dss-name dss-ur" lang="ur" dir="rtl">{sheetRowName(row, shown.colours, shown.layout)}{size}</td>;
};

const CountCell: React.FC<{ cell: StockSheetRow | null }> = ({ cell }) => {
  const shown = cell ? sheetCount(cell.quantity, cell.unitCode) : "";
  if (shown) return <td className="dss-qty">{shown}</td>;
  return <td className="dss-qty"><span aria-hidden="true" className="dss-muted">—</span><span className="sr-only">{text.emptyBadge}</span></td>;
};

const Group: React.FC<{ group: SheetGroup; shown: Shown }> = ({ group, shown }) => {
  const several = group.columns.length > 1;
  const heads = several ? group.columns : [text.sheetQuantity];
  return (
    <section className="dss-article" aria-label={group.title}>
      <h3 className="dss-bar">{group.title}</h3>
      <table className="dss-table" aria-label={group.title}>
        <thead>
          <tr>
            <th scope="col">{shown.layout.rowHeading}</th>
            {heads.map((head) => <th key={head} scope="col">{head}</th>)}
          </tr>
        </thead>
        <tbody>
          {group.rows.map((row) => (
            <tr key={row.key}>
              <NameCell row={row.row} shown={shown} />
              {row.cells.map((cell, index) => <CountCell key={group.columns[index]} cell={cell} />)}
            </tr>
          ))}
          {several && (
            <tr className="dss-total">
              <th scope="row">{text.sheetTableTotal}</th>
              {group.columnTotals.map((totals, index) => <td key={group.columns[index]} className="dss-qty">{sheetTotalText(totals)}</td>)}
            </tr>
          )}
        </tbody>
      </table>
      {!several && <p className="dss-bar dss-group-total">{text.sheetGroupTotal(sheetTotalText(group.totals))}</p>}
    </section>
  );
};

export const StockSheetView: React.FC<{ sheet: StockSheet; colours: ColorDictionary; refreshing: boolean; layout?: KindSheetLayout }> = ({
  sheet, colours, refreshing, layout = DEFAULT_SHEET_LAYOUT,
}) => {
  const shown: Shown = { colours, layout };
  const kinds = Math.max(sheet.kindTotals.length, 1);
  return (
    <div className={refreshing ? "dss-sheet is-refreshing" : "dss-sheet"} aria-busy={refreshing || undefined}>
      <div className="dss-articles" style={{ "--dss-kinds": kinds } as React.CSSProperties}>
        {sheetGroups(sheet, layout).map((group) => <Group key={group.title} group={group} shown={shown} />)}
      </div>
      <p className="dss-grand">{text.sheetGrandTotal(sheetTotalText(sheet.totals))}</p>
    </div>
  );
};

/** The sheet's own shape while the first read is on its way (no layout shift): two articles' outlines. */
export const StockSheetSkeleton: React.FC = () => (
  <div className="dss-sheet" aria-busy="true">
    <p className="sr-only" role="status">{text.loading}</p>
    <div className="dss-articles" aria-hidden="true">
      {[0, 1].map((index) => (
        <div key={index} className="dss-article">
          <span className="cl-skeleton dss-bone-head" />
          <span className="cl-skeleton dss-bone-table" />
        </div>
      ))}
    </div>
  </div>
);
