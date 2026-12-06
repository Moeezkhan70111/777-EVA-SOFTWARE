import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { recordTypePermissionRows } from "@erp/domain";
import { LEASED_AGGREGATE_DOMAIN, SqliteDatabase, enterCloudAccountsMode } from "@erp/data";
import {
  adminImportRoles,
  claimExistingAccount,
  fetchAccountState,
  issueSystemActorKey,
  verifyLogin,
  type AccountCall,
  type AccountFunctionCaller,
  type AccountFunctionName,
} from "./accountsClient.js";
import { applyEnvelope } from "./applyEnvelope.js";
import type { SyncEnvelope } from "./contract.js";

// STAGE 2 ON A COMPUTER (docs/57 §4, §10, §12; docs/58 Stage 2; cloud 047-053, local 135).
//
// The cloud side is rehearsed in Postgres (migrations/supabase/rehearse_stage2_on_test.sql). This file proves the
// computer's side: the cloud's permission table is the app's, row for row; the answers of 047-053 are read whole; a
// person with several roles is written here with all of them; and an old local account's link arrives.

const CLOUD = path.resolve(import.meta.dirname, "../../../migrations/supabase");
const SCHEMA_PATH = path.resolve(import.meta.dirname, "../../data/src/local-schema.sql");

/** A caller that answers each call with the next queued answer, and keeps what it was asked. */
function fakeCaller(...answers: Array<Record<string, unknown>>): AccountFunctionCaller & { calls: Array<{ name: AccountFunctionName; args: Record<string, unknown> }> } {
  const calls: Array<{ name: AccountFunctionName; args: Record<string, unknown> }> = [];
  return {
    calls,
    async callAccountFunction(name, args): Promise<AccountCall> {
      calls.push({ name, args });
      const answer = answers.shift();
      return answer === undefined ? { kind: "UNREACHABLE", message: "no answer queued" } : { kind: "ANSWERED", answer };
    },
  };
}

const person = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  personId: "p-ali", revision: 3, email: "ali@777.pk", displayName: "Ali", status: "APPROVED", isAdmin: false,
  roleCode: "accounts", roleCodes: ["accounts", "store"], extraPermissions: ["stock.dana.view"], jobRole: "Munshi",
  authorityLevel: 10, credentialVersion: 1, permissionVersion: 4, isSystem: false, suggestedAccess: null, ...overrides,
});
const KEY = { keyId: "11111111-1111-4111-8111-111111111111", secret: "11".repeat(32), expiresAt: "2026-12-12T00:00:00Z" };
const signedIn = (overrides: Record<string, unknown> = {}) => ({ ok: true, person: person(), token: "t".repeat(64), expiresAt: "2026-12-05T20:00:00Z", ...overrides });

// ─── The permission table: one question in two places ──────────────────────

test("050's rows are exactly @erp/domain's permission table", () => {
  const sql = fs.readFileSync(path.join(CLOUD, "050_record_type_permissions.up.sql"), "utf8");
  const cloud = [...sql.matchAll(/\('([A-Z_]+)', '([a-z-]+)', (\d+), array\[([^\]]*)\]::text\[\]\)/g)].map((m) =>
    `${m[1]}/${m[2]}/${m[3]}/${[...(m[4] ?? "").matchAll(/'([^']+)'/g)].map((c) => c[1]).join("+")}`);
  const app = recordTypePermissionRows().map((row) => `${row.aggregateType}/${row.action}/${row.alternative}/${row.codes.join("+")}`);
  assert.ok(app.length > 0);
  assert.deepEqual(cloud.sort(), [...app].sort());
});

test("every leased record type has a row: the 34 of docs/58 §4, and PICTURE (045)", () => {
  const types = new Set(recordTypePermissionRows().map((row) => row.aggregateType));
  // Events and QR identities travel through their own scan pushes, not through a record's write channel (docs/58 §4).
  const streams = new Set(["RAW_MATERIAL_QR_BATCH", "RAW_MATERIAL_QR", "STOCK_EVENT", "CARTON_STOCK_EVENT"]);
  const records = Object.keys(LEASED_AGGREGATE_DOMAIN).filter((type) => !streams.has(type)).sort();
  assert.deepEqual([...types].sort(), records);
  assert.equal([...types].filter((type) => type !== "PICTURE").length, 34);
});

// ─── Sign-in answers carry the session key (051) ─────────────────────────────

test("a sign-in reads the person's roles, permission version and session key", async () => {
  const answer = await verifyLogin(fakeCaller(signedIn({ sessionKey: KEY })), "ali@777.pk", "Passw0rd1");
  assert.equal(answer.kind, "SIGNED_IN");
  if (answer.kind !== "SIGNED_IN") return;
  assert.deepEqual(answer.person.roleCodes, ["accounts", "store"]);
  assert.equal(answer.person.permissionVersion, 4);
  assert.deepEqual(answer.sessionKey, { keyId: KEY.keyId, secretHex: KEY.secret });
  assert.equal(answer.linked, false);
});

