// Which printer a print job is for. A job that names no role (a bill, a voucher, a sheet) goes to the computer's
// default printer. The renderer asks by role; only the main process knows printer names.

export const PRINTER_ROLE = {
  /** The store's long-slip printer: Move In receipts and Move Out slips. */
  SLIP: "SLIP",
  /** The QR label printer (TSC TTP-244 Pro); a computer without one prints labels on its default printer. */
  LABEL: "LABEL",
} as const;

export type PrinterRole = (typeof PRINTER_ROLE)[keyof typeof PRINTER_ROLE];
