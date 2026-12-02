import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqliteDatabase, buildLeasedRecordRevisions } from "@erp/data";
import { applyEnvelope } from "./applyEnvelope.js";
import type { SyncEnvelope } from "./contract.js";
import { heldForUpdate, heldForUpdateCount } from "./heldForUpdate.js";
import { SyncPull } from "./pull.js";
import { readPullCursor } from "./pullCursor.js";
import { waitingSummary } from "./waiting.js";

// A COMPUTER BEHIND A NEWER ONE (owner, 2 Dec 2026: "i want so that even if my pc1 is on bigger version, the common
// changes like stock, customer balances and all should be same"). PC3 on v0.6.17 had refused, for good, every cash
// voucher v0.6.18 saved, because each carried a part v0.6.17 does not have. Now an older computer writes every part
// and column it has at once, keeps the arrival (local 132), and writes it whole after its update. A kind it cannot
// read at all is kept, not refused. Nothing a newer release sends is lost, and the pull never stops behind it.

const SCHEMA = path.resolve(import.meta.dirname, "../../data/src/local-schema.sql");
const NOW = "2026-12-02T10:00:00.000Z";

interface Pc { readonly db: SqliteDatabase; readonly close: () => void }

function openPc(name: string, holder = false): Pc {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `erp-newer-${name}-`));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "erp.db"), schemaPath: SCHEMA });
  if (holder) {
    db.db.prepare(
      `INSERT INTO sync_domain_leases (domain, holder_device_id, holder_label, epoch, barrier_seq, granted_at, project_key, fetched_at)
       VALUES ('RAW_MATERIAL_STORE', 'dev-pc1', 'PC 1', 1, 0, ?, 'https://test.supabase.co', ?)`
    ).run(NOW, NOW);
  }
  return { db, close: () => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

/** PC1's category record as it would send it, written by a newer release: one more column and one more part. */
function newerCategory(): SyncEnvelope {
  const pc1 = openPc("pc1", true);
  try {
    pc1.db.db.prepare("INSERT INTO inventory_categories (id, category_code, name, created_at, updated_at) VALUES ('c-1', 'C1', 'Leather', ?, ?)").run(NOW, NOW);
    buildLeasedRecordRevisions(pc1.db.db, NOW);
    const row = pc1.db.db.prepare("SELECT aggregate_type, aggregate_id, dedupe_key, payload_json FROM sync_outbox WHERE aggregate_type = 'INVENTORY_CATEGORY'").get() as Record<string, unknown>;
    const payload = JSON.parse(String(row.payload_json)) as { body: { row: Record<string, unknown>; children: Record<string, unknown> } } & Record<string, unknown>;
    payload.body.row.shade_code = "BLK";
    payload.body.children.newer_part = [{ row: { id: "n-1", category_id: "c-1" }, children: {} }];
    return {
      dedupeKey: String(row.dedupe_key), aggregateType: String(row.aggregate_type), aggregateId: String(row.aggregate_id),
      operation: "INSERT", payload, originDeviceId: "dev-pc1", createdAt: NOW,
    };
  } finally {
    pc1.close();
  }
}

const pullOf = (pc: Pc, envelopes: readonly SyncEnvelope[]) =>
  new SyncPull(pc.db.db, { fetchChanges: async (after) => envelopes.map((envelope, index) => ({ seq: index + 1, envelope })).filter((change) => change.seq > after) }, { now: () => Date.parse(NOW) });

/** What an update does to this database, for the test: the column it lacked, and a newer latest migration. */
function update(pc: Pc): void {
  pc.db.db.exec("ALTER TABLE inventory_categories ADD COLUMN shade_code TEXT");
  pc.db.db.prepare("INSERT INTO schema_migrations (version, applied_at) VALUES ('999_test_update', ?)").run(NOW);
}

test("a record from a newer release is written in every part this release has, and kept, not refused", () => {
  const pc3 = openPc("pc3");
  try {
    const outcome = applyEnvelope(pc3.db.db, newerCategory(), NOW);
    assert.equal(outcome.status, "APPLIED");
    assert.equal(outcome.newerRelease, "NEEDS_NEWER_RELEASE:newer_part,inventory_categories.shade_code");
    assert.equal((pc3.db.db.prepare("SELECT name FROM inventory_categories WHERE id = 'c-1'").get() as { name: string }).name, "Leather");
  } finally {
    pc3.close();
  }
});

test("the pull keeps it, moves on, says so, and writes it whole after this computer is updated", async () => {
  const pc3 = openPc("pc3");
  try {
    const envelope = newerCategory();
    const unknownKind: SyncEnvelope = { ...envelope, dedupeKey: "BRAND_NEW_KIND:x-1:1", aggregateType: "BRAND_NEW_KIND", aggregateId: "x-1", payload: { anything: 1 } };
    const first = await pullOf(pc3, [envelope, unknownKind]).runOnce();
    assert.equal(first.cursor, 2, "nothing waits behind them");
    assert.deepEqual(first.refused, [], "neither is refused");
    assert.equal(first.applied, 1, "the category is written now, in the parts this release has");
    assert.equal(first.heldForUpdate, 2);
    assert.deepEqual(heldForUpdate(pc3.db.db).map((held) => held.appliedInPart), [true, false]);
    const summary = waitingSummary(pc3.db.db, Date.parse(NOW));
    assert.deepEqual(summary.entries.map((entry) => entry.cause.kind), ["NEWER_RELEASE", "NEWER_RELEASE"]);

    // Another pass before an update tries nothing again.
    const again = await pullOf(pc3, [envelope, unknownKind]).runOnce();
    assert.equal(again.applied, 0);
    assert.equal(heldForUpdateCount(pc3.db.db), 2);

    update(pc3);
    const after = await pullOf(pc3, [envelope, unknownKind]).runOnce();
    assert.equal(after.applied, 0, "the column is written, but the record still has a part this test's update did not add");
    assert.equal((pc3.db.db.prepare("SELECT shade_code FROM inventory_categories WHERE id = 'c-1'").get() as { shade_code: string }).shade_code, "BLK");
    assert.deepEqual(heldForUpdate(pc3.db.db).map((held) => held.reason), ["NEEDS_NEWER_RELEASE:newer_part", "NEEDS_NEWER_RELEASE:BRAND_NEW_KIND"]);
    assert.equal(readPullCursor(pc3.db.db), 2);
  } finally {
    pc3.close();
  }
});

test("a replay never writes over a newer change of the same record", async () => {
  const pc3 = openPc("pc3");
  try {
    const old = newerCategory();
    await pullOf(pc3, [old]).runOnce();
    // A later revision of the same record arrives whole, from an updated PC1.
    const body = (old.payload as { body: { row: Record<string, unknown> } }).body;
    const later: SyncEnvelope = { ...old, dedupeKey: "INVENTORY_CATEGORY:c-1:2", payload: { ...old.payload, revision: 2, body: { row: { ...body.row, name: "Leather 2", shade_code: null }, children: {} } } };
    await pullOf(pc3, [old, later]).runOnce();
    update(pc3);
    await pullOf(pc3, [old, later]).runOnce();
    assert.equal((pc3.db.db.prepare("SELECT name FROM inventory_categories WHERE id = 'c-1'").get() as { name: string }).name, "Leather 2");
  } finally {
    pc3.close();
  }
});

test("once this computer is updated, a kept record that now fits applies whole and is let go", async () => {
  const pc3 = openPc("pc3");
  try {
    const withPart = newerCategory();
    const payload = withPart.payload as { body: { children: Record<string, unknown> } };
    delete payload.body.children.newer_part; // only a newer column this time
    const before = await pullOf(pc3, [withPart]).runOnce();
    assert.equal(before.heldForUpdate, 1);
    assert.equal((pc3.db.db.prepare("SELECT name FROM inventory_categories WHERE id = 'c-1'").get() as { name: string }).name, "Leather");
    update(pc3);
    const after = await pullOf(pc3, [withPart]).runOnce();
    assert.equal(after.applied, 1);
    assert.equal(after.heldForUpdate, 0);
    assert.equal((pc3.db.db.prepare("SELECT shade_code FROM inventory_categories WHERE id = 'c-1'").get() as { shade_code: string }).shade_code, "BLK");
    assert.deepEqual(waitingSummary(pc3.db.db, Date.parse(NOW)).entries, []);
  } finally {
    pc3.close();
  }
});
