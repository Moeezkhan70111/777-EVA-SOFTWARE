// Stock Transfers between the factory and the showroom (packages/data/src/database/stockTransfers.ts; docs/65 phase 3).
//
// IPC handlers are registered per feature; every write is authorised through ctx.authorizer (see ../authorize.ts) and
// every channel name comes from shared/ipcChannels.ts.
//
//   listStockTransfers       a page of transfers, newest first, by status. Reads only.
//   getStockTransfer         one transfer with its lines, what arrived and how each short was settled. Reads only.
//   getStockTransferArticle  one article's sizes and colours with what the sending place holds of each. Reads only.
//   sendStockTransfer        a new transfer: its lines leave the sender's place for transit.
//   editStockTransfer        the sent lines put back and the new ones sent, under the next revision. Until received.
//   cancelStockTransfer      every line put back, with a reason. Until received.
//   receiveStockTransfer     every line counted: what arrived goes in, a short stays in transit, an extra is flagged.
//   settleStockTransferLine  the owner's decision on a short: received late, back to sender, or written off.
//
// WHICH LEASE. A step has one writer (@erp/domain writerSite): the sender sends, edits and cancels, the receiver
// receives, the factory settles. Which lease that is depends on the transfer's direction, so these channels are not
// in leaseChannels.ts's fixed list: each checks its own step's lease here (transferStepLease, requireLeases) before
// it writes. The cloud checks the same again (064).
//
// WHO AND WHERE (docs/65 phase 4). The page opens for an administrator or a person given Showroom. A step needs its
// writer's permission (transferStepPermission: the showroom's steps Showroom, the factory's an administrator) and must
// be written on its writer's own computer (writerSite against ownSite): a factory computer never receives for the
// showroom, a showroom computer never settles. Who did it and where are read here, never from the screen.

import type { IpcMainInvokeEvent } from "electron";
import { ipcMain, requireLeases } from "../leaseGuard";
import { IPC } from "../../shared/ipcChannels";
import type { IpcContext } from "./context";
import {
  asRecord,
  asString,
  isStockTransferDirection,
  SITE_STOCK_LOCATION_TYPE,
  STOCK_TRANSFER_ACCESS,
  TRANSFER_STEP,
  transferSites,
  transferStepLease,
  transferStepPermission,
  writerSite,
  type Site,
  type StockTransferDirection,
  type TransferStep,
} from "@erp/domain";
import { rejection } from "../authorize";
import { refusalReason } from "../writeRefusal";
import { ownSite } from "../ownSite";

/** What an operator is told. One place, for translation later (R21). */
export const STOCK_TRANSFER_MESSAGES = {
  BUSY: "Nothing was changed because another stock operation is in progress. Please try again.",
  NOT_SAVED: "The transfer could not be saved. Nothing was changed.",
  NOT_READ: "Stock transfers could not be read.",
  NOT_ALLOWED: "Only an administrator or a person given Showroom can do this.",
  STEP_NOT_ALLOWED: "This step is not yours to do: ask an administrator.",
  OTHER_SITE: (writer: Site) => (writer === "SHOWROOM" ? "Only the showroom's computer can do this." : "Only a factory computer can do this."),
} as const;

const asLines = (value: unknown): Array<{ articleSizeId: string; color: string; cartons: number }> =>
  (Array.isArray(value) ? value : []).map((item) => {
    const line = asRecord(item);
    return { articleSizeId: asString(line.articleSizeId), color: asString(line.color), cartons: Number(line.cartons) };
  });

const asCounts = (value: unknown): Array<{ lineId: string; cartons: number }> =>
  (Array.isArray(value) ? value : []).map((item) => {
    const count = asRecord(item);
    return { lineId: asString(count.lineId), cartons: Number(count.cartons) };
  });

type Ctx = Pick<IpcContext, "db" | "logger" | "authorizer" | "scanContext" | "deviceId">;

