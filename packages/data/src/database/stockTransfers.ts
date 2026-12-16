// STOCK TRANSFER (docs/65 phase 3): cartons sent between the factory and its showroom.
//
//   WRITE  sendStockTransfer      ST-000001 · TO_SHOWROOM · SK6 7/10 RED 50
//   WRITE  editStockTransfer      the sent lines reversed, the new lines sent, under the next revision
//   WRITE  cancelStockTransfer    the sent lines reversed, with a reason
//   WRITE  receiveStockTransfer   every line counted: what arrived, short or extra
//   WRITE  settleStockTransferLine a short line received late, back to the sender, or written off
//   READ   getStockTransfer, listStockTransfers
//
// Each write is ONE BEGIN IMMEDIATE transaction, all or nothing. Its movements are worked out by @erp/domain
// stockTransfer.ts and recorded by recordCartonStockMovement, the one place the carton figure moves. A send or
// edit that would take the sender below zero is refused whole. Edit, cancel and receive name the revision the
// screen showed, so a screen out of date changes nothing.
//
// These methods are merged onto SqliteDatabase (see sqliteDatabase.ts, "Feature modules").

import crypto from "node:crypto";
import {
  CARTON_STOCK_EVENT_TYPE,
  SITE_STOCK_LOCATION_TYPE,
  STOCK_TRANSFER_MAX_LINES,
  STOCK_TRANSFER_STATUS,
  TRANSIT_LOCATION_TYPE,
  formatStockTransferCode,
  isBusinessDate,
  isStockTransferDirection,
  isTransferSettlement,
  lineOutcome,
  receiveMoves,
  reverseMoves,
  sendMoves,
  settleMoves,
  transferCartonsProblem,
  type StockTransferDirection,
  type StockTransferStatus,
  type TransferMove,
  type TransferSettlement,
} from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import { allocateNumberInRange } from "./numberRange.js";
import { CartonStockWouldGoNegative, recordCartonStockMovement } from "./cartonStock.js";
import { CartonAdjustmentRefused } from "./cartonStockDocuments.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PAGE_SIZE = 50;
/** The one showroom's places: a single showroom and a single road between it and the factory. */
const SHOWROOM_LOCATION_ID = "SHOWROOM";
const TRANSIT_LOCATION_ID = "TRANSIT";

type Row = Record<string, unknown>;
const text = (value: unknown): string => (value == null ? "" : String(value));

/** A refusal the screen shows as it is: nothing was written. */
export class StockTransferRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StockTransferRefused";
  }
}

export interface StockTransferLineInput {
  readonly articleSizeId: string;
  readonly color: string;
  readonly cartons: number;
}

export interface StockTransferSendInput {
  readonly requestId: string;
  readonly direction: string;
  readonly businessDate: string;
  readonly remarks?: string | null;
  readonly lines: readonly StockTransferLineInput[];
  readonly sentBy: string;
  readonly workstationId?: string | null;
  /** This computer's store: the factory's cartons a transfer to the showroom takes. */
  readonly storeLocationId: string;
}

export interface StockTransferLine {
  readonly id: string;
  readonly lineNo: number;
  readonly variantId: string;
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly cartonsSent: number;
  readonly cartonsReceived: number | null;
  readonly short: number;
  readonly extra: number;
  readonly settlement: TransferSettlement | null;
}

export interface StockTransfer {
  readonly id: string;
  readonly code: string;
  readonly transferNumber: number;
  readonly direction: StockTransferDirection;
  readonly status: StockTransferStatus;
  readonly revision: number;
  readonly businessDate: string;
  readonly remarks: string | null;
  readonly sentBy: string;
  readonly sentAt: string;
  readonly editedAt: string | null;
  readonly cancelledAt: string | null;
  readonly cancelReason: string | null;
  readonly receivedBy: string | null;
  readonly receivedAt: string | null;
  readonly cartonsSent: number;
  /** Short cartons not yet settled: the owner still has to decide them. */
  readonly shortOpen: number;
  readonly extra: number;
  readonly lines: readonly StockTransferLine[];
}

export interface StockTransferPage {
  readonly transfers: readonly StockTransfer[];
  readonly total: number;
  readonly page: number;
  readonly pages: number;
}

interface CheckedLine {
  readonly variantId: string;
  readonly article: string;
  readonly size: string;
  readonly color: string;
  readonly cartons: number;
}

