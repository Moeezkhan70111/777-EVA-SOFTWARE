import React, { useState } from "react";
import { copy } from "../../config/copy";
import { CLAIM_STEP, type ClaimStep } from "./claimDraft";
import type { ClaimVoucherScreen } from "./useClaimVoucher";

// The Cash Voucher's top bar, for claims: where you are, open a claim by number, start a new one, and the one primary
// action on the right (Fitts, Von Restorff): Save on a new claim, Save changes while one is edited, and on a saved
// claim Edit (owner, 9 Dec 2026) beside Cancel claim.

const words = copy.claimVoucher;

const titleOf = (screen: ClaimVoucherScreen): string => {
  if (screen.opened) return words.viewing(screen.opened.voucherNumber);
  if (screen.editing) return words.editingTitle(screen.editing.voucherNumber);
  return words.title;
};

const Actions: React.FC<{ screen: ClaimVoucherScreen }> = ({ screen }) => {
  if (screen.opened) {
    return (
      <>
        <button type="button" className="claim-bar-btn claim-bar-danger" onClick={() => void screen.cancelOpened()}>{words.cancelClaim}</button>
        <button type="button" className="claim-bar-btn claim-bar-primary" onClick={screen.editOpened}>{words.edit}</button>
      </>
    );
  }
  const saveLabel = screen.editing ? words.saveChanges : words.save;
  return (
    <>
      {screen.editing ? <button type="button" className="claim-bar-btn" onClick={screen.stopEditing}>{words.stopEditing}</button> : null}
      <button type="button" className="claim-bar-btn claim-bar-primary" disabled={Boolean(screen.check.blocker) || screen.saving} onClick={() => void screen.save()}>
        {screen.saving ? words.saving : saveLabel}
      </button>
    </>
  );
};

/** ‹ / ›: the claim before or after this one (owner, 9 Dec 2026). Off while an edit or a begun claim would be lost. */
const StepButton: React.FC<{ screen: ClaimVoucherScreen; direction: ClaimStep }> = ({ screen, direction }) => {
  const label = direction === CLAIM_STEP.PREVIOUS ? words.previous : words.next;
  return (
    <button type="button" className="claim-bar-btn" aria-label={label} title={screen.canStep ? label : words.stepAfterSave}
      disabled={!screen.canStep} onClick={() => void screen.step(direction)}>
      {direction === CLAIM_STEP.PREVIOUS ? "‹" : "›"}
    </button>
  );
};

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
      <h1 className="claim-title">{titleOf(screen)}</h1>
      <div className="claim-topbar-gap" />
      <form className="claim-open" onSubmit={(event) => { event.preventDefault(); openTyped(); }}>
        <StepButton screen={screen} direction={CLAIM_STEP.PREVIOUS} />
        <label className="sr-only" htmlFor="claim-open-number">{words.openLabel}</label>
        <input id="claim-open-number" inputMode="numeric" placeholder={words.numberLabel} value={number} onChange={(event) => setNumber(event.target.value)} />
        <button type="submit" className="claim-bar-btn">{words.open}</button>
        <StepButton screen={screen} direction={CLAIM_STEP.NEXT} />
      </form>
      <button type="button" className="claim-bar-btn" onClick={screen.startNew}>{words.newClaim}</button>
      <Actions screen={screen} />
    </header>
  );
};
