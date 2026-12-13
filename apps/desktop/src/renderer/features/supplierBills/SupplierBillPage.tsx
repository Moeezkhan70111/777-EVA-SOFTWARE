import React, { useMemo, useState } from "react";
import type { AppRoute } from "../../app/routes";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import { SupplierBillLines } from "./SupplierBillLines";
import { decodeBillTarget, type BillDraft, type BillHeaderField, type SupplierBillTarget } from "./supplierBillDraft";
import { useSupplierBill, type SupplierBillScreen } from "./useSupplierBill";

// THE BILL OF ONE DELIVERY (owner, 13 Dec 2026): "the purchase bill would be automatically made and I will just add the
// pricing in that bill to put it on that supplier ledger". Supplier, materials and quantities come from the store;
// the bill date, book no., invoice no., remarks and prices are typed. A saved bill can be repriced or deleted here.

const words = copy.supplierBill;

const Field: React.FC<{ id: string; label: string; value: string; type?: string; optional?: boolean; onChange: (value: string) => void }> = ({ id, label, value, type = "text", optional, onChange }) => (
  <div className="claim-field">
    <label htmlFor={id}>{label}</label>
    <input id={id} type={type} className="form-input" value={value} placeholder={optional ? words.optional : undefined} onChange={(event) => onChange(event.target.value)} />
  </div>
);

const Fact: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div><dt>{label}</dt><dd>{value}</dd></div>
);

const Header: React.FC<{ draft: BillDraft; onField: (field: BillHeaderField, value: string) => void }> = ({ draft, onField }) => (
  <section className="cash-voucher-card cash-voucher-header-card claim-head">
    <dl className="claim-facts">
      <Fact label={words.supplier} value={draft.partyName} />
      {draft.code ? <Fact label={words.delivery} value={draft.code} /> : null}
      {draft.receivedDate ? <Fact label={words.received} value={formatDate(draft.receivedDate)} /> : null}
    </dl>
    <div className="claim-head-grid">
      <Field id="sb-date" type="date" label={words.billDate} value={draft.voucherDate} onChange={(value) => onField("voucherDate", value)} />
      <Field id="sb-book" label={words.bookNo} value={draft.bookNo} optional onChange={(value) => onField("bookNo", value)} />
      <Field id="sb-reference" label={words.referenceNo} value={draft.referenceNo} optional onChange={(value) => onField("referenceNo", value)} />
      <Field id="sb-remarks" label={words.remarks} value={draft.remarks} optional onChange={(value) => onField("remarks", value)} />
    </div>
  </section>
);

const TopBar: React.FC<{ screen: SupplierBillScreen; onBack: () => void; onDelete: () => void }> = ({ screen, onBack, onDelete }) => {
  const draft = screen.draft;
  const title = draft?.bill ? words.editTitle(draft.bill.voucherNumber) : words.newTitle(draft?.code ?? "");
  return (
    <header className="cash-voucher-topbar claim-topbar">
      <button type="button" className="claim-bar-btn" aria-label={words.back} onClick={onBack}>‹ {words.crumb}</button>
      <span aria-hidden="true">/</span>
      <h1 className="claim-title">{draft ? title : words.crumb}</h1>
      <div className="claim-topbar-gap" />
      {draft?.bill ? <button type="button" className="claim-bar-btn claim-bar-danger" onClick={onDelete}>{words.delete}</button> : null}
      {draft ? (
        <button type="button" className="claim-bar-btn claim-bar-primary" disabled={screen.saving} onClick={() => void screen.save()}>
          {screen.saving ? words.saving : draft.bill ? words.saveChanges : words.save}
        </button>
      ) : null}
    </header>
  );
};

const Body: React.FC<{ screen: SupplierBillScreen }> = ({ screen }) => {
  if (screen.phase === "loading") return <StateView kind="loading" message={words.loading} />;
  if (screen.phase === "error") return <StateView kind="error" title={words.failed} onRetry={screen.reload} />;
  if (screen.phase === "missing" || !screen.draft) return <StateView kind="empty" title={words.notFoundTitle} hint={words.notFound} />;
  return (
    <>
      <Header draft={screen.draft} onField={screen.setField} />
      <section className="cash-voucher-card cash-voucher-amount-card">
        <div className="cash-voucher-section-title">{words.linesLabel}</div>
        <SupplierBillLines lines={screen.draft.lines} onPrice={screen.setPrice} />
        <p className="field-help">{words.linesNote}</p>
        {screen.problem ? <p className="claim-blocker" role="alert">⚠ {screen.problem}</p> : null}
      </section>
    </>
  );
};

interface SupplierBillPageProps {
  target?: string;
  onNavigate: (route: AppRoute, id?: string) => void;
}

const Opened: React.FC<{ target: SupplierBillTarget; onBack: () => void }> = ({ target, onBack }) => {
  const screen = useSupplierBill(target, onBack);
  const [confirming, setConfirming] = useState(false);
  const bill = screen.draft?.bill;
  return (
    <div className="cash-voucher-page claim-page sb-bill-page">
      <TopBar screen={screen} onBack={onBack} onDelete={() => setConfirming(true)} />
      <main className="cash-voucher-body claim-body"><Body screen={screen} /></main>
      {confirming && bill ? (
        <ConfirmDialog title={words.deleteTitle(bill.voucherNumber)} facts={[{ label: words.supplier, value: screen.draft?.partyName ?? "" }]}
          explain={words.deleteExplain} confirmLabel={words.deleteConfirm} busyLabel={words.deleting}
          onConfirm={screen.remove} onClose={() => setConfirming(false)} />
      ) : null}
    </div>
  );
};

export const SupplierBillPage: React.FC<SupplierBillPageProps> = ({ target, onNavigate }) => {
  const decoded = useMemo(() => decodeBillTarget(target), [target]);
  const back = () => onNavigate("pending-supplier-bills");
  if (!decoded) {
    return (
      <div className="cash-voucher-page claim-page sb-bill-page">
        <main className="cash-voucher-body claim-body"><StateView kind="empty" title={words.notFoundTitle} hint={words.notFound} action={{ label: words.back, onClick: back }} /></main>
      </div>
    );
  }
  return <Opened target={decoded} onBack={back} />;
};
