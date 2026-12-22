import React, { useState } from "react";
import { LEDGER_SIDE } from "@erp/domain";
import type { AppRoute } from "../app/routes";
import { Modal } from "../components/shared/Modal";
import { StateView } from "../components/shared/StateView";
import { copy } from "../config/copy";
import { useDesktopApi } from "../hooks/useDesktopApi";
import { useTodayFollowingDate } from "../hooks/useTodayFollowingDate";
import type { CashVoucher, SaleVoucher } from "../types/desktopApi";
import { toIsoDate } from "../utils/dates";
import { BalanceHero } from "../features/customerLedger/BalanceHero";
import { CustomerCard } from "../features/customerLedger/CustomerCard";
import { HeroSkeleton, WorkspaceSkeleton } from "../features/customerLedger/LedgerSkeleton";
import { importedSums, ledgerTotals, periodSum } from "../features/customerLedger/ledgerFigures";
import { DEFAULT_LEDGER_PERIOD, periodStart } from "../features/customerLedger/ledgerPeriods";
import { typeLabel } from "../features/customerLedger/LedgerRows";
import { LedgerTab } from "../features/customerLedger/LedgerTab";
import { opensVoucher, type LedgerEntry, type LedgerType } from "../features/customerLedger/ledgerTypes";
import { PeriodBar } from "../features/customerLedger/PeriodBar";
import { useCustomerLedger, useLedgerCustomers } from "../features/customerLedger/useCustomerLedger";
import { useLedgerView } from "../features/customerLedger/useLedgerView";
import { VoucherDetail } from "../features/customerLedger/VoucherDetail";
import { FactorySaleDialog } from "../features/customerLedger/FactorySaleDialog";
import { openSaleVoucherPrintWindow } from "../utils/saleVoucherPrint";
import { CashBillDialog } from "../features/showroomBill/CashBillDialog";
import type { ShowroomBill } from "../features/showroomBill/showroomBillReply";
import { printShowroomBill } from "../features/showroomBill/showroomBillPrint";
import { useShowroomWrites } from "../features/showroomBill/useShowroomBills";
import { useNotifications } from "../state/NotificationsContext";
import { ArchiveStrip } from "../features/ledgerArchive/ArchiveStrip";
import { LedgerHistoryActions } from "../features/ledgerArchive/LedgerHistoryActions";
import { useLedgerArchive } from "../features/ledgerArchive/useLedgerArchive";
import { useLedgerDownloads } from "../features/ledgerArchive/useLedgerDownloads";
import { ledgerExportRows } from "../features/ledgerArchive/unifiedLedger";

// CUSTOMER LEDGER (docs/50): one customer's bills, returns, cash and the old software's history, in one ledger.
//
//   [ Customer ▾ ]  Balance limit ███████░░ 70% used        ┌ CURRENT BALANCE ───────────┐
//                                                            │ Rs. 40,000    ↓ Receivable  │
//   [This month][3 months][This year][All time]  from – to      one ledger: no Summary or Statement (owner, 26 Nov 2026)
//   Brought forward  + Debit  − Credit  = Balance
//
// ONE LEDGER (owner, 25 Nov 2026: "there is no old and new, both are real values"): an imported ledger is part of the
// customer's ledger. The balance on any day is the imported ledger's balance on its last line up to then plus every ERP
// entry up to then, worked out by the main process (customerOldLedgerPaisaSql); nothing is carried in or posted.

const text = copy.customerLedger;
const SIDE = LEDGER_SIDE.CUSTOMER;

interface CustomerLedgerPageProps {
  onNavigate: (route: AppRoute, id?: string) => void;
  /** The customer to open on, when Customer Balance sent us here from their row. */
  initialPartyId?: string;
  /**
   * On a showroom computer (owner, 21 Dec 2026): only the parties ticked Showroom are listed (the main process allows
   * no other), and a bill or voucher opens to read and print, not to edit: its forms are the factory's.
   */
  onShowroom?: boolean;
}

