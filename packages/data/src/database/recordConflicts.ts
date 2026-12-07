// THIS COMPUTER'S COPY OF THE CLOUD'S CONFLICTS (docs/57 §6.1, docs/62 Stage 3a, local 136, cloud 054).
//
// The cloud keeps every refused change (record_conflicts, append-only). This computer keeps a copy, so a person sees
// their own open conflicts on any computer they sign in to, and an administrator sees every open one. This module is
// the only writer of the local table:
//
//   WRITE  saveReceivedRecordConflict   a conflict the cloud sent. Saving the same one again changes nothing.
//   WRITE  resolveRecordConflict        how it was settled, once. Settling it again the same way changes nothing.
//   READ   openRecordConflictsFor       one person's open conflicts, oldest first (their inbox)
//   READ   openRecordConflicts          every open conflict (an administrator's list)
//
// installConflictGuards (called on every opening) adds the two rules the table cannot hold itself: a conflict is never
// deleted, and only its settlement is ever written, once.
//
// Nothing calls the writes yet: the cloud keeps no conflict until Stage 3b. Nothing here decides who may write.
// These methods are merged onto SqliteDatabase (see sqliteDatabase.ts, "Feature modules").

import {
  CONFLICT_RESOLUTION, isChangeId, isConflictReason, isConflictResolution,
  type ConflictReason, type ConflictResolution,
} from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import type { CaptureHandle } from "./masterCapture.js";

type Row = Record<string, unknown>;

/** Refused in words: a conflict that does not match what this computer already holds, or cannot be stored. */
export class RecordConflictRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecordConflictRefused";
  }
}

/** A conflict as the cloud sends it. Bodies are the records' bodies, as the log carries them. */
export interface ReceivedRecordConflict {
  readonly conflictId: number;
  readonly changeId: string;
  readonly aggregateType: string;
  readonly recordId: string;
  readonly reason: ConflictReason;
  readonly baseRevision: number;
  readonly currentRevision: number | null;
  readonly attemptedBody: unknown;
  readonly currentBody: unknown;
  readonly personId: string | null;
  readonly deviceId: string;
  readonly permissionVersion: number | null;
  readonly detail: string | null;
  readonly detectedAt: string;
}

export interface RecordConflictSettlement {
  readonly conflictId: number;
  readonly outcome: ConflictResolution;
  readonly resolvedByPerson: string;
  /** The new change made on the latest revision. Required for REDONE, absent for DROPPED. */
  readonly redoChangeId: string | null;
  readonly resolvedAt: string;
}

export interface RecordConflict extends ReceivedRecordConflict {
  readonly receivedAt: string;
  readonly resolution: ConflictResolution | null;
  readonly resolvedByPerson: string | null;
  readonly redoChangeId: string | null;
  readonly resolvedAt: string | null;
}

const COLUMNS = `conflict_id, change_id, aggregate_type, record_id, reason, base_revision, current_revision, attempted_body_json,
  current_body_json, person_id, device_id, permission_version, detail, detected_at, received_at, resolution, resolved_by_person,
  redo_change_id, resolved_at`;

const GUARD_DELETE = "trg_record_conflicts_never_deleted";
const GUARD_UPDATE = "trg_record_conflicts_settled_once";

/**
 * Installs the table's two guards, if the table exists (local 136 onwards). Idempotent. A conflict cannot be deleted,
 * and an update may only settle an open conflict: every column it already has stays as it is.
 */
