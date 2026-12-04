import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CLOUD_BODY_STATE, LEASED_AGGREGATE_DOMAIN, SqliteDatabase, readCloudCopy } from "@erp/data";
import { LEASE_DOMAIN, type LeaseDomain } from "@erp/domain";
import type { SyncEnvelope } from "./contract.js";
import { OutboxDrain } from "./drain.js";
import { SyncPull } from "./pull.js";
import type { SyncAck, SyncChange, SyncPullTransport, SyncTransport } from "./transport.js";

// STAGE 1, THE SYNC FOUNDATION (docs/57 section 6.1, docs/58 Stage 1, local 134). Each leased record learns what the
// cloud holds of it, and each queued change carries a change id and the revision it was based on. NOTHING DECIDES
// ANYTHING BY THEM YET: leases still decide who may write, the writer still numbers its revisions, and a refused
// revision is still a dead letter that leaves the local row alone. These tests hold both halves: the new facts are
// recorded, and the behaviour is the same as before. Real writers, capture triggers, builders, outbox, drain, pull and
// appliers; the cloud is a stand-in holding to push_leased_record's lease rule.

const SCHEMA = path.resolve(import.meta.dirname, "../../data/src/local-schema.sql");
const PROJECT = "https://test.supabase.co";
const clock = { ms: Date.now() + 86_400_000 };
const nowIso = () => new Date(clock.ms).toISOString();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

class Cloud {
  readonly log: SyncChange[] = [];
  /** When set, every accepted revision is answered as the cloud's SUPERSEDED. */
  superseding = false;
  readonly leases = new Map<LeaseDomain, { holder: string; epoch: number }>([
    [LEASE_DOMAIN.MASTER_DATA, { holder: "dev-pc1", epoch: 4 }],
    [LEASE_DOMAIN.PARTIES, { holder: "dev-pc1", epoch: 2 }],
  ]);

  private accept(envelope: SyncEnvelope, device: string): SyncAck {
    const domain = (LEASED_AGGREGATE_DOMAIN as Readonly<Record<string, LeaseDomain | undefined>>)[envelope.aggregateType];
    const lease = domain === undefined ? undefined : this.leases.get(domain);
    if (lease !== undefined && (lease.holder !== device || envelope.leaseEpoch !== lease.epoch)) {
      return { dedupeKey: envelope.dedupeKey, accepted: false, reason: "NOT_LEASE_HOLDER", failure: "REFUSED" };
    }
    if (this.superseding) return { dedupeKey: envelope.dedupeKey, accepted: true, superseded: true };
    if (!this.log.some((change) => change.envelope.dedupeKey === envelope.dedupeKey)) {
      this.log.push({ seq: this.log.length + 1, envelope: { ...envelope, originDeviceId: device } });
    }
    return { dedupeKey: envelope.dedupeKey, accepted: true };
  }

  as(device: string): SyncTransport & SyncPullTransport {
    return {
      send: async (envelopes) => envelopes.map((envelope) => this.accept(envelope, device)),
      fetchChanges: async (afterSeq, limit) => this.log.filter((change) => change.seq > afterSeq).slice(0, limit),
    };
  }
}

interface Pc { readonly name: string; readonly device: string; readonly dir: string; readonly db: SqliteDatabase }