export const CustomerLedgerPage: React.FC<CustomerLedgerPageProps> = ({ onNavigate, initialPartyId, onShowroom = false }) => {
  const api = useDesktopApi();
  const customers = useLedgerCustomers(onShowroom);
  const [partyId, setPartyId] = useState(initialPartyId ?? "");
  const [fromDate, setFromDate] = useState(() => periodStart(DEFAULT_LEDGER_PERIOD, toIsoDate()));
  const [toDate, setToDate] = useTodayFollowingDate();
  const [showImported, setShowImported] = useState(false);
  const [detail, setDetail] = useState<{ voucher: CashVoucher; type: LedgerType } | null>(null);
  const [showroomBill, setShowroomBill] = useState<ShowroomBill | null>(null);
  const [sale, setSale] = useState<SaleVoucher | null>(null);
  const showroom = useShowroomWrites();
  const { push } = useNotifications();
  const ledger = useCustomerLedger(partyId, fromDate, toDate);
  const archive = useLedgerArchive(partyId, fromDate, toDate);
  const downloads = useLedgerDownloads();
  const data = ledger.data;
  const view = useLedgerView(data?.entries ?? [], archive.view.entries);
  const party = customers.customers.find((item) => item.id === partyId);
  const partyName = data?.partyName || party?.partyName || "";
  const refreshing = ledger.state.status === "loading" && data !== null;

  const openVoucher = async (entry: LedgerEntry) => {
    if (!opensVoucher(entry.voucherType)) return;
    if (entry.site === "SHOWROOM") { await openShowroomBill(entry.voucherId); return; }
    if (entry.voucherType === "SALE") { setSale(await api.getSaleVoucher(entry.voucherId)); return; }
    const voucher = await api.getCashVoucher(entry.voucherId);
    if (voucher) setDetail({ voucher, type: entry.voucherType });
  };
  // A showroom bill opens as it was saved, read-only: only the showroom's computer edits or cancels it.
  const openShowroomBill = async (billId: string) => {
    const found = await showroom.getBill(billId);
    if (found.ok) setShowroomBill(found.value); else push("error", copy.cashBillList.openFailed, found.reason);
  };
  const printBill = (bill: ShowroomBill) => { if (!printShowroomBill(bill)) push("error", copy.toast.popupBlocked, copy.common.popupBlocked); };
  const printSale = (sale: SaleVoucher) => { if (!openSaleVoucherPrintWindow(sale)) push("error", copy.toast.popupBlocked, copy.common.popupBlocked); };
  const editSale = () => {
    if (!sale) return;
    setSale(null);
    onNavigate("sale-voucher-form", sale.id);
  };
  const editVoucher = () => {
    if (!detail) return;
    // A customer's claim is a cash voucher of kind CLAIM (local 127): it opens in Claim Voucher, never the cash form.
    const claim = "voucherKind" in detail.voucher && detail.voucher.voucherKind === "CLAIM";
    const target = detail.type === "SALE" ? "sale-voucher-form" : claim ? "claim-voucher" : "cash-voucher-form";
    setDetail(null);
    onNavigate(target, detail.voucher.id);
  };
  // One ledger: the download's brought forward is the screen's, worked over the ERP's entries and the imported rows.
  const broughtForward = () => (data ? periodSum(data.closingBalance, ledgerTotals(data.entries), importedSums(archive.view.entries)).broughtForward : 0);
  const downloadInput = () => ({ side: SIDE, customerName: partyName || "Customer", customerCode: party?.partyCode ?? "", fromDate, toDate, liveOpening: broughtForward(), liveClosing: data?.closingBalance ?? 0, merged: true, rows: ledgerExportRows(view.timeline, (type) => typeLabel(type as LedgerType)) });

  const workspace = () => {
    if (!partyId) return <StateView kind="empty" title={text.chooseTitle} hint={text.chooseHint} />;
    if (ledger.state.status === "error") return <StateView kind="error" message={text.failed} onRetry={ledger.reload} />;
    if (!data) return <WorkspaceSkeleton />;
    return (
      <section className="cl-workspace card">
        <div className="cl-workspace-head">
          <h2 className="cl-section-title">{text.transactionsTitle}</h2>
        </div>
        <LedgerTab period={<PeriodBar fromDate={fromDate} toDate={toDate} onFrom={setFromDate} onTo={setToDate} />} data={data} view={view} archive={archive} fromDate={fromDate} toDate={toDate} resetKey={`${partyId}|${fromDate}|${toDate}`} refreshing={refreshing} onOpen={(entry) => void openVoucher(entry)} />
      </section>
    );
  };

  return (
    <div className="page customer-ledger-page doc-themed cl-page">
      {showImported && (
        <Modal title={text.historyTitle} subtitle={partyName} onClose={() => setShowImported(false)} wide>
          <ArchiveStrip state={archive.state} summary={view.archiveSummary} statements={archive.view.statements} onRetry={archive.reload} note={text.historyNote} />
        </Modal>
      )}
      {showroomBill && <CashBillDialog bill={showroomBill} canConfirm={false} onUpdated={setShowroomBill} onPrint={printBill} onClose={() => setShowroomBill(null)} />}
      {sale && <FactorySaleDialog sale={sale} onPrint={printSale} onEdit={onShowroom ? undefined : editSale} onClose={() => setSale(null)} />}
      {detail && <VoucherDetail voucher={detail.voucher} type={detail.type} onClose={() => setDetail(null)} onEdit={onShowroom ? undefined : editVoucher} />}
      <header className="cl-head">
        <div className="cl-head-title">
          <button type="button" className="customer-ledger-back" onClick={() => onNavigate("customer-balance")}>‹ <span>{text.back}</span></button>
          <h1>{text.title}</h1>
        </div>
        <div className="cl-head-actions">
          <LedgerHistoryActions side={SIDE} parties={customers.customers} noParty={!partyId} making={downloads.making} onDownloadExcel={() => downloads.downloadExcel(downloadInput())} onDownloadPdf={() => void downloads.downloadPdf(downloadInput())} onImported={archive.reload} grouped
            onShowImported={() => setShowImported(true)} importedHint={archive.view.statements.length ? text.historyStatus(archive.view.statements.length) : text.historyNone} />
        </div>
      </header>
      {customers.failed && <StateView kind="error" compact message={text.partiesFailed} onRetry={customers.reload} />}
      <div className={partyId ? "cl-top has-party" : "cl-top"}>
        <CustomerCard customers={customers.customers} value={partyId} onChange={setPartyId} limit={data?.balanceLimit ?? null} closingBalance={data?.closingBalance ?? 0} />
        {partyId && data && <BalanceHero closingBalance={data.closingBalance} toDate={toDate} refreshing={refreshing} limit={data.balanceLimit} />}
        {partyId && !data && ledger.state.status !== "error" && <HeroSkeleton />}
      </div>
      {workspace()}
    </div>
  );
};
