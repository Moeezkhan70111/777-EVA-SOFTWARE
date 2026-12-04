// Benchmark of local migration 134's backfill on a SYNTHETIC large database (Stage 1, docs/60).
//
//   npm run --workspace @erp/data build        (once: the benchmark opens the database the way the app does)
//   node scripts/bench-migration-134.mjs [--revisions 50000] [--outbox 500000] [--unsent-percent 1] [--skip-correlated]
//
// --skip-correlated leaves out the pre-review query, which grows with revisions x outbox and takes very long at size.
//
// It creates a fresh database in the system temp folder, migrated the way the app migrates one, undoes 134, fills
// sync_record_revisions and sync_outbox with made-up rows, and times each way of writing the backfill on the same data
// (each inside a transaction that is rolled back), with SQLite's query plan and a check that they agree. The temp
// folder is deleted at the end. It never opens any other database: no PC's, no copy of one, no cloud.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { SqliteDatabase } from "../packages/data/dist/sqliteDatabase.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const MIGRATIONS = path.join(ROOT, "migrations", "sqlite");
const SCHEMA = path.join(ROOT, "packages", "data", "src", "local-schema.sql");

const { values } = parseArgs({
  options: { revisions: { type: "string", default: "50000" }, outbox: { type: "string", default: "500000" }, "unsent-percent": { type: "string", default: "1" }, "skip-correlated": { type: "boolean", default: false } },
});
const REVISIONS = Number(values.revisions);
const OUTBOX = Number(values.outbox);
const UNSENT_PERCENT = Number(values["unsent-percent"]);
if (![REVISIONS, OUTBOX, UNSENT_PERCENT].every(Number.isFinite) || OUTBOX < 2 * REVISIONS) {
  console.error("--outbox must be at least twice --revisions (each record has two queued revisions)");
  process.exit(1);
}

/** The backfill as migration 134 ran it before the review (correlated NOT EXISTS). */
const CORRELATED = `UPDATE sync_record_revisions SET cloud_revision = revision
 WHERE NOT EXISTS (SELECT 1 FROM sync_outbox o WHERE o.aggregate_type = sync_record_revisions.aggregate_type
   AND o.aggregate_id = sync_record_revisions.record_id AND o.status <> 'SYNCED')`;

/** The backfill as migration 134 runs it now: the unsent records read once, through the status index. */
const ONCE = readBackfillFromMigration();

function readBackfillFromMigration() {
  const sql = fs.readFileSync(path.join(MIGRATIONS, "134_sync_cloud_copy.up.sql"), "utf8");
  const statement = sql.split(";").map((part) => part.replace(/^\s*--.*$/gm, "").trim()).find((part) => part.startsWith("UPDATE"));
  if (statement === undefined) throw new Error("134_sync_cloud_copy.up.sql has no UPDATE");
  return statement;
}

function runFile(db, file) {
  const sql = fs.readFileSync(path.join(MIGRATIONS, file), "utf8");
  for (const statement of sql.split(";").map((part) => part.replace(/^\s*--.*$/gm, "").trim()).filter(Boolean)) db.exec(statement);
}

const TYPES = ["PARTY", "ARTICLE_SIZE", "GATEPASS", "SALE_VOUCHER", "CASH_VOUCHER", "LEDGER_ARCHIVE_ENTRY_PAGE", "INVENTORY_ITEM", "CUSTOMER_ORDER"];
const typeSql = (n) => `CASE (${n}) % ${TYPES.length} ${TYPES.map((type, index) => `WHEN ${index} THEN '${type}'`).join(" ")} END`;

function fill(db) {
  const now = "2026-12-04T00:00:00.000Z";
  db.exec("BEGIN");
  db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${REVISIONS})
    INSERT INTO sync_record_revisions (aggregate_type, record_id, revision) SELECT ${typeSql("i")}, 'r' || i, 2 FROM n`);
  // Two revisions queued per record: revision 1 always sent; revision 2 unsent for UNSENT_PERCENT of records.
  const unsentEvery = UNSENT_PERCENT > 0 ? Math.max(1, Math.round(100 / UNSENT_PERCENT)) : 0;
  db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${REVISIONS}), r(rev) AS (VALUES (1), (2))
    INSERT INTO sync_outbox (id, aggregate_type, aggregate_id, operation, dedupe_key, payload_json, status, available_at, attempts, transient_attempts, created_at, updated_at)
    SELECT 'o' || i || '-' || rev, ${typeSql("i")}, 'r' || i, 'INSERT', ${typeSql("i")} || ':r' || i || ':' || rev, '{}',
      CASE WHEN rev = 2 AND ${unsentEvery} > 0 AND i % ${unsentEvery || 1} = 0 THEN 'PENDING' ELSE 'SYNCED' END, '${now}', 0, 0, '${now}', '${now}'
    FROM n, r`);
  // The rest of the outbox: carton events, all sent, which are not records.
  db.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${OUTBOX - 2 * REVISIONS})
    INSERT INTO sync_outbox (id, aggregate_type, aggregate_id, operation, dedupe_key, payload_json, status, available_at, attempts, transient_attempts, created_at, updated_at)
    SELECT 'c' || i, CASE i % 2 WHEN 0 THEN 'QR_MASTER' ELSE 'PRODUCTION_EVENT' END, 'qr' || i, 'INSERT', 'carton:' || i, '{}', 'SYNCED', '${now}', 0, 0, '${now}', '${now}' FROM n`);
  db.exec("COMMIT");
}

function measure(db, name, sql) {
  const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((row) => `    ${row.detail}`).join("\n");
  db.exec("BEGIN");
  const started = process.hrtime.bigint();
  const changes = Number(db.prepare(sql).run().changes);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  const known = db.prepare("SELECT COUNT(*) AS n, TOTAL(cloud_revision) AS s FROM sync_record_revisions WHERE cloud_revision IS NOT NULL").get();
  db.exec("ROLLBACK");
  console.log(`\n${name}: ${ms.toFixed(0)} ms, ${changes} rows updated, ${known.n} with a cloud revision\n  query plan:\n${plan}`);
  return { ms, known: `${known.n}/${known.s}` };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-bench-134-"));
try {
  const app = new SqliteDatabase({ dbPath: path.join(dir, "bench.db"), schemaPath: SCHEMA });
  const db = app.db;
  runFile(db, "134_sync_cloud_copy.down.sql");
  // The UPDATE needs the column back; the backfill is what is timed.
  db.exec("ALTER TABLE sync_record_revisions ADD COLUMN cloud_revision INTEGER");
  const fillStarted = Date.now();
  fill(db);
  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  const unsent = db.prepare("SELECT COUNT(*) AS n FROM sync_outbox WHERE status <> 'SYNCED'").get().n;
  console.log(`SQLite ${db.prepare("SELECT sqlite_version() AS v").get().v}, synthetic data in ${Date.now() - fillStarted} ms`);
  console.log(`sync_record_revisions ${count("sync_record_revisions")} rows, sync_outbox ${count("sync_outbox")} rows (${unsent} unsent)`);
  console.log(`sync_outbox indexes: ${db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'sync_outbox'").all().map((row) => row.name).join(", ")}`);

  const once = measure(db, "Migration 134 as it is now", ONCE);
  if (!values["skip-correlated"]) {
    const correlated = measure(db, "Correlated NOT EXISTS (before the review)", CORRELATED);
    console.log(`\nSame result: ${once.known === correlated.known ? "yes" : `NO (${once.known} vs ${correlated.known})`}`);
  }
  app.close();
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
