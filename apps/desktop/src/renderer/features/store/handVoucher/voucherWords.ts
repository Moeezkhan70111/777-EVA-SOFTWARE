import { STORE_PURPOSE, type StoreDirection, type StorePurpose } from "@erp/domain";
import { copy } from "../../../config/copy";

// The words a hand voucher reads with: its direction's, and on a return (owner, 22 Dec 2026) the return's over them —
// Return In names a contractor, Return Out a supplier. Everything else reads the same.

export const voucherWords = (direction: StoreDirection, purpose: StorePurpose = STORE_PURPOSE.MOVE) =>
  purpose === STORE_PURPOSE.RETURN ? { ...copy.handVoucher[direction], ...copy.handVoucher.RETURN[direction] } : copy.handVoucher[direction];

/** What a new voucher's note starts as: Return Out says it is going back to the supplier, the rest start empty. */
export const startingNote = (direction: StoreDirection, purpose: StorePurpose = STORE_PURPOSE.MOVE): string =>
  purpose === STORE_PURPOSE.RETURN && direction === "OUT" ? copy.handVoucher.RETURN.OUT.noteDefault : "";
