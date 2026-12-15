// STORE SCAN REVERSALS (owner, 15 Dec 2026, local 139): a scanned Move In receipt (RMI-) or Move Out session (RMO-)
// of ANY date can have packets taken off it, or be deleted whole.
//
//   WRITE  reverseStoreScans   the chosen scans of one session taken back: every one, or none
//
// A scan is never rewritten or deleted. Each one taken back gets a new scan event of the opposite kind, written now, in
// no session, naming it (reverses_event_id). The packet goes back to the status it had before the scan, and its stock
// moves back the other way. The old day's report stays as it was; today's shows the taking back, as a minus on the
// scan's own side (storeDailyReport.ts). Every list and summary of a session leaves a taken-back scan out (NOT_REVERSED).
//
// REFUSED, nothing written:
//   * the packet has moved since (a later scan): that later scan is undone first
//   * the scan was for a machine program or Upper Move Out: it is corrected there, by returning the packet
//   * a receipt already on a live purchase bill: Accounts deletes the bill first (Pending Supplier Bills)
//   * a scan already taken back (also the unique index of local 139)
//
// These methods are merged onto SqliteDatabase (see sqliteDatabase.ts, "Feature modules").

import { STOCK_EVENT_NOTE, STORE_DIRECTION, SUPPLIER_BILL_SOURCE, formatReceivingSessionCode, type StoreDirection } from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import type { MutableTransactionContext } from "./shared.js";

type Row = Record<string, unknown>;
const text = (value: unknown): string => (value == null ? "" : String(value));

/** The scan aliased `alias` has not been taken back. */
export const NOT_REVERSED_SQL = (alias: string): string =>
  `NOT EXISTS (SELECT 1 FROM raw_material_qr_events rv WHERE rv.reverses_event_id = ${alias}.id)`;

/** Thrown when a scan cannot be taken back. Its message is written for the operator. */
export class StoreScanReversalRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreScanReversalRefused";
  }
}

export interface StoreScanReversalInput {
  direction: StoreDirection;
  sessionId: string;
  /** The scans to take back; null takes back every scan still on the session (delete the receipt). */
  eventIds: readonly string[] | null;
  actor: string;
  deviceId: string;
  workstationId: string;
  factoryId: string;
}

export interface StoreScanReversalResult {
  reversed: number;
  /** Scans still on the session. */
  remaining: number;
}

const SCAN_EVENT: Record<StoreDirection, "STORE_ENTRY" | "STORE_EXIT"> = { IN: "STORE_ENTRY", OUT: "STORE_EXIT" };
const UNDO_EVENT: Record<StoreDirection, "STORE_ENTRY" | "STORE_EXIT"> = { IN: "STORE_EXIT", OUT: "STORE_ENTRY" };

const SESSION_SCANS_SQL = (direction: StoreDirection): string =>
  `SELECT e.* FROM raw_material_qr_events e
    WHERE e.session_id = ? AND e.event_type = '${SCAN_EVENT[direction]}' AND ${NOT_REVERSED_SQL("e")}
    ORDER BY e.event_ts_local ASC, e.rowid ASC`;

