import React from "react";
import type { ColorDictionary } from "@erp/domain";
import { copy } from "../../config/copy";
import { DEFAULT_SHEET_LAYOUT, sheetRowName, type KindSheetLayout } from "./kindStock";
import { type SheetSection, type SheetTable, type StockSheet, type StockSheetRow } from "./stockSheet";
import { kindColumns, sheetCount, sheetTotalText } from "./stockSheetPrint";

// THE DANA STOCK SHEET ON SCREEN (owner, 17 Dec 2026: "same as it is as our pdf"): the printed sheet's layout in the
// app's tokens. A blue heading per article, its kinds (EVA, EVR) side by side under it, each a small table of colour
// and quantity, set right to left like the paper, with its TOTAL row; two articles to a row on a wide screen, one on a
// narrow one; the plain stocks (COMPOUND COLOR) as small tables at the end; each kind's total and the grand total last.
// The figures are the print's own (sheetCount, sheetTotalText), so screen and paper can never disagree. Read-only:
// stock moves on the Store page, where every movement is scanned.

const text = copy.kindStock;

interface Shown {
  colours: ColorDictionary;
  /** A count carries its unit only when the sheet holds more than one unit (units are never added together). */
  showUnit: boolean;
  /** How this kind's sheet reads (kindStock.ts): a colour a row, or a size. */
  layout: KindSheetLayout;
}

const ColourCell: React.FC<{ row: StockSheetRow; shown: Shown }> = ({ row, shown }) => {
  const size = row.size ? <span className="dss-size">{row.size}</span> : null;
  if (!row.colour) return <td className="dss-colour dss-muted"><span aria-hidden="true">—</span>{size}</td>;
  // A part of the article (REDUCER, EXPANDER) is English, left to right; a colour is written in Urdu.
  // A carton's size is English too.
  if (row.part || shown.layout.rowsAreSizes) return <td className="dss-colour dss-part" dir="ltr">{row.colour}{size}</td>;
  return <td className="dss-colour" lang="ur">{sheetRowName(row, shown.colours, shown.layout)}{size}</td>;
};

const QuantityCell: React.FC<{ row: StockSheetRow; showUnit: boolean }> = ({ row, showUnit }) => (
  <td className="dss-qty">
    {row.quantity === 0
      ? <><span aria-hidden="true" className="dss-muted">—</span><span className="sr-only">{text.emptyBadge}</span></>
      : sheetCount(row.quantity, row.unitCode, showUnit)}
  </td>
);

const KindTable: React.FC<{ table: SheetTable; label: string; shown: Shown }> = ({ table, label, shown }) => (
  <div className="dss-kind">
    <h4 className="dss-kind-head">{table.title}</h4>
    <table className="dss-table" dir="rtl" aria-label={label}>
      <thead>
        <tr>
          <th scope="col" lang="ur">{shown.layout.rowHeading}</th>
          <th scope="col" lang="ur" className="dss-qty">{text.sheetQuantity}</th>
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row) => (
          <tr key={row.id}>
            <ColourCell row={row} shown={shown} />
            <QuantityCell row={row} showUnit={shown.showUnit} />
          </tr>
        ))}
        <tr className="dss-total">
          <th scope="row" dir="ltr">{text.sheetTotalLabel}</th>
          <td className="dss-qty">{sheetTotalText(table.totals, shown.showUnit)}</td>
        </tr>
      </tbody>
    </table>
  </div>
);

const Article: React.FC<{ section: SheetSection; kinds: readonly string[]; shown: Shown }> = ({ section, kinds, shown }) => (
  <section className="dss-article" aria-label={section.banner}>
    <h3 className="dss-article-head">{section.banner}</h3>
    <div className="dss-kinds" style={{ "--dss-kinds": kinds.length } as React.CSSProperties}>
      {kindColumns(section, kinds).map((table, index) =>
        table ? <KindTable key={table.title} table={table} label={`${section.banner} ${table.title}`} shown={shown} /> : <div key={kinds[index]} className="dss-kind" />
      )}
    </div>
  </section>
);

/** A stock that is not a shoe article: each of its kinds a small table headed with its name. */
const PlainStock: React.FC<{ section: SheetSection; shown: Shown }> = ({ section, shown }) => (
  <>
    {section.tables.map((table) => {
      const title = section.tables.length > 1 ? `${section.banner} — ${table.title}` : section.banner;
      return <KindTable key={title} table={{ ...table, title }} label={title} shown={shown} />;
    })}
  </>
);

const Foot: React.FC<{ sheet: StockSheet; showUnit: boolean }> = ({ sheet, showUnit }) => (
  <div className="dss-foot">
    <table className="dss-kind-totals" aria-label={text.sheetKindTotals}>
      <tbody>
        {sheet.kindTotals.map((kind) => (
          <tr key={kind.title}><th scope="row">{kind.title}</th><td>{sheetTotalText(kind.totals, showUnit)}</td></tr>
        ))}
      </tbody>
    </table>
    <div className="dss-grand">
      <strong className="dss-grand-figure">{sheetTotalText(sheet.totals, showUnit)}</strong>
      <span className="dss-grand-label">{text.sheetTotalLabel}</span>
    </div>
  </div>
);

export const StockSheetView: React.FC<{ sheet: StockSheet; colours: ColorDictionary; refreshing: boolean; layout?: KindSheetLayout }> = ({
  sheet, colours, refreshing, layout = DEFAULT_SHEET_LAYOUT,
}) => {
  const shown: Shown = { colours, showUnit: sheet.totals.length > 1, layout };
  const kinds = sheet.kindTotals.map((kind) => kind.title);
  const plain = sheet.sections.filter((section) => section.compact);
  return (
    <div className={refreshing ? "dss-sheet is-refreshing" : "dss-sheet"} aria-busy={refreshing || undefined}>
      <div className="dss-articles" style={{ "--dss-kinds": Math.max(kinds.length, 1) } as React.CSSProperties}>
        {sheet.sections.filter((section) => !section.compact).map((section) => <Article key={section.banner} section={section} kinds={kinds} shown={shown} />)}
      </div>
      {plain.length > 0 && <div className="dss-end">{plain.map((section) => <PlainStock key={section.banner} section={section} shown={shown} />)}</div>}
      <Foot sheet={sheet} showUnit={shown.showUnit} />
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
