import { SUPPLIER_BILL_WAIT, isSupplierBillSourceKind, type SupplierBillWait } from "@erp/domain";
import type { PendingSupplierBill, PurchaseVoucher, SupplierBillSource, SupplierBillSourceLine } from "../../types/desktopApi";

// The main process's replies about supplier bills, checked before they are used (R25). One malformed row fails the
// whole read, so a list with deliveries silently missing is never shown.

type Fields = Record<string, unknown>;
const isRecord = (value: unknown): value is Fields => typeof value === "object" && value !== null;
const isText = (value: unknown): value is string => typeof value === "string";
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const WAITS: readonly unknown[] = Object.values(SUPPLIER_BILL_WAIT);
const waitOf = (value: unknown): SupplierBillWait | null | undefined => {
  if (value === null) return null;
  return WAITS.includes(value) ? (value as SupplierBillWait) : undefined;
};

const pendingRowOf = (value: unknown): PendingSupplierBill | null => {
  if (!isRecord(value)) return null;
  const { kind, id, code, partyId, partyName, date, materials, packets } = value;
  const wait = waitOf(value.wait);
  if (!isSupplierBillSourceKind(kind) || !isText(id) || !isText(code) || !isText(partyId) || !isText(partyName) || !isText(date)) return null;
  if (!isCount(materials) || !(packets === null || isCount(packets)) || wait === undefined) return null;
  return { kind, id, code, partyId, partyName, date, materials, packets, wait };
};

/** The pending deliveries in a reply, or null when it cannot be read. */
export const pendingBillsOf = (reply: unknown): PendingSupplierBill[] | null => {
  if (!Array.isArray(reply)) return null;
  const rows = reply.map(pendingRowOf);
  return rows.every((row): row is PendingSupplierBill => row !== null) ? rows : null;
};

const sourceLineOf = (value: unknown): SupplierBillSourceLine | null => {
  if (!isRecord(value)) return null;
  const { itemId, itemName, quantity, unitCode, costPrice } = value;
  if (!isText(itemId) || !isText(itemName) || !isText(unitCode)) return null;
  if (typeof quantity !== "number" || !(quantity > 0)) return null;
  if (!(costPrice === null || (typeof costPrice === "number" && Number.isFinite(costPrice)))) return null;
  return { itemId, itemName, quantity, unitCode, costPrice };
};

/** A delivery in a reply; null for "not on this computer"; undefined when the reply cannot be read. */
export const billSourceOf = (reply: unknown): SupplierBillSource | null | undefined => {
  if (reply === null) return null;
  if (!isRecord(reply)) return undefined;
  const { kind, id, code, partyId, partyName, date, billId } = reply;
  const wait = waitOf(reply.wait);
  if (!isSupplierBillSourceKind(kind) || !isText(id) || !isText(code) || !isText(partyId) || !isText(partyName) || !isText(date)) return undefined;
  if (wait === undefined || !(billId === null || isText(billId)) || !Array.isArray(reply.lines)) return undefined;
  const lines = reply.lines.map(sourceLineOf);
  if (!lines.every((line): line is SupplierBillSourceLine => line !== null)) return undefined;
  return { kind, id, code, partyId, partyName, date, wait, lines, billId };
};

const billLineOk = (value: unknown): boolean =>
  isRecord(value) && isText(value.id) && isText(value.displayName) && typeof value.quantity === "number" && typeof value.unitPrice === "number";

/** A saved bill in a reply; null for "not on this computer"; undefined when the reply cannot be read. */
export const purchaseBillOf = (reply: unknown): PurchaseVoucher | null | undefined => {
  if (reply === null) return null;
  if (!isRecord(reply) || !isText(reply.id) || !isText(reply.voucherNumber) || !isText(reply.partyName) || !isText(reply.voucherDate)) return undefined;
  if (!Array.isArray(reply.lineItems) || !reply.lineItems.every(billLineOk)) return undefined;
  return reply as unknown as PurchaseVoucher;
};
