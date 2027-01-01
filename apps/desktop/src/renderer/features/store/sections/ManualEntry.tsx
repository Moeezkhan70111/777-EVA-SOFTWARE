import React from "react";
import { STORE_DIRECTION, STORE_PURPOSE, type StoreDirection, type StorePurpose } from "@erp/domain";
import { copy } from "../../../config/copy";
import { HandVoucherPanel } from "../handVoucher/HandVoucherPanel";

/**
 * Manual Entry: material moved without labels, typed in as a numbered store hand voucher rather than scanned —
 * Move In by Hand on Receiving, Move Out by Hand on Issuing.
 */
const titleOf = (direction: StoreDirection, purpose: StorePurpose): string => {
  if (purpose === STORE_PURPOSE.RETURN) return direction === STORE_DIRECTION.OUT ? copy.moveOut.manualReturnOutTitle : copy.moveOut.manualReturnInTitle;
  return direction === STORE_DIRECTION.OUT ? copy.moveOut.manualTitle : copy.moveOut.manualInTitle;
};

export const ManualEntry: React.FC<{ direction: StoreDirection; token: string; username?: string; purpose?: StorePurpose }> = ({ direction, token, username, purpose = STORE_PURPOSE.MOVE }) => (
  <div className="si-manual-open">
    <header className="si-manual-head">
      <h2 className="si-manual-title">{titleOf(direction, purpose)}</h2>
    </header>
    <HandVoucherPanel direction={direction} token={token} username={username} purpose={purpose} />
  </div>
);