export function installConflictGuards(db: CaptureHandle): void {
  const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'record_conflicts'").get();
  if (exists === undefined) return;
  db.exec(`CREATE TRIGGER IF NOT EXISTS ${GUARD_DELETE} BEFORE DELETE ON record_conflicts
    BEGIN SELECT RAISE(ABORT, 'record_conflicts keeps every conflict: a conflict is settled, never deleted'); END`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS ${GUARD_UPDATE} BEFORE UPDATE ON record_conflicts
    WHEN OLD.resolution IS NOT NULL
      OR NEW.conflict_id IS NOT OLD.conflict_id OR NEW.change_id IS NOT OLD.change_id OR NEW.aggregate_type IS NOT OLD.aggregate_type
      OR NEW.record_id IS NOT OLD.record_id OR NEW.reason IS NOT OLD.reason OR NEW.base_revision IS NOT OLD.base_revision
      OR NEW.current_revision IS NOT OLD.current_revision OR NEW.attempted_body_json IS NOT OLD.attempted_body_json
      OR NEW.current_body_json IS NOT OLD.current_body_json OR NEW.person_id IS NOT OLD.person_id OR NEW.device_id IS NOT OLD.device_id
      OR NEW.permission_version IS NOT OLD.permission_version OR NEW.detail IS NOT OLD.detail OR NEW.detected_at IS NOT OLD.detected_at
      OR NEW.received_at IS NOT OLD.received_at
    BEGIN SELECT RAISE(ABORT, 'record_conflicts: only an open conflict may be settled, once, and nothing else changes'); END`);
}

function receivedProblem(conflict: ReceivedRecordConflict): string | null {
  if (!Number.isSafeInteger(conflict.conflictId) || conflict.conflictId <= 0) return "The conflict has no valid id.";
  if (!isChangeId(conflict.changeId)) return "The conflict's change id is not a change id.";
  if (conflict.aggregateType.trim() === "" || conflict.recordId.trim() === "") return "The conflict does not name its record.";
  if (!isConflictReason(conflict.reason)) return `"${String(conflict.reason)}" is not a reason for a conflict.`;
  if (!Number.isSafeInteger(conflict.baseRevision) || conflict.baseRevision < 0) return "The conflict's base revision is not valid.";
  if (conflict.attemptedBody === undefined) return "The conflict does not carry the change that was refused.";
  if (conflict.deviceId.trim() === "") return "The conflict does not name the computer it came from.";
  return null;
}

/** The comparable part of a conflict: what this computer would store for it, before receivedAt. */
const storedShape = (conflict: ReceivedRecordConflict): unknown[] => [
  conflict.conflictId, conflict.changeId, conflict.aggregateType, conflict.recordId, conflict.reason, conflict.baseRevision,
  conflict.currentRevision, JSON.stringify(conflict.attemptedBody), conflict.currentBody === null || conflict.currentBody === undefined ? null : JSON.stringify(conflict.currentBody),
  conflict.personId, conflict.deviceId, conflict.permissionVersion, conflict.detail, conflict.detectedAt,
];

function fromRow(row: Row): RecordConflict {
  const text = (value: unknown): string | null => (value === null ? null : String(value));
  const int = (value: unknown): number | null => (value === null ? null : Number(value));
  return {
    conflictId: Number(row.conflict_id), changeId: String(row.change_id), aggregateType: String(row.aggregate_type),
    recordId: String(row.record_id), reason: String(row.reason) as ConflictReason, baseRevision: Number(row.base_revision),
    currentRevision: int(row.current_revision), attemptedBody: JSON.parse(String(row.attempted_body_json)) as unknown,
    currentBody: row.current_body_json === null ? null : (JSON.parse(String(row.current_body_json)) as unknown),
    personId: text(row.person_id), deviceId: String(row.device_id), permissionVersion: int(row.permission_version),
    detail: text(row.detail), detectedAt: String(row.detected_at), receivedAt: String(row.received_at),
    resolution: row.resolution === null ? null : (String(row.resolution) as ConflictResolution),
    resolvedByPerson: text(row.resolved_by_person), redoChangeId: text(row.redo_change_id), resolvedAt: text(row.resolved_at),
  };
}

function settlementProblem(settlement: RecordConflictSettlement): string | null {
  if (!isConflictResolution(settlement.outcome)) return `"${String(settlement.outcome)}" is not a way to settle a conflict.`;
  if (settlement.resolvedByPerson.trim() === "") return "Settling a conflict needs the person who settled it.";
  const redone = settlement.outcome === CONFLICT_RESOLUTION.REDONE;
  if (redone && !isChangeId(settlement.redoChangeId)) return "A conflict made again needs the id of the new change.";
  if (!redone && settlement.redoChangeId !== null) return "A dropped conflict has no new change.";
  return null;
}

export const recordConflictMethods = {
  /** Saves a conflict the cloud sent. The same conflict again changes nothing. A different one under its id is refused. */
  saveReceivedRecordConflict(this: SqliteDatabase, conflict: ReceivedRecordConflict, receivedAt: string): { saved: boolean } {
    const problem = receivedProblem(conflict);
    if (problem !== null) throw new RecordConflictRefused(problem);
    const shape = storedShape(conflict);
    const inserted = this.db
      .prepare(`INSERT INTO record_conflicts (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL)
                ON CONFLICT DO NOTHING`)
      .run(...(shape as Array<string | number | null>), receivedAt);
    if (Number(inserted.changes) === 1) return { saved: true };
    const existing = this.db.prepare(`SELECT ${COLUMNS} FROM record_conflicts WHERE conflict_id = ? OR change_id = ?`).all(conflict.conflictId, conflict.changeId) as Row[];
    const same = existing.length === 1 && JSON.stringify(storedShape(fromRow(existing[0] as Row))) === JSON.stringify(shape);
    if (!same) throw new RecordConflictRefused(`Conflict ${String(conflict.conflictId)} does not match the one this computer already holds.`);
    return { saved: false };
  },

  /** Records how a conflict was settled. The same settlement again changes nothing. A different one is refused. */
  resolveRecordConflict(this: SqliteDatabase, settlement: RecordConflictSettlement): { changed: boolean } {
    const problem = settlementProblem(settlement);
    if (problem !== null) throw new RecordConflictRefused(problem);
    const updated = this.db
      .prepare("UPDATE record_conflicts SET resolution = ?, resolved_by_person = ?, redo_change_id = ?, resolved_at = ? WHERE conflict_id = ? AND resolution IS NULL")
      .run(settlement.outcome, settlement.resolvedByPerson, settlement.redoChangeId, settlement.resolvedAt, settlement.conflictId);
    if (Number(updated.changes) === 1) return { changed: true };
    const row = this.db.prepare(`SELECT ${COLUMNS} FROM record_conflicts WHERE conflict_id = ?`).get(settlement.conflictId) as Row | undefined;
    if (row === undefined) throw new RecordConflictRefused(`This computer holds no conflict ${String(settlement.conflictId)}.`);
    const held = fromRow(row);
    const same = held.resolution === settlement.outcome && held.resolvedByPerson === settlement.resolvedByPerson && held.redoChangeId === settlement.redoChangeId;
    if (!same) throw new RecordConflictRefused(`Conflict ${String(settlement.conflictId)} was already settled another way.`);
    return { changed: false };
  },

  /** One person's open conflicts, oldest first: their Conflicts inbox. */
  openRecordConflictsFor(this: SqliteDatabase, personId: string): RecordConflict[] {
    return (this.db.prepare(`SELECT ${COLUMNS} FROM record_conflicts WHERE person_id = ? AND resolution IS NULL ORDER BY conflict_id`).all(personId) as Row[]).map(fromRow);
  },

  /** Every open conflict, oldest first: what an administrator sees. */
  openRecordConflicts(this: SqliteDatabase): RecordConflict[] {
    return (this.db.prepare(`SELECT ${COLUMNS} FROM record_conflicts WHERE resolution IS NULL ORDER BY conflict_id`).all() as Row[]).map(fromRow);
  },
};

export type RecordConflictMethods = typeof recordConflictMethods;
