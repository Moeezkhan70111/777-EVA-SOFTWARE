import React, { useEffect, useState } from "react";
import { SHOWROOM_SALE_KIND, fromPaisa, type ShowroomSaleKind } from "@erp/domain";
import { TabStrip, type TabStripItem } from "../../components/shared/TabStrip";
import { formatWholeMoney } from "../../app/format";
import type { AppRoute } from "../../app/routes";
import { Pager } from "../../components/shared/Pager";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { formatDate, toIsoDate } from "../../utils/dates";
import { CashBillTable } from "./CashBillTable";
import { CashTakenHero } from "./CashTakenHero";
import { useNotifications } from "../../state/NotificationsContext";
import { CashBillDialog } from "./CashBillDialog";
import { CashBillFilters } from "./CashBillFilters";
import { CloseDayButton } from "./CloseDayButton";
import { CloseDayDialog } from "./CloseDayDialog";
import type { ShowroomBill, ShowroomBillTotals } from "./showroomBillReply";
import { printShowroomBill } from "./showroomBillPrint";
import { useShowroomWrites } from "./useShowroomBills";
import { useShowroomBillList } from "./useShowroomBillList";

// CASH BILLS (owner, 17 Dec 2026: "a history page where we can see all the cash bills made"; "the table is not giving
// enough clarity, it is not following hierarchy"; docs/65 step 4.2, docs/56). In Customer Balance's look (R1):
//
//   Cash Bills                                                              [ + New bill ]
//   ┌ Search  From  To  [Today] [All dates] ───────────┐  ┌ CASH TAKEN  today ───────┐
//   │ BEFORE LESS Rs 48,000   LESS GIVEN Rs 2,700       │  │ Rs. 45,300                │
//   └───────────────────────────────────────────────────┘  │ 8 bills · 96 pairs        │
//   WED 17 DEC 2026   5 bills · 60 pairs                         Rs. 28,000
//     Ali              (SHRMBILL-00005 · 0300…)     12    14,000   − 400    13,600
//
// The money taken is the one figure that stands out; each day groups its bills under its own total; within a row the
// customer leads and the net closes it. Search, dates and every sum are the main process's; cancelled bills are listed,
// greyed and said so, never counted.

const text = copy.cashBillList;
const money = (paisa: number) => `Rs. ${formatWholeMoney(fromPaisa(paisa))}`;
const NO_TOTALS: ShowroomBillTotals = { bills: 0, pairs: 0, grossPaisa: 0, lessPaisa: 0, netPaisa: 0, receivedPaisa: 0, pendingPaisa: 0, duePaisa: 0, onAccountPaisa: 0 };

/** The period the hero's figure is over, in words. */
const periodOf = (from: string, to: string): string => {
  const today = toIsoDate();
  if (from === today && to === today) return text.periodToday;
  if (!from && !to) return text.periodAll;
  if (from === to) return formatDate(from, from);
  return text.periodRange(from ? formatDate(from, from) : "…", to ? formatDate(to, to) : "…");
};

/** All, the walk-ins' cash sales, or the parties' credit sales (owner, 21 Dec 2026). */
const SALE_KINDS: TabStripItem<ShowroomSaleKind>[] = Object.values(SHOWROOM_SALE_KIND).map((kind) => ({ id: kind, label: text.saleKinds[kind] }));

/** The cash taken, compact, with what it was before the less and the less given right under it. */
const Totals: React.FC<{ totals: ShowroomBillTotals; period: string; refreshing: boolean }> = ({ totals, period, refreshing }) => (
  <div className="cbl-side">
    <CashTakenHero totals={totals} period={period} refreshing={refreshing} />
    <dl className="card cbl-side-figures">
      <div><dt>{text.grossLabel}</dt><dd>{money(totals.grossPaisa)}</dd></div>
      <div><dt>{text.lessLabel}</dt><dd>− {money(totals.lessPaisa)}</dd></div>
      <div title={text.paidNote}><dt>{text.receivedLabel}</dt><dd>{money(totals.receivedPaisa)}</dd></div>
      <div className={totals.duePaisa > 0 ? "is-due" : undefined}><dt>{text.dueLabel}</dt><dd>{money(totals.duePaisa)}</dd></div>
      {totals.pendingPaisa > 0 ? <div className="is-pending"><dt>{text.pendingLabel}</dt><dd>{money(totals.pendingPaisa)}</dd></div> : null}
    </dl>
  </div>
);

