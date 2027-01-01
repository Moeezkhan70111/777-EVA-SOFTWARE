import React from "react";
import { copy } from "../../config/copy";
import { VoucherNumberBar } from "../../components/shared/VoucherNumberBar";
import { CLAIM_STEP } from "./claimDraft";
import type { ClaimVoucherScreen } from "./useClaimVoucher";

// The Cash Voucher's page header, for claims (docs/56; Jakob, Similarity): the title, a New badge on a claim not saved
// yet, ‹ number › to step from claim to claim or open one by number, and on the right + New, Print and the one primary
// action (Von Restorff, Fitts): Save on a new claim, Save changes while one is edited, Edit on a saved claim.

const words = copy.claimVoucher;
const numberLabels = { previous: words.previous, next: words.next, number: words.openLabel };

const titleOf = (screen: ClaimVoucherScreen): string => (screen.editing ? words.editingTitle(screen.editing.voucherNumber) : words.title);

const Primary: React.FC<{ screen: ClaimVoucherScreen }> = ({ screen }) => {
  if (screen.opened) return <button type="button" className="btn btn-primary cv-save" onClick={screen.editOpened}>{words.edit}</button>;
  return (
    <button type="button" className="btn btn-primary cv-save" disabled={Boolean(screen.check.blocker) || screen.saving} onClick={() => void screen.save()}>
      {screen.saving ? words.saving : screen.editing ? words.saveChanges : words.save}
    </button>
  );
};

export const ClaimHeader: React.FC<{ screen: ClaimVoucherScreen }> = ({ screen }) => {
  const number = screen.opened?.voucherNumber ?? screen.editing?.voucherNumber ?? 0;
  const isNew = !screen.opened && !screen.editing;
  return (
    <header className="cl-head cv-head">
      <div className="cl-head-title cv-title">
        <h1>{titleOf(screen)}</h1>
        {isNew ? <span className="cv-new-badge">{words.newBadge}</span> : null}
        <VoucherNumberBar number={number} disabled={screen.saving} labels={numberLabels} onOpen={(value) => void screen.open(value)}
          onStep={(direction) => void screen.step(direction < 0 ? CLAIM_STEP.PREVIOUS : CLAIM_STEP.NEXT)} stepBlocked={screen.canStep ? null : words.stepAfterSave} />
      </div>
      <div className="cl-head-actions">
        {screen.editing ? <button type="button" className="btn btn-secondary" onClick={screen.stopEditing}>{words.stopEditing}</button> : null}
        <button type="button" className="btn btn-secondary" onClick={screen.startNew}>{words.newClaim}</button>
        {screen.opened ? (
          <button type="button" className="btn btn-secondary" disabled={screen.printing} onClick={() => void screen.print()}>
            {screen.printing ? words.printing : words.print}
          </button>
        ) : null}
        <Primary screen={screen} />
      </div>
    </header>
  );
};
