import React from "react";
import { fromPaisa, pairsToDozens } from "@erp/domain";
import { formatWholeMoney } from "../../app/format";
import { copy } from "../../config/copy";
import { calendarTile, formatDateWithWeekday, toIsoDate } from "../../utils/dates";
import { PaidStateBadge } from "./BillPayments";
import type { ShowroomBill, ShowroomBillDay } from "./showroomBillReply";

// The Cash Bills table, one day at a time (Common Region, docs/56), read like an account book (owner, 21 Dec 2026:
// "not clearly giving the sense whether the total is the upper bar or down"): the date heads its day, its bills
// follow newest first, and the Day total closes the day under a rule, so a total always belongs to the bills above it. Within a row the bill and its customer lead and the net
// closes it, strongest; before-less and less sit quiet between them. A cancelled bill is greyed, its net struck
// through, and says Cancelled in words (R18); an edited one says Edited.
//
// MONEY TAKEN (owner, 18 Dec 2026: "mention the payment, payment mode, if pending, how much"): after the net, Paid says
// what came in and, under it, how (Cash · JazzCash…) and any online money still to confirm; Balance says what is still
// owed and the bill's state in words. The day line sums both, so a day reads sold → paid → still owed, left to right.

interface CashBillTableProps {
  bills: readonly ShowroomBill[];
  days: readonly ShowroomBillDay[];
  refreshing: boolean;
  onOpen: (id: string) => void;
}

const text = copy.cashBillList;
const money = (paisa: number) => formatWholeMoney(fromPaisa(paisa));
/** Pairs as the showroom counts them: dozens, a half shown as .5. */
const dozens = (pairs: number) => pairsToDozens(pairs).toLocaleString();

/** The less per pair the bill's lines carry: one figure, or the range when a line was changed (or is B-TYPE). */
const lessPerPair = (bill: ShowroomBill): string => {
  const low = bill.lessPerPairLowPaisa;
  const high = bill.lessPerPairHighPaisa;
  if (high === 0) return "—";
  return low === high ? money(low) : `${money(low)}–${money(high)}`;
};

/** The bill's second line, quiet: its number, the phone, and an edit, each only when there is one. */
const facts = (bill: ShowroomBill): string =>
  [bill.code, bill.customerPhone, bill.editCount > 0 ? `✎ ${text.edited}` : null].filter(Boolean).join(" · ");

const pay = copy.showroomPayment;

/** What came in, how, and what online money still waits to be confirmed. A cancelled bill says what went back. */
const PaidCell: React.FC<{ bill: ShowroomBill }> = ({ bill }) => {
  if (bill.status === "CANCELLED") {
    return <td className="doc-num cbl-pay">{bill.refundedPaisa > 0 ? <span className="cbl-pay-sub">{text.refunded(money(bill.refundedPaisa))}</span> : "—"}</td>;
  }
  return (
    <td className="doc-num cbl-pay">
      <span className="cbl-pay-amount">{bill.paidPaisa > 0 ? money(bill.paidPaisa) : "—"}</span>
      {bill.paidMethods.length > 0 ? <span className="cbl-pay-sub">{bill.paidMethods.map((method) => pay.methods[method]).join(" · ")}</span> : null}
      {bill.letGoPaisa > 0 ? <span className="cbl-pay-sub">{text.letGo(money(bill.letGoPaisa))}</span> : null}
      {bill.unconfirmedPaisa > 0 ? <span className="cbl-pay-sub cbl-pay-pending">⏳ {text.toConfirm(money(bill.unconfirmedPaisa))}</span> : null}
    </td>
  );
};

/** What is still owed, and the bill's state in words (R18). A bill on a party's ledger owes nothing here: its badge says so. */
const BalanceCell: React.FC<{ bill: ShowroomBill }> = ({ bill }) => (
  <td className="doc-num cbl-pay">
    {bill.status === "CANCELLED" || bill.paidState === "ON_ACCOUNT" ? null : <span className={bill.duePaisa > 0 ? "cbl-pay-amount cbl-pay-due" : "cbl-pay-amount"}>{bill.duePaisa > 0 ? money(bill.duePaisa) : "—"}</span>}
    {bill.status === "CANCELLED" ? <span className="badge badge-err">✕ {copy.showroomBill.statuses.CANCELLED}</span> : <PaidStateBadge bill={bill} />}
  </td>
);