interface CashBillListPageProps {
  onNavigate: (route: AppRoute, id?: string) => void;
  /** A factory computer: the showroom's bills to read and print, never to make, edit or cancel. A bill opens in a dialog. */
  readOnly?: boolean;
  /** An administrator: on a factory computer may confirm online payments, on the showroom's may reopen a closed day. */
  isAdmin?: boolean;
}

export const CashBillListPage: React.FC<CashBillListPageProps> = ({ onNavigate, readOnly = false, isAdmin = false }) => {
  const [search, setSearch] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  const [page, setPage] = useState(1);
  const [due, setDue] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const [closingDay, setClosingDay] = useState(false);
  const [dayRead, setDayRead] = useState(0);
  const [sale, setSale] = useState<ShowroomSaleKind>(SHOWROOM_SALE_KIND.ALL);
  const bills = useShowroomBillList({ search, from: range.from, to: range.to, page, due, unconfirmed: awaiting, sale });
  const list = bills.list;
  const filtered = Boolean(search.trim() || range.from || range.to || due || awaiting);
  const { push } = useNotifications();
  const writes = useShowroomWrites();
  const [shown, setShown] = useState<ShowroomBill | null>(null);
  const newBill = () => onNavigate("showroom-bill");
  const open = (id: string) => {
    if (!readOnly) { onNavigate("showroom-bill", id); return; }
    void writes.getBill(id).then((found) => (found.ok ? setShown(found.value) : push("error", text.openFailed, found.reason)));
  };
  const print = (bill: ShowroomBill) => { if (!printShowroomBill(bill)) push("error", copy.toast.popupBlocked, copy.common.popupBlocked); };

  useEffect(() => setPage(1), [search, range, due, awaiting, sale]);
  // Credit sales take no money at the counter: the money checks do not apply to them, so they go off.
  useEffect(() => { if (sale === SHOWROOM_SALE_KIND.CREDIT) { setDue(false); setAwaiting(false); } }, [sale]);

  const body = () => {
    if (bills.error && list === null) return <StateView kind="error" title={text.failed} message={bills.error} onRetry={bills.reload} />;
    if (list === null) return <StateView kind="loading" message={text.loading} />;
    if (list.total === 0 && !filtered) {
      return <StateView kind="empty" title={text.emptyTitle} hint={readOnly ? text.emptyHintFactory : text.emptyHint} action={readOnly ? undefined : { label: text.newBill, onClick: newBill }} />;
    }
    if (list.total === 0) return <StateView kind="empty" title={text.noMatchTitle} hint={text.noMatchHint} />;
    return <CashBillTable bills={list.bills} days={list.days} refreshing={bills.loading} onOpen={open} />;
  };

  return (
    <div className="page doc-themed cl-page cb-page cash-bill-list-page">
      <header className="cl-head">
        <div className="cl-head-title"><h1>{text.title}</h1></div>
        <TabStrip items={SALE_KINDS} active={sale} onSelect={setSale} label={text.saleKindLabel} className="prf-tabs cbl-kinds" />
        <div className="cl-head-actions">
          <CloseDayButton readOnly={readOnly} refreshKey={dayRead} onOpen={() => setClosingDay(true)} />
          {readOnly ? null : <button type="button" className="btn btn-primary" onClick={newBill}>{text.newBill}</button>}
        </div>
      </header>
      <div className="cl-top has-party">
        <CashBillFilters search={search} range={range} due={due} awaiting={awaiting} moneyChecks={sale !== SHOWROOM_SALE_KIND.CREDIT}
          onSearch={setSearch} onRange={setRange} onDue={setDue} onAwaiting={setAwaiting} />
        <Totals totals={list?.totals ?? NO_TOTALS} period={periodOf(range.from, range.to)} refreshing={bills.loading} />
      </div>
      {bills.error && list !== null ? <StateView kind="error" compact message={bills.error} onRetry={bills.reload} /> : null}
      {body()}
      {list && list.pages > 1 ? <Pager page={page} pages={list.pages} onPage={setPage} numbered /> : null}
      {shown ? <CashBillDialog bill={shown} canConfirm={readOnly && isAdmin} onUpdated={setShown} onPrint={print} onClose={() => setShown(null)} /> : null}
      {closingDay ? <CloseDayDialog readOnly={readOnly} isAdmin={isAdmin} onClose={() => { setClosingDay(false); setDayRead((n) => n + 1); }} /> : null}
    </div>
  );
};