/** Runs one write in its own transaction: all of it, or nothing. */
function inTransaction<T>(database: SqliteDatabase, work: () => T): T {
  database.db.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    const result = work();
    database.db.exec("COMMIT");
    return result;
  } catch (error) {
    try { database.db.exec("ROLLBACK"); } catch { /* ignore missing transaction state */ }
    throw error;
  }
}

const toLine = (row: Row): StockTransferLine => {
  const sent = Number(row.cartons_sent);
  const received = row.cartons_received == null ? null : Number(row.cartons_received);
  const outcome = received === null ? { short: 0, extra: 0 } : lineOutcome(sent, received);
  return {
    id: text(row.id),
    lineNo: Number(row.line_no),
    variantId: text(row.product_variant_id),
    article: text(row.article),
    size: text(row.size),
    color: text(row.color),
    cartonsSent: sent,
    cartonsReceived: received,
    short: outcome.short,
    extra: outcome.extra,
    settlement: isTransferSettlement(row.settlement) ? row.settlement : null,
  };
};

const toTransfer = (row: Row, lines: readonly StockTransferLine[]): StockTransfer => ({
  id: text(row.id),
  code: formatStockTransferCode(Number(row.transfer_number)),
  transferNumber: Number(row.transfer_number),
  direction: text(row.direction) as StockTransferDirection,
  status: text(row.status) as StockTransferStatus,
  revision: Number(row.revision),
  businessDate: text(row.business_date),
  remarks: row.remarks == null ? null : text(row.remarks),
  sentBy: text(row.sent_by),
  sentAt: text(row.sent_at),
  editedAt: row.edited_at == null ? null : text(row.edited_at),
  cancelledAt: row.cancelled_at == null ? null : text(row.cancelled_at),
  cancelReason: row.cancel_reason == null ? null : text(row.cancel_reason),
  receivedBy: row.received_by == null ? null : text(row.received_by),
  receivedAt: row.received_at == null ? null : text(row.received_at),
  cartonsSent: lines.reduce((sum, line) => sum + line.cartonsSent, 0),
  shortOpen: lines.reduce((sum, line) => sum + (line.settlement === null ? line.short : 0), 0),
  extra: lines.reduce((sum, line) => sum + line.extra, 0),
  lines,
});

