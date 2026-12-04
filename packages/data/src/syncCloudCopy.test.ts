import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ACCOUNT_RECORD,
  CLOUD_BODY_STATE,
  SqliteDatabase,
  applyAccountRoleRevision,
  buildLeasedRecordRevisions,
  readCloudCopy,
  readLeasedRecordPayload,
  recordCloudCopy,
} from "./sqliteDatabase.js";

// LOCAL 134, THE CLOUD'S COPY (Stage 1, docs/57 section 6.1, docs/60). What the cloud holds of a record is kept in
// distinct states -- a body, a deletion, or not known -- and a missing body never reads as a deletion. Recording only
// updates a row that exists, never moves backwards, and a body from a newer release is marked incomplete. A new record's
// change is based on revision 0; an existing record whose cloud revision is not known, on null. Account revisions keep
// their cloud revision too.

const SCHEMA = path.resolve(import.meta.dirname, "../src/local-schema.sql");
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../migrations/sqlite");
const NOW = "2026-12-04T10:00:00.000Z";
const GROUP = "PRODUCT_GROUP";

function withDatabase(work: (db: SqliteDatabase) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-cloudcopy-"));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "erp.db"), schemaPath: SCHEMA });
  try {
    work(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Runs one migration file the way the runner does: statement by statement, split on semicolons. */
function runFile(db: SqliteDatabase, file: string): void {
  const sql = fs.readFileSync(path.join(MIGRATIONS, file), "utf8");
  for (const statement of sql.split(";").map((part) => part.replace(/^\s*--.*$/gm, "").trim()).filter(Boolean)) db.db.exec(statement);
}

function outboxRow(db: SqliteDatabase, recordId: string, revision: number, status: string): void {
  db.db
    .prepare(
      `INSERT INTO sync_outbox (id, aggregate_type, aggregate_id, operation, dedupe_key, payload_json, status, lock_token, available_at, attempts, last_error, created_at, updated_at)
       VALUES (?, 'PRODUCT_GROUP', ?, 'INSERT', ?, '{}', ?, NULL, ?, 0, NULL, ?, ?)`
    )
    .run(`o-${recordId}-${revision}`, recordId, `PRODUCT_GROUP:${recordId}:${revision}`, status, NOW, NOW, NOW);
}

const revisionRow = (db: SqliteDatabase, id: string, type = GROUP) =>
  db.db.prepare("SELECT revision, cloud_revision, cloud_body_state, cloud_body_json FROM sync_record_revisions WHERE aggregate_type = ? AND record_id = ?").get(type, id) as
    | { revision: number; cloud_revision: number | null; cloud_body_state: string; cloud_body_json: string | null }
    | undefined;

const addRevisionRow = (db: SqliteDatabase, id: string, revision: number) =>
  db.db.prepare("INSERT INTO sync_record_revisions (aggregate_type, record_id, revision) VALUES (?, ?, ?)").run(GROUP, id, revision);

const body = (id: string, name: string) => ({ row: { id, group_name: name }, children: {} });

// ─── the backfill ─────────────────────────────────────────────────────────────

test("the backfill takes each record's revision as the cloud's unless a revision of it is unsent, and never claims a body", () => {
  withDatabase((db) => {
    runFile(db, "134_sync_cloud_copy.down.sql");
    for (const [id, revision] of [["all-sent", 3], ["one-pending", 4], ["one-in-flight", 2], ["one-failed", 2], ["one-dead", 2], ["never-queued", 1]] as const) {
      addRevisionRow(db, id, revision);
    }
    outboxRow(db, "all-sent", 3, "SYNCED");
    outboxRow(db, "one-pending", 3, "SYNCED");
    outboxRow(db, "one-pending", 4, "PENDING");
    outboxRow(db, "one-in-flight", 2, "IN_FLIGHT");
    outboxRow(db, "one-failed", 2, "FAILED");
    outboxRow(db, "one-dead", 2, "DEAD_LETTER");

    // An id with a colon in it (a ledger page's id is its statement's and its number) is still matched exactly.
    addRevisionRow(db, "stmt:7", 1);
    addRevisionRow(db, "stmt", 1);
    outboxRow(db, "stmt:7", 1, "PENDING");

    runFile(db, "134_sync_cloud_copy.up.sql");
    assert.equal(revisionRow(db, "stmt:7")?.cloud_revision, null);
    assert.equal(revisionRow(db, "stmt")?.cloud_revision, 1, "a different record, though its id is a prefix");
    db.db.prepare("DELETE FROM sync_record_revisions WHERE record_id IN ('stmt:7', 'stmt')").run();
    assert.equal(revisionRow(db, "all-sent")?.cloud_revision, 3);
    assert.equal(revisionRow(db, "never-queued")?.cloud_revision, 1, "applied from another computer: the cloud's");
    for (const id of ["one-pending", "one-in-flight", "one-failed", "one-dead"]) assert.equal(revisionRow(db, id)?.cloud_revision, null, `${id}: not known`);
    for (const id of ["all-sent", "never-queued"]) {
      assert.deepEqual(readCloudCopy(db.db, GROUP, id), { state: CLOUD_BODY_STATE.UNKNOWN, cloudRevision: revisionRow(db, id)?.cloud_revision }, `${id}: body not known, not deleted`);
    }
    const revisions = (db.db.prepare("SELECT record_id, revision FROM sync_record_revisions ORDER BY record_id").all() as Array<{ record_id: string; revision: number }>).map((row) => [row.record_id, row.revision]);
    assert.deepEqual(revisions, [["all-sent", 3], ["never-queued", 1], ["one-dead", 2], ["one-failed", 2], ["one-in-flight", 2], ["one-pending", 4]], "revision numbering untouched");
  });
});

test("the migration rolls back and forward again: the down file removes exactly its three columns", () => {
  withDatabase((db) => {
    const columns = () => (db.db.prepare("PRAGMA table_info(sync_record_revisions)").all() as Array<{ name: string }>).map((column) => column.name);
    assert.deepEqual(columns(), ["aggregate_type", "record_id", "revision", "cloud_revision", "cloud_body_state", "cloud_body_json"]);
    runFile(db, "134_sync_cloud_copy.down.sql");
    assert.deepEqual(columns(), ["aggregate_type", "record_id", "revision"]);
    runFile(db, "134_sync_cloud_copy.up.sql");
    assert.deepEqual(columns(), ["aggregate_type", "record_id", "revision", "cloud_revision", "cloud_body_state", "cloud_body_json"]);
  });
});

// ─── the three states (M1, L4) ───────────────────────────────────────────────

test("a body, a deletion and an unknown body are three different answers; a missing body is never a deletion", () => {
  withDatabase((db) => {
    for (const id of ["present", "deleted", "unknown"]) addRevisionRow(db, id, 1);
    recordCloudCopy(db.db, GROUP, { recordId: "present", revision: 1, body: body("present", "SLIPPERS") });
    recordCloudCopy(db.db, GROUP, { recordId: "deleted", revision: 1, body: null });

    assert.deepEqual(readCloudCopy(db.db, GROUP, "present"), { state: CLOUD_BODY_STATE.PRESENT, cloudRevision: 1, body: body("present", "SLIPPERS") });
    assert.deepEqual(readCloudCopy(db.db, GROUP, "deleted"), { state: CLOUD_BODY_STATE.DELETED, cloudRevision: 1 });
    assert.deepEqual(readCloudCopy(db.db, GROUP, "unknown"), { state: CLOUD_BODY_STATE.UNKNOWN, cloudRevision: null });

    // A row that says PRESENT but lost its body, or holds an unreadable one, reads as UNKNOWN -- never as DELETED.
    db.db.prepare("UPDATE sync_record_revisions SET cloud_revision = 1, cloud_body_state = 'PRESENT', cloud_body_json = NULL WHERE record_id = 'unknown'").run();
    assert.deepEqual(readCloudCopy(db.db, GROUP, "unknown"), { state: CLOUD_BODY_STATE.UNKNOWN, cloudRevision: 1 });
    db.db.prepare("UPDATE sync_record_revisions SET cloud_body_json = '{not json' WHERE record_id = 'unknown'").run();
    assert.deepEqual(readCloudCopy(db.db, GROUP, "unknown"), { state: CLOUD_BODY_STATE.UNKNOWN, cloudRevision: 1 });
    // A deletion with a body is not a deletion either.
    db.db.prepare("UPDATE sync_record_revisions SET cloud_body_state = 'DELETED', cloud_body_json = '{\"row\":{},\"children\":{}}' WHERE record_id = 'unknown'").run();
    assert.equal(readCloudCopy(db.db, GROUP, "unknown")?.state, CLOUD_BODY_STATE.UNKNOWN);
    assert.throws(() => db.db.prepare("UPDATE sync_record_revisions SET cloud_body_state = 'GONE' WHERE record_id = 'unknown'").run(), /CHECK constraint failed/);
  });
});

test("a body from a newer release, with parts this release cannot hold, is kept as INCOMPLETE and never offered as the copy", () => {
  withDatabase((db) => {
    addRevisionRow(db, "g-1", 2);
    recordCloudCopy(db.db, GROUP, { recordId: "g-1", revision: 2, body: body("g-1", "SLIPPERS"), newerParts: ["product_group_notes"] });
    const copy = readCloudCopy(db.db, GROUP, "g-1");
    assert.deepEqual(copy, { state: CLOUD_BODY_STATE.INCOMPLETE, cloudRevision: 2, partialBody: body("g-1", "SLIPPERS") });
    assert.equal(copy !== null && "body" in copy, false, "no `body`: only a partial one, named so");

    // Once this computer is updated, the same revision replayed whole fills it in.
    recordCloudCopy(db.db, GROUP, { recordId: "g-1", revision: 2, body: body("g-1", "SLIPPERS") });
    assert.equal(readCloudCopy(db.db, GROUP, "g-1")?.state, CLOUD_BODY_STATE.PRESENT);
    // And an incomplete arrival of the same revision never downgrades a whole copy.
    recordCloudCopy(db.db, GROUP, { recordId: "g-1", revision: 2, body: body("g-1", "SLIPPERS"), newerParts: ["product_group_notes"] });
    assert.equal(readCloudCopy(db.db, GROUP, "g-1")?.state, CLOUD_BODY_STATE.PRESENT);
  });
});

// ─── recording updates only, and only forward (L1) ───────────────────────────

test("recording never creates a revision row: a record with none keeps having none", () => {
  withDatabase((db) => {
    assert.equal(recordCloudCopy(db.db, GROUP, { recordId: "nowhere", revision: 3, body: body("nowhere", "X") }), false);
    assert.equal(recordCloudCopy(db.db, GROUP, { recordId: "nowhere", revision: 4, body: null }), false);
    assert.equal(revisionRow(db, "nowhere"), undefined);
    assert.equal(readCloudCopy(db.db, GROUP, "nowhere"), null);
    assert.equal((db.db.prepare("SELECT COUNT(*) AS n FROM sync_record_revisions").get() as { n: number }).n, 0);
  });
});

test("the cloud copy only moves forward, and never changes the revision this computer numbers from", () => {
  withDatabase((db) => {
    addRevisionRow(db, "g-1", 5);
    assert.equal(recordCloudCopy(db.db, GROUP, { recordId: "g-1", revision: 4, body: body("g-1", "FOUR") }), true);
    assert.equal(recordCloudCopy(db.db, GROUP, { recordId: "g-1", revision: 3, body: body("g-1", "THREE") }), false, "older: ignored");
    assert.equal(recordCloudCopy(db.db, GROUP, { recordId: "g-1", revision: 4, body: null }), false, "same revision, already whole: ignored");
    assert.deepEqual(readCloudCopy(db.db, GROUP, "g-1"), { state: CLOUD_BODY_STATE.PRESENT, cloudRevision: 4, body: body("g-1", "FOUR") });
    assert.equal(recordCloudCopy(db.db, GROUP, { recordId: "g-1", revision: 6, body: null }), true);
    assert.deepEqual(readCloudCopy(db.db, GROUP, "g-1"), { state: CLOUD_BODY_STATE.DELETED, cloudRevision: 6 });
    assert.equal(revisionRow(db, "g-1")?.revision, 5);
  });
});

// ─── the base revision of a change (M2) ──────────────────────────────────────

const holdMasterData = (db: SqliteDatabase) => {
  db.db.prepare("INSERT OR REPLACE INTO app_settings (setting_key, setting_value, value_type, is_encrypted, updated_by, updated_at) VALUES ('device.id', 'dev-1', 'string', 0, 'test', ?)").run(NOW);
  db.db.prepare(
    `INSERT OR REPLACE INTO sync_domain_leases (domain, holder_device_id, holder_label, epoch, barrier_seq, granted_at, project_key, fetched_at)
     VALUES ('MASTER_DATA', 'dev-1', 'PC1', 3, 0, ?, 'https://test.supabase.co', ?)`
  ).run(NOW, NOW);
};

const queuedBase = (db: SqliteDatabase, id: string, revision: number) => {
  const row = db.db.prepare("SELECT payload_json FROM sync_outbox WHERE dedupe_key = ?").get(`${GROUP}:${id}:${String(revision)}`) as { payload_json: string };
  return readLeasedRecordPayload(GROUP, JSON.parse(row.payload_json) as Record<string, unknown>)?.baseRevision;
};

test("a new record's change is based on 0; an existing one with an unknown cloud revision on null; a known one on it", () => {
  withDatabase((db) => {
    holdMasterData(db);
    db.db.prepare("INSERT INTO product_groups (id, group_name, created_at, updated_at) VALUES ('g-new', 'SLIPPERS', ?, ?)").run(NOW, NOW);
    buildLeasedRecordRevisions(db.db, NOW);
    assert.equal(queuedBase(db, "g-new", 1), 0, "new: never queued or applied here");

    // Edited before revision 1 is answered: the cloud's revision is not known.
    db.db.prepare("UPDATE product_groups SET group_name = 'SLIPPERS MEN' WHERE id = 'g-new'").run();
    buildLeasedRecordRevisions(db.db, NOW);
    assert.equal(queuedBase(db, "g-new", 2), null, "existing, cloud revision unknown: null, not 0");

    // The cloud accepts revision 2; the next edit is based on it.
    recordCloudCopy(db.db, GROUP, { recordId: "g-new", revision: 2, body: body("g-new", "SLIPPERS MEN") });
    db.db.prepare("UPDATE product_groups SET group_name = 'SLIPPERS GENTS' WHERE id = 'g-new'").run();
    buildLeasedRecordRevisions(db.db, NOW);
    assert.equal(queuedBase(db, "g-new", 3), 2);
  });
});

test("a payload reads the same with or without a change id; 0 is a base revision; a malformed one is ignored, never refused", () => {
  const plain = readLeasedRecordPayload(GROUP, { recordId: "g-1", revision: 2, deleted: false, body: body("g-1", "SLIPPERS") });
  assert.deepEqual(plain, { recordId: "g-1", revision: 2, deleted: false, body: body("g-1", "SLIPPERS") });
  const withChange = readLeasedRecordPayload(GROUP, { recordId: "g-1", revision: 2, deleted: false, body: body("g-1", "SLIPPERS"), changeId: "c-1", baseRevision: 0 });
  assert.equal(withChange?.changeId, "c-1");
  assert.equal(withChange?.baseRevision, 0);
  assert.deepEqual(readLeasedRecordPayload(GROUP, { recordId: "g-1", revision: 2, deleted: false, body: body("g-1", "SLIPPERS"), changeId: 7, baseRevision: -1 }), plain);
});

// ─── account records (L3) ─────────────────────────────────────────────────────

test("an account revision from the cloud keeps the cloud revision in step with the revision held, body not kept", () => {
  withDatabase((db) => {
    const role = (revision: number) => ({ roleCode: "STORE", name: "Store", revision, loginPolicy: "ALWAYS_LOGGED_IN" as const, permissions: ["STOCK"], deleted: false, description: null });
    for (const revision of [1, 2, 5]) {
      applyAccountRoleRevision(db.db, role(revision), NOW);
      const row = revisionRow(db, "STORE", ACCOUNT_RECORD.ACCOUNT_ROLE);
      assert.equal(row?.revision, revision);
      assert.equal(row?.cloud_revision, revision, `revision ${String(revision)}: the cloud's`);
      assert.deepEqual(readCloudCopy(db.db, ACCOUNT_RECORD.ACCOUNT_ROLE, "STORE"), { state: CLOUD_BODY_STATE.UNKNOWN, cloudRevision: revision });
    }
    // An older revision delivered again changes nothing.
    applyAccountRoleRevision(db.db, role(3), NOW);
    assert.equal(revisionRow(db, "STORE", ACCOUNT_RECORD.ACCOUNT_ROLE)?.cloud_revision, 5);
  });
});
