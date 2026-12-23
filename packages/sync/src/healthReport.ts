// What this computer tells the cloud about its own sync health, and when (cloud migration 014).
//
// ONE ROW PER COMPUTER, AND NOT EVERY PASS. The cloud keeps one row per computer, overwritten. This
// computer sends a report only when it differs from the last one it sent, or as a keepalive once
// the last one is 15 minutes old -- about 96 calls a day when nothing is wrong, instead of one per
// pass. A row whose reported_at goes hours stale then says "this computer is off or offline".

import { describeWaiting, type WaitingSummary } from "./waiting.js";
import type { SignedInAccount, SyncHealthReport } from "./supabaseTransport.js";
import { asRow, type SyncSqlHandle } from "./sqlPort.js";
import { outboxSummary } from "./outboxQueue.js";

export const HEALTH_KEEPALIVE_MS = 15 * 60 * 1000;

/** Waits shown in the report, oldest first. The cloud keeps at most this many too. */
const SAMPLE_SIZE = 5;

/** Master-data changes made without a lease epoch: only the backfill will send them. */
export function unsentMarkCount(sql: SyncSqlHandle): number {
  try {
    return Number(asRow(sql.prepare("SELECT COUNT(*) AS n FROM sync_dirty_records WHERE lease_epoch IS NULL").get())?.n ?? 0);
  } catch {
    return 0; // before migration 094
  }
}

/**
 * Changes this computer still has to send (cloud 068): queued rows a transport can carry, due now or waiting out a
 * backoff, rows being sent, and marked records not yet built into the queue. Rows no transport can carry yet are
 * left out: they never go, so they must not keep a lease here forever. The cloud refuses to move a lease off this
 * computer while this is above zero, because a takeover would park them in the dead letters.
 */
export function outboxPendingCount(sql: SyncSqlHandle, pushableTypes: readonly string[], nowIso: string): number {
  const queue = outboxSummary(sql, { pushableTypes, nowIso });
  let marked = 0;
  try {
    marked = Number(asRow(sql.prepare("SELECT COUNT(*) AS n FROM sync_dirty_records WHERE lease_epoch IS NOT NULL").get())?.n ?? 0);
  } catch {
    marked = 0; // before migration 094
  }
  return queue.pushableNow + queue.pushableWaiting + queue.counts.IN_FLIGHT + marked;
}

/** The most accounts a report names; the cloud keeps no more (061). */
const MOST_SIGNED_IN = 20;

export function buildHealthReport(
  summary: WaitingSummary,
  deadLetters: number,
  unsentMarks: number,
  signedIn: readonly SignedInAccount[] = [],
  outboxPending?: number
): SyncHealthReport {
  // Only waits worth reporting go in the sample: an under-an-hour wait is ordinary ordering lag.
  const worth = summary.entries.filter((entry) => entry.tier !== "WAITING");
  return {
    ...(outboxPending === undefined ? {} : { outboxPending }),
    waiting: summary.waiting,
    stuck: summary.stuck,
    stale: summary.stale,
    oldestWaitingSince: summary.oldestSince,
    sample: worth.slice(0, SAMPLE_SIZE).map((entry) => ({ ...describeWaiting(entry), since: entry.since })),
    deadLetters,
    unsentMarks,
    signedIn: fitScreens(signedIn.slice(0, MOST_SIGNED_IN), worth.length),
  };
}

/**
 * The size every cloud accepts: 014 refuses a report over 8 KB, and a computer may report to one
 * before 061 is applied. A refused report would hide this computer's waits, which matter more than
 * the screens, so screens give way: the other accounts' first, then the one on screen's.
 */
export const REPORT_SAFE_BYTES = 7500;

function fitScreens(accounts: readonly SignedInAccount[], sampleCount: number): SignedInAccount[] {
  // The rest of the report is small and bounded: counts, a date and up to five short waits.
  const budget = REPORT_SAFE_BYTES - 300 - sampleCount * 700;
  const size = (list: readonly SignedInAccount[]) => JSON.stringify(list).length;
  const withoutScreens = ({ screens: _dropped, ...account }: SignedInAccount): SignedInAccount => account;
  if (size(accounts) <= budget) return [...accounts];
  const activeOnly = accounts.map((account) => (account.active ? account : withoutScreens(account)));
  if (size(activeOnly) <= budget) return activeOnly;
  return accounts.map(withoutScreens);
}

export interface LastReport {
  readonly report: SyncHealthReport;
  readonly sentAtMs: number;
}

/** True when this report says something new, or the last one is old enough to need a keepalive. */
export function shouldReport(last: LastReport | null, report: SyncHealthReport, nowMs: number): boolean {
  if (last === null) return true;
  if (nowMs - last.sentAtMs >= HEALTH_KEEPALIVE_MS) return true;
  return JSON.stringify(last.report) !== JSON.stringify(report);
}
