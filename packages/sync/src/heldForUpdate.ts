// CHANGES KEPT UNTIL THIS COMPUTER IS UPDATED (local 132; owner, 2 Dec 2026: "i want so that even if my pc1 is on bigger
// version, the common changes like stock, customer balances and all should be same").
//
// Computers do not update at the same moment: PC1 may run a newer release than PC3 for days. What a newer release
// writes must still reach an older computer, as far as the older one can understand it, and the rest must not be lost:
//
//   APPLIED IN PART  a record with a part or a column this release does not have (a v0.6.18 cash voucher's claim
//                    lines, on v0.6.17). Every part this release has is written at once -- the voucher's lines and
//                    amounts, so its customers' balances are the same as on PC1 -- and the arrival is kept here.
//   NOT READABLE     a kind of record or movement this release does not know at all. Nothing is written, and it is
//                    kept here instead of being refused for good.
//
// Either way the pull's cursor moves on, so nothing behind it waits. Kept arrivals are replayed whenever this
// database's latest migration differs from the one they were kept under -- that is, after an update -- and once one
// applies whole it is let go. A replay of a record never writes over a newer change of the same record
// (leasedRecordContracts.ts), and every other arrival is insert-only, so replaying is always safe.

import { applyEnvelope, type ApplyOutcome } from "./applyEnvelope.js";
import type { SyncEnvelope } from "./contract.js";
import { asRow, type SyncSqlHandle } from "./sqlPort.js";

export interface HeldForUpdate {
  readonly seq: number;
  readonly envelope: SyncEnvelope;
  readonly reason: string;
  /** True when every part this release has was written; false when nothing could be. */
  readonly appliedInPart: boolean;
}

const tableHere = (sql: SyncSqlHandle, table: string): boolean =>
  asRow(sql.prepare("SELECT 1 AS here FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)) !== null;

/** Whether this database can keep arrivals (local 132). Before it, a newer release's arrival is refused as it always was. */
export const canHoldForUpdate = (sql: SyncSqlHandle): boolean => tableHere(sql, "sync_held_for_update");

/** This database's latest migration: what a kept arrival was kept under, and how an update shows. */
export function schemaMark(sql: SyncSqlHandle): string {
  if (!tableHere(sql, "schema_migrations")) return "";
  const row = asRow(sql.prepare("SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1").get());
  return row === null ? "" : String(row.version);
}

/** Keeps one arrival until this computer is updated. Kept again, it keeps the latest reason. */
export function holdForUpdate(sql: SyncSqlHandle, held: HeldForUpdate, nowIso: string): void {
  sql
    .prepare(
      `INSERT INTO sync_held_for_update (dedupe_key, seq, aggregate_type, aggregate_id, envelope_json, reason, applied_in_part, held_schema, held_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (dedupe_key) DO UPDATE SET reason = excluded.reason, applied_in_part = excluded.applied_in_part, held_schema = excluded.held_schema`
    )
    .run(
      held.envelope.dedupeKey, held.seq, held.envelope.aggregateType, held.envelope.aggregateId, JSON.stringify(held.envelope),
      held.reason, held.appliedInPart ? 1 : 0, schemaMark(sql), nowIso
    );
}

const letGo = (sql: SyncSqlHandle, dedupeKey: string): void => {
  sql.prepare("DELETE FROM sync_held_for_update WHERE dedupe_key = ?").run(dedupeKey);
};

/** How many arrivals this computer keeps for its update. */
export function heldForUpdateCount(sql: SyncSqlHandle): number {
  if (!canHoldForUpdate(sql)) return 0;
  const row = asRow(sql.prepare("SELECT COUNT(1) AS n FROM sync_held_for_update").get());
  return Number(row?.n ?? 0);
}

/** Kept arrivals, oldest log position first, as they came. */
export function heldForUpdate(sql: SyncSqlHandle, onlyOlderThanSchema: string | null = null): Array<HeldForUpdate & { heldAt: string }> {
  const rows = (onlyOlderThanSchema === null
    ? sql.prepare("SELECT * FROM sync_held_for_update ORDER BY seq").all()
    : sql.prepare("SELECT * FROM sync_held_for_update WHERE held_schema <> ? ORDER BY seq").all(onlyOlderThanSchema)) as unknown[];
  return rows.flatMap((raw) => {
    const row = asRow(raw);
    if (row === null) return [];
    return [{
      seq: Number(row.seq),
      envelope: JSON.parse(String(row.envelope_json)) as SyncEnvelope,
      reason: String(row.reason),
      appliedInPart: Number(row.applied_in_part) === 1,
      heldAt: String(row.held_at),
    }];
  });
}

export interface ReplayResult {
  /** Applied whole now, and let go. */
  readonly applied: number;
  /** Still newer than this release: kept, under this release's mark. */
  readonly stillHeld: number;
  /** Now readable but waiting for something else: returned to the caller to park. */
  readonly waiting: ReadonlyArray<{ seq: number; envelope: SyncEnvelope; reason: string }>;
  /** Now readable and refused for a reason of its own: let go, reported. */
  readonly refused: ReadonlyArray<{ seq: number; dedupeKey: string; reason: string }>;
  readonly appliedTypes: readonly string[];
}

/**
 * Replays the arrivals kept under another release (after an update). One that now applies whole is let go; one that is
 * still newer stays, marked with this release so it is not tried again until the next update.
 */
export function replayHeldForUpdate(sql: SyncSqlHandle, replicatedAt: string): ReplayResult {
  if (!canHoldForUpdate(sql)) return { applied: 0, stillHeld: 0, waiting: [], refused: [], appliedTypes: [] };
  const mark = schemaMark(sql);
  const result = { applied: 0, stillHeld: 0, waiting: [] as Array<{ seq: number; envelope: SyncEnvelope; reason: string }>, refused: [] as Array<{ seq: number; dedupeKey: string; reason: string }>, appliedTypes: new Set<string>() };
  for (const held of heldForUpdate(sql, mark)) {
    const outcome: ApplyOutcome = applyEnvelope(sql, held.envelope, replicatedAt, { replay: true });
    if (outcome.newerRelease !== undefined) {
      holdForUpdate(sql, { ...held, reason: outcome.newerRelease, appliedInPart: held.appliedInPart || outcome.status !== "REJECTED" }, replicatedAt);
      result.stillHeld += 1;
      continue;
    }
    letGo(sql, held.envelope.dedupeKey);
    if (outcome.status === "REJECTED" && outcome.permanent !== true) result.waiting.push({ seq: held.seq, envelope: held.envelope, reason: outcome.reason ?? "" });
    else if (outcome.status === "REJECTED") result.refused.push({ seq: held.seq, dedupeKey: held.envelope.dedupeKey, reason: outcome.reason ?? "" });
    else {
      result.applied += 1;
      result.appliedTypes.add(held.envelope.aggregateType);
    }
  }
  return { ...result, appliedTypes: [...result.appliedTypes] };
}