test("a cloud before 047/051 still signs people in: one role, version 1, no key", async () => {
  const old = person({ roleCode: "accounts" });
  delete old.roleCodes;
  delete old.permissionVersion;
  delete old.isSystem;
  const answer = await verifyLogin(fakeCaller(signedIn({ person: old })), "ali@777.pk", "Passw0rd1");
  assert.equal(answer.kind, "SIGNED_IN");
  if (answer.kind !== "SIGNED_IN") return;
  assert.deepEqual(answer.person.roleCodes, ["accounts"]);
  assert.equal(answer.person.permissionVersion, 1);
  assert.equal(answer.sessionKey, null);
});

test("a broken session key, or a system actor, is never a sign-in", async () => {
  const broken = await verifyLogin(fakeCaller(signedIn({ sessionKey: { keyId: KEY.keyId, secret: "short" } })), "a@b.c", "x");
  assert.equal(broken.kind, "UNREADABLE");
  const system = await verifyLogin(fakeCaller(signedIn({ person: person({ personId: "system-dev", isSystem: true }) })), "a@b.c", "x");
  assert.equal(system.kind, "UNREADABLE");
});

test("a claim that links this computer's old account says so, and sends the old username only when given", async () => {
  const caller = fakeCaller(signedIn({ linked: true, sessionKey: KEY }), signedIn());
  const linked = await claimExistingAccount(caller, "u-7", "ali@777.pk", "Passw0rd1", "Ali", null, "ali");
  assert.equal(linked.kind === "SIGNED_IN" && linked.linked, true);
  assert.equal(caller.calls[0]?.args.p_local_username, "ali");
  await claimExistingAccount(caller, "u-7", "ali@777.pk", "Passw0rd1", "Ali");
  assert.equal("p_local_username" in (caller.calls[1]?.args ?? {}), false, "an older cloud has no such argument");
});

// ─── Role import (049) ──────────────────────────────────────────────────────

const ROLE = { code: "accounts", name: "Accounts", description: null, loginPolicy: "ALWAYS_LOGGED_IN" as const, permissions: ["cash-voucher-form"] };

test("a role that differs stops the import with every difference, keep-both offered", async () => {
  const caller = fakeCaller({
    ok: false, reason: "ROLES_DIFFER",
    conflicts: [{ code: "accounts", kind: "SCREENS_DIFFER", name: "Accounts", keepBothCode: "accounts-pc3", keepBothName: "Accounts (PC3)",
      cloudName: "Accounts", cloudPermissions: ["party-form"], incomingPermissions: ["cash-voucher-form"], offered: "KEEP_BOTH" }],
  });
  const answer = await adminImportRoles(caller, "t", [ROLE], "pc3");
  assert.deepEqual(answer, { kind: "ROLES_DIFFER", conflicts: [{ code: "accounts", kind: "SCREENS_DIFFER", name: "Accounts", keepBothCode: "accounts-pc3", keepBothName: "Accounts (PC3)" }] });
  assert.equal(caller.calls[0]?.args.p_source, "pc3");
  assert.deepEqual(caller.calls[0]?.args.p_decisions, {});
});

test("a decided import answers what each code became", async () => {
  const caller = fakeCaller({ ok: true, imported: 1, merged: 0, mapping: { accounts: "accounts-pc3" } });
  const answer = await adminImportRoles(caller, "t", [ROLE], "pc3", { accounts: "KEEP_BOTH" });
  assert.deepEqual(answer, { kind: "IMPORTED", count: 1, merged: 0, mapping: { accounts: "accounts-pc3" } });
  const bad = await adminImportRoles(fakeCaller({ ok: true, imported: 1, merged: 0, mapping: { accounts: "Not A Code" } }), "t", [ROLE], "pc3");
  assert.equal(bad.kind, "UNREADABLE");
});

// ─── The system actor's key (053) ───────────────────────────────────────────

test("a computer reads its system actor key strictly", async () => {
  const ok = await issueSystemActorKey(fakeCaller({ ok: true, personId: "system-dev-a", permissionVersion: 1, sessionKey: KEY }));
  assert.deepEqual(ok, { kind: "SYSTEM_KEY", personId: "system-dev-a", permissionVersion: 1, sessionKey: { keyId: KEY.keyId, secretHex: KEY.secret } });
  const human = await issueSystemActorKey(fakeCaller({ ok: true, personId: "p-ali", permissionVersion: 1, sessionKey: KEY }));
  assert.equal(human.kind, "UNREADABLE", "a key for anyone but a system actor is not believed");
  const none = await issueSystemActorKey(fakeCaller({ ok: false, reason: "SYSTEM_ACTOR_NOT_FOUND" }));
  assert.deepEqual(none, { kind: "DECLINED", reason: "SYSTEM_ACTOR_NOT_FOUND" });
});

// ─── On this computer: several roles, and the links (local 135) ─────────────

