import React, { useEffect, useMemo, useState } from "react";
import { CLAIM_LINE_KIND } from "@erp/domain";
import { formatWholeMoney } from "../../app/format";
import { SearchableCombobox, type SearchableComboboxOption } from "../../components/shared/SearchableCombobox";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { ClaimArticleSize, Party } from "../../types/desktopApi";
import { CartonCloudOffNotice } from "../sync/CartonCloudOffNotice";
import { ClaimLinesTable } from "./ClaimLinesTable";
import { ClaimTopBar } from "./ClaimTopBar";
import { ClaimView } from "./ClaimView";
import { useClaimChoices } from "./useClaimChoices";
import { useClaimVoucher, type ClaimVoucherScreen } from "./useClaimVoucher";

// CLAIM VOUCHER (owner, 28 Nov 2026: "make claim voucher. make it in the style of cash voucher ... i select article how
// many pairs and it calculates the claim, (rate − less) × pairs"). The Cash Voucher's layout: the top bar, a header card
// (number, date, customer, remarks), then the lines with their total. Customers only, money only.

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

const HeaderCard: React.FC<{ screen: ClaimVoucherScreen; options: SearchableComboboxOption[] }> = ({ screen, options }) => {
  const balance = useBalance(screen.partyId);
  const number = screen.editing ? String(screen.editing.voucherNumber) : words.newNumber;
  return (
    <section className="cash-voucher-card cash-voucher-header-card claim-head">
      <div className="claim-head-grid">
        <div className="claim-field"><label htmlFor="claim-number">{words.voucherNo}</label><input id="claim-number" className="form-input" value={number} readOnly /></div>
        <div className="claim-field"><label htmlFor="claim-date">{words.date}</label>
          <input id="claim-date" type="date" className="form-input" value={screen.voucherDate} onChange={(event) => screen.setVoucherDate(event.target.value)} /></div>
        <div className="claim-field claim-field--wide"><span className="claim-label" id="claim-customer-label">{words.customer}</span>
          <SearchableCombobox value={screen.partyId} options={options} placeholder={words.customerPlaceholder} searchPlaceholder={words.customerSearch}
            ariaLabel={words.customer} onChange={screen.chooseCustomer} dropdown />
          {balance !== null ? <span className="claim-balance">{words.balance(`Rs. ${formatWholeMoney(Math.abs(balance))} ${balance >= 0 ? "Dr" : "Cr"}`)}</span> : null}
          <span className="field-help">{words.customerHint}</span>
        </div>
        <div className="claim-field claim-field--wide"><label htmlFor="claim-remarks">{words.remarks}</label>
          <input id="claim-remarks" className="form-input" value={screen.remarks} placeholder={words.remarksPlaceholder} onChange={(event) => screen.setRemarks(event.target.value)} /></div>
      </div>
    </section>
  );
};

const Draft: React.FC<{ screen: ClaimVoucherScreen; customers: Party[]; sizes: ClaimArticleSize[] }> = ({ screen, customers, sizes }) => {
  const sizeOptions = useMemo(() => sizes.map(sizeOption), [sizes]);
  const customerOptions = useMemo(() => customers.map(customerOption), [customers]);
  return (
    <>
      <HeaderCard screen={screen} options={customerOptions} />
      <section className="cash-voucher-card cash-voucher-amount-card">
        <div className="cash-voucher-section-title">
          {words.linesTitle}
          <span className="claim-add-buttons">
            <button type="button" className="cash-add-party" onClick={() => screen.addLine(CLAIM_LINE_KIND.PAIRS)}>{words.addLine}</button>
            <button type="button" className="cash-add-party" onClick={() => screen.addLine(CLAIM_LINE_KIND.DESCRIPTION)}>{words.addDescription}</button>
          </span>
        </div>
        <ClaimLinesTable lines={screen.lines} checks={screen.check.lines} sizeOptions={sizeOptions} customerOptions={customerOptions} totalPaisa={screen.check.totalPaisa}
          onSize={screen.chooseSize} onCustomer={screen.chooseLineCustomer} onChange={screen.update} onRemove={screen.removeLine} />
        <p className="field-help claim-formula">{words.formula}</p>
        {screen.check.blocker ? <p className="claim-blocker" role="status">{screen.check.blocker}</p> : null}
      </section>
    </>
  );
};

export const ClaimVoucherPage: React.FC<{ voucherId?: string }> = ({ voucherId }) => {
  const choices = useClaimChoices();
  const screen = useClaimVoucher(voucherId);
  const body = () => {
    if (screen.opened) return <ClaimView claim={screen.opened} />;
    if (choices.state.status === "loading") return <StateView kind="loading" />;
    if (choices.state.status === "error") return <StateView kind="error" message={choices.state.message} onRetry={choices.reload} />;
    return <Draft screen={screen} customers={choices.state.customers} sizes={choices.state.sizes} />;
  };
  return (
    <div className="cash-voucher-page claim-page">
      <CartonCloudOffNotice />
      <ClaimTopBar screen={screen} />
      <main className="cash-voucher-body claim-body">{body()}</main>
    </div>
  );
};
