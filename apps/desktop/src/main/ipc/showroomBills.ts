// The showroom's gatepass and cash bill (packages/data/src/database/showroomGatepasses.ts and showroomBills.ts; docs/65
// phase 4 step 4.2: "gatepass -> bill").
//
// IPC handlers are registered per feature; every write is authorised through ctx.authorizer (see ../authorize.ts) and
// every channel name comes from shared/ipcChannels.ts.
//
//   listShowroomGatepasses / getShowroomGatepass   reads.
//   saveShowroomGatepass     a new gatepass: its cartons out of the showroom.
//   cancelShowroomGatepass   cancelled with a reason, its cartons back in (only while it has no live bill).
//   listShowroomBills / getShowroomBill   reads.
//   saveShowroomBill         a bill made from one gatepass: rates from the Product List, one less per pair.
//   cancelShowroomBill       cancelled with a reason; the gatepass may be billed again.
//   getShowroomWorth         what the showroom holds is worth at the Product List's rates: administrators only (docs/65).
//
// WHO AND WHERE. A person given Showroom (an administrator holds it too), on the showroom's own computer, under the
// showroom's lease (SHOWROOM_STOCK, leaseChannels.ts). Who did it and where are read here, never from the screen.

import type { IpcMainInvokeEvent } from "electron";
import { ipcMain } from "../leaseGuard";
import { IPC } from "../../shared/ipcChannels";
import type { IpcContext } from "./context";
import { PERMISSION, SITE, asRecord, asString } from "@erp/domain";
import { rejection } from "../authorize";
import { refusalReason } from "../writeRefusal";
import { ownSite } from "../ownSite";

/** What an operator is told. One place, for translation later (R21). */
export const SHOWROOM_BILL_MESSAGES = {
  BUSY: "Nothing was changed because another stock operation is in progress. Please try again.",
  NOT_SAVED: "Nothing was saved. Try again.",
  NOT_READ: "Showroom gatepasses and bills could not be read.",
  NOT_ALLOWED: "Only a person given Showroom can do this.",
  NOT_SHOWROOM: "Only the showroom's computer makes showroom gatepasses and bills.",
  NOT_ADMIN: "Only an administrator sees what the showroom's stock is worth.",
} as const;

const asRecords = (value: unknown): Array<Record<string, unknown>> => (Array.isArray(value) ? value : []).map(asRecord);

/** A gatepass's lines as the factory gatepass screen sends them: a variant and its cartons. */
const asGatepassLines = (value: unknown) =>
  asRecords(value).map((line) => ({ productVariantId: asString(line.productVariantId), cartons: Number(line.quantity) }));

/** A bill's lines in the factory bill's shape, money in paisa. */
const asBillLines = (value: unknown) =>
  asRecords(value).map((line) => ({
    productVariantId: asString(line.productVariantId), priceType: asString(line.priceType), cartons: Number(line.cartons),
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
  const write = <T extends { code: string }>(operation: string, key: "gatepass" | "bill", run: (fields: Record<string, unknown>, username: string) => T) =>
    async (event: IpcMainInvokeEvent, input?: unknown) => {
      const who = person(event);
      if (!who.ok) return { accepted: false, reason: who.reason };
      if ((await ownSite(db)) !== SITE.SHOWROOM) return { accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM };
      try {
        const document = run(asRecord(input), who.user.username);
        log("INFO", operation, JSON.stringify({ [key]: document.code }), who.user.id);
        return { accepted: true, [key]: document };
      } catch (error) {
        log("WARNING", `${operation}-refused`, error instanceof Error ? error.message : String(error), who.user.id);
        return { accepted: false, reason: refusalReason(error, SHOWROOM_BILL_MESSAGES.BUSY, SHOWROOM_BILL_MESSAGES.NOT_SAVED) };
      }
    };

  ipcMain.handle(IPC.saveShowroomGatepass, write("save-gatepass", "gatepass", (fields, username) =>
    db.saveShowroomGatepass({
      requestId: asString(fields.requestId),
      businessDate: asString(fields.businessDate),
      customerName: asString(fields.customerName),
      customerPhone: asString(fields.customerPhone),
      remarks: asString(fields.remarks),
      lines: asGatepassLines(fields.lines),
      createdBy: username,
      workstationId: scanContext.workstationId,
    }).gatepass));

  ipcMain.handle(IPC.cancelShowroomGatepass, write("cancel-gatepass", "gatepass", (fields, username) =>
    db.cancelShowroomGatepass({ gatepassId: asString(fields.gatepassId), reason: asString(fields.reason), cancelledBy: username })));

  ipcMain.handle(IPC.saveShowroomBill, write("save-bill", "bill", (fields, username) =>
    db.saveShowroomBill({
      requestId: asString(fields.requestId),
      gatepassId: asString(fields.gatepassId),
      businessDate: asString(fields.businessDate),
      bookNo: asString(fields.bookNo),
      remarks: asString(fields.remarks),
      lines: asBillLines(fields.lines),
      createdBy: username,
      workstationId: scanContext.workstationId,
    }).bill));

  ipcMain.handle(IPC.cancelShowroomBill, write("cancel-bill", "bill", (fields, username) =>
    db.cancelShowroomBill({ billId: asString(fields.billId), reason: asString(fields.reason), cancelledBy: username })));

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
    return { page: Number(fields.page) || 1, pageSize: Number(fields.pageSize) || 10, openOnly: fields.openOnly === true };
  };
  const idOf = (input: unknown) => (typeof input === "string" ? input : "");

  ipcMain.handle(IPC.listShowroomGatepasses, read("page", (input) => db.listShowroomGatepasses(pageOf(input))));
  ipcMain.handle(IPC.getShowroomGatepass, read("gatepass", (input) => db.getShowroomGatepass(idOf(input))));
  ipcMain.handle(IPC.listShowroomBills, read("page", (input) => db.listShowroomBills(pageOf(input))));
  ipcMain.handle(IPC.getShowroomBill, read("bill", (input) => db.getShowroomBill(idOf(input))));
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
  ipcMain.handle(IPC.getShowroomGatepassByNumber, read("gatepass", (input) => db.getShowroomGatepassByNumber(Number(input))));
  ipcMain.handle(IPC.getShowroomBillByNumber, read("bill", (input) => db.getShowroomBillByNumber(Number(input))));
}
