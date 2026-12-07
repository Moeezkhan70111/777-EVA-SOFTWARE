// MIGRATION 135 VOIDS EVERY MANUAL PRODUCTION ENTRY, ONCE, AND LEAVES CARTON STOCK AS IT IS (owner, 7 Dec 2026).
//
// A database at 134 is upgraded exactly as a release would upgrade it. Every live entry is voided with a reason, an
// entry already voided keeps its own void, and not one carton movement is written. On the computer that holds
// CARTON_STOCK every entry the cloud already has is marked to go again under the epoch held now; a test entry the
// cloud never had is not. A computer that does not hold CARTON_STOCK voids its own copy and marks nothing.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { dropCaptureTriggers } from "./database/masterCapture.js";

const SCHEMA = path.resolve(import.meta.dirname, "../src/local-schema.sql");
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../migrations/sqlite");
const NOW = "2026-12-07T00:00:00.000Z";
const EARLIER_VOID = "2026-11-20T10:00:00.000Z";

function migrationsUpTo(dir: string, last: number): string {
  const folder = path.join(dir, `migrations-${last}`);
  if (fs.existsSync(folder)) return folder;
  fs.mkdirSync(folder);
  for (const file of fs.readdirSync(MIGRATIONS)) {
    if (file.endsWith(".up.sql") && Number(file.slice(0, 3)) <= last) fs.copyFileSync(path.join(MIGRATIONS, file), path.join(folder, file));
  }
  return folder;
}

const AFTER_ORDER = "2026-12-07T08:20:00.000Z";
const REASON_135 = "Removed on the owner's instruction, 7 Dec 2026: manual production is not paid in the Contractor Ledger. Carton stock left as it was.";

const ENTRIES = [
  { id: "me-sent-1", number: 200000, voidedAt: null, at: NOW },
  { id: "me-sent-2", number: 200001, voidedAt: null, at: NOW },
  { id: "me-test", number: 7, voidedAt: null, at: NOW },
  { id: "me-already-void", number: 200002, voidedAt: EARLIER_VOID, at: NOW },
  // Entered on PC1 after it installed v0.6.27, and received here while this computer was still on v0.6.26.
  { id: "me-after-order", number: 200013, voidedAt: null, at: AFTER_ORDER },
] as const;

/** A database at 134: entries the cloud has, a test one it never had, one already voided, their stock, and the lease. */
function seed134(dbPath: string, migrationsDir: string, holdsCartonStock: boolean): void {
  const db = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir });
  try {
    seedRows(db, holdsCartonStock);
  } finally {
    db.close();
  }
}

function seedRows(db: SqliteDatabase, holdsCartonStock: boolean): void {
  dropCaptureTriggers(db.db);
  const run = (sql: string, ...params: Array<string | number | null>) => db.db.prepare(sql).run(...params);
  run("PRAGMA foreign_keys = OFF");
  run("INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at) VALUES ('device.id', 'dev-pc1', ?)", NOW);
  run(
    `INSERT INTO sync_domain_leases (domain, holder_device_id, holder_label, epoch, barrier_seq, granted_at, project_key, fetched_at)
     VALUES ('CARTON_STOCK', ?, 'PC 1', 2, 0, ?, 'https://example.supabase.co', ?)`,
    holdsCartonStock ? "dev-pc1" : "dev-other", NOW, NOW
  );
  for (const entry of ENTRIES) {
    run(
      `INSERT INTO manual_production_entries (id, entry_number, request_id, machine_id, article_size_id, product_variant_id, article, size, color,
         cartons, stock_location_id, entry_ts, created_at, voided_at, void_reason, program_ref, program_number, machine_name)
       VALUES (?, ?, ?, 'machine-1', 'size-1', 'variant-1', 'SK6', '7/10', 'RED', 10, 'factory-1', ?, ?, ?, ?, 'MP-1', 1, 'MACHINE 1')`,
      entry.id, entry.number, `req-${entry.id}`, entry.at, entry.at, entry.voidedAt, entry.voidedAt ? "wrong article" : null
    );
    run(
      `INSERT INTO carton_stock_events (id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_at, manual_production_entry_id)
       VALUES (?, 'variant-1', 'MANUAL_PRODUCE', 10, 10, 'WAREHOUSE', 'factory-1', ?, ?)`,
      `ev-${entry.id}`, NOW, entry.id
    );
  }
  run("INSERT INTO sync_record_revisions (aggregate_type, record_id, revision) VALUES ('MANUAL_PRODUCTION_ENTRY', 'me-sent-1', 1), ('MANUAL_PRODUCTION_ENTRY', 'me-sent-2', 1), ('MANUAL_PRODUCTION_ENTRY', 'me-already-void', 2), ('MANUAL_PRODUCTION_ENTRY', 'me-after-order', 1)");
  run("DELETE FROM sync_dirty_records");
}