export function registerStockTransferHandlers(ctx: Ctx): void {
  const { db, logger, authorizer, scanContext, deviceId } = ctx;

  const log = (severity: "INFO" | "WARNING", operation: string, message: string, userId?: string) =>
    logger.log({ module: "stock-transfer", severity, operation, deviceId, userId, message });

  const person = (event: IpcMainInvokeEvent) => {
    try {
      return { ok: true as const, user: authorizer.requireAnyPermission(event, STOCK_TRANSFER_ACCESS) };
    } catch (error) {
      return { ok: false as const, ...rejection(error, STOCK_TRANSFER_MESSAGES.NOT_ALLOWED) };
    }
  };

  /** Why this person, on this computer, may not write this step; null when they may. Its lease is checked after. */
  const stepRefusal = async (event: IpcMainInvokeEvent, way: StockTransferDirection, step: TransferStep): Promise<string | null> => {
    try {
      authorizer.requirePermission(event, transferStepPermission(way, step));
    } catch (error) {
      return rejection(error, STOCK_TRANSFER_MESSAGES.STEP_NOT_ALLOWED).reason;
    }
    const writer = writerSite(way, step);
    return writer === (await ownSite(db)) ? null : STOCK_TRANSFER_MESSAGES.OTHER_SITE(writer);
  };

  /** A write: the person, the step's permission and site, its own lease, then the data layer. Refusals are the operator's words. */
  const write = (operation: string, direction: (fields: Record<string, unknown>) => StockTransferDirection | null, step: TransferStep,
    run: (fields: Record<string, unknown>, username: string) => unknown) =>
    async (event: IpcMainInvokeEvent, input?: unknown) => {
      const who = person(event);
      if (!who.ok) return { accepted: false, reason: who.reason };
      const fields = asRecord(input);
      try {
        const way = direction(fields);
        const refused = way === null ? null : await stepRefusal(event, way, step);
        if (refused !== null) return { accepted: false, reason: refused };
        if (way !== null) await requireLeases([transferStepLease(way, step)]);
        const transfer = run(fields, who.user.username);
        log("INFO", operation, JSON.stringify({ transfer: asRecord(transfer).code ?? null }), who.user.id);
        return { accepted: true, transfer };
      } catch (error) {
        log("WARNING", `${operation}-refused`, error instanceof Error ? error.message : String(error), who.user.id);
        return { accepted: false, reason: refusalReason(error, STOCK_TRANSFER_MESSAGES.BUSY, STOCK_TRANSFER_MESSAGES.NOT_SAVED) };
      }
    };

  /** The direction of the transfer a step acts on, as stored: never the screen's word for it. */
  const storedDirection = (fields: Record<string, unknown>): StockTransferDirection | null => {
    const id = asString(fields.transferId);
    return id ? db.getStockTransfer(id).direction : null;
  };
  const askedDirection = (fields: Record<string, unknown>): StockTransferDirection | null =>
    isStockTransferDirection(fields.direction) ? fields.direction : null;

  ipcMain.handle(IPC.sendStockTransfer, write("send", askedDirection, TRANSFER_STEP.SEND, (fields, username) =>
    db.sendStockTransfer({
      requestId: asString(fields.requestId),
      direction: asString(fields.direction),
      businessDate: asString(fields.businessDate),
      remarks: asString(fields.remarks),
      lines: asLines(fields.lines),
      sentBy: username,
      workstationId: scanContext.workstationId,
      storeLocationId: scanContext.factoryId,
    }).transfer));

  ipcMain.handle(IPC.editStockTransfer, write("edit", storedDirection, TRANSFER_STEP.REVERSE, (fields, username) =>
    db.editStockTransfer({
      transferId: asString(fields.transferId),
      revision: Number(fields.revision),
      lines: asLines(fields.lines),
      editedBy: username,
      storeLocationId: scanContext.factoryId,
    })));

  ipcMain.handle(IPC.cancelStockTransfer, write("cancel", storedDirection, TRANSFER_STEP.CANCEL, (fields, username) =>
    db.cancelStockTransfer({ transferId: asString(fields.transferId), revision: Number(fields.revision), reason: asString(fields.reason), cancelledBy: username })));

  ipcMain.handle(IPC.receiveStockTransfer, write("receive", storedDirection, TRANSFER_STEP.RECEIVE, (fields, username) =>
    db.receiveStockTransfer({
      transferId: asString(fields.transferId),
      revision: Number(fields.revision),
      counts: asCounts(fields.counts),
      receivedBy: username,
      storeLocationId: scanContext.factoryId,
    })));

  ipcMain.handle(IPC.settleStockTransferLine, write("settle", storedDirection, TRANSFER_STEP.SETTLE, (fields, username) =>
    db.settleStockTransferLine({
      transferId: asString(fields.transferId),
      lineId: asString(fields.lineId),
      settlement: asString(fields.settlement),
      settledBy: username,
    })));

  ipcMain.handle(IPC.listStockTransfers, (event, query?: unknown) => {
    const who = person(event);
    if (!who.ok) return { accepted: false, reason: who.reason };
    const fields = asRecord(query);
    try {
      const status = asString(fields.status);
      return { accepted: true, page: db.listStockTransfers({ page: Number(fields.page) || 1, pageSize: Number(fields.pageSize) || 10, status: status || null }) };
    } catch (error) {
      return { accepted: false, reason: error instanceof Error ? error.message : STOCK_TRANSFER_MESSAGES.NOT_READ };
    }
  });

  // What the sending place holds: the factory's store for a transfer to the showroom, the showroom for a return.
  ipcMain.handle(IPC.getStockTransferArticle, (event, article?: unknown, direction?: unknown) => {
    const who = person(event);
    if (!who.ok) return { accepted: false, reason: who.reason };
    if (!isStockTransferDirection(direction)) return { accepted: false, reason: STOCK_TRANSFER_MESSAGES.NOT_READ };
    try {
      const place = SITE_STOCK_LOCATION_TYPE[transferSites(direction).from];
      return { accepted: true, choices: db.cartonAdjustmentArticle(typeof article === "string" ? article : "", place) };
    } catch (error) {
      return { accepted: false, reason: error instanceof Error ? error.message : STOCK_TRANSFER_MESSAGES.NOT_READ };
    }
  });

  ipcMain.handle(IPC.getStockTransfer, (event, transferId?: unknown) => {
    const who = person(event);
    if (!who.ok) return { accepted: false, reason: who.reason };
    try {
      return { accepted: true, transfer: db.getStockTransfer(typeof transferId === "string" ? transferId : "") };
    } catch (error) {
      return { accepted: false, reason: error instanceof Error ? error.message : STOCK_TRANSFER_MESSAGES.NOT_READ };
    }
  });
}
