// The showroom's cash customer bill (packages/data/src/database/showroomBills.ts; docs/65 phase 4 step 4.2).
//
// IPC handlers are registered per feature; every write is authorised through ctx.authorizer (see ../authorize.ts) and
// every channel name comes from shared/ipcChannels.ts.
//
//   saveShowroomBill         a new bill: each colour's cartons out of the showroom, priced per article and size.
//   editShowroomBill         a saved bill's prices, its less and its customer again: no carton moves.
//   cancelShowroomBill       cancelled with a reason, every carton back in, its money given back.
//   receiveShowroomPayment   money taken against what a saved bill still owes; reverseShowroomPayment a wrong one undone.
//   confirmShowroomPayment   online money checked: on the showroom's computer (its lease), or on PC1 by an administrator
//                            (the accounts lease). Not in leaseChannels' fixed list: it checks its own lease here.
//   closeShowroomDay         the day's cash counted against what its payments say (getShowroomDay reads the day).
//   reopenShowroomDay        a closed day opened again: an administrator's, on the showroom's computer.
//   listShowroomBills / getShowroomBill / getShowroomBillByNumber / listShowroomStock   reads.
//   getShowroomWorth         what the showroom holds is worth at the Product List's rates: administrators only (docs/65).
//
// WHO AND WHERE. A person given Showroom (an administrator holds it too), on the showroom's own computer, under the
// showroom's lease (SHOWROOM_STOCK, leaseChannels.ts). Who did it and where are read here, never from the screen.

import type { IpcMainInvokeEvent } from "electron";
import { ipcMain } from "../leaseGuard";
// eslint-disable-next-line import/no-duplicates -- the lease guard test reads the line above on its own
import { requireLeases } from "../leaseGuard";
import { IPC } from "../../shared/ipcChannels";
import type { IpcContext } from "./context";
import { LEASE_DOMAIN, PERMISSION, SHOWROOM_CONFIRM_SITE, SHOWROOM_SALE_KIND, isShowroomSaleKind, SHOWROOM_PAYMENT_DETAIL, SITE, asRecord, asString, type ShowroomPaymentDetail, type ShowroomPaymentDetails, type ShowroomPaymentMethod } from "@erp/domain";
import { rejection } from "../authorize";
import { refusalReason } from "../writeRefusal";
import { ownSite } from "../ownSite";

/** What an operator is told. One place, for translation later (R21). */
export const SHOWROOM_BILL_MESSAGES = {
  BUSY: "Nothing was changed because another stock operation is in progress. Please try again.",
  NOT_SAVED: "Nothing was saved. Try again.",
  NOT_READ: "Showroom bills could not be read.",
  NOT_ALLOWED: "Only a person given Showroom can do this.",
  NOT_SHOWROOM: "Only the showroom's computer makes showroom bills.",
  NOT_ADMIN: "Only an administrator sees what the showroom's stock is worth.",
  NOT_ADMIN_REOPEN: "Only an administrator can reopen a closed day.",
  NOT_ADMIN_CONFIRM: "At the factory, only an administrator confirms the showroom's online payments.",
} as const;

const asRecords = (value: unknown): Array<Record<string, unknown>> => (Array.isArray(value) ? value : []).map(asRecord);

/** The colours picked: a variant and its cartons. */
const asItems = (value: unknown) =>
  asRecords(value).map((item) => ({ productVariantId: asString(item.productVariantId), cartons: Number(item.cartons) }));

const DETAIL_NAMES: readonly ShowroomPaymentDetail[] = Object.values(SHOWROOM_PAYMENT_DETAIL);
/** A payment's details: only the known ones, only text (the domain keeps those of its method). */
const asDetails = (value: unknown): ShowroomPaymentDetails => {
  const details: ShowroomPaymentDetails = {};
  if (typeof value !== "object" || value === null) return details;
  for (const name of DETAIL_NAMES) {
    const typed = (value as Record<string, unknown>)[name];
    if (typeof typed === "string") details[name] = typed;
  }
  return details;
};

/** What the customer paid: each method, amount in paisa (cash: what was handed over) and its details, text only. */
const asPayments = (value: unknown) =>
  asRecords(value).map((payment) => ({
    method: asString(payment.method) as ShowroomPaymentMethod, amountPaisa: Number(payment.amountPaisa), details: asDetails(payment.details),
  }));