function openPc(name: string, block: number, cloud: Cloud): Pc {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `erp-stage1-${name}-`));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "erp.db"), schemaPath: SCHEMA });
  const device = `dev-${name}`;
  db.setNumberBlock(block, "test");
  db.ensureOperationalContext({
    factoryId: "factory-777", factoryCode: "F777", factoryName: "777", workstationId: `ws-${name}`, workstationCode: `WS-${name}`, workstationName: name,
    deviceId: device, deviceName: name, appVersion: "1.0.0",
  });
  db.db.prepare("INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at) VALUES ('device.id', ?, ?)").run(device, nowIso());
  db.db.prepare("INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at) VALUES ('sync.pull.project', ?, ?)").run(PROJECT, nowIso());
  for (const [domain, lease] of cloud.leases) {
    db.db.prepare(
      `INSERT OR REPLACE INTO sync_domain_leases (domain, holder_device_id, holder_label, epoch, barrier_seq, granted_at, project_key, fetched_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
    ).run(domain, lease.holder, lease.holder, lease.epoch, nowIso(), PROJECT, nowIso());
  }
  return { name, device, dir, db };
}

async function pass(pc: Pc, cloud: Cloud): Promise<void> {
  pc.db.buildLeasedRecordRevisions(nowIso());
  const transport = cloud.as(pc.device);
  const retryPolicy = { maxAttempts: 2, baseBackoffMs: 1, maxBackoffMs: 1, staleInFlightMs: 120_000 };
  await new OutboxDrain(pc.db.db, transport, { deviceId: pc.device, now: nowIso, retryPolicy }).runOnce();
  await new SyncPull(pc.db.db, transport, { now: () => clock.ms, project: PROJECT }).runOnce();
  clock.ms += 3_600_000;
}

async function withTwoPcs(work: (cloud: Cloud, pc1: Pc, pc3: Pc) => Promise<void>): Promise<void> {
  const cloud = new Cloud();
  const pcs = [openPc("pc1", 1, cloud), openPc("pc3", 3, cloud)] as const;
  try {
    await work(cloud, ...pcs);
  } finally {
    for (const pc of pcs) {
      pc.db.close();
      fs.rmSync(pc.dir, { recursive: true, force: true });
    }
  }
}

const passBoth = async (cloud: Cloud, pc1: Pc, pc3: Pc) => {
  for (let round = 0; round < 2; round += 1) for (const pc of [pc1, pc3]) await pass(pc, cloud);
};

/** The payloads queued for one record, oldest first. */
function queued(pc: Pc, type: string, id: string): Array<Record<string, unknown>> {
  const rows = pc.db.db
    .prepare("SELECT payload_json FROM sync_outbox WHERE aggregate_type = ? AND aggregate_id = ? ORDER BY created_at, rowid")
    .all(type, id) as Array<{ payload_json: string }>;
  return rows.map((row) => JSON.parse(row.payload_json) as Record<string, unknown>);
}

const heldRevision = (pc: Pc, type: string, id: string): number =>
  Number((pc.db.db.prepare("SELECT revision FROM sync_record_revisions WHERE aggregate_type = ? AND record_id = ?").get(type, id) as { revision: number }).revision);

const addGroup = (pc: Pc, name = "SLIPPERS"): string => pc.db.createProductGroup({ groupName: name });

test("a queued change carries its own change id and the revision it was based on; revisions are numbered as before", async () => {
  await withTwoPcs(async (cloud, pc1, pc3) => {
    const groupId = addGroup(pc1);
    await passBoth(cloud, pc1, pc3);
    pc1.db.db.prepare("UPDATE product_groups SET group_name = ? WHERE id = ?").run("SLIPPERS MEN", groupId);
    await passBoth(cloud, pc1, pc3);

    const [first, second] = queued(pc1, "PRODUCT_GROUP", groupId);
    assert.ok(first !== undefined && second !== undefined, "two revisions queued");
    assert.equal(first.revision, 1, "the writer still numbers its revisions");
    assert.equal(second.revision, 2);
    assert.match(String(first.changeId), UUID);
    assert.match(String(second.changeId), UUID);
    assert.notEqual(first.changeId, second.changeId, "each change has its own id");
    assert.equal(first.baseRevision, 0, "a new record is based on revision 0");
    assert.equal(second.baseRevision, 1, "the edit was based on the revision the cloud accepted");
    assert.equal(heldRevision(pc1, "PRODUCT_GROUP", groupId), 2);
  });
});

test("the cloud's copy is recorded when the cloud accepts this computer's revision, and when another computer's arrives", async () => {
  await withTwoPcs(async (cloud, pc1, pc3) => {
    const groupId = addGroup(pc1);
    await passBoth(cloud, pc1, pc3);

    for (const pc of [pc1, pc3]) {
      const copy = readCloudCopy(pc.db.db, "PRODUCT_GROUP", groupId);
      assert.equal(copy?.cloudRevision, 1, `${pc.name} knows the cloud holds revision 1`);
      assert.equal(copy?.state, CLOUD_BODY_STATE.PRESENT, `${pc.name} holds the whole body`);
      assert.equal(copy?.state === CLOUD_BODY_STATE.PRESENT ? copy.body.row.group_name : null, "SLIPPERS", `${pc.name} holds the cloud's body`);
    }
    // The cloud's copy is a record of what travelled, not a second version of the row: the row is the same as before.
    assert.equal(
      (pc3.db.db.prepare("SELECT group_name FROM product_groups WHERE id = ?").get(groupId) as { group_name: string }).group_name,
      "SLIPPERS"
    );
  });
});

