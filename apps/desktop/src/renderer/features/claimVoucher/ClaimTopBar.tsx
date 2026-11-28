import React, { useState } from "react";
import { copy } from "../../config/copy";
import type { ClaimVoucherScreen } from "./useClaimVoucher";

// The Cash Voucher's top bar, for claims: where you are, open a claim by number, start a new one, and Save (or, on a
// saved claim, Cancel claim). Save stays the one primary action on the right (Fitts, Von Restorff).

const words = copy.claimVoucher;

export const ClaimTopBar: React.FC<{ screen: ClaimVoucherScreen }> = ({ screen }) => {
  const [number, setNumber] = useState("");
  const openTyped = () => {
    const value = Number(number);
    if (Number.isInteger(value) && value > 0) void screen.open(value);
  };
  return (
    <header className="cash-voucher-topbar claim-topbar">
      <span className="claim-crumb">{words.crumb}</span>
      <span aria-hidden="true">/</span>
      <h1 className="claim-title">{screen.opened ? words.viewing(screen.opened.voucherNumber) : words.title}</h1>
      <div className="claim-topbar-gap" />
      <form className="claim-open" onSubmit={(event) => { event.preventDefault(); openTyped(); }}>
        <label className="sr-only" htmlFor="claim-open-number">{words.openLabel}</label>
        <input id="claim-open-number" inputMode="numeric" placeholder={words.numberLabel} value={number} onChange={(event) => setNumber(event.target.value)} />
        <button type="submit" className="claim-bar-btn">{words.open}</button>
      </form>
      <button type="button" className="claim-bar-btn" onClick={screen.startNew}>{words.newClaim}</button>
      {screen.opened ? (
        <button type="button" className="claim-bar-btn claim-bar-danger" onClick={() => void screen.cancelOpened()}>{words.cancelClaim}</button>
      ) : (
        <button type="button" className="claim-bar-btn claim-bar-primary" disabled={Boolean(screen.check.blocker) || screen.saving} onClick={() => void screen.save()}>
          {screen.saving ? words.saving : words.save}
        </button>
      )}
    </header>
  );
};
