// Screens hidden on each computer, set from PC1 (cloud migration 062).
//
// The cloud holds one list per computer and names the one computer per factory allowed to change
// them. Every computer reads its own list after each pass and keeps it here, so it hides the same
// pages offline as online. PC1 reads every list to show and change them.

import { asRow, type SyncSqlHandle } from "./sqlPort.js";
import { readSyncSetting, writeSyncSetting } from "./pullCursor.js";

/** A route id as the app names its screens. */
export const SCREEN_ID = /^[a-z0-9-]{1,60}$/;

/** The most screens one list holds; the cloud keeps no more. */
export const MOST_HIDDEN_SCREENS = 100;

export interface ScreenPolicy {
  readonly deviceId: string;
  readonly hiddenScreens: string[];
  readonly changedAt: string;
}

export interface ScreenPolicies {
  /** The computer allowed to change the lists, or null while the owner has named none. */
  readonly controllerDeviceId: string | null;
  readonly policies: ScreenPolicy[];
}

/** A list of route ids, or null when it is not one. */
export function readScreenList(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MOST_HIDDEN_SCREENS) return null;
  if (!value.every((screen): screen is string => typeof screen === "string" && SCREEN_ID.test(screen))) return null;
  return [...new Set(value)].sort();
}

/** One device_screen_policies row, validated, or null. */
export function readScreenPolicy(value: unknown): ScreenPolicy | null {
  const row = asRow(value);
  if (row === null || typeof row.device_id !== "string" || typeof row.changed_at !== "string") return null;
  const hiddenScreens = readScreenList(row.hidden_screens);
  return hiddenScreens === null ? null : { deviceId: row.device_id, hiddenScreens, changedAt: row.changed_at };
}

/** Where this computer keeps its own list (sync settings: per computer, never replicated). */
export const HIDDEN_SCREENS_SETTING_KEY = "sync.screens.hidden";

/** Keeps this computer's list. Returns true when it differs from the one kept before. */
export function keepHiddenScreens(sql: SyncSqlHandle, screens: readonly string[]): boolean {
  const next = JSON.stringify([...screens].sort());
  if (readSyncSetting(sql, HIDDEN_SCREENS_SETTING_KEY) === next) return false;
  writeSyncSetting(sql, HIDDEN_SCREENS_SETTING_KEY, next);
  return true;
}

/** This computer's kept list; empty before the first pass that read one, or when it is unreadable. */
export function keptHiddenScreens(sql: SyncSqlHandle): string[] {
  const raw = readSyncSetting(sql, HIDDEN_SCREENS_SETTING_KEY);
  if (raw === null) return [];
  try {
    return readScreenList(JSON.parse(raw)) ?? [];
  } catch {
    return [];
  }
}