test("a refused revision is still a dead letter, the local row is NOT restored, and the cloud copy is not advanced", async () => {
  await withTwoPcs(async (cloud, pc1, pc3) => {
    const groupId = addGroup(pc1);
    await passBoth(cloud, pc1, pc3);
    // PC1 loses MASTER_DATA in the cloud, then edits: its revision is refused NOT_LEASE_HOLDER, as today.
    cloud.leases.set(LEASE_DOMAIN.MASTER_DATA, { holder: "dev-pc3", epoch: 5 });
    pc1.db.db.prepare("UPDATE product_groups SET group_name = ? WHERE id = ?").run("REFUSED NAME", groupId);
    for (let round = 0; round < 3; round += 1) await pass(pc1, cloud);

    const statuses = (pc1.db.db.prepare("SELECT status FROM sync_outbox WHERE aggregate_type = 'PRODUCT_GROUP' AND aggregate_id = ? ORDER BY created_at, rowid").all(groupId) as Array<{ status: string }>).map((row) => row.status);
    assert.deepEqual(statuses, ["SYNCED", "DEAD_LETTER"], "refused twice, parked as a dead letter, exactly as before");
    assert.equal(
      (pc1.db.db.prepare("SELECT group_name FROM product_groups WHERE id = ?").get(groupId) as { group_name: string }).group_name,
      "REFUSED NAME",
      "Stage 1 restores nothing: the local row keeps the change"
    );
    assert.equal(readCloudCopy(pc1.db.db, "PRODUCT_GROUP", groupId)?.cloudRevision, 1, "the cloud still holds revision 1");
    assert.equal(heldRevision(pc1, "PRODUCT_GROUP", groupId), 2, "the refused revision's number is spent, as before");
  });
});

test("a SUPERSEDED answer is delivered as before, but is not taken as the cloud's copy", async () => {
  await withTwoPcs(async (cloud, pc1) => {
    const groupId = addGroup(pc1);
    cloud.superseding = true;
    await pass(pc1, cloud);
    const status = (pc1.db.db.prepare("SELECT status FROM sync_outbox WHERE aggregate_type = 'PRODUCT_GROUP' AND aggregate_id = ?").get(groupId) as { status: string }).status;
    assert.equal(status, "SYNCED", "delivered, nothing left to send");
    assert.equal(readCloudCopy(pc1.db.db, "PRODUCT_GROUP", groupId)?.cloudRevision ?? null, null, "the cloud holds something newer: not this");
  });
});

test("an older revision acknowledged late never moves the cloud's copy backwards", async () => {
  await withTwoPcs(async (cloud, pc1, pc3) => {
    const groupId = addGroup(pc1);
    await passBoth(cloud, pc1, pc3);
    pc1.db.db.prepare("UPDATE product_groups SET group_name = ? WHERE id = ?").run("SECOND", groupId);
    await passBoth(cloud, pc1, pc3);
    // Revision 1 delivered again (a re-read of the log) is a duplicate: the copy stays at 2.
    cloud.log.push({ seq: cloud.log.length + 1, envelope: cloud.log[0]!.envelope });
    await passBoth(cloud, pc1, pc3);
    for (const pc of [pc1, pc3]) {
      const copy = readCloudCopy(pc.db.db, "PRODUCT_GROUP", groupId);
      assert.equal(copy?.cloudRevision, 2, pc.name);
      assert.equal(copy?.state === CLOUD_BODY_STATE.PRESENT ? copy.body.row.group_name : null, "SECOND", pc.name);
    }
  });
});