function withDatabase(run: (db: SqliteDatabase) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "erp-stage2-"));
  const db = new SqliteDatabase({ dbPath: path.join(root, "pc.db"), schemaPath: SCHEMA_PATH });
  try {
    run(db);
  } finally {
    db.db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

let seq = 0;
function envelope(aggregateType: string, aggregateId: string, payload: Record<string, unknown>): SyncEnvelope {
  seq += 1;
  return {
    dedupeKey: `${aggregateType}:${aggregateId}:${String(payload.revision)}`, aggregateType, aggregateId, operation: "INSERT", payload,
    originDeviceId: "cloud", createdAt: `2026-12-05T10:00:${String(seq % 60).padStart(2, "0")}.000Z`,
  };
}
const role = (code: string, permissions: string[]) => ({ roleCode: code, revision: 1, deleted: false, name: code, description: null, loginPolicy: "ALWAYS_LOGGED_IN", permissions });

test("a person with two roles is written with both, and opens the screens of both", () => {
  withDatabase((db) => {
    enterCloudAccountsMode(db.db, "test");
    applyEnvelope(db.db, envelope("ACCOUNT_ROLE", "accounts", role("accounts", ["cash-voucher-form"])));
    applyEnvelope(db.db, envelope("ACCOUNT_ROLE", "store", role("store", ["store-scanning", "stock.upper.view"])));
    applyEnvelope(db.db, envelope("PERSON", "p-ali", person()));
    const roles = (db.db.prepare("SELECT role_code FROM user_role_assignments WHERE user_id = 'p-ali' ORDER BY role_code").all() as Array<{ role_code: string }>).map((r) => r.role_code);
    assert.deepEqual(roles, ["accounts", "store"]);
    const stored = db.db.prepare("SELECT permissions_json, permission_version FROM app_users WHERE id = 'p-ali'").get() as { permissions_json: string; permission_version: number };
    assert.equal(stored.permission_version, 4);
    for (const screen of ["cash-voucher-form", "store-scanning", "stock.upper.view", "stock.dana.view"]) {
      assert.ok((JSON.parse(stored.permissions_json) as string[]).includes(screen), screen);
    }
    // One role removed: the other stays, and so do its screens.
    applyEnvelope(db.db, envelope("PERSON", "p-ali", person({ revision: 4, roleCode: "store", roleCodes: ["store"], permissionVersion: 5 })));
    const after = JSON.parse((db.db.prepare("SELECT permissions_json FROM app_users WHERE id = 'p-ali'").get() as { permissions_json: string }).permissions_json) as string[];
    assert.ok(after.includes("store-scanning") && !after.includes("cash-voucher-form"));
  });
});

test("a person waits for every role they hold, not just the first", () => {
  withDatabase((db) => {
    enterCloudAccountsMode(db.db, "test");
    applyEnvelope(db.db, envelope("ACCOUNT_ROLE", "accounts", role("accounts", ["cash-voucher-form"])));
    applyEnvelope(db.db, envelope("PERSON", "p-ali", person()));
    assert.equal(db.db.prepare("SELECT 1 FROM app_users WHERE id = 'p-ali'").get(), undefined, "not written while store is missing");
  });
});

test("an old local account's link arrives, and an older revision of it does not undo a newer", () => {
  withDatabase((db) => {
    enterCloudAccountsMode(db.db, "test");
    const link = { deviceId: "dev-b", localUserId: "u-7", personId: "p-ali", localUsername: "ali", linked: true, linkedAt: "2026-12-05T10:00:00+00:00", revision: 2 };
    applyEnvelope(db.db, envelope("PERSON_LOCAL_ACCOUNT", "dev-b:u-7", link));
    applyEnvelope(db.db, envelope("PERSON_LOCAL_ACCOUNT", "dev-b:u-7", { ...link, revision: 1, personId: "p-other" }));
    const row = db.db.prepare("SELECT person_id, linked, revision FROM person_local_accounts WHERE device_id = 'dev-b' AND local_user_id = 'u-7'").get();
    assert.deepEqual({ ...row }, { person_id: "p-ali", linked: 1, revision: 2 });
  });
});

test("the account state reads the links, and a cloud before 052 has none", async () => {
  const base = { ok: true, roles: [], people: [], requests: [] };
  const before = await fetchAccountState(fakeCaller(base));
  assert.deepEqual(before.kind === "STATE" ? before.localAccounts : null, []);
  const broken = await fetchAccountState(fakeCaller({ ...base, localAccounts: [{ deviceId: "d" }] }));
  assert.equal(broken.kind, "UNREADABLE");
});

test("on this computer the Access screen still gives one role: giving one replaces the others", () => {
  withDatabase((db) => {
    const now = new Date().toISOString();
    db.db.prepare("INSERT INTO roles (role_code, role_name, created_at, updated_at) VALUES ('a', 'A', ?, ?), ('b', 'B', ?, ?)").run(now, now, now, now);
    const user = db.createUserAccount("zahid", "Passw0rd1");
    db.db.prepare("INSERT INTO user_role_assignments (user_id, role_code, assigned_at, updated_at) VALUES (?, 'a', ?, ?), (?, 'b', ?, ?)").run(user.id, now, now, user.id, now, now);
    db.assignUserRole(user.id, "b");
    const roles = (db.db.prepare("SELECT role_code FROM user_role_assignments WHERE user_id = ?").all(user.id) as Array<{ role_code: string }>).map((r) => r.role_code);
    assert.deepEqual(roles, ["b"]);
  });
});
