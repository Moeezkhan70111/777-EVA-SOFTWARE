import React, { useEffect, useMemo, useState } from "react";
import { fromPaisa } from "@erp/domain";
import { formatMoney, formatWholeMoney } from "../../app/format";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { SearchableCombobox, type SearchableComboboxOption } from "../../components/shared/SearchableCombobox";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { ClaimArticleSize, Party } from "../../types/desktopApi";
import { CartonCloudOffNotice } from "../sync/CartonCloudOffNotice";
import { ClaimHeader } from "./ClaimHeader";
import { ClaimLinesTable } from "./ClaimLinesTable";
import { ClaimView } from "./ClaimView";
import { useClaimChoices } from "./useClaimChoices";
import { useClaimVoucher, type ClaimVoucherScreen } from "./useClaimVoucher";

// CLAIM VOUCHER (owner, 28 Nov 2026: "make claim voucher. make it in the style of cash voucher ... i select article how
// many pairs and it calculates the claim, (rate − less) × pairs"). Since 18 Dec 2026 the Cash Voucher's own page
// (docs/56; "it is not according to our rules and guides"):
//
//   Claim Voucher  New  ‹ 12 ›                         [ Discard ] [ + New ] [ Print claim ] [ Save claim / Edit ]
//   ┌ Date ┐ ┌ Customer ──────────┐ ┌ Remarks ─────────────┐                 (one card: the claim's details)
//   ┌ What is claimed ─────────────────────────────────────────────────────────────────┐
//   │ # │ Customer │ Article · size │ Pairs │ Rate │ Less │ Claim (Rs.) │                   │
//   │ + Add article  + Add description                              Rs 1,430          │
//   ✓ Saved  /  what is still needed, in words                              [ Cancel claim ]

const words = copy.claimVoucher;

const sizeOption = (size: ClaimArticleSize) => ({ value: size.id, label: `${size.article} · ${size.size}`, detail: size.groupName ?? undefined, keywords: `${size.article} ${size.size}` });
const customerOption = (party: Party) => ({ value: party.id, label: party.partyName, detail: party.city ?? undefined });

/** What the customer owes now, beside their name: Dr is owed to us, Cr is owed to them. */
const useBalance = (partyId: string): number | null => {
  const api = useDesktopApi();
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    setBalance(null);
    if (partyId) void api.getCurrentPartyBalance(partyId).then((value) => { if (alive) setBalance(value); }).catch(() => undefined);
    return () => { alive = false; };
  }, [api, partyId]);
  return balance;
};

const Details: React.FC<{ screen: ClaimVoucherScreen; options: SearchableComboboxOption[] }> = ({ screen, options }) => {
  const balance = useBalance(screen.partyId);
  return (
    <section className="card cv-card claim-details-card" aria-label={words.detailsTitle}>
      <div className="cv-field">
        <label htmlFor="claim-date">{words.date}</label>
        <input id="claim-date" type="date" className="form-input" value={screen.voucherDate} onChange={(event) => screen.setVoucherDate(event.target.value)} />
      </div>
      <div className="cv-field">
        <span className="cv-field-label" id="claim-customer-label">{words.customer}</span>
        <SearchableCombobox value={screen.partyId} options={options} placeholder={words.customerPlaceholder} searchPlaceholder={words.customerSearch}
          ariaLabel={words.customer} onChange={screen.chooseCustomer} dropdown />
        {balance !== null ? <span className="cv-balance">{words.balance(`Rs. ${formatWholeMoney(Math.abs(balance))} ${balance >= 0 ? "Dr" : "Cr"}`)}</span> : null}
      </div>
      <div className="cv-field">
        <label htmlFor="claim-remarks">{words.remarks}</label>
        <input id="claim-remarks" className="form-input" value={screen.remarks} placeholder={words.remarksPlaceholder} onChange={(event) => screen.setRemarks(event.target.value)} />
      </div>
      <p className="field-help claim-details-hint">{words.customerHint}</p>
    </section>
  );
};

/** One line under the claim: what Save still needs, or that it is saved; Cancel claim, apart, on a saved claim. */
const Status: React.FC<{ screen: ClaimVoucherScreen; onCancel: () => void }> = ({ screen, onCancel }) => {
  if (screen.opened) {
    return (
      <div className="cv-status">
        <p className="cv-status-text is-ok" role="status">✓ {words.savedState}</p>
        <button type="button" className="btn btn-danger cv-delete" onClick={onCancel}>{words.cancelClaim}</button>
      </div>
    );
  }
  const problem = screen.check.started ? screen.check.blocker : null;
  const message = problem ?? (screen.check.started ? words.readyState : words.startHint);
  return (
    <div className="cv-status">
      <p className={problem ? "cv-status-text is-warning" : "cv-status-text"} role="status">{problem ? `⚠ ${message}` : message}</p>
    </div>
  );
};

const Draft: React.FC<{ screen: ClaimVoucherScreen; customers: Party[]; sizes: ClaimArticleSize[] }> = ({ screen, customers, sizes }) => {
  const sizeOptions = useMemo(() => sizes.map(sizeOption), [sizes]);
  const customerOptions = useMemo(() => customers.map(customerOption), [customers]);
  return (
    <>
      <Details screen={screen} options={customerOptions} />
      <ClaimLinesTable lines={screen.lines} checks={screen.check.lines} sizeOptions={sizeOptions} customerOptions={customerOptions} totalPaisa={screen.check.totalPaisa}
        onAdd={screen.addLine} onSize={screen.chooseSize} onCustomer={screen.chooseLineCustomer} onChange={screen.update} onRemove={screen.removeLine} />
    </>
  );
};

export const ClaimVoucherPage: React.FC<{ voucherId?: string }> = ({ voucherId }) => {
  const choices = useClaimChoices();
  const screen = useClaimVoucher(voucherId);
  const [cancelling, setCancelling] = useState(false);
  const content = () => {
    if (screen.opened) return <ClaimView claim={screen.opened} />;
    if (choices.state.status === "loading") return <StateView kind="loading" />;
    if (choices.state.status === "error") return <StateView kind="error" message={choices.state.message} onRetry={choices.reload} />;
    return <Draft screen={screen} customers={choices.state.customers} sizes={choices.state.sizes} />;
  };
  const opened = screen.opened;
  return (
    <div className="page doc-themed cl-page cv-page claim-page">
      <CartonCloudOffNotice />
      <ClaimHeader screen={screen} />
      <div className="cv-body">
        {content()}
        <Status screen={screen} onCancel={() => setCancelling(true)} />
      </div>
      {cancelling && opened ? (
        <ConfirmDialog title={words.cancelTitle(opened.voucherNumber)} facts={[{ label: words.factsTotal, value: `Rs. ${formatMoney(fromPaisa(opened.totalPaisa))}` }]}
          explain={words.cancelExplain} confirmLabel={words.cancelClaim} tone="danger" busyLabel={words.cancelling}
          onConfirm={screen.cancelOpened} onClose={() => setCancelling(false)} />
      ) : null}
    </div>
  );
};