export const stockTransferMethods = {
  /** Sends a new transfer: every line out of the sender into transit, in one transaction. */
  sendStockTransfer(this: SqliteDatabase, input: StockTransferSendInput): { transfer: StockTransfer; duplicate: boolean } {
    if (!UUID.test(text(input.requestId))) throw new StockTransferRefused("This transfer could not be identified. Nothing was changed. Try again.");
    if (!isStockTransferDirection(input.direction)) throw new StockTransferRefused("Choose where the cartons are going.");
    if (!isBusinessDate(input.businessDate)) throw new StockTransferRefused("Enter the transfer date.");
    const sentBy = requiredWho(input.sentBy);
    const direction = input.direction;
    const duplicate = inTransaction(this, () => {
      if (this.db.prepare("SELECT 1 AS here FROM stock_transfers WHERE id = ?").get(input.requestId)) return true;
      const lines = this.checkedTransferLines(input.lines);
      const number = allocateNumberInRange(this, "stockTransfer");
      const nowIso = new Date().toISOString();
      const workstation = this.db.prepare("SELECT workstation_code FROM workstations WHERE id = ?").get(text(input.workstationId)) as Row | undefined;
      const store = direction === "TO_SHOWROOM" ? requiredStore(input.storeLocationId) : null;
      this.db
        .prepare(
          `INSERT INTO stock_transfers (id, transfer_number, direction, status, revision, business_date, remarks, sent_by, sent_at, workstation_code, store_location_id)
           VALUES (?, ?, ?, 'SENT', 1, ?, ?, ?, ?, ?, ?)`
        )
        .run(input.requestId, number, direction, input.businessDate, text(input.remarks).trim() || null, sentBy, nowIso, workstation ? text(workstation.workstation_code) : null, store);
      this.sendTransferLines(input.requestId, 1, direction, store, lines, sentBy, nowIso);
      return false;
    });
    return { transfer: this.getStockTransfer(input.requestId), duplicate };
  },

  /** Replaces a sent transfer's lines: the old ones are put back, the new ones sent, under the next revision. */
  editStockTransfer(
    this: SqliteDatabase,
    input: { transferId: string; revision: number; lines: readonly StockTransferLineInput[]; editedBy: string; storeLocationId: string }
  ): StockTransfer {
    const by = requiredWho(input.editedBy);
    inTransaction(this, () => {
      const transfer = this.openTransfer(input.transferId, input.revision);
      const lines = this.checkedTransferLines(input.lines);
      const nowIso = new Date().toISOString();
      this.reverseTransferLines(transfer, by, nowIso);
      const next = transfer.revision + 1;
      this.db.prepare("UPDATE stock_transfers SET revision = ?, edited_by = ?, edited_at = ? WHERE id = ?").run(next, by, nowIso, transfer.id);
      const store = transfer.direction === "TO_SHOWROOM" ? this.transferStore(transfer.id, input.storeLocationId) : null;
      this.sendTransferLines(transfer.id, next, transfer.direction, store, lines, by, nowIso);
    });
    return this.getStockTransfer(input.transferId);
  },

  /** Cancels a sent transfer: every line put back where it came from. */
  cancelStockTransfer(this: SqliteDatabase, input: { transferId: string; revision: number; reason: string; cancelledBy: string }): StockTransfer {
    const by = requiredWho(input.cancelledBy);
    const reason = text(input.reason).trim();
    if (!reason) throw new StockTransferRefused("Give a reason for cancelling. Every computer shows it.");
    inTransaction(this, () => {
      const transfer = this.openTransfer(input.transferId, input.revision);
      const nowIso = new Date().toISOString();
      this.reverseTransferLines(transfer, by, nowIso);
      this.db
        .prepare("UPDATE stock_transfers SET status = 'CANCELLED', cancelled_by = ?, cancelled_at = ?, cancel_reason = ? WHERE id = ?")
        .run(by, nowIso, reason, transfer.id);
    });
    return this.getStockTransfer(input.transferId);
  },

  /** Receives a sent transfer: every current line counted once, short ones left in transit, extra ones flagged. */
  receiveStockTransfer(
    this: SqliteDatabase,
    input: { transferId: string; revision: number; counts: ReadonlyArray<{ lineId: string; cartons: number }>; receivedBy: string; storeLocationId: string }
  ): StockTransfer {
    const by = requiredWho(input.receivedBy);
    inTransaction(this, () => {
      const transfer = this.openTransfer(input.transferId, input.revision);
      const counts = checkedCounts(transfer, input.counts);
      const nowIso = new Date().toISOString();
      const store = transfer.direction === "TO_FACTORY" ? this.transferStore(transfer.id, input.storeLocationId) : null;
      for (const line of transfer.lines) {
        const received = counts.get(line.id) ?? 0;
        this.recordTransferMoves(transfer, line, receiveMoves(transfer.direction, line.cartonsSent, received), store, by, nowIso);
        this.db.prepare("UPDATE stock_transfer_lines SET cartons_received = ? WHERE id = ?").run(received, line.id);
      }
      this.db.prepare("UPDATE stock_transfers SET status = 'RECEIVED', received_by = ?, received_at = ? WHERE id = ?").run(by, nowIso, transfer.id);
    });
    return this.getStockTransfer(input.transferId);
  },

  /** Settles one received line's short cartons as the owner decided. */
  settleStockTransferLine(this: SqliteDatabase, input: { transferId: string; lineId: string; settlement: string; settledBy: string }): StockTransfer {
    const by = requiredWho(input.settledBy);
    if (!isTransferSettlement(input.settlement)) throw new StockTransferRefused("Choose what happened to the short cartons.");
    const settlement = input.settlement;
    inTransaction(this, () => {
      const transfer = this.getStockTransfer(input.transferId);
      const line = transfer.lines.find((candidate) => candidate.id === input.lineId);
      if (transfer.status !== STOCK_TRANSFER_STATUS.RECEIVED || line === undefined) throw new StockTransferRefused("Only a received transfer's line can be settled.");
      if (line.short === 0) throw new StockTransferRefused("This line is not short. There is nothing to settle.");
      if (line.settlement !== null) throw new StockTransferRefused("This line was already settled.");
      const nowIso = new Date().toISOString();
      const store = this.transferStore(transfer.id, null);
      this.recordTransferMoves(transfer, line, settleMoves(transfer.direction, line.short, settlement), store, by, nowIso);
      this.db.prepare("UPDATE stock_transfer_lines SET settlement = ?, settled_by = ?, settled_at = ? WHERE id = ?").run(settlement, by, nowIso, line.id);
    });
    return this.getStockTransfer(input.transferId);
  },

  /** One transfer with its current lines. */
  getStockTransfer(this: SqliteDatabase, transferId: string): StockTransfer {
    const row = this.db.prepare("SELECT * FROM stock_transfers WHERE id = ?").get(text(transferId)) as Row | undefined;
    if (!row) throw new StockTransferRefused("That transfer is not on this computer.");
    const lines = (
      this.db.prepare("SELECT * FROM stock_transfer_lines WHERE transfer_id = ? AND revision = ? ORDER BY line_no").all(row.id as string, Number(row.revision)) as Row[]
    ).map(toLine);
    return toTransfer(row, lines);
  },

  /** The transfers, newest first, a page at a time, optionally one status only. */
  listStockTransfers(this: SqliteDatabase, input: { page?: number; pageSize?: number; status?: string | null } = {}): StockTransferPage {
    const pageSize = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.trunc(Number(input.pageSize) || 20)));
    const status = Object.values(STOCK_TRANSFER_STATUS).find((known) => known === input.status) ?? null;
    const where = status === null ? "" : "WHERE status = ?";
    const params = status === null ? [] : [status];
    const total = Number((this.db.prepare(`SELECT COUNT(1) AS n FROM stock_transfers ${where}`).get(...params) as { n: number }).n);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pages, Math.max(1, Math.trunc(Number(input.page) || 1)));
    const ids = this.db
      .prepare(`SELECT id FROM stock_transfers ${where} ORDER BY sent_at DESC, transfer_number DESC LIMIT ? OFFSET ?`)
      .all(...params, pageSize, (page - 1) * pageSize) as Row[];
    return { transfers: ids.map((row) => this.getStockTransfer(text(row.id))), total, page, pages };
  },

  /** @internal The lines as products, each once, each with whole cartons. Call inside the transaction. */
  checkedTransferLines(this: SqliteDatabase, lines: readonly StockTransferLineInput[]): CheckedLine[] {
    if (!Array.isArray(lines) || lines.length === 0) throw new StockTransferRefused("Enter at least one line.");
    if (lines.length > STOCK_TRANSFER_MAX_LINES) throw new StockTransferRefused(`One transfer may hold at most ${STOCK_TRANSFER_MAX_LINES} lines.`);
    const seen = new Set<string>();
    return lines.map((line) => {
      const problem = transferCartonsProblem(Number(line.cartons));
      if (problem) throw new StockTransferRefused(problem);
      const variant = this.transferVariant(line.articleSizeId, line.color);
      if (seen.has(variant.id)) throw new StockTransferRefused(`${variant.article} ${variant.size} ${variant.color} is entered twice. Enter each colour and size once.`);
      seen.add(variant.id);
      return { variantId: variant.id, article: variant.article, size: variant.size, color: variant.color, cartons: Number(line.cartons) };
    });
  },

  /** @internal The product a line names, as Stock Adjustment finds it, refused in a transfer's words. */
  transferVariant(this: SqliteDatabase, articleSizeId: string, color: string): { id: string; article: string; size: string; color: string } {
    try {
      return this.adjustableVariant(articleSizeId, color);
    } catch (error) {
      if (error instanceof CartonAdjustmentRefused) throw new StockTransferRefused(error.message);
      throw error;
    }
  },

  /** @internal A transfer that may still change: sent, and at the revision the screen showed. */
  openTransfer(this: SqliteDatabase, transferId: string, revision: number): StockTransfer {
    const transfer = this.getStockTransfer(transferId);
    if (transfer.status === STOCK_TRANSFER_STATUS.RECEIVED) throw new StockTransferRefused(`${transfer.code} has been received. It can no longer change.`);
    if (transfer.status === STOCK_TRANSFER_STATUS.CANCELLED) throw new StockTransferRefused(`${transfer.code} was cancelled.`);
    if (transfer.revision !== Number(revision)) throw new StockTransferRefused(`${transfer.code} was changed since this screen showed it. Open it again. Nothing was changed.`);
    return transfer;
  },

  /** @internal The factory store a transfer moves; the first one to touch it sets it. */
  transferStore(this: SqliteDatabase, transferId: string, storeLocationId: string | null): string {
    const row = this.db.prepare("SELECT store_location_id FROM stock_transfers WHERE id = ?").get(transferId) as Row | undefined;
    const kept = text(row?.store_location_id).trim();
    if (kept) return kept;
    const store = requiredStore(storeLocationId);
    this.db.prepare("UPDATE stock_transfers SET store_location_id = ? WHERE id = ?").run(store, transferId);
    return store;
  },

  /** @internal Writes a revision's lines and sends each. Call inside the transaction. */
  sendTransferLines(
    this: SqliteDatabase,
    transferId: string,
    revision: number,
    direction: StockTransferDirection,
    store: string | null,
    lines: readonly CheckedLine[],
    by: string,
    nowIso: string
  ): void {
    const transfer = { id: transferId, direction };
    lines.forEach((line, index) => {
      const lineId = crypto.randomUUID();
      this.db
        .prepare(
          `INSERT INTO stock_transfer_lines (id, transfer_id, revision, line_no, product_variant_id, article, size, color, cartons_sent)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(lineId, transferId, revision, index + 1, line.variantId, line.article, line.size, line.color, line.cartons);
      const named = { id: lineId, variantId: line.variantId, article: line.article, size: line.size, color: line.color };
      this.recordTransferMoves(transfer, named, sendMoves(direction, line.cartons), store, by, nowIso);
    });
  },

  /** @internal Puts back every current line of a sent transfer. Call inside the transaction. */
  reverseTransferLines(this: SqliteDatabase, transfer: StockTransfer, by: string, nowIso: string): void {
    const store = transfer.direction === "TO_SHOWROOM" ? this.transferStore(transfer.id, null) : null;
    for (const line of transfer.lines) {
      this.recordTransferMoves(transfer, line, reverseMoves(transfer.direction, line.cartonsSent), store, by, nowIso);
    }
  },

  /** @internal Records one step's movements for a line. A movement that would go below zero refuses the whole write. */
  recordTransferMoves(
    this: SqliteDatabase,
    transfer: { id: string; direction: StockTransferDirection },
    line: { id: string; variantId: string; article: string; size: string; color: string },
    moves: readonly TransferMove[],
    store: string | null,
    by: string,
    nowIso: string
  ): void {
    for (const move of moves) {
      try {
        recordCartonStockMovement(this.db, {
          variantId: line.variantId,
          eventType: move.delta < 0 ? CARTON_STOCK_EVENT_TYPE.TRANSFER_OUT : CARTON_STOCK_EVENT_TYPE.TRANSFER_IN,
          cartons: Math.abs(move.delta),
          locationType: move.locationType,
          locationId: locationIdOf(move.locationType, store),
          createdBy: by,
          createdAt: nowIso,
          transfer: { transferId: transfer.id, lineId: line.id, step: move.step },
        });
      } catch (error) {
        if (error instanceof CartonStockWouldGoNegative) {
          throw new StockTransferRefused(`There are not enough cartons of ${line.article} ${line.size} ${line.color} to send. Nothing was changed.`);
        }
        throw error;
      }
    }
  },
};

/** Where a move's place is: the factory's store, the showroom, or the road between. */
function locationIdOf(locationType: string, store: string | null): string {
  if (locationType === TRANSIT_LOCATION_TYPE) return TRANSIT_LOCATION_ID;
  if (locationType === SITE_STOCK_LOCATION_TYPE.SHOWROOM) return SHOWROOM_LOCATION_ID;
  return requiredStore(store);
}

function requiredStore(storeLocationId: string | null | undefined): string {
  const store = text(storeLocationId).trim();
  if (!store) throw new StockTransferRefused("This computer has no store set up, so it cannot hold carton stock.");
  return store;
}

function requiredWho(who: string): string {
  const name = text(who).trim();
  if (!name) throw new StockTransferRefused("This transfer must name who made the change.");
  return name;
}

/** Every current line counted exactly once, in whole cartons, zero allowed. */
function checkedCounts(transfer: StockTransfer, counts: ReadonlyArray<{ lineId: string; cartons: number }>): Map<string, number> {
  const known = new Set(transfer.lines.map((line) => line.id));
  const counted = new Map<string, number>();
  for (const count of Array.isArray(counts) ? counts : []) {
    if (!known.has(count.lineId) || counted.has(count.lineId)) throw new StockTransferRefused("Count each line of the transfer once.");
    const problem = transferCartonsProblem(Number(count.cartons), true);
    if (problem) throw new StockTransferRefused(problem);
    counted.set(count.lineId, Number(count.cartons));
  }
  if (counted.size !== known.size) throw new StockTransferRefused("Count every line before receiving. Enter 0 for a line that did not arrive.");
  return counted;
}

export type StockTransferMethods = typeof stockTransferMethods;
