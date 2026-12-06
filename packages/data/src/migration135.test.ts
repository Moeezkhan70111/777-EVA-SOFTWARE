import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// LOCAL 135 (Stage 2, docs/61): user_role_assignments' key becomes (user_id, role_code), every row kept; the down
// keeps one role per person, the first by code. Run on the tables as they stand at 134, exactly as the runner splits
// a migration (statements on semicolons).

const DIR = path.resolve(import.meta.dirname, "../../../migrations/sqlite");
const run = (db: DatabaseSync, file: string): void => {
  for (const statement of fs.readFileSync(path.join(DIR, file), "utf8").split(";")) {
    const sql = statement.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n").trim();
    if (sql !== "") db.exec(sql);
  }
};

function at134(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE app_users (id TEXT PRIMARY KEY, username TEXT NOT NULL);
    CREATE TABLE roles (role_code TEXT PRIMARY KEY);
    CREATE TABLE user_role_assignments (
      user_id TEXT PRIMARY KEY, role_code TEXT NOT NULL, assigned_by TEXT, assigned_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES app_users(id), FOREIGN KEY (role_code) REFERENCES roles(role_code),
      FOREIGN KEY (assigned_by) REFERENCES app_users(id));
    INSERT INTO app_users VALUES ('u1', 'ali'), ('u2', 'zahid'), ('u3', 'no role');
    INSERT INTO roles VALUES ('accounts'), ('store');
    INSERT INTO user_role_assignments VALUES ('u1', 'store', 'u2', '2026-11-01', '2026-11-02'), ('u2', 'accounts', NULL, '2026-11-03', '2026-11-03');
  `);
  return db;
}

const rows = (db: DatabaseSync) => db.prepare("SELECT * FROM user_role_assignments ORDER BY user_id, role_code").all().map((row) => ({ ...row }));

test("135 keeps every assignment exactly, and then allows several roles per person", () => {
  const db = at134();
  const before = rows(db);
  run(db, "135_person_roles_and_links.up.sql");
  assert.deepEqual(rows(db), before);
  db.exec("INSERT INTO user_role_assignments VALUES ('u1', 'accounts', NULL, '2026-12-05', '2026-12-05')");
  assert.throws(() => db.exec("INSERT INTO user_role_assignments VALUES ('u1', 'accounts', NULL, '2026-12-05', '2026-12-05')"), /UNIQUE/);
  assert.equal((db.prepare("SELECT permission_version FROM app_users WHERE id = 'u3'").get() as { permission_version: number }).permission_version, 1);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_list(user_role_assignments)").all().length, 3);
});

test("135 down keeps the first role of each person and nothing else is lost", () => {
  const db = at134();
  run(db, "135_person_roles_and_links.up.sql");
  db.exec("INSERT INTO user_role_assignments VALUES ('u1', 'accounts', NULL, '2026-12-05', '2026-12-05')");
  run(db, "135_person_roles_and_links.down.sql");
  assert.deepEqual(rows(db).map((row) => `${String(row.user_id)}:${String(row.role_code)}`), ["u1:accounts", "u2:accounts"]);
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name = 'person_local_accounts'").get(), undefined);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM app_users").get() as { n: number }).n, 3);
});