const marks = (db: SqliteDatabase): Array<{ id: string; epoch: number }> =>
  (db.db.prepare("SELECT record_id AS id, lease_epoch AS epoch FROM sync_dirty_records WHERE aggregate_type = 'MANUAL_PRODUCTION_ENTRY' ORDER BY record_id").all() as Array<Record<string, unknown>>)
    .map((row) => ({ id: String(row.id), epoch: Number(row.epoch) }));

const entries = (db: SqliteDatabase): Array<{ id: string; voided: boolean; reason: string }> =>
  (db.db.prepare("SELECT id, voided_at, void_reason FROM manual_production_entries ORDER BY id").all() as Array<Record<string, unknown>>)
    .map((row) => ({ id: String(row.id), voided: row.voided_at !== null, reason: String(row.void_reason ?? "") }));

const stockMovements = (db: SqliteDatabase): string =>
  JSON.stringify(db.db.prepare("SELECT id, event_type, balance_delta FROM carton_stock_events ORDER BY id").all());

for (const holdsCartonStock of [true, false]) {
  test(`135 voids every entry and touches no carton stock, ${holdsCartonStock ? "marking what the cloud has where CARTON_STOCK is held" : "marking nothing where CARTON_STOCK is not held"}`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-135-"));
    try {
      const dbPath = path.join(dir, "pc.db");
      seed134(dbPath, migrationsUpTo(dir, 134), holdsCartonStock);
      const before = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir: migrationsUpTo(dir, 134) });
      let movementsBefore: string;
      try {
        movementsBefore = stockMovements(before);
      } finally {
        before.close();
      }

      const db = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir: migrationsUpTo(dir, 135) });
      try {
        const after = entries(db);
        assert.deepEqual(after.filter((entry) => !entry.voided).map((entry) => entry.id), ["me-after-order"], "every entry made before the order is voided, none made after");
        assert.equal(after.find((entry) => entry.id === "me-already-void")?.reason, "wrong article", "an earlier void keeps its own reason");
        assert.match(after.find((entry) => entry.id === "me-sent-1")?.reason ?? "", /owner's instruction/);
        const earlier = db.db.prepare("SELECT voided_at FROM manual_production_entries WHERE id = 'me-already-void'").get() as { voided_at: string };
        assert.equal(earlier.voided_at, EARLIER_VOID);

        assert.equal(stockMovements(db), movementsBefore, "no carton movement is added or changed");
        assert.equal(Number((db.db.prepare("SELECT COUNT(*) AS n FROM carton_stock_events WHERE event_type = 'MANUAL_PRODUCTION_VOID'").get() as { n: number }).n), 0);

        assert.deepEqual(marks(db), holdsCartonStock ? [{ id: "me-sent-1", epoch: 2 }, { id: "me-sent-2", epoch: 2 }] : []);
      } finally {
        db.close();
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

// 136 restores what the first form of 135 voided after the order: on PC2 and PC3, production PC1 entered after installing
// v0.6.27. Only 135's own voids after the cutoff; an entry voided by hand, or voided by 135 before the cutoff, stays void.
test("136 restores entries the first form of 135 voided after the order, and nothing else", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-136-"));
  try {
    const dbPath = path.join(dir, "pc.db");
    seed134(dbPath, migrationsUpTo(dir, 134), false);
    const at135 = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir: migrationsUpTo(dir, 135) });
    try {
      // What v0.6.27's 135 did: every live entry voided, the one made after the order too.
      at135.db.prepare("UPDATE manual_production_entries SET voided_at = ?, void_reason = ? WHERE voided_at IS NULL").run(AFTER_ORDER, REASON_135);
      at135.db.prepare("UPDATE manual_production_entries SET entry_ts = ?, voided_at = ?, void_reason = 'customer cancelled' WHERE id = 'me-test'").run(AFTER_ORDER, AFTER_ORDER);
      at135.db.prepare("DELETE FROM sync_dirty_records").run(); // the simulation's own marks: v0.6.27's 135 ran with capture off
    } finally {
      at135.close();
    }
    const db = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir: migrationsUpTo(dir, 136) });
    try {
      const live = entries(db).filter((entry) => !entry.voided).map((entry) => entry.id);
      assert.deepEqual(live, ["me-after-order"]);
      assert.equal(entries(db).find((entry) => entry.id === "me-test")?.reason, "customer cancelled", "a hand void after the cutoff stays");
      assert.deepEqual(marks(db), [], "nothing is sent");
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
