// Store scan reversals: Store > Move in > Receipts and Move out > Issued (data layer, database/storeScanReversal.ts).
//
//   reverseStoreScans   chosen packets taken off a scanned receipt or move out of any date, or all of them (delete)
//
// WHO. The same Store Scanning permission as scanning, and written on the store computer only (leaseChannels.ts). Who
// did it comes from the session, never the screen; which scans can be taken back is decided again by the data layer
// inside its write lock.

// Lease-gated (leaseChannels.ts): taking back a scan moves the raw-material balance, under the store lease.
import { ipcMain } from "../leaseGuard";
import { IPC } from "../../shared/ipcChannels";
import type { IpcContext } from "./context";
import { PERMISSION, STORE_DIRECTION, asRecord, asString } from "@erp/domain";
import { rejection } from "../authorize";
import { refusalReason } from "../writeRefusal";

/** What an operator is told. One place, for translation later (R21). */
export const STORE_SCAN_REVERSAL_MESSAGES = {
  BUSY: "Nothing was removed because another stock operation is in progress. Please try again.",
  NOT_DONE: "The packets could not be removed. Nothing was changed.",
  NOT_ALLOWED: "Your account does not have Store Scanning access.",
  TOO_MANY: "Too many packets were chosen at once.",
} as const;

/** Never more scans named in one call than a session could hold. */
const MAX_EVENT_IDS = 5000;

/** The scans named, as text; null when the screen asks for every scan on the session. */
const eventIdsOf = (value: unknown): string[] | null => {
  if (value === null || value === undefined) return null;
  const ids = Array.isArray(value) ? value.map((id) => asString(id)) : [];
  if (ids.length > MAX_EVENT_IDS) throw new Error(STORE_SCAN_REVERSAL_MESSAGES.TOO_MANY);
  return ids;
};

export function registerStoreScanReversalHandlers(ctx: IpcContext): void {
  const { db, logger, authorizer, deviceId } = ctx;
  const { factoryId, workstationId } = ctx.scanContext;

  ipcMain.handle(IPC.reverseStoreScans, (event, input?: unknown, opts?: unknown) => {
    let user: { id: string; username: string };
    try {
      user = authorizer.requirePermission(event, PERMISSION.STORE_SCANNING, asRecord(opts).token);
    } catch (error) {
      return rejection(error, STORE_SCAN_REVERSAL_MESSAGES.NOT_ALLOWED);
    }
    const fields = asRecord(input);
    try {
      const result = db.reverseStoreScans({
        direction: fields.direction === STORE_DIRECTION.OUT ? STORE_DIRECTION.OUT : STORE_DIRECTION.IN,
        sessionId: asString(fields.sessionId),
        eventIds: eventIdsOf(fields.eventIds),
        actor: user.username,
        deviceId,
        workstationId,
        factoryId,
      });
      logger.log({ module: "store-scan-reversal", severity: "INFO", operation: "reverse", deviceId, userId: user.id, message: JSON.stringify(result) });
      return { accepted: true, ...result };
    } catch (error) {
      const reason = refusalReason(error, STORE_SCAN_REVERSAL_MESSAGES.BUSY, STORE_SCAN_REVERSAL_MESSAGES.NOT_DONE);
      logger.log({ module: "store-scan-reversal", severity: "WARNING", operation: "reverse", deviceId, userId: user.id, message: reason });
      return { accepted: false, reason };
    }
  });
}
