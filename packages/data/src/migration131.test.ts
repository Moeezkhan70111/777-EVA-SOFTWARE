// MIGRATION 131 SENDS THE CASH VOUCHERS AGAIN, ONCE (owner, 2 Dec 2026: PC3's customer balances missed two vouchers).
//
// A database at 130 is upgraded exactly as a release would upgrade it. On the computer that holds ACCOUNTS, every cash
// voucher the cloud already has is marked to go again under the epoch held now; a voucher the cloud never had (test
// data from before going live) is not. A computer that does not hold ACCOUNTS marks nothing.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { dropCaptureTriggers } from "./database/masterCapture.js";

const SCHEMA = path.resolve(import.meta.dirname, "../src/local-schema.sql");
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../migrations/sqlite");
const NOW = "2026-12-02T00:00:00.000Z";

function migrationsUpTo(dir: string, last: number): string {
  const folder = path.join(dir, `migrations-${last}`);
  if (fs.existsSync(folder)) return folder;
  fs.mkdirSync(folder);
  for (const file of fs.readdirSync(MIGRATIONS)) {
    if (file.endsWith(".up.sql") && Number(file.slice(0, 3)) <= last) fs.copyFileSync(path.join(MIGRATIONS, file), path.join(folder, file));
  }
  return folder;
}

/** A database at 130: two vouchers the cloud has (sent from here), one it never had, and the ACCOUNTS lease here or not. */
function seed130(dbPath: string, migrationsDir: string, holdsAccounts: boolean): void {
  const db = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir });
  dropCaptureTriggers(db.db);
  const run = (sql: string, ...params: Array<string | number>) => db.db.prepare(sql).run(...params);
  run("PRAGMA foreign_keys = OFF");
  run("INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at) VALUES ('device.id', 'dev-pc1', ?)", NOW);
  run(
    `INSERT INTO sync_domain_leases (domain, holder_device_id, holder_label, epoch, barrier_seq, granted_at, project_key, fetched_at)
     VALUES ('ACCOUNTS', ?, 'PC 1', 3, 0, ?, 'https://example.supabase.co', ?)`,
    holdsAccounts ? "dev-pc1" : "dev-other", NOW, NOW
  );
  for (const [id, number] of [["cv-sent-1", 200006], ["cv-sent-2", 200007], ["cv-test", 5]] as const) {
    run("INSERT INTO cash_vouchers (id, voucher_number, party_id, voucher_date, description, created_at, updated_at) VALUES (?, ?, 'party-1', '2026-11-19', '', ?, ?)", id, number, NOW, NOW);
  }
  run("INSERT INTO sync_record_revisions (aggregate_type, record_id, revision) VALUES ('CASH_VOUCHER', 'cv-sent-1', 2), ('CASH_VOUCHER', 'cv-sent-2', 3)");
  run("DELETE FROM sync_dirty_records");
  db.close();
}

const marks = (db: SqliteDatabase): Array<{ id: string; epoch: number }> =>
  (db.db.prepare("SELECT record_id AS id, lease_epoch AS epoch FROM sync_dirty_records WHERE aggregate_type = 'CASH_VOUCHER' ORDER BY record_id").all() as Array<Record<string, unknown>>)
    .map((row) => ({ id: String(row.id), epoch: Number(row.epoch) }));

for (const holdsAccounts of [true, false]) {
  test(`131 marks every cash voucher the cloud has, and no test voucher, ${holdsAccounts ? "where ACCOUNTS is held" : "and nothing where ACCOUNTS is not held"}`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-131-"));
    try {
      const dbPath = path.join(dir, "pc.db");
      seed130(dbPath, migrationsUpTo(dir, 130), holdsAccounts);
      const db = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir: migrationsUpTo(dir, 131) });
      try {
        assert.deepEqual(marks(db), holdsAccounts ? [{ id: "cv-sent-1", epoch: 3 }, { id: "cv-sent-2", epoch: 3 }] : []);
      } finally {
        db.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
