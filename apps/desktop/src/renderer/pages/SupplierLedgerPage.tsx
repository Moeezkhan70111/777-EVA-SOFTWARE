import React, { useState } from "react";
import type { AppRoute } from "../app/routes";
import { Modal } from "../components/shared/Modal";
import { StateView } from "../components/shared/StateView";
import { copy } from "../config/copy";
import { useTodayFollowingDate } from "../hooks/useTodayFollowingDate";
import { toIsoDate } from "../utils/dates";
import { BalanceHero } from "../features/customerLedger/BalanceHero";
import { HeroSkeleton, WorkspaceSkeleton } from "../features/customerLedger/LedgerSkeleton";
import { DEFAULT_LEDGER_PERIOD, periodStart } from "../features/customerLedger/ledgerPeriods";
import { PeriodBar } from "../features/customerLedger/PeriodBar";
import { ArchiveStrip } from "../features/ledgerArchive/ArchiveStrip";
import { LedgerHistoryActions } from "../features/ledgerArchive/LedgerHistoryActions";
import { OpeningBalancePanel } from "../features/ledgerArchive/OpeningBalancePanel";
import { summarizeArchive, ledgerExportRows, mergeLedgerTimeline } from "../features/ledgerArchive/unifiedLedger";
import { useLedgerArchive } from "../features/ledgerArchive/useLedgerArchive";
import { useLedgerDownloads } from "../features/ledgerArchive/useLedgerDownloads";
import { BILL_TARGET, encodeBillTarget } from "../features/supplierBills/supplierBillDraft";
import { SupplierCard } from "../features/supplierLedger/SupplierCard";
import { SupplierLedgerTab } from "../features/supplierLedger/SupplierLedgerTab";
import { supplierTypeLabel, type SupplierLedgerType } from "../features/supplierLedger/SupplierLedgerTable";
import { useLedgerSuppliers, useSupplierLedger } from "../features/supplierLedger/useSupplierLedger";

// SUPPLIER LEDGER (docs/53; redesigned 13 Dec 2026 in the Customer Ledger's look, owner: "make a supplier ledgers page").
//
//   [ Supplier ▾ ]  ☎ phone  ⌖ city                         ┌ CURRENT BALANCE ───────────┐
//                                                            │ Rs. 40,000    ↓ Payable     │
//   [This month][3 months][This year][All time]  from – to
//   Brought forward  + Purchases  − Payments and claims  = Balance
//
// Purchase bills (credit) raise what we owe; payments and claims (debit) lower it. The balance is the main process's
// (getSupplierLedger). The supplier's opening balance from the old software is in it; the old software's archived rows
// are shown for reference only. A purchase bill opens on its bill page.

const text = copy.supplierLedger;
const ledgerText = copy.customerLedger;
const SIDE = "SUPPLIER" as const;

interface SupplierLedgerPageProps { onNavigate: (route: AppRoute, id?: string) => void; }

export const SupplierLedgerPage: React.FC<SupplierLedgerPageProps> = ({ onNavigate }) => {
  const suppliers = useLedgerSuppliers();
  const [partyId, setPartyId] = useState("");
  const [fromDate, setFromDate] = useState(() => periodStart(DEFAULT_LEDGER_PERIOD, toIsoDate()));
  const [toDate, setToDate] = useTodayFollowingDate();
  const [showImported, setShowImported] = useState(false);
  const ledger = useSupplierLedger(partyId, fromDate, toDate);
  const archive = useLedgerArchive(partyId, fromDate, toDate);
  const downloads = useLedgerDownloads();
  const data = ledger.data;
  const party = suppliers.suppliers.find((item) => item.id === partyId);
  const partyName = data?.partyName || party?.partyName || "";
  const refreshing = ledger.state.status === "loading" && data !== null;
  const openBill = (voucherId: string) => onNavigate("supplier-bill", encodeBillTarget({ kind: BILL_TARGET, id: voucherId }));

  const downloadInput = () => ({
    side: SIDE, customerName: partyName || text.supplier, customerCode: party?.partyCode ?? "", fromDate, toDate,
    liveOpening: data?.openingBalance ?? 0, liveClosing: data?.closingBalance ?? 0,
    rows: ledgerExportRows(mergeLedgerTimeline(data?.entries ?? [], archive.view.entries), (type) => supplierTypeLabel(type as SupplierLedgerType)),
  });

  const workspace = () => {
    if (!partyId) return <StateView kind="empty" title={text.chooseTitle} hint={text.chooseHint} />;
    if (ledger.state.status === "error") return <StateView kind="error" message={ledgerText.failed} onRetry={ledger.reload} />;
    if (!data) return <WorkspaceSkeleton />;
    return (
      <section className="cl-workspace card">
        <div className="cl-workspace-head">
          <h2 className="cl-section-title">{ledgerText.transactionsTitle}</h2>
          <PeriodBar fromDate={fromDate} toDate={toDate} onFrom={setFromDate} onTo={setToDate} />
        </div>
        <OpeningBalancePanel side={SIDE} partyId={partyId} partyName={partyName} statements={archive.view.statements} onChanged={ledger.reload} />
        <SupplierLedgerTab data={data} archive={archive} fromDate={fromDate} toDate={toDate} resetKey={`${partyId}|${fromDate}|${toDate}`} refreshing={refreshing} onOpenBill={openBill} />
      </section>
    );
  };

  return (
    <div className="page customer-ledger-page doc-themed cl-page supplier-ledger-page">
      {showImported && (
        <Modal title={ledgerText.historyTitle} subtitle={partyName} onClose={() => setShowImported(false)} wide>
          <ArchiveStrip state={archive.state} summary={summarizeArchive(archive.view.entries)} statements={archive.view.statements} onRetry={archive.reload} note={text.archivedNote} />
        </Modal>
      )}
      <header className="cl-head">
        <div className="cl-head-title">
          <button type="button" className="customer-ledger-back" onClick={() => onNavigate("supplier-balance")}>‹ <span>{text.back}</span></button>
          <h1>{text.title}</h1>
        </div>
        <div className="cl-head-actions">
          <LedgerHistoryActions side={SIDE} parties={suppliers.suppliers} noParty={!partyId} making={downloads.making} onDownloadExcel={() => downloads.downloadExcel(downloadInput())}
            onDownloadPdf={() => void downloads.downloadPdf(downloadInput())} onImported={archive.reload} grouped
            onShowImported={() => setShowImported(true)} importedHint={archive.view.statements.length ? text.historyStatus(archive.view.statements.length) : ledgerText.historyNone} />
        </div>
      </header>
      {suppliers.failed && <StateView kind="error" compact message={text.partiesFailed} onRetry={suppliers.reload} />}
      <div className={partyId ? "cl-top has-party" : "cl-top"}>
        <SupplierCard suppliers={suppliers.suppliers} value={partyId} onChange={setPartyId} />
        {partyId && data && <BalanceHero closingBalance={data.closingBalance} toDate={toDate} refreshing={refreshing} limit={null} words={text.position} hints={text.positionHint} />}
        {partyId && !data && ledger.state.status !== "error" && <HeroSkeleton />}
      </div>
      {workspace()}
    </div>
  );
};