test("a failure recording the cloud copy never cuts the drain pass short: every event is settled once, and it is counted", async () => {
  await withTwoPcs(async (cloud, pc1) => {
    const first = addGroup(pc1, "SLIPPERS");
    const second = addGroup(pc1, "SANDALS");
    // Recording the copy fails on this computer (any database error), while marking the events sent still works.
    pc1.db.db.exec("CREATE TRIGGER test_fail_cloud_copy BEFORE UPDATE OF cloud_revision ON sync_record_revisions BEGIN SELECT RAISE(ABORT, 'disk said no'); END");
    pc1.db.buildLeasedRecordRevisions(nowIso());
    const retryPolicy = { maxAttempts: 2, baseBackoffMs: 1, maxBackoffMs: 1, staleInFlightMs: 120_000 };
    const drain = new OutboxDrain(pc1.db.db, cloud.as(pc1.device), { deviceId: pc1.device, now: nowIso, retryPolicy });
    const result = await drain.runOnce();

    assert.equal(result.synced, 2, "both delivered: the pass was not cut short");
    assert.equal(result.cloudCopyNotRecorded, 2);
    assert.match(String(result.cloudCopyError), /disk said no/);
    for (const id of [first, second]) {
      assert.deepEqual(queuedStatuses(pc1, id), ["SYNCED"], "settled as sent, never left in flight to be sent again");
      assert.deepEqual(readCloudCopy(pc1.db.db, "PRODUCT_GROUP", id), { state: CLOUD_BODY_STATE.UNKNOWN, cloudRevision: null }, "behind, never wrong");
    }
    assert.equal(cloud.log.length, 2);

    // Nothing is sent twice afterwards, and the next accepted change records the copy as normal.
    pc1.db.db.exec("DROP TRIGGER test_fail_cloud_copy");
    assert.equal((await drain.runOnce()).leased, 0);
    assert.equal(cloud.log.length, 2, "no duplicate push");
    pc1.db.db.prepare("UPDATE product_groups SET group_name = ? WHERE id = ?").run("SLIPPERS MEN", first);
    await pass(pc1, cloud);
    const copy = readCloudCopy(pc1.db.db, "PRODUCT_GROUP", first);
    assert.equal(copy?.state, CLOUD_BODY_STATE.PRESENT);
    assert.equal(copy?.cloudRevision, 2);
  });
});

test("a revision from a newer release, with parts this release cannot hold, is applied as before but its copy is INCOMPLETE", async () => {
  await withTwoPcs(async (cloud, pc1, pc3) => {
    const groupId = addGroup(pc1);
    await passBoth(cloud, pc1, pc3);
    // Revision 2 as a newer release would send it: a child table this release does not have, carrying a row.
    const original = cloud.log[0]!.envelope;
    const payload = original.payload as { body: { row: Record<string, unknown>; children: Record<string, unknown> } };
    const newer = {
      ...original,
      dedupeKey: `PRODUCT_GROUP:${groupId}:2`,
      payload: {
        recordId: groupId, revision: 2, deleted: false,
        body: { row: { ...payload.body.row, group_name: "SLIPPERS 2027" }, children: { ...payload.body.children, product_group_notes: [{ row: { id: "n-1", product_group_id: groupId, note: "new" }, children: {} }] } },
      },
    };
    cloud.log.push({ seq: cloud.log.length + 1, envelope: newer });
    await pass(pc3, cloud);

    assert.equal(
      (pc3.db.db.prepare("SELECT group_name FROM product_groups WHERE id = ?").get(groupId) as { group_name: string }).group_name,
      "SLIPPERS 2027",
      "what this release has is written, as before"
    );
    const copy = readCloudCopy(pc3.db.db, "PRODUCT_GROUP", groupId);
    assert.equal(copy?.state, CLOUD_BODY_STATE.INCOMPLETE, "not the cloud's whole record");
    assert.equal(copy?.cloudRevision, 2);
    assert.equal(copy !== null && copy.state === CLOUD_BODY_STATE.INCOMPLETE && "product_group_notes" in copy.partialBody.children, false, "nothing invented");
  });
});

function queuedStatuses(pc: Pc, id: string): string[] {
  return (pc.db.db.prepare("SELECT status FROM sync_outbox WHERE aggregate_type = 'PRODUCT_GROUP' AND aggregate_id = ?").all(id) as Array<{ status: string }>).map((row) => row.status);
}
