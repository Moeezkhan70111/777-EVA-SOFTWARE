// PENDING SUPPLIER BILLS (owner, 13 Dec 2026): the store's deliveries waiting to be priced, and the bills made from them.
//
// A bill is written on the accounts computer (leaseChannels.ts: ACCOUNTS), like every purchase bill (docs/54). The
// screen sends a delivery and its prices, never materials or quantities: the data layer takes those from the delivery
// (packages/data/src/database/supplierBills.ts). Every input is read here as unknown and checked before it is used.

import { ipcMain } from "../leaseGuard";
import { PERMISSION, businessToday, isSupplierBillSourceKind } from "@erp/domain";
import { IPC } from "../../shared/ipcChannels";
import type { IpcContext } from "./context";

type Prices = Record<string, number>;

/** Prices as sent: an object of id to number. Anything else is dropped, and the data layer then asks for a price. */
const readPrices = (value: unknown): Prices => {
  if (!value || typeof value !== "object") return {};
  const prices: Prices = {};
  for (const [id, price] of Object.entries(value as Record<string, unknown>)) {
    if (typeof price === "number" && Number.isFinite(price)) prices[id] = price;
  }
  return prices;
};

const textOr = (value: unknown, fallback?: string): string | undefined => (typeof value === "string" ? value : fallback);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** THE STAMP: a bill is dated by the business day, never a UTC slice (see purchases.ts). */
const billDate = (value: unknown): string => (typeof value === "string" && ISO_DATE.test(value) ? value : businessToday());

export function registerSupplierBillsHandlers(ctx: IpcContext): void {
  const { db, logger, authorizer, deviceId } = ctx;
  const fail = (operation: string, error: unknown) => {
    const reason = error instanceof Error ? error.message : "Could not save the bill";
    logger.log({ module: "billing", severity: "ERROR", operation, deviceId, message: reason });
    return { accepted: false as const, reason };
  };

  ipcMain.handle(IPC.listPendingSupplierBills, () => db.listPendingSupplierBills());

  ipcMain.handle(IPC.getSupplierBillSource, (_event, kind?: unknown, sourceId?: unknown) => {
    if (!isSupplierBillSourceKind(kind) || typeof sourceId !== "string" || !sourceId.trim()) return null;
    return db.supplierBillSource(kind, sourceId);
  });

  ipcMain.handle(IPC.createSupplierBill, (event, input?: Record<string, unknown>) => {
    try {
      authorizer.requirePermission(event, PERMISSION.PURCHASE_VOUCHER_FORM);
      const kind = input?.kind;
      const sourceId = input?.sourceId;
      if (!isSupplierBillSourceKind(kind) || typeof sourceId !== "string" || !sourceId.trim()) return { accepted: false, reason: "Choose a delivery to bill." };
      const reply = db.createSupplierBill({
        kind, sourceId, prices: readPrices(input?.prices), voucherDate: billDate(input?.voucherDate),
        bookNo: textOr(input?.bookNo), referenceNo: textOr(input?.referenceNo), remarks: textOr(input?.remarks),
      });
      if (reply.accepted) logger.log({ module: "billing", severity: "INFO", operation: "create-supplier-bill", deviceId, message: `Purchase bill ${reply.voucherNumber} made from ${kind} ${sourceId}` });
      return reply;
    } catch (error) {
      return fail("create-supplier-bill", error);
    }
  });

  ipcMain.handle(IPC.repriceSupplierBill, (event, voucherId?: unknown, input?: Record<string, unknown>) => {
    try {
      authorizer.requirePermission(event, PERMISSION.PURCHASE_VOUCHER_FORM);
      if (typeof voucherId !== "string" || !voucherId.trim()) return { accepted: false, reason: "Choose a bill." };
      return db.repriceSupplierBill(voucherId, {
        prices: readPrices(input?.prices), voucherDate: billDate(input?.voucherDate),
        bookNo: textOr(input?.bookNo, ""), referenceNo: textOr(input?.referenceNo, ""), remarks: textOr(input?.remarks, ""),
      });
    } catch (error) {
      return fail("reprice-supplier-bill", error);
    }
  });
}
