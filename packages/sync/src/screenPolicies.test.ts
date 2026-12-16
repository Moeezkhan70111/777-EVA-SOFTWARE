import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { MOST_HIDDEN_SCREENS, keepHiddenScreens, keptHiddenScreens, readScreenList, readScreenPolicy, HIDDEN_SCREENS_SETTING_KEY } from "./screenPolicies.js";
import type { SyncSqlHandle } from "./sqlPort.js";

// SCREENS HIDDEN FROM PC1 (cloud 062). A list from the cloud is read strictly, and each computer keeps
// its own list locally so it hides the same pages offline.

function settings(): SyncSqlHandle {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`CREATE TABLE app_settings (
    setting_key TEXT PRIMARY KEY, setting_value TEXT, value_type TEXT, is_encrypted INTEGER,
    updated_by TEXT, updated_at TEXT)`);
  return raw as unknown as SyncSqlHandle;
}

test("a screen list is route ids only, sorted, each once, and no longer than the cloud keeps", () => {
  assert.deepEqual(readScreenList(["salaries", "pictures", "salaries"]), ["pictures", "salaries"]);
  assert.deepEqual(readScreenList([]), []);
  assert.equal(readScreenList("pictures"), null);
  assert.equal(readScreenList(["Pictures"]), null);
  assert.equal(readScreenList(["../x"]), null);
  assert.equal(readScreenList([7]), null);
  assert.equal(readScreenList(Array.from({ length: MOST_HIDDEN_SCREENS + 1 }, (_, i) => `s${i}`)), null);
});

test("a cloud row with an unreadable list is refused whole", () => {
  const row = { device_id: "pc2", hidden_screens: ["pictures"], changed_at: "2026-12-16T10:00:00Z" };
  assert.deepEqual(readScreenPolicy(row), { deviceId: "pc2", hiddenScreens: ["pictures"], changedAt: row.changed_at });
  assert.equal(readScreenPolicy({ ...row, hidden_screens: ["BAD ID"] }), null);
  assert.equal(readScreenPolicy({ ...row, device_id: 5 }), null);
});

test("this computer keeps its list, says when it changed, and reads nothing it cannot trust", () => {
  const sql = settings();
  assert.deepEqual(keptHiddenScreens(sql), []);
  assert.equal(keepHiddenScreens(sql, ["salaries", "pictures"]), true);
  assert.equal(keepHiddenScreens(sql, ["pictures", "salaries"]), false);
  assert.deepEqual(keptHiddenScreens(sql), ["pictures", "salaries"]);
  assert.equal(keepHiddenScreens(sql, []), true);
  assert.deepEqual(keptHiddenScreens(sql), []);

  sql.prepare("UPDATE app_settings SET setting_value = ? WHERE setting_key = ?").run("{not json", HIDDEN_SCREENS_SETTING_KEY);
  assert.deepEqual(keptHiddenScreens(sql), []);
});
