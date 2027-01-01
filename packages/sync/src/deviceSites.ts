// Each computer's site, set from the controller (PC1) (cloud migration 071; docs/65).
//
// The cloud holds one row per computer whose site was set; a computer without one is a factory
// computer. Every computer reads the rows after each pass and keeps its own site here, so it knows
// its site offline too. PC1 reads every row to show and change them.

import { asRow, type SyncSqlHandle } from "./sqlPort.js";
import { readSyncSetting, writeSyncSetting } from "./pullCursor.js";

/** A site id as the cloud names it: FACTORY, SHOWROOM. */
export const SITE_ID = /^[A-Z][A-Z0-9_]{1,29}$/;

/** The site of a computer the cloud has no row for. */
export const DEFAULT_SITE_ID = "FACTORY";

export interface DeviceSite {
  readonly deviceId: string;
  readonly siteId: string;
  readonly changedAt: string;
}

/** One device_sites row, validated, or null. */
export function readDeviceSite(value: unknown): DeviceSite | null {
  const row = asRow(value);
  if (row === null || typeof row.device_id !== "string" || typeof row.changed_at !== "string") return null;
  if (typeof row.site_id !== "string" || !SITE_ID.test(row.site_id)) return null;
  return { deviceId: row.device_id, siteId: row.site_id, changedAt: row.changed_at };
}

/** Where this computer keeps its own site (sync settings: per computer, never replicated). */
export const SITE_SETTING_KEY = "sync.site";

/** Keeps this computer's site. Returns true when it differs from the one kept before. */
export function keepDeviceSite(sql: SyncSqlHandle, siteId: string): boolean {
  if (!SITE_ID.test(siteId)) return false;
  if (keptDeviceSite(sql) === siteId) return false;
  writeSyncSetting(sql, SITE_SETTING_KEY, siteId);
  return true;
}

/** This computer's kept site; the factory before the first pass that read one, or when unreadable. */
export function keptDeviceSite(sql: SyncSqlHandle): string {
  const raw = readSyncSetting(sql, SITE_SETTING_KEY);
  return raw !== null && SITE_ID.test(raw) ? raw : DEFAULT_SITE_ID;
}
