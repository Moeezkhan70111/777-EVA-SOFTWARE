// A CUSTOMER'S CLAIM VOUCHER (owner, 28 Nov 2026): (rate − less) × pairs, or a line in words with its amount (3 Dec 2026),
// credited to the customer, money only.
//
//   listClaimArticleSizes   every live article size, for a line's article and size. Reads only.
//   getClaimPrices          a line's starting rate (the size's selling price) and the customer's less on it. Reads only.
//   getClaimVoucher /       one claim with its lines, by id or by its number in the voucher book. Reads only.
//   getClaimVoucherByNumber
//   createClaimVoucher      the claim, written where the accounts are (the ACCOUNTS lease, PC1, leaseChannels.ts).
//                           The rules are the domain's (claimVoucher.ts), checked again by the database.
//
// Everyone given the Cash Voucher form may use it (PERMISSION.CASH_VOUCHER_FORM): a claim is that voucher book's.
// A claim is cancelled with Delete, as a cash voucher is (deleteCashVoucher, the same lease).

import type { IpcMainInvokeEvent } from "electron";
import { PERMISSION, asRecord, asString } from "@erp/domain";
import { ClaimVoucherRefused } from "@erp/data";
import { ipcMain } from "../leaseGuard";
import { IPC } from "../../shared/ipcChannels";
import { DATA_KIND, type DataKind } from "../../shared/dataChange";
import { rejection, type SessionUser } from "../authorize";
import { refusalReason } from "../writeRefusal";
import { requestConflictAnswer } from "./requestConflict";
import type { IpcContext } from "./context";

/** What an operator is told. One place, for translation later (R21). */
export const CLAIM_MESSAGES = {
  BUSY: "The claim was not saved because another write is in progress. Nothing was changed. Please try again.",
  NOT_SAVED: "The claim could not be saved. Nothing was changed.",
  NOT_LOADED: "The claim could not be loaded. Try again.",
  NOT_FOUND: "There is no claim with that number.",
  NOT_ALLOWED: "Your account does not have access to vouchers.",
} as const;

export interface ClaimContext {
  db: IpcContext["db"];
  logger: Pick<IpcContext["logger"], "log">;
  authorizer: Pick<IpcContext["authorizer"], "requirePermission">;
  deviceId: string;
  announce?: (kinds: readonly DataKind[]) => void;
}

type Allowed = { ok: true; user: SessionUser } | { ok: false; reason: string };

const itemsOf = (value: unknown) =>
  (Array.isArray(value) ? value : []).map((item) => {
    const fields = asRecord(item);
    const number = (key: string) => (typeof fields[key] === "number" ? (fields[key] as number) : Number.NaN);
    // A line in words (owner, 3 Dec 2026) carries a description and an amount; any other line is an article and its pairs.
    if (typeof fields.description === "string") return { description: fields.description, amountPaisa: number("amountPaisa") };
    return { articleSizeId: asString(fields.articleSizeId), pairs: number("pairs"), ratePaisa: number("ratePaisa"), lessPaisa: number("lessPaisa") };
  });

export function registerClaimVoucherHandlers(ctx: ClaimContext): void {
  const { db, logger, authorizer, deviceId } = ctx;
  const announce = ctx.announce ?? (() => undefined);

  const allowed = (event: IpcMainInvokeEvent): Allowed => {
    try {
      return { ok: true, user: authorizer.requirePermission(event, PERMISSION.CASH_VOUCHER_FORM) };
    } catch (error) {
      return { ok: false, reason: rejection(error, CLAIM_MESSAGES.NOT_ALLOWED).reason };
    }
  };

  const read = <T>(event: IpcMainInvokeEvent, work: () => T) => {
    const who = allowed(event);
    if (!who.ok) return { accepted: false as const, reason: who.reason };
    try {
      return { accepted: true as const, value: work() };
    } catch {
      return { accepted: false as const, reason: CLAIM_MESSAGES.NOT_LOADED };
    }
  };

  ipcMain.handle(IPC.listClaimArticleSizes, (event) => read(event, () => db.listClaimArticleSizes()));
  ipcMain.handle(IPC.getClaimPrices, (event, partyId?: unknown, articleSizeId?: unknown) =>
    read(event, () => db.getClaimPrices(asString(partyId), asString(articleSizeId))));
  ipcMain.handle(IPC.getClaimVoucher, (event, id?: unknown) => read(event, () => db.getClaimVoucher(asString(id))));
  ipcMain.handle(IPC.getClaimVoucherByNumber, (event, voucherNumber?: unknown) =>
    read(event, () => db.getClaimVoucherByNumber(typeof voucherNumber === "number" ? voucherNumber : Number(voucherNumber))));

  ipcMain.handle(IPC.createClaimVoucher, (event, input?: unknown) => {
    const who = allowed(event);
    if (!who.ok) return { accepted: false, reason: who.reason };
    const fields = asRecord(input);
    try {
      const saved = db.createClaimVoucher({
        requestId: asString(fields.requestId), partyId: asString(fields.partyId), voucherDate: asString(fields.voucherDate),
        remarks: asString(fields.remarks), items: itemsOf(fields.items),
      });
      logger.log({ module: "claim-voucher", severity: "INFO", operation: "create-claim-voucher", deviceId, userId: who.user.id, message: `Claim #${saved.voucherNumber} ${saved.outcome} (${saved.id})` });
      announce([DATA_KIND.CASH]);
      return { accepted: true, ...saved };
    } catch (error) {
      const conflict = requestConflictAnswer(error);
      if (conflict) return conflict;
      const reason = error instanceof ClaimVoucherRefused ? error.message : refusalReason(error, CLAIM_MESSAGES.BUSY, CLAIM_MESSAGES.NOT_SAVED);
      logger.log({ module: "claim-voucher", severity: "WARNING", operation: "create-claim-voucher-refused", deviceId, userId: who.user.id, message: reason });
      return { accepted: false, reason };
    }
  });
}
