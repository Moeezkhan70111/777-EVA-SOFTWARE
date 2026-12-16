import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { DEFAULT_SITE_ID, keepDeviceSite, keptDeviceSite, readDeviceSite } from "./deviceSites.js";
import type { SyncSqlHandle } from "./sqlPort.js";

// EACH COMPUTER'S SITE (cloud 063). A row from the cloud is read strictly, and each computer keeps its
// own site locally so it knows it offline; a computer the cloud names no site for is a factory one.

function settings(): SyncSqlHandle {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`CREATE TABLE app_settings (
    setting_key TEXT PRIMARY KEY, setting_value TEXT, value_type TEXT, is_encrypted INTEGER,
    updated_by TEXT, updated_at TEXT)`);
  return raw as unknown as SyncSqlHandle;
}

test("a cloud row is read whole or refused", () => {
  const row = { device_id: "pc5", site_id: "SHOWROOM", changed_at: "2026-12-17T10:00:00Z" };
  assert.deepEqual(readDeviceSite(row), { deviceId: "pc5", siteId: "SHOWROOM", changedAt: row.changed_at });
  assert.equal(readDeviceSite({ ...row, site_id: "showroom" }), null);
  assert.equal(readDeviceSite({ ...row, site_id: "" }), null);
  assert.equal(readDeviceSite({ ...row, device_id: 5 }), null);
  assert.equal(readDeviceSite("SHOWROOM"), null);
});

test("a computer is a factory computer until a site is kept, and says when it changed", () => {
  const sql = settings();
  assert.equal(keptDeviceSite(sql), DEFAULT_SITE_ID);
  assert.equal(keepDeviceSite(sql, "SHOWROOM"), true);
  assert.equal(keepDeviceSite(sql, "SHOWROOM"), false);
  assert.equal(keptDeviceSite(sql), "SHOWROOM");
  assert.equal(keepDeviceSite(sql, "not a site"), false);
  assert.equal(keptDeviceSite(sql), "SHOWROOM");
  assert.equal(keepDeviceSite(sql, "FACTORY"), true);
  assert.equal(keptDeviceSite(sql), "FACTORY");
});
