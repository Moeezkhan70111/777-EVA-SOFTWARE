import React from "react";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { CartonCloudOffNotice } from "../sync/CartonCloudOffNotice";
import { CashVoucherLines } from "./CashVoucherLines";
import { useCashVoucher, type CashVoucherScreen } from "./useCashVoucher";
import { VoucherNumberBar } from "../../components/shared/VoucherNumberBar";

// CASH VOUCHER (owner, 30 Nov 2026: "make cash voucher same as our theme and style. use the guides, rules, laws. also put
// a print voucher button"). The app's own page (docs/56, the Salaries and Pictures pages' look):
//
//   Cash Voucher  ‹ 12 ›                                  [ + New ] [ Print voucher ] [ Save ]
//   ┌ Date ┐ ┌ Remarks ────────────────────────────┐                        (one card: the voucher's details)
//   ┌ Parties ─────────────────────────────────────────────────────────────────────────────┐
//   │ # │ Party │ Mode │ Description │ Received (Rs) │ Paid (Rs) │                          │
//   │ + Add party                                Rs 10,000       Rs 0                       │
//   ✓ Saved  /  What is still needed, in words                                [ Delete voucher ]
//
// Save is the one primary action (Von Restorff), top right where the eye goes for it (Jakob); Delete is small and
// apart (Fitts). The voucher prints as it was saved: with changes not yet saved, Print waits for Save.

const words = copy.cashVoucher;
const numberLabels = { previous: words.previous, next: words.next, number: words.numberLabel };

const Header: React.FC<{ screen: CashVoucherScreen }> = ({ screen }) => (
  <header className="cl-head cv-head">
    <div className="cl-head-title cv-title">
      <h1>{words.title}</h1>
      {screen.currentId ? null : <span className="cv-new-badge">{words.newBadge}</span>}
      <VoucherNumberBar number={screen.voucherNumber} disabled={screen.loading || screen.saving} labels={numberLabels} onOpen={screen.openNumber} />
    </div>
    <div className="cl-head-actions">
      <button type="button" className="btn btn-secondary" onClick={() => void screen.startNew()}>{words.newVoucher}</button>
      <button type="button" className="btn btn-secondary" disabled={!screen.currentId || screen.dirty || screen.printing} title={screen.dirty ? words.printAfterSave : undefined}
        onClick={() => void screen.print()}>{screen.printing ? words.printing : words.print}</button>
      <button type="button" className="btn btn-primary cv-save" disabled={screen.saving || screen.loading} onClick={() => void screen.save()}>
        {screen.saving ? words.saving : screen.currentId ? words.update : words.save}
      </button>
    </div>
  </header>
);

const Details: React.FC<{ screen: CashVoucherScreen }> = ({ screen }) => (
  <section className="card cv-card cv-details-card" aria-label={words.detailsTitle}>
    <div className="cv-field">
      <label htmlFor="cv-date">{words.date}</label>
      <input id="cv-date" type="date" className="form-input" value={screen.voucherDate} onChange={(event) => screen.setVoucherDate(event.target.value)} />
    </div>
    <div className="cv-field cv-field--wide">
      <label htmlFor="cv-remarks">{words.remarks}</label>
      <input id="cv-remarks" className="form-input" value={screen.remarks} placeholder={words.remarksPlaceholder} onChange={(event) => screen.setRemarks(event.target.value)} />
    </div>
  </section>
);

/**
 * One line under the voucher: what Save still needs, or that it is saved; and Delete, apart, for a saved voucher. A
 * blank voucher is no fault (owner, 30 Nov 2026: "Add at least one party line" showed as an error on a new voucher): it
 * says where to start, in grey; a warning only once something is typed (Save on a blank voucher still says why not).
 */
const Status: React.FC<{ screen: CashVoucherScreen }> = ({ screen }) => {
  const saved = Boolean(screen.currentId) && !screen.dirty;
  const problem = screen.blank ? null : screen.problem;
  const message = problem ?? (screen.blank ? words.startHint : saved ? words.savedState : words.readyState);
  return (
    <div className="cv-status">
      <p className={problem ? "cv-status-text is-warning" : saved ? "cv-status-text is-ok" : "cv-status-text"} role="status">
        {problem ? `⚠ ${message}` : saved ? `✓ ${message}` : message}
      </p>
      {screen.currentId ? <button type="button" className="btn btn-danger cv-delete" onClick={() => void screen.remove()}>{words.delete}</button> : null}
    </div>
  );
};

export const CashVoucherPage: React.FC<{ voucherId?: string }> = ({ voucherId }) => {
  const screen = useCashVoucher(voucherId);
  const body = () => {
    if (screen.parties === null || (screen.loading && !screen.currentId)) return <StateView kind="loading" />;
    return (
      <div className="cv-body" aria-busy={screen.loading || undefined}>
        <Details screen={screen} />
        <CashVoucherLines screen={screen} />
        <Status screen={screen} />
      </div>
    );
  };
  return (
    <div className="page doc-themed cl-page cv-page">
      <CartonCloudOffNotice />
      <Header screen={screen} />
      {body()}
    </div>
  );
};