/** A bill's lines, one per article and size, money in paisa. Their cartons are worked out from the colours. */
const asBillLines = (value: unknown) =>
  asRecords(value).map((line) => ({
    article: asString(line.article), size: asString(line.size), priceType: asString(line.priceType),
    pairRatePaisa: Number(line.pairRatePaisa), lessPerPairPaisa: Number(line.lessPerPairPaisa),
  }));

type Ctx = Pick<IpcContext, "db" | "logger" | "authorizer" | "scanContext" | "deviceId">;

export function registerShowroomBillHandlers(ctx: Ctx): void {
  const { db, logger, authorizer, scanContext, deviceId } = ctx;

  const log = (severity: "INFO" | "WARNING", operation: string, message: string, userId?: string) =>
    logger.log({ module: "showroom-bill", severity, operation, deviceId, userId, message });

  const person = (event: IpcMainInvokeEvent) => {
    try {
      return { ok: true as const, user: authorizer.requirePermission(event, PERMISSION.SHOWROOM) };
    } catch (error) {
      return { ok: false as const, ...rejection(error, SHOWROOM_BILL_MESSAGES.NOT_ALLOWED) };
    }
  };

  /** A write: the person, then this computer must be the showroom's, then the data layer (the lease is checked first). */
  const write = <T extends { code?: string; businessDate?: string; date?: string }>(operation: string, key: "bill" | "closing" | "day", run: (fields: Record<string, unknown>, username: string) => T) =>
    async (event: IpcMainInvokeEvent, input?: unknown) => {
      const who = person(event);
      if (!who.ok) return { accepted: false, reason: who.reason };
      if ((await ownSite(db)) !== SITE.SHOWROOM) return { accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM };
      try {
        const document = run(asRecord(input), who.user.username);
        log("INFO", operation, JSON.stringify({ [key]: document.code ?? document.businessDate ?? document.date }), who.user.id);
        return { accepted: true, [key]: document };
      } catch (error) {
        log("WARNING", `${operation}-refused`, error instanceof Error ? error.message : String(error), who.user.id);
        return { accepted: false, reason: refusalReason(error, SHOWROOM_BILL_MESSAGES.BUSY, SHOWROOM_BILL_MESSAGES.NOT_SAVED) };
      }
    };

  ipcMain.handle(IPC.saveShowroomBill, write("save-bill", "bill", (fields, username) =>
    db.saveShowroomBill({
      requestId: asString(fields.requestId),
      businessDate: asString(fields.businessDate),
      partyId: asString(fields.partyId) || undefined,
      customerName: asString(fields.customerName),
      customerPhone: asString(fields.customerPhone),
      bookNo: asString(fields.bookNo),
      remarks: asString(fields.remarks),
      billLessPerPairPaisa: Number(fields.billLessPerPairPaisa),
      items: asItems(fields.items),
      lines: asBillLines(fields.lines),
      payments: asPayments(fields.payments),
      createdBy: username,
      workstationId: scanContext.workstationId,
    }).bill));

  ipcMain.handle(IPC.editShowroomBill, write("edit-bill", "bill", (fields, username) =>
    db.editShowroomBill({
      billId: asString(fields.billId),
      billLessPerPairPaisa: Number(fields.billLessPerPairPaisa),
      customerName: asString(fields.customerName),
      customerPhone: asString(fields.customerPhone),
      bookNo: asString(fields.bookNo),
      remarks: asString(fields.remarks),
      lines: asBillLines(fields.lines),
      editedBy: username,
    })));

  ipcMain.handle(IPC.cancelShowroomBill, write("cancel-bill", "bill", (fields, username) =>
    db.cancelShowroomBill({ billId: asString(fields.billId), reason: asString(fields.reason), cancelledBy: username })));

  ipcMain.handle(IPC.receiveShowroomPayment, write("receive-payment", "bill", (fields, username) =>
    db.receiveShowroomPayment({ requestId: asString(fields.requestId), billId: asString(fields.billId), payments: asPayments(fields.payments), receivedBy: username }).bill));

  ipcMain.handle(IPC.reverseShowroomPayment, write("reverse-payment", "bill", (fields, username) =>
    db.reverseShowroomPayment({ paymentId: asString(fields.paymentId), reason: asString(fields.reason), reversedBy: username })));

  ipcMain.handle(IPC.closeShowroomDay, write("close-day", "closing", (fields, username) =>
    db.closeShowroomDay({
      businessDate: asString(fields.businessDate), openingCashPaisa: Number(fields.openingCashPaisa), countedCashPaisa: Number(fields.countedCashPaisa),
      note: asString(fields.note), closedBy: username,
    })));

  /** An administrator's, on the showroom's computer (the showroom's lease is checked first). */
  ipcMain.handle(IPC.reopenShowroomDay, async (event: IpcMainInvokeEvent, input?: unknown) => {
    try {
      authorizer.requireAdmin(event);
    } catch (error) {
      return rejection(error, SHOWROOM_BILL_MESSAGES.NOT_ADMIN_REOPEN);
    }
    return write("reopen-day", "day", (fields, username) =>
      db.reopenShowroomDay({ businessDate: asString(fields.businessDate), reason: asString(fields.reason), reopenedBy: username }))(event, input);
  });

  /**
   * Online money confirmed where it was checked: on the showroom's computer under the showroom's lease, or at the factory
   * by an administrator under the accounts lease (owner, 18 Dec 2026: "PC1 can confirm too").
   */
  ipcMain.handle(IPC.confirmShowroomPayment, async (event: IpcMainInvokeEvent, input?: unknown) => {
    const who = person(event);
    if (!who.ok) return { accepted: false, reason: who.reason };
    const atShowroom = (await ownSite(db)) === SITE.SHOWROOM;
    try {
      if (!atShowroom) authorizer.requireAdmin(event);
    } catch (error) {
      return rejection(error, SHOWROOM_BILL_MESSAGES.NOT_ADMIN_CONFIRM);
    }
    try {
      await requireLeases([atShowroom ? LEASE_DOMAIN.SHOWROOM_STOCK : LEASE_DOMAIN.ACCOUNTS]);
      const bill = db.confirmShowroomPayment({
        paymentId: asString(asRecord(input).paymentId), confirmedBy: who.user.username,
        site: atShowroom ? SHOWROOM_CONFIRM_SITE.SHOWROOM : SHOWROOM_CONFIRM_SITE.FACTORY,
      });
      log("INFO", "confirm-payment", JSON.stringify({ bill: bill.code }), who.user.id);
      return { accepted: true, bill };
    } catch (error) {
      log("WARNING", "confirm-payment-refused", error instanceof Error ? error.message : String(error), who.user.id);
      return { accepted: false, reason: refusalReason(error, SHOWROOM_BILL_MESSAGES.BUSY, SHOWROOM_BILL_MESSAGES.NOT_SAVED) };
    }
  });

  /** A read: the person, then the data layer's answer under `key`. */
  const read = (key: string, run: (input: unknown) => unknown) => (event: IpcMainInvokeEvent, input?: unknown) => {
    const who = person(event);
    if (!who.ok) return { accepted: false, reason: who.reason };
    try {
      return { accepted: true, [key]: run(input) };
    } catch (error) {
      return { accepted: false, reason: error instanceof Error ? error.message : SHOWROOM_BILL_MESSAGES.NOT_READ };
    }
  };
  const pageOf = (input: unknown) => {
    const fields = asRecord(input);
    return { page: Number(fields.page) || 1, pageSize: Number(fields.pageSize) || 10, search: asString(fields.search), from: asString(fields.from), to: asString(fields.to), due: fields.due === true, unconfirmed: fields.unconfirmed === true, sale: isShowroomSaleKind(fields.sale) ? fields.sale : SHOWROOM_SALE_KIND.ALL };
  };
  const idOf = (input: unknown) => (typeof input === "string" ? input : "");

  ipcMain.handle(IPC.listShowroomBills, read("page", (input) => db.listShowroomBills(pageOf(input))));
  ipcMain.handle(IPC.getShowroomBill, read("bill", (input) => db.getShowroomBill(idOf(input))));
  ipcMain.handle(IPC.listShowroomParties, read("parties", () => db.listShowroomParties()));
  ipcMain.handle(IPC.getShowroomDay, read("day", (input) => db.getShowroomDay(idOf(input))));
  // The worth is the owner's figure (docs/65 decisions): an administrator's, whatever this computer's site.
  ipcMain.handle(IPC.getShowroomWorth, (event: IpcMainInvokeEvent) => {
    try {
      authorizer.requireAdmin(event);
    } catch (error) {
      return rejection(error, SHOWROOM_BILL_MESSAGES.NOT_ADMIN);
    }
    try {
      return { accepted: true, worth: db.showroomWorth() };
    } catch {
      return { accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_READ };
    }
  });
  ipcMain.handle(IPC.listShowroomStock, read("rows", () => db.listShowroomStock()));
  ipcMain.handle(IPC.getShowroomBillByNumber, read("bill", (input) => db.getShowroomBillByNumber(Number(input))));
}
