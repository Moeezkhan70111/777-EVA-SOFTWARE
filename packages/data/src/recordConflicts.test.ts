import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONFLICT_REASON, CONFLICT_RESOLUTION } from "@erp/domain";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { RecordConflictRefused, type ReceivedRecordConflict } from "./database/recordConflicts.js";

// A PERSON'S CONFLICTS INBOX, ITS FOUNDATION (Stage 3a, docs/62, local 136). The cloud keeps every refused change;
// this computer keeps a copy that is never deleted, never edited, and settled once. Nothing fills it until Stage 3b.

const SCHEMA = path.resolve(import.meta.dirname, "../src/local-schema.sql");
const MIGRATIONS = path.resolve(import.meta.dirname, "../../../migrations/sqlite");

function open(): { db: SqliteDatabase; close: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-conflicts-"));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "erp.db"), schemaPath: SCHEMA, migrationsDir: MIGRATIONS });
  return { db, close: () => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const conflict = (overrides: Partial<ReceivedRecordConflict> = {}): ReceivedRecordConflict => ({
  conflictId: 11, changeId: "c0000000-0000-4000-8000-000000000011", aggregateType: "PARTY", recordId: "party-mumtaz",
  reason: CONFLICT_REASON.REVISION_CONFLICT, baseRevision: 3, currentRevision: 4,
  attemptedBody: { name: "MUMTAZ CHAPPAL", phone: "0300" }, currentBody: { name: "MUMTAZ CHAPPAL", phone: "0321" },
  personId: "p-ali", deviceId: "dev-pc1", permissionVersion: 4, detail: "Ahmed changed it first", detectedAt: "2026-12-06T10:00:00Z",
  ...overrides,
});
const AT = "2026-12-06T10:05:00Z";
const REDO = "c0000000-0000-4000-8000-000000000099";

test("a conflict the cloud sent is kept whole, and the same one again changes nothing", () => {
  const { db, close } = open();
  try {
    assert.deepEqual(db.saveReceivedRecordConflict(conflict(), AT), { saved: true });
    assert.deepEqual(db.saveReceivedRecordConflict(conflict(), "2026-12-06T11:00:00Z"), { saved: false });
    const [held] = db.openRecordConflictsFor("p-ali");
    assert.equal(db.openRecordConflicts().length, 1);
    assert.deepEqual(held?.attemptedBody, { name: "MUMTAZ CHAPPAL", phone: "0300" });
    assert.deepEqual(held?.currentBody, { name: "MUMTAZ CHAPPAL", phone: "0321" });
    assert.equal(held?.receivedAt, AT, "the first receipt stands");
  } finally {
    close();
  }
});

test("a different conflict under a held id or change id is refused, never merged", () => {
  const { db, close } = open();
  try {
    db.saveReceivedRecordConflict(conflict(), AT);
    assert.throws(() => db.saveReceivedRecordConflict(conflict({ detail: "something else" }), AT), RecordConflictRefused);
    assert.throws(() => db.saveReceivedRecordConflict(conflict({ conflictId: 12 }), AT), RecordConflictRefused, "same change, another id");
    assert.equal(db.openRecordConflicts()[0]?.detail, "Ahmed changed it first");
  } finally {
    close();
  }
});

test("what could not have come from the cloud is refused before anything is written", () => {
  const { db, close } = open();
  try {
    assert.throws(() => db.saveReceivedRecordConflict(conflict({ changeId: "not-a-change" }), AT), /change id/);
    assert.throws(() => db.saveReceivedRecordConflict(conflict({ reason: "BECAUSE" as never }), AT), /not a reason/);
    assert.throws(() => db.saveReceivedRecordConflict(conflict({ conflictId: 0 }), AT), /valid id/);
    assert.throws(() => db.saveReceivedRecordConflict(conflict({ baseRevision: -1 }), AT), /base revision/);
    assert.equal(db.openRecordConflicts().length, 0);
  } finally {
    close();
  }
});

test("each person sees only their own open conflicts; an administrator sees every one", () => {
  const { db, close } = open();
  try {
    db.saveReceivedRecordConflict(conflict(), AT);
    db.saveReceivedRecordConflict(conflict({ conflictId: 12, changeId: "c0000000-0000-4000-8000-000000000012", personId: "p-ahmed" }), AT);
    db.saveReceivedRecordConflict(conflict({ conflictId: 13, changeId: "c0000000-0000-4000-8000-000000000013", personId: null, reason: CONFLICT_REASON.BAD_SIGNATURE }), AT);
    assert.deepEqual(db.openRecordConflictsFor("p-ali").map((c) => c.conflictId), [11]);
    assert.deepEqual(db.openRecordConflictsFor("p-ahmed").map((c) => c.conflictId), [12]);
    assert.deepEqual(db.openRecordConflicts().map((c) => c.conflictId), [11, 12, 13]);
  } finally {
    close();
  }
});

test("a conflict is settled once; the same settlement again changes nothing, a different one is refused", () => {
  const { db, close } = open();
  try {
    db.saveReceivedRecordConflict(conflict(), AT);
    const redone = { conflictId: 11, outcome: CONFLICT_RESOLUTION.REDONE, resolvedByPerson: "p-ali", redoChangeId: REDO, resolvedAt: "2026-12-06T12:00:00Z" };
    assert.deepEqual(db.resolveRecordConflict(redone), { changed: true });
    assert.deepEqual(db.resolveRecordConflict(redone), { changed: false });
    assert.throws(() => db.resolveRecordConflict({ ...redone, outcome: CONFLICT_RESOLUTION.DROPPED, redoChangeId: null }), /already settled/);
    assert.deepEqual(db.openRecordConflictsFor("p-ali"), [], "a settled conflict leaves the inbox");
    assert.throws(() => db.resolveRecordConflict({ ...redone, conflictId: 404 }), /holds no conflict/);
    assert.throws(() => db.resolveRecordConflict({ ...redone, redoChangeId: null }), /new change/);
  } finally {
    close();
  }
});

test("append-only on this computer too: no delete, no edit, and a settled conflict stays as settled", () => {
  const { db, close } = open();
  try {
    db.saveReceivedRecordConflict(conflict(), AT);
    assert.throws(() => db.db.exec("DELETE FROM record_conflicts"), /never deleted/);
    assert.throws(() => db.db.exec("UPDATE record_conflicts SET attempted_body_json = '{}'"), /only an open conflict/);
    assert.throws(() => db.db.exec("UPDATE record_conflicts SET reason = 'NOT_PERMITTED'"), /only an open conflict/);
    db.resolveRecordConflict({ conflictId: 11, outcome: CONFLICT_RESOLUTION.DROPPED, resolvedByPerson: "p-ali", redoChangeId: null, resolvedAt: AT });
    assert.throws(() => db.db.exec("UPDATE record_conflicts SET resolved_at = 'later'"), /only an open conflict/);
    assert.equal((db.db.prepare("SELECT COUNT(*) AS n FROM record_conflicts").get() as { n: number }).n, 1);
  } finally {
    close();
  }
});

test("the guards come back on every opening, and nothing writes a conflict on its own", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-conflicts-"));
  const dbPath = path.join(dir, "erp.db");
  try {
    const first = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir: MIGRATIONS });
    first.db.exec("DROP TRIGGER trg_record_conflicts_never_deleted");
    first.close();
    const again = new SqliteDatabase({ dbPath, schemaPath: SCHEMA, migrationsDir: MIGRATIONS });
    try {
      const guards = again.db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'record_conflicts' ORDER BY name").all() as Array<{ name: string }>;
      assert.deepEqual(guards.map((row) => row.name), ["trg_record_conflicts_never_deleted", "trg_record_conflicts_settled_once"]);
      assert.equal(again.openRecordConflicts().length, 0);
    } finally {
      again.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