const Row: React.FC<{ bill: ShowroomBill; onOpen: (id: string) => void }> = ({ bill, onOpen }) => (
  <tr className={bill.status === "CANCELLED" ? "doc-row cbl-row is-cancelled" : "doc-row cbl-row"} onClick={() => onOpen(bill.id)}>
    <td>
      <button type="button" className="cb-name" aria-label={text.openRow(bill.code)} onClick={(event) => { event.stopPropagation(); onOpen(bill.id); }}>
        {bill.customerName || copy.showroomBill.walkIn}
      </button>
      <span className="cbl-facts">{facts(bill)}</span>
    </td>
    <td className="doc-num">{dozens(bill.totalPairs)}</td>
    <td className="doc-col-wide doc-num doc-muted">{money(bill.grossPaisa)}</td>
    <td className="doc-col-wide doc-num doc-muted">{lessPerPair(bill)}</td>
    <td className="doc-col-wide doc-num doc-muted">{bill.lessPaisa > 0 ? `− ${money(bill.lessPaisa)}` : "—"}</td>
    <td className="doc-num cbl-net"><strong>{money(bill.netPaisa)}</strong></td>
    <PaidCell bill={bill} />
    <BalanceCell bill={bill} />
  </tr>
);

/** The date heading its day, across the table, as a desk-calendar tile, the weekday (or Today), and how many bills. */
const DayHead: React.FC<{ day: ShowroomBillDay | undefined; date: string }> = ({ day, date }) => {
  const tile = calendarTile(date);
  const weekday = date === toIsoDate() ? text.today : tile?.weekday;
  return (
    <tr className="cbl-day-head">
      <th scope="rowgroup" colSpan={8} aria-label={formatDateWithWeekday(date, date)}>
        <span className="cbl-day-bar">
          <span className="cbl-day-tile" aria-hidden="true"><b>{tile?.day ?? date}</b><small>{tile?.month}</small></span>
          <span className="cbl-day-when" aria-hidden="true"><b>{weekday}</b><small>{tile ? `${tile.month} ${tile.year}` : ""}</small></span>
          <span className="cbl-day-count">{text.billCount(day?.bills ?? 0)}</span>
        </span>
      </th>
    </tr>
  );
};

/**
 * The day's total under its bills: pairs, before-less, total less and net, each under its own column (saved bills only,
 * summed by the main process), then what came in and what is still owed.
 */
const DayTotal: React.FC<{ day: ShowroomBillDay | undefined }> = ({ day }) => (
  <tr className="cbl-day">
    <th scope="row" className="cbl-day-total-label">{text.dayTotalLabel}</th>
    <td className="doc-num">{day ? dozens(day.pairs) : ""}</td>
    <td className="doc-col-wide doc-num">{day ? money(day.grossPaisa) : ""}</td>
    <td className="doc-col-wide" aria-hidden="true" />
    <td className="doc-col-wide doc-num">{day && day.lessPaisa > 0 ? `− ${money(day.lessPaisa)}` : ""}</td>
    <td className="doc-num cbl-day-total">{day ? `Rs. ${money(day.netPaisa)}` : ""}</td>
    <td className="doc-num cbl-pay">
      {day ? <span className="cbl-pay-amount">{day.receivedPaisa > 0 ? money(day.receivedPaisa) : "—"}</span> : null}
      {day && day.pendingPaisa > 0 ? <span className="cbl-pay-sub cbl-pay-pending">⏳ {text.toConfirm(money(day.pendingPaisa))}</span> : null}
    </td>
    <td className="doc-num cbl-pay">{day ? <span className={day.duePaisa > 0 ? "cbl-pay-amount cbl-pay-due" : "cbl-pay-amount"}>{day.duePaisa > 0 ? money(day.duePaisa) : "—"}</span> : null}</td>
  </tr>
);

/** The page's bills under their days, in the order the main process gave them. */
const byDay = (bills: readonly ShowroomBill[]): Array<[string, ShowroomBill[]]> => {
  const groups = new Map<string, ShowroomBill[]>();
  for (const bill of bills) groups.set(bill.businessDate, [...(groups.get(bill.businessDate) ?? []), bill]);
  return [...groups.entries()];
};

export const CashBillTable: React.FC<CashBillTableProps> = ({ bills, days, refreshing, onOpen }) => (
  <div className={refreshing ? "doc-table-wrap card is-refreshing" : "doc-table-wrap card"} aria-busy={refreshing || undefined}>
    <table className="data-table doc-table cbl-table" aria-label={text.tableLabel}>
      <thead>
        <tr>
          <th scope="col">{text.columns.bill}</th>
          <th scope="col" className="doc-num">{text.columns.dozens}</th>
          <th scope="col" className="doc-col-wide doc-num">{text.columns.gross}</th>
          <th scope="col" className="doc-col-wide doc-num">{text.columns.lessPerPair}</th>
          <th scope="col" className="doc-col-wide doc-num">{text.columns.totalLess}</th>
          <th scope="col" className="doc-num">{text.columns.net}</th>
          <th scope="col" className="doc-num">{text.columns.paid}</th>
          <th scope="col" className="doc-num">{text.columns.balance}</th>
        </tr>
      </thead>
      {byDay(bills).map(([date, dayBills]) => (
        <tbody key={date}>
          <DayHead date={date} day={days.find((day) => day.date === date)} />
          {dayBills.map((bill) => <Row key={bill.id} bill={bill} onOpen={onOpen} />)}
          <DayTotal day={days.find((day) => day.date === date)} />
        </tbody>
      ))}
    </table>
  </div>
);
