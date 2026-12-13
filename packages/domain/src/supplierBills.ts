// PENDING SUPPLIER BILLS (owner, 13 Dec 2026): every delivery the store received from a supplier waits here until
// Accounts prices it. The bill's materials and quantities are the delivery's own, never typed: Accounts adds a price
// per material and the bill goes on the supplier's ledger. Local 138, cloud 060.

/** What a bill can be made from. */
export const SUPPLIER_BILL_SOURCE = {
  /** A Raw Material Input session (RMI-): the labelled packets received from one supplier. */
  RECEIVING_SESSION: "RECEIVING_SESSION",
  /** A store hand voucher moved in from a supplier (SIV-): material without labels. */
  HAND_VOUCHER: "HAND_VOUCHER",
} as const;
export type SupplierBillSourceKind = (typeof SUPPLIER_BILL_SOURCE)[keyof typeof SUPPLIER_BILL_SOURCE];

export const isSupplierBillSourceKind = (value: unknown): value is SupplierBillSourceKind =>
  value === SUPPLIER_BILL_SOURCE.RECEIVING_SESSION || value === SUPPLIER_BILL_SOURCE.HAND_VOUCHER;

/**
 * The first business day whose deliveries wait here. Deliveries before it were billed by hand on the old Purchase Bill
 * page, so listing them would invite billing them twice.
 */
export const SUPPLIER_BILLS_START_DATE = "2026-12-13";

/** Why a delivery cannot be billed yet, or null when it can. */
export const SUPPLIER_BILL_WAIT = {
  /** The session is still open at the store: more packets may come in. */
  STILL_RECEIVING: "STILL_RECEIVING",
} as const;
export type SupplierBillWait = (typeof SUPPLIER_BILL_WAIT)[keyof typeof SUPPLIER_BILL_WAIT];

/** RMI-000123: a receiving session's code, as the store prints it. */
export const formatReceivingSessionCode = (sessionNumber: number): string => `RMI-${String(sessionNumber).padStart(6, "0")}`;

/** The most a price per unit may be, in rupees: far above any material, so a slip of the keyboard is caught. */
export const SUPPLIER_BILL_MAX_UNIT_PRICE = 10_000_000;

/**
 * What is wrong with the prices typed for a bill, in words, or null. `prices` is keyed by material id: every material
 * of the delivery needs one, a number from 0 up, with at most two decimal places (paisa).
 */
export const supplierBillPricesProblem = (itemIds: readonly string[], prices: Readonly<Record<string, unknown>>): string | null => {
  for (const itemId of itemIds) {
    const price = prices[itemId];
    if (typeof price !== "number" || !Number.isFinite(price)) return "Enter a price for every material.";
    if (price < 0) return "A price cannot be below zero.";
    if (price > SUPPLIER_BILL_MAX_UNIT_PRICE) return "That price is too large. Check the number.";
    if (Math.round(price * 100) !== Number((price * 100).toFixed(6))) return "A price can have at most two decimal places.";
  }
  return null;
};
