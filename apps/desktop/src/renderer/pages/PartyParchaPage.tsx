import React, { useState } from "react";
import { StateView } from "../components/shared/StateView";
import { copy } from "../config/copy";
import { useTodayFollowingDate } from "../hooks/useTodayFollowingDate";
import { formatDate, toIsoDate } from "../utils/dates";
import { CustomerCard } from "../features/customerLedger/CustomerCard";
import { WorkspaceSkeleton } from "../features/customerLedger/LedgerSkeleton";
import { LEDGER_PERIOD, periodStart } from "../features/customerLedger/ledgerPeriods";
import { PeriodBar } from "../features/customerLedger/PeriodBar";
import { useLedgerCustomers } from "../features/customerLedger/useCustomerLedger";
import { ParchaBills } from "../features/partyParcha/ParchaBills";
import { ParchaPrintPreview } from "../features/partyParcha/ParchaPrintPreview";
import { ParchaSummary } from "../features/partyParcha/ParchaSummary";
import { usePartyParcha } from "../features/partyParcha/usePartyParcha";
import { usePartyParchaDownloads, type ParchaDownloadInput } from "../features/partyParcha/usePartyParchaDownloads";

// PARTY PARCHA (owner, 15 Dec 2026, after the old software's "Monthly Party Report"): one customer, one period, their
// bills and how their balance is made. A page of its own; the Customer Ledger is untouched.
//
//   Party Parcha                              [ Print ] [ Download PDF ] [ Download Excel ]
//   [ Customer ▾ ]      [This month][3 months][This year][All time]  from – to
//   ┌ Bills ─────────────────────────┐  ┌ Summary ──────────────────────┐
//   │ # Date  Bill No.  Qty   Amount │  │ Previous balance + Sales = …  │
//   └────────────────────────────────┘  └───────────────────────────────┘
//
// It opens on This month, as the old report did. Its figures are the Customer Ledger's own reads (usePartyParcha).

const text = copy.partyParcha;

export const PartyParchaPage: React.FC = () => {
  const customers = useLedgerCustomers();
  const [partyId, setPartyId] = useState("");
  const [fromDate, setFromDate] = useState(() => periodStart(LEDGER_PERIOD.MONTH, toIsoDate()));
  const [toDate, setToDate] = useTodayFollowingDate();
  const parcha = usePartyParcha(partyId, fromDate, toDate);
  const downloads = usePartyParchaDownloads();
  // What the print preview shows: the parcha as it was when Print was pressed, so a refresh does not rebuild it.
  const [preview, setPreview] = useState<ParchaDownloadInput | null>(null);
  const ready = parcha.status === "ready" ? parcha : null;
  const download = ready ? { customerName: ready.partyName, fromDate, toDate, summary: ready.summary } : null;
  const period = `${formatDate(fromDate, fromDate)} – ${formatDate(toDate, toDate)}`;

  const body = () => {
    if (parcha.status === "idle") return <StateView kind="empty" title={text.chooseTitle} hint={text.chooseHint} />;
    if (parcha.status === "error") return <StateView kind="error" message={text.failed} onRetry={parcha.retry} />;
    if (parcha.status === "loading") return <WorkspaceSkeleton />;
    return (
      <div className="pp-grid">
        <ParchaBills summary={parcha.summary} />
        <ParchaSummary summary={parcha.summary} period={period} />
      </div>
    );
  };

  return (
    <div className="page customer-ledger-page doc-themed cl-page pp-page">
      {preview && <ParchaPrintPreview input={preview} onClose={() => setPreview(null)} />}
      <header className="cl-head">
        <div className="cl-head-title"><h1>{text.pageTitle}</h1></div>
        <div className="cl-head-actions">
          <button type="button" className="btn btn-primary" disabled={!download} onClick={() => download && setPreview(download)}>
            {text.print}
          </button>
          <button type="button" className="btn btn-secondary" disabled={!download || downloads.making} onClick={() => download && void downloads.downloadPdf(download)}>
            {downloads.making ? text.making : text.downloadPdf}
          </button>
          <button type="button" className="btn btn-secondary" disabled={!download} onClick={() => download && downloads.downloadExcel(download)}>
            {text.downloadExcel}
          </button>
        </div>
      </header>
      {customers.failed && <StateView kind="error" compact message={text.partiesFailed} onRetry={customers.reload} />}
      <div className="pp-controls">
        <CustomerCard customers={customers.customers} value={partyId} onChange={setPartyId} />
        <PeriodBar fromDate={fromDate} toDate={toDate} onFrom={setFromDate} onTo={setToDate} />
      </div>
      {body()}
    </div>
  );
};
