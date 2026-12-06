import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CONFLICT_REASONS, CONFLICT_RESOLUTIONS, DOMAIN_WRITE_MODES } from "@erp/domain";
import { SqliteDatabase } from "./sqliteDatabase.js";

// LOCAL 136 (Stage 3a, docs/62): this computer's copy of the cloud's conflicts. The migration only adds an empty table:
// every row already here is untouched, up and down. Run on its own, exactly as the runner splits a migration, and
// through the real runner on a database that stopped at 135.

const DIR = path.resolve(import.meta.dirname, "../../../migrations/sqlite");
const CLOUD = path.resolve(import.meta.dirname, "../../../migrations/supabase");
const SCHEMA = path.resolve(import.meta.dirname, "../src/local-schema.sql");

const run = (db: DatabaseSync, file: string): void => {
  for (const statement of fs.readFileSync(path.join(DIR, file), "utf8").split(";")) {
    const sql = statement.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n").trim();
    if (sql !== "") db.exec(sql);
  }
};

const tableExists = (db: DatabaseSync, name: string): boolean =>
  db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;

function at135(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE app_users (id TEXT PRIMARY KEY, username TEXT NOT NULL, permission_version INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE person_local_accounts (device_id TEXT NOT NULL, local_user_id TEXT NOT NULL, person_id TEXT NOT NULL, PRIMARY KEY (device_id, local_user_id));
    CREATE TABLE sync_record_revisions (aggregate_type TEXT NOT NULL, record_id TEXT NOT NULL, revision INTEGER NOT NULL, cloud_revision INTEGER, PRIMARY KEY (aggregate_type, record_id));
    INSERT INTO app_users VALUES ('u1', 'ali', 3), ('u2', 'zahid', 1);
    INSERT INTO person_local_accounts VALUES ('dev-a', 'u1', 'p-ali');
    INSERT INTO sync_record_revisions VALUES ('PARTY', 'party-1', 4, 4);
  `);
  return db;
}

const everything = (db: DatabaseSync): unknown =>
  ["app_users", "person_local_accounts", "sync_record_revisions"].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all().map((row) => ({ ...row })));

const CHANGE = "c0000000-0000-4000-8000-000000000001";
const insertConflict = (db: DatabaseSync, id: number, change: string): void => {
  db.prepare(`INSERT INTO record_conflicts (conflict_id, change_id, aggregate_type, record_id, reason, base_revision, attempted_body_json, device_id, detected_at, received_at)
              VALUES (?, ?, 'PARTY', 'party-1', 'REVISION_CONFLICT', 3, '{}', 'dev-a', '2026-12-06T10:00:00Z', '2026-12-06T10:01:00Z')`).run(id, change);
};

test("136 adds an empty conflicts table and touches nothing already here", () => {
  const db = at135();
  const before = everything(db);
  run(db, "136_record_conflicts.up.sql");
  assert.ok(tableExists(db, "record_conflicts"));
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM record_conflicts").get() as { n: number }).n, 0);
  assert.deepEqual(everything(db), before);
  run(db, "136_record_conflicts.up.sql");
  assert.deepEqual(everything(db), before, "running it twice is harmless");
});

test("136's checks refuse a conflict that could not have come from the cloud", () => {
  const db = at135();
  run(db, "136_record_conflicts.up.sql");
  insertConflict(db, 1, CHANGE);
  assert.throws(() => insertConflict(db, 2, CHANGE), /UNIQUE/, "one conflict per change");
  assert.throws(() => insertConflict(db, 1, "c0000000-0000-4000-8000-000000000002"), /UNIQUE|PRIMARY/, "one row per cloud id");
  assert.throws(() => db.exec("UPDATE record_conflicts SET reason = 'BECAUSE'"), /CHECK/);
  assert.throws(() => db.exec("UPDATE record_conflicts SET attempted_body_json = 'not json'"), /CHECK/);
  assert.throws(() => db.exec("UPDATE record_conflicts SET resolution = 'DROPPED'"), /CHECK/, "settled needs who and when");
  assert.throws(() => db.exec("UPDATE record_conflicts SET resolution = 'REDONE', resolved_by_person = 'p', resolved_at = 'now'"), /CHECK/, "REDONE needs the new change");
  assert.throws(() => db.exec("UPDATE record_conflicts SET redo_change_id = 'x'"), /CHECK/, "no new change on an open conflict");
});

test("136 down removes only the conflicts table", () => {
  const db = at135();
  const before = everything(db);
  run(db, "136_record_conflicts.up.sql");
  run(db, "136_record_conflicts.down.sql");
  assert.equal(tableExists(db, "record_conflicts"), false);
  assert.deepEqual(everything(db), before);
  run(db, "136_record_conflicts.up.sql");
  assert.ok(tableExists(db, "record_conflicts"), "and it can be applied again");
});

test("one vocabulary: the domain constants are exactly 136's and 054's checks", () => {
  const local = fs.readFileSync(path.join(DIR, "136_record_conflicts.up.sql"), "utf8");
  const cloud = fs.readFileSync(path.join(CLOUD, "054_accepted_changes_and_conflicts.up.sql"), "utf8");
  const listIn = (sql: string, column: string): string[] => {
    const match = new RegExp(`${column} (?:IN|in) \\(([^)]*)\\)`).exec(sql);
    return [...(match?.[1] ?? "").matchAll(/'([A-Z_]+)'/g)].map((m) => m[1] as string).sort();
  };
  assert.deepEqual(listIn(local, "reason"), [...CONFLICT_REASONS].sort());
  assert.deepEqual(listIn(cloud, "reason"), [...CONFLICT_REASONS].sort());
  assert.deepEqual(listIn(local, "resolution IS NULL OR resolution"), [...CONFLICT_RESOLUTIONS].sort());
  assert.deepEqual(listIn(cloud, "outcome"), [...CONFLICT_RESOLUTIONS].sort());
  assert.deepEqual(listIn(cloud, "mode"), [...DOMAIN_WRITE_MODES].sort());
});

test("through the real runner: a database that stopped at 135 gains 136, keeps its rows, and the chain ends at 136", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-136-"));
  const upTo135 = path.join(dir, "migrations");
  fs.mkdirSync(upTo135);
  for (const file of fs.readdirSync(DIR).filter((name) => name.endsWith(".up.sql") && Number(name.slice(0, 3)) <= 135)) {
    fs.copyFileSync(path.join(DIR, file), path.join(upTo135, file));
  }
  const dbPath = path.join(dir, "erp.db");
  try {
    const old = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir: upTo135 });
    old.db.exec("INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES ('rehearsal.marker', 'kept', '2026-12-06T00:00:00Z')");
    assert.equal(tableExists(old.db, "record_conflicts"), false);
    old.close();

    const now = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir: DIR });
    try {
      assert.ok(tableExists(now.db, "record_conflicts"));
      assert.equal((now.db.prepare("SELECT setting_value FROM app_settings WHERE setting_key = 'rehearsal.marker'").get() as { setting_value: string }).setting_value, "kept");
      const versions = (now.db.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: string }>).map((row) => Number(row.version.slice(0, 3)));
      assert.equal(Math.max(...versions), 136);
      for (const n of [134, 135, 136]) assert.ok(versions.includes(n), `${String(n)} recorded`);
    } finally {
      now.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
