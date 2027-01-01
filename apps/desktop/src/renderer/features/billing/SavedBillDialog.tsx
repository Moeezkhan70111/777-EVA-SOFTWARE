import React from "react";
import { formatMoney } from "../../app/format";
import { Modal } from "../../components/shared/Modal";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import { billTotals, isBBillLines, type BillLine } from "./billLines";
import { BillLinesTable } from "./BillLinesTable";

// One saved sale bill, read only (owner, 21 Dec 2026: "make factory and showroom popup same ui"): a factory sale
// voucher and a showroom bill open in this same window, with the bill screens' own table, one totals strip, and
// Print (and Edit where the bill may be changed here). Each caller says which bill, its badges, and what is extra.

const text = copy.savedBill;
const NOTHING = () => undefined;

export type SaleSite = "FACTORY" | "SHOWROOM";

// A factory with its chimney; a shop with its awning. Drawn, so they take the site's colour.
const SITE_ICON: Record<SaleSite, React.ReactNode> = {
  FACTORY: <path d="M2 14V7l4 2.5V7l4 2.5V3h3v11z" />,
  SHOWROOM: <path d="M2 6.5 3.5 2h9L14 6.5a2 2 0 0 1-4 0 2 2 0 0 1-4 0 2 2 0 0 1-4 0zM3 9h10v5H9.5v-3h-3v3H3z" />,
};

/** Where the bill was made, big enough to tell at first glance (owner, 21 Dec 2026): its colour, picture and name. */
const SiteChip: React.FC<{ site: SaleSite }> = ({ site }) => (
  <span className="sbd-site" data-testid="bill-site">
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">{SITE_ICON[site]}</svg>{copy.customerLedger.siteSales[site]}
  </span>
);

export interface SavedBillDialogProps {
  /** Factory amber, showroom blue: the whole window says which at a glance. */
  site: SaleSite;
  code: string;
  date: string;
  buyer: string;
  /** The bill's badges, at the top right after the site: cash or credit. */
  badges: React.ReactNode;
  lines: BillLine[];
  bookNo?: string | null;
  subParty?: string | null;
  remarks?: string | null;
  /** Above the lines: a cancelled bill says so. */
  notice?: React.ReactNode;
  onPrint: () => void;
  onEdit?: () => void;
  onClose: () => void;
  /** Below the totals: a cash bill's payments. */
  children?: React.ReactNode;
}

const Facts: React.FC<Pick<SavedBillDialogProps, "bookNo" | "subParty" | "remarks">> = ({ bookNo, subParty, remarks }) => {
  const facts = [[text.bookNo, bookNo], [text.subParty, subParty], [text.remarks, remarks]].filter(([, value]) => value?.trim());
  if (facts.length === 0) return null;
  return <dl className="sbd-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
};

export const SavedBillDialog: React.FC<SavedBillDialogProps> = (props) => {
  const totals = billTotals(props.lines);
  // A B bill keeps its own look here too: B after the article, no type, Ctn or less (owner, 29 Dec 2026).
  const bBill = isBBillLines(props.lines);
  const subtitle = [formatDate(props.date, props.date), props.buyer].filter(Boolean).join(" · ");
  const footer = (
    <>
      <button type="button" className="btn btn-secondary" onClick={props.onClose}>{copy.common.close}</button>
      {props.onEdit ? <button type="button" className="btn btn-secondary" onClick={props.onEdit}>✎ {copy.actions.edit}</button> : null}
      <button type="button" className="btn btn-primary" onClick={props.onPrint}>{copy.billing.printVoucher}</button>
    </>
  );
  return (
    <Modal title={props.code} subtitle={subtitle} onClose={props.onClose} footer={footer} wide="xl" themed className={`sbd sbd-${props.site.toLowerCase()}`}
      headerAction={<span className="sbd-badges"><SiteChip site={props.site} />{props.badges}</span>}>
      {props.notice}
      <Facts bookNo={props.bookNo} subParty={props.subParty} remarks={props.remarks} />
      <BillLinesTable lines={props.lines} disabled bBill={bBill} quantitySource={text.quantities} onFieldChange={NOTHING} onPriceTypeChange={NOTHING} onRemove={NOTHING} />
      <dl className="cbl-dialog-figures">
        <div><dt>{text.dozens}</dt><dd>{totals.dzn.toLocaleString()}</dd></div>
        <div><dt>{text.gross}</dt><dd>Rs. {formatMoney(totals.gross)}</dd></div>
        {bBill ? null : <div><dt>{text.less}</dt><dd>− Rs. {formatMoney(totals.disc)}</dd></div>}
        <div className="is-net"><dt>{text.net}</dt><dd>Rs. {formatMoney(totals.net)}</dd></div>
      </dl>
      {props.children}
    </Modal>
  );
};