export const storeScanReversalMethods = {
  /** Takes back the chosen scans of one session, in one transaction. Throws StoreScanReversalRefused, having written nothing. */
  reverseStoreScans(this: SqliteDatabase, input: StoreScanReversalInput): StoreScanReversalResult {
    const direction = input.direction === STORE_DIRECTION.OUT ? STORE_DIRECTION.OUT : STORE_DIRECTION.IN;
    const code = this.scanSessionCode(direction, text(input.sessionId).trim());
    return this.inHandTransaction(() => {
      if (direction === STORE_DIRECTION.IN) this.refuseBilledReceipt(text(input.sessionId).trim(), code);
      const chosen = this.chosenScans(direction, text(input.sessionId).trim(), input.eventIds);
      for (const scan of chosen) this.reverseOneScan(direction, scan, code, input);
      const remaining = (this.db.prepare(SESSION_SCANS_SQL(direction)).all(text(input.sessionId).trim()) as Row[]).length;
      return { reversed: chosen.length, remaining };
    });
  },

  /** @internal The session's printed code, or a refusal when it is not on this computer. */
  scanSessionCode(this: SqliteDatabase, direction: StoreDirection, sessionId: string): string {
    if (direction === STORE_DIRECTION.IN) {
      const session = this.getRawMaterialReceivingSession(sessionId);
      if (!session) throw new StoreScanReversalRefused("That receipt is not on this computer. Nothing was changed.");
      return formatReceivingSessionCode(session.sessionNumber);
    }
    const session = this.getRawMaterialIssueSession(sessionId);
    if (!session) throw new StoreScanReversalRefused("That move out is not on this computer. Nothing was changed.");
    return session.code;
  },

  /** @internal A receipt on a live purchase bill stays as billed. */
  refuseBilledReceipt(this: SqliteDatabase, sessionId: string, code: string): void {
    const billed = this.db
      .prepare("SELECT 1 AS x FROM purchase_vouchers WHERE source_kind = ? AND source_id = ? AND deleted_at IS NULL LIMIT 1")
      .get(SUPPLIER_BILL_SOURCE.RECEIVING_SESSION, sessionId);
    if (billed) throw new StoreScanReversalRefused(`${code} is already on a purchase bill. Ask Accounts to delete that bill first. Nothing was changed.`);
  },

  /** @internal The session's scans still standing, narrowed to the chosen ones. */
  chosenScans(this: SqliteDatabase, direction: StoreDirection, sessionId: string, eventIds: readonly string[] | null): Row[] {
    const standing = this.db.prepare(SESSION_SCANS_SQL(direction)).all(sessionId) as Row[];
    if (eventIds === null) {
      if (standing.length === 0) throw new StoreScanReversalRefused("There is nothing left on this session to remove.");
      return standing;
    }
    const wanted = new Set(eventIds.map((id) => text(id).trim()).filter((id) => id !== ""));
    if (wanted.size === 0) throw new StoreScanReversalRefused("Choose at least one packet to remove.");
    const chosen = standing.filter((scan) => wanted.has(text(scan.id)));
    if (chosen.length !== wanted.size) {
      throw new StoreScanReversalRefused("A chosen packet is no longer on this session (it may have been removed already). Nothing was changed.");
    }
    return chosen;
  },

  /** @internal Why this scan cannot be taken back, or null. */
  scanReversalProblem(this: SqliteDatabase, scan: Row): string | null {
    const qrId = text(scan.qr_id);
    if (scan.machine_program_upper_line_id || scan.machine_program_batch_id || scan.machine_id) {
      return `${qrId} moved for a machine program. Return it there instead.`;
    }
    const labelled = this.db.prepare("SELECT 1 AS x FROM machine_program_carton_labels WHERE store_exit_event_id = ? LIMIT 1").get(text(scan.id));
    if (labelled) return `${qrId} already has carton labels printed. Return it in its machine program instead.`;
    const latest = this.db
      .prepare("SELECT id FROM raw_material_qr_events WHERE qr_id = ? ORDER BY event_ts_local DESC, rowid DESC LIMIT 1")
      .get(qrId) as { id: string } | undefined;
    const packet = this.db.prepare("SELECT current_status FROM raw_material_qrs WHERE id = ?").get(qrId) as { current_status: string } | undefined;
    if (latest?.id !== text(scan.id) || packet?.current_status !== text(scan.new_status)) {
      return `${qrId} has been scanned again since. Undo that later scan first.`;
    }
    return null;
  },

  /** @internal One scan taken back: the packet's status, its stock and the undoing event. Call ONLY inside BEGIN IMMEDIATE. */
  reverseOneScan(this: SqliteDatabase, direction: StoreDirection, scan: Row, code: string, input: StoreScanReversalInput): void {
    const problem = this.scanReversalProblem(scan);
    if (problem) throw new StoreScanReversalRefused(`${problem} Nothing was changed.`);
    const nowIso = new Date().toISOString();
    const tx: MutableTransactionContext = { db: this.db, nowIso };
    const qrId = text(scan.qr_id);
    const moved = this.setRawMaterialQrStatus(
      { qrId, expectedStatus: text(scan.new_status), nextStatus: text(scan.previous_status), sectionId: null, updatedAt: nowIso },
      tx
    );
    if (!moved) throw new StoreScanReversalRefused(`${qrId} was moved by another terminal. Nothing was changed.`);
    const note = direction === STORE_DIRECTION.IN ? STOCK_EVENT_NOTE.SCAN_IN : STOCK_EVENT_NOTE.SCAN_OUT;
    const applied = this.applyRawMaterialStockChange(
      {
        itemId: text(scan.item_id),
        quantity: Number(scan.quantity),
        unitId: text(scan.unit_id),
        direction: direction === STORE_DIRECTION.IN ? "OUT" : "IN",
        note: `${note} ${qrId} — removed from ${code}`,
        actor: input.actor,
        nowIso,
      },
      tx
    );
    this.appendRawMaterialQrEvent(
      {
        eventId: crypto.randomUUID(),
        qrId,
        itemId: text(scan.item_id),
        partyId: text(scan.party_id),
        eventType: UNDO_EVENT[direction],
        occurredAt: nowIso,
        factoryId: input.factoryId,
        workstationId: input.workstationId,
        deviceId: input.deviceId,
        actor: input.actor,
        sessionId: null,
        quantity: applied.quantity,
        unitId: applied.unitId,
        previousStatus: text(scan.new_status),
        newStatus: text(scan.previous_status),
        sectionId: null,
        itemDisplayName: text(scan.item_display_name),
        reversesEventId: text(scan.id),
      },
      tx
    );
    // A packet no longer received is no longer a line of the delivery waiting for its bill (local 138).
    if (direction === STORE_DIRECTION.IN) this.db.prepare("DELETE FROM raw_material_receipt_lines WHERE id = ?").run(text(scan.id));
  },
};

export type StoreScanReversalMethods = typeof storeScanReversalMethods;
