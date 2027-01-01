import { CARTON_STOCK_EVENT_TYPE, isCartonTransferMovement, isShowroomSaleMovement, STOCK_TRANSFER_DIRECTION, TRANSFER_STEP, writerSite } from "@erp/domain";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  LEASE_DOMAIN,
  LEASED_AGGREGATE_DOMAIN,
  MASTER_CAPTURE,
  SYNC_AGGREGATE,
  qrMasterDedupeKey,
  productionProducedDedupeKey,
  rawMaterialQrBatchDedupeKey,
  rawMaterialQrDedupeKey,
  readRawMaterialQrBatchPayload,
  readRawMaterialQrPayload,
  readStockEventPayload,
  stockEventDedupeKey,
  readCartonStockEventPayload,
  cartonStockEventDedupeKey,
} from "@erp/data";

// IS THE CLOUD SCHEMA ABLE TO HOLD WHAT THE LOCAL ONE CONTAINS?
//
// These checks read the SQL files and compare them. They do NOT run Postgres — there is no
// Postgres in this project and no connection to the Supabase project — so they prove the design,
// not the deployment. Nothing here claims the cloud works.
//
// They exist because this is the exact class of defect that was already in the repository: a
// cloud schema that enables Row Level Security on nineteen tables and defines no policy, and
// check constraints that predate the gatepass work and would refuse a carton at the gate. Both
// would have looked fine until a real computer tried to sync.
//
// What is checked:
//
//   * every value the local check constraints allow is allowed by the cloud's, after alignment
//   * every column the two event contracts carry exists on both sides
//   * no id column the contracts touch is still uuid, which the local model cannot fill
//   * every table the contracts use has at least one policy, and anon has none
//   * history cannot be edited: no update or delete is granted on events or the log
//   * the log's dedupe keys are built the same way on both sides

const ROOT = path.resolve(import.meta.dirname, "../../..");
const read = (relative: string): string => fs.readFileSync(path.join(ROOT, relative), "utf8");

const LOCAL_SCHEMA = read("packages/data/src/local-schema.sql");
const CLOUD_BASELINE = read("supabase/schema.sql");
const ALIGNMENT = read("migrations/supabase/002_align_with_local_model.up.sql");
const EVENT_LOG = read("migrations/supabase/003_sync_event_log.up.sql");
const POLICIES = read("migrations/supabase/004_rls_policies.up.sql");

/**
 * The same file with its line comments removed.
 *
 * These migrations explain themselves at length, and a check that scans the raw text will
 * eventually match a sentence instead of a statement — which is exactly what happened to the
 * "anon is granted nothing" check the first time a comment mentioned granting something to anon.
 * A test that cries wolf over prose is worse than no test.
 *
 * Crude on purpose: it would also strip a `--` inside a string literal, and none of these files
 * has one.
 */
const sqlOnly = (text: string): string => text.replace(/--[^\n]*/g, "");

/** The values a `CHECK (col IN (...))` allows, from whichever file declares it. */
function checkValues(sql: string, column: string): string[] {
  const pattern = new RegExp(`${column}\\s+in\\s*\\(([^)]*)\\)`, "i");
  const match = pattern.exec(sql);
  if (match === null) return [];
  return [...match[1].matchAll(/'([^']*)'/g)].map((hit) => hit[1] as string).sort();
}

/** The column names declared inside one `create table` / `CREATE TABLE` block. */
function tableColumns(sql: string, table: string): string[] {
  const pattern = new RegExp(`create table if not exists ${table}\\s*\\(([\\s\\S]*?)\\n\\);`, "i");
  const match = pattern.exec(sql);
  assert.ok(match, `${table} not found`);
  return (match[1] as string)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/^(primary key|foreign key|check|unique|constraint)\b/i.test(line))
    .map((line) => (line.split(/\s+/)[0] ?? "").toLowerCase())
    .filter((name) => name !== "");
}

// ─── check constraints ──────────────────────────────────────────────────────

test("the cloud allows every carton status and location the local model allows", () => {
  const localStatus = checkValues(LOCAL_SCHEMA, "current_status");
  const localLocation = checkValues(LOCAL_SCHEMA, "current_location_type");
  assert.ok(localStatus.includes("TO_GATE") && localStatus.includes("ON_GATE"), "the local gate statuses");
  assert.ok(localLocation.includes("GATE"), "the local gate location");

  // The baseline is deliberately checked too: it is where the drift was, and a future edit that
  // reintroduces it should fail here rather than in the factory.
  const baselineStatus = checkValues(CLOUD_BASELINE, "current_status");
  assert.ok(
    !baselineStatus.includes("TO_GATE"),
    "the baseline is known to be missing the gate statuses -- if this now passes, migration 002 may be redundant"
  );

  const alignedStatus = checkValues(ALIGNMENT, "current_status");
  const alignedLocation = checkValues(ALIGNMENT, "current_location_type");
  for (const value of localStatus) {
    assert.ok(alignedStatus.includes(value), `the cloud must allow the status ${value}`);
  }
  for (const value of localLocation) {
    assert.ok(alignedLocation.includes(value), `the cloud must allow the location ${value}`);
  }
});

test("the cloud log accepts exactly the two aggregate types that have contracts", () => {
  const logged: readonly string[] = checkValues(EVENT_LOG, "aggregate_type");
  assert.deepEqual([...logged], [SYNC_AGGREGATE.PRODUCTION_PRODUCED, SYNC_AGGREGATE.QR_MASTER].sort());
  // The types with no contract must not be loggable: their payloads cannot rebuild their rows.
  for (const absent of ["PRODUCTION_EVENT", "DISPATCH_EVENT", "RETURN_EVENT", "PROJECTION"]) {
    assert.equal(logged.includes(absent), false, `${absent} must not be loggable yet`);
  }
});

// ─── columns the contracts need ─────────────────────────────────────────────

test("every column the two contracts write exists in both schemas", () => {
  const needed = {
    qr_master: [
      "qr_id",
      "product_variant_id",
      "current_status",
      "current_location_type",
      "current_location_id",
      "first_event_id",
      "created_at",
      "updated_at",
    ],
    production_events: [
      "id",
      "qr_id",
      "product_variant_id",
      "event_type",
      "event_ts_local",
      "event_date",
      "event_hour",
      "factory_id",
      "workstation_id",
      "operator_id",
      "device_id",
      "article_snapshot",
      "color_snapshot",
      "size_snapshot",
      "serial_snapshot",
      "metadata_json",
      "created_at",
      "sync_status",
      "retry_count",
      "source_app",
    ],
  };

  for (const [table, columns] of Object.entries(needed)) {
    const local = tableColumns(LOCAL_SCHEMA, table);
    const cloud = tableColumns(CLOUD_BASELINE, table);
    for (const column of columns) {
      assert.ok(local.includes(column), `${table}.${column} must exist locally`);
      assert.ok(cloud.includes(column), `${table}.${column} must exist in the cloud`);
    }
  }
});

test("the alignment converts every id and timestamp the contracts carry away from uuid", () => {
  // The local model stores all of these as TEXT. factories.id is the literal 'factory-777', so a
  // uuid column cannot hold it and every production event would be refused on its factory key.
  const mustBecomeText = [
    "alter table factories alter column id type text",
    "alter table workstations alter column id type text",
    "alter table workstations alter column factory_id type text",
    "alter table operators alter column id type text",
    "alter table product_variants alter column id type text",
    "alter table qr_master alter column product_variant_id type text",
    "alter table qr_master alter column first_event_id type text",
    "alter table production_events alter column id type text",
    "alter table production_events alter column product_variant_id type text",
    "alter table production_events alter column factory_id type text",
    "alter table production_events alter column workstation_id type text",
    "alter table production_events alter column operator_id type text",
  ];
  for (const statement of mustBecomeText) {
    assert.ok(ALIGNMENT.includes(statement), `migration 002 must contain: ${statement}`);
  }

  // metadata_json as jsonb would reorder keys, so the text that comes back is not the text that
  // went in -- and the contract promises the recorded value, character for character.
  assert.ok(
    ALIGNMENT.includes("alter table production_events alter column metadata_json type text"),
    "metadata_json must not stay jsonb"
  );
  assert.ok(CLOUD_BASELINE.includes("metadata_json jsonb"), "the baseline is where that came from");
});

// ─── Row Level Security ─────────────────────────────────────────────────────

test("the baseline really does enable RLS without a single policy", () => {
  // The finding this whole migration exists for. If this ever fails, the baseline has gained
  // policies of its own and migration 004 needs re-reading before it is applied.
  assert.ok(CLOUD_BASELINE.includes("enable row level security"), "the baseline enables RLS");
  assert.equal(
    /^\s*create policy/im.test(CLOUD_BASELINE),
    false,
    "the baseline defines no policy, so everything is denied until 004 is applied"
  );
});

test("every table the contracts use has a policy, and anon has none", () => {
  const tables = [
    "factories",
    "workstations",
    "operators",
    "product_variants",
    "qr_master",
    "production_events",
    "sync_event_log",
    "device_accounts",
  ];
  for (const table of tables) {
    assert.ok(
      new RegExp(`create policy \\w+ on ${table}\\b`).test(POLICIES),
      `${table} must have at least one policy, or RLS denies it entirely`
    );
  }

  // The anon key ships inside the desktop application, so it must be worth nothing by itself.
  // Scanned without comments: the prose explains what Supabase grants anon by default, and a
  // raw-text scan matches that sentence instead of a statement.
  const statements = sqlOnly(POLICIES);
  assert.equal(/create policy[\s\S]*?\bto anon\b/.test(statements), false, "no policy may grant anon anything");
  assert.equal(/\bgrant\b[^;]*\bto anon\b/.test(statements), false, "anon must not be granted a table privilege");
  for (const table of tables) {
    assert.ok(POLICIES.includes(`revoke all on ${table} from anon`), `anon must be revoked on ${table}`);
  }
});

test("RLS is never turned off to make something work", () => {
  for (const [name, sql] of [
    ["002", ALIGNMENT],
    ["003", EVENT_LOG],
    ["004", POLICIES],
  ] as const) {
    const statements = sqlOnly(sql);
    assert.equal(/disable row level security/i.test(statements), false, `migration ${name} must not disable RLS`);
    assert.equal(/force row level security/i.test(statements), false, `migration ${name} must not force-override RLS`);
  }
});

test("history cannot be rewritten by a client", () => {
  // No update or delete policy on the tables that hold what the factory did.
  for (const table of ["production_events", "qr_master", "sync_event_log"]) {
    assert.equal(
      new RegExp(`create policy \\w+ on ${table}\\s*\\nfor (update|delete)`).test(POLICIES),
      false,
      `${table} must have no update or delete policy`
    );
  }
  assert.ok(
    POLICIES.includes("revoke update, delete on qr_master, production_events from authenticated"),
    "update and delete must be revoked outright, not merely unpoliced"
  );
  assert.ok(
    POLICIES.includes("revoke insert, update, delete on sync_event_log from authenticated"),
    "the log must be unwritable by a client -- the triggers fill it"
  );
  // And the database refuses a change even if a privileged path tried one.
  assert.ok(EVENT_LOG.includes("sync_event_log is append-only"), "the log has an append-only trigger");
});

test("a device cannot write master data, invent a product, or skip enrolment", () => {
  for (const table of ["factories", "workstations", "operators", "product_variants"]) {
    assert.equal(
      new RegExp(`create policy \\w+ on ${table}\\s*\\nfor insert`).test(POLICIES),
      false,
      `${table} must be read-only to a device`
    );
  }
  // Both references to the NEW row are qualified with the table name. Unqualified, a name that
  // also exists inside the subquery resolves to the SUBQUERY's column, and the check collapses
  // into "does any row exist at all" -- which passes for every insert and enforces nothing.
  assert.ok(
    POLICIES.includes("exists (select 1 from product_variants pv where pv.id = qr_master.product_variant_id)"),
    "a carton may only be registered against a product that already exists, checked against the new row"
  );
  assert.ok(
    POLICIES.includes("exists (select 1 from qr_master qm where qm.qr_id = production_events.qr_id)"),
    "a production event may only be written for a carton that is already registered"
  );
  assert.equal(
    /where qm\.qr_id = qr_id\b/.test(POLICIES),
    false,
    "an unqualified new-row reference would make the check meaningless"
  );
  assert.ok(POLICIES.includes("is_enrolled_device()"), "every write asks whether the caller is an enrolled device");
  assert.ok(
    POLICIES.includes("and event_type = 'PRODUCED'"),
    "only the one event type with a contract may be written"
  );
});

// ─── the defects a manual review found, pinned so they cannot come back ─────

test("a policy is never written for a table whose Row Level Security is off", () => {
  // A policy on a table with RLS off does nothing. Supabase grants every privilege on a new
  // public table to anon and authenticated, so that combination leaves the table wide open — it
  // is how sync_event_log was briefly readable by any account in the project.
  const enabled = new Set(
    [...`${CLOUD_BASELINE}\n${ALIGNMENT}\n${EVENT_LOG}\n${POLICIES}`.matchAll(
      /alter table (\w+) enable row level security/gi
    )].map((hit) => (hit[1] as string).toLowerCase())
  );
  const policed = new Set(
    [...POLICIES.matchAll(/create policy \w+ on (\w+)/gi)].map((hit) => (hit[1] as string).toLowerCase())
  );
  for (const table of policed) {
    assert.ok(enabled.has(table), `${table} has a policy but its RLS is never enabled`);
  }
  assert.ok(policed.has("sync_event_log") && enabled.has("sync_event_log"), "the log is both policed and enabled");
});

test("a column default is dropped before its type changes, never after", () => {
  // `alter column ... type text` re-evaluates the column's DEFAULT against the new type, and
  // now() has no cast to text. Dropping the default afterwards is too late: the type change has
  // already failed and taken the whole transaction with it.
  const statements = ALIGNMENT.split("\n");
  const position = (needle: string): number => statements.findIndex((line) => line.includes(needle));

  for (const column of [
    "qr_master alter column created_at",
    "qr_master alter column updated_at",
    "production_events alter column created_at",
  ]) {
    const dropAt = position(`${column} drop default`);
    const typeAt = position(`${column} type text`);
    assert.ok(dropAt >= 0, `${column} must drop its default`);
    assert.ok(typeAt >= 0, `${column} must change type`);
    assert.ok(dropAt < typeAt, `${column}: the default must be dropped BEFORE the type changes`);
  }
});

test("every column the alignment touches actually exists in the baseline", () => {
  // report_daily_summary is keyed on (report_date, factory_id) and has no product_variant_id. The
  // alignment named one anyway, which fails at apply time with "column does not exist".
  const touched = [...ALIGNMENT.matchAll(/alter table (\w+) alter column (\w+)/gi)].map((hit) => ({
    table: (hit[1] as string).toLowerCase(),
    column: (hit[2] as string).toLowerCase(),
  }));
  assert.ok(touched.length > 0, "the alignment changes some columns");

  const cache = new Map<string, string[]>();
  for (const { table, column } of touched) {
    if (!cache.has(table)) cache.set(table, tableColumns(CLOUD_BASELINE, table));
    assert.ok(
      (cache.get(table) ?? []).includes(column),
      `${table}.${column} is altered but does not exist in supabase/schema.sql`
    );
  }

  // Same for the foreign keys it recreates.
  const recreated = [...ALIGNMENT.matchAll(/foreign key \((\w+)\) references (\w+)\((\w+)\)/gi)];
  for (const hit of recreated) {
    const referenced = (hit[2] as string).toLowerCase();
    const referencedColumn = (hit[3] as string).toLowerCase();
    if (!cache.has(referenced)) cache.set(referenced, tableColumns(CLOUD_BASELINE, referenced));
    assert.ok(
      (cache.get(referenced) ?? []).includes(referencedColumn),
      `${referenced}.${referencedColumn} is referenced but does not exist`
    );
  }
});

test("every security definer function pins an EMPTY search path and qualifies what it reads", () => {
  // A path pinned to `public` is only safe while no client role can create objects there, which
  // is a default of someone else's. An empty path removes the assumption: pg_catalog stays
  // reachable whatever happens, and everything else has to be written out in full.
  const declarations: Array<[string, string, string]> = [
    ["is_enrolled_device", POLICIES, "public.device_accounts"],
    ["current_factory_id", POLICIES, "public.device_accounts"],
    ["log_qr_master_insert", EVENT_LOG, "public.sync_event_log"],
    ["log_production_produced_insert", EVENT_LOG, "public.sync_event_log"],
  ];

  for (const [fn, sql, reads] of declarations) {
    const declaration = new RegExp(`function public\\.${fn}\\(\\)[\\s\\S]*?\\n\\$\\$;`).exec(sql);
    assert.ok(declaration, `${fn} must be declared, schema-qualified`);
    const body = declaration?.[0] ?? "";
    assert.match(body, /security definer/, `${fn} must be security definer`);
    assert.match(body, /set search_path = ''/, `${fn} must pin an empty search path`);
    assert.ok(body.includes(reads), `${fn} must read ${reads} by its full name`);
    // With an empty path, an unqualified table reference would fail at run time, not at apply
    // time -- so the bare name must not appear at all.
    const bare = reads.replace("public.", "");
    assert.equal(
      new RegExp(`(from|into|join)\\s+${bare}\\b`).test(body),
      false,
      `${fn} must never reference ${bare} unqualified`
    );
  }

  // auth.uid() lives in the auth schema and is already qualified, so an empty path cannot break
  // it. COALESCE and || are SQL constructs and are not qualifiable at all, which is fine:
  // pg_catalog is always searched first and cannot be shadowed.
  assert.ok(POLICIES.includes("auth.uid()"), "the helpers read the caller from auth.uid()");
  assert.equal(/[^.]\buid\(\)/.test(POLICIES.replace(/auth\.uid\(\)/g, "")), false, "uid() must always be qualified");
});

test("no client role may call the trigger functions, or burn positions in the log", () => {
  // Postgres grants EXECUTE on a new function to PUBLIC, and Supabase grants it to anon and
  // authenticated as well -- and a direct grant is NOT removed by revoking from PUBLIC, so each
  // named role has to be revoked too.
  for (const fn of ["log_qr_master_insert", "log_production_produced_insert", "refuse_sync_log_change"]) {
    assert.ok(
      EVENT_LOG.includes(`revoke all on function public.${fn}() from public, anon, authenticated;`),
      `${fn} must be revoked from PUBLIC, anon and authenticated`
    );
  }

  // The revokes must come AFTER the triggers exist: EXECUTE is checked when a trigger is
  // created, so revoking first would refuse the CREATE TRIGGER itself.
  const lastTrigger = EVENT_LOG.lastIndexOf("create trigger");
  const firstRevoke = EVENT_LOG.indexOf("revoke all on function");
  assert.ok(firstRevoke > lastTrigger, "the function revokes must follow every create trigger");

  // A bigserial has a sequence of its own, and Supabase grants ALL ON SEQUENCES in public by
  // default -- so a client that cannot write a row could still advance the sequence.
  assert.ok(
    EVENT_LOG.includes("revoke all on sequence public.sync_event_log_seq_seq from public, anon, authenticated;"),
    "the log's sequence must not be reachable by a client"
  );
  // The owner must keep it: the triggers run as their definer and call nextval().
  assert.equal(
    /revoke[^;]*on sequence[^;]*from[^;]*\b(postgres|owner|current_user)\b/.test(EVENT_LOG),
    false,
    "the sequence must never be revoked from its owner"
  );
});

test("the helpers keep the one EXECUTE grant a policy needs", () => {
  // A policy expression is evaluated with the QUERYING role's privileges, so a device that could
  // not call is_enrolled_device() would have every policy below fail rather than simply deny.
  // The trigger functions are the opposite case and are granted to nobody.
  for (const fn of ["is_enrolled_device", "current_factory_id"]) {
    assert.ok(
      POLICIES.includes(`revoke all on function public.${fn}() from public, anon, authenticated;`),
      `${fn} must be taken from everyone first`
    );
    assert.ok(
      POLICIES.includes(`grant execute on function public.${fn}() to authenticated;`),
      `${fn} must be given back to a signed-in caller`
    );
  }
  // Privilege for the trigger functions lives in 003, beside the triggers, and nowhere else.
  assert.equal(
    /on function public\.log_/.test(POLICIES),
    false,
    "004 must not also revoke the trigger functions -- one place only"
  );
  assert.equal(
    /grant execute on function public\.(log_|refuse_)/.test(EVENT_LOG),
    false,
    "no client role may be granted execute on a trigger function"
  );
});

// ─── the log and the local outbox agree ─────────────────────────────────────

test("the cloud builds the same dedupe key the local outbox builds", () => {
  // The same business event must be the same event on both sides, or a push would be logged twice
  // and every computer would apply it twice.
  assert.equal(qrMasterDedupeKey("SK9_BLACK_7/10_000001"), "QR_MASTER:SK9_BLACK_7/10_000001");
  assert.equal(productionProducedDedupeKey("event-1"), "PRODUCTION_PRODUCED:event-1");
  assert.ok(EVENT_LOG.includes("'QR_MASTER:' || new.qr_id"), "the trigger builds the carton key the same way");
  assert.ok(
    EVENT_LOG.includes("'PRODUCTION_PRODUCED:' || new.id"),
    "the trigger builds the scan key the same way"
  );
  assert.ok(EVENT_LOG.includes("on conflict (dedupe_key) do nothing"), "and a repeat takes no second position");
});

test("the cloud payload names exactly the fields the receiving side reads", () => {
  // The reader refuses a payload missing any of these, so a mismatch here would mean every event
  // the cloud logged was rejected on arrival.
  const qrFields = ["qrId", "productVariantId", "createdAt"];
  const scanFields = [
    "eventId",
    "qrId",
    "productVariantId",
    "occurredAt",
    "eventDate",
    "eventHour",
    "factoryId",
    "workstationId",
    "operatorId",
    "deviceId",
    "article",
    "color",
    "size",
    "serial",
    "metadataJson",
    "createdAt",
    "sourceApp",
  ];
  for (const field of [...qrFields, ...scanFields]) {
    assert.ok(EVENT_LOG.includes(`'${field}',`), `the trigger must carry ${field}`);
  }
  // eventHour has to arrive as a number: the reader refuses a string.
  assert.ok(EVENT_LOG.includes("new.event_hour::int"), "eventHour must be a number, not text");
});

// ─── the event log is scoped to one factory ─────────────────────────────────
//
// Migration 004 scoped a direct read of production_events to the caller's factory and scoped the
// log carrying those same events to enrolment alone, so the log was a way round the policy: a
// device could read another factory's PRODUCED events — factoryId, workstationId, operatorId and
// every article, colour, size and serial snapshot — out of its own change feed.
//
// Migration 005 gives a log row a real factory_id, written by the trigger from
// production_events.factory_id, and filters the read by it. These checks read the file; the
// isolation itself is then DEMONSTRATED below by evaluating the policy's own expression.

const FACTORY_SCOPE = read("migrations/supabase/005_sync_event_log_factory_scope.up.sql");
const FACTORY_SCOPE_DOWN = read("migrations/supabase/005_sync_event_log_factory_scope.down.sql");

/** The body of the one `using ( ... )` in a policy definition, balanced-paren aware. */
function usingExpression(sql: string, policy: string): string {
  const start = sqlOnly(sql).indexOf(`create policy ${policy}`);
  assert.ok(start >= 0, `${policy} is not defined`);
  const from = sqlOnly(sql).indexOf("using (", start);
  assert.ok(from >= 0, `${policy} has no using clause`);
  const text = sqlOnly(sql);
  let depth = 0;
  for (let at = from + "using ".length; at < text.length; at += 1) {
    if (text[at] === "(") depth += 1;
    if (text[at] === ")") {
      depth -= 1;
      if (depth === 0) return text.slice(from + "using (".length, at).trim();
    }
  }
  assert.fail(`${policy}'s using clause is unbalanced`);
}

test("the log carries a factory of its own, and a production event cannot be logged without one", () => {
  assert.match(
    FACTORY_SCOPE,
    /alter table sync_event_log add column if not exists factory_id text references factories\(id\)/,
    "the association is a real column with a real foreign key, not a payload field"
  );

  // The trigger takes the event's own column. The payload is client-supplied and must never be
  // what a policy trusts.
  assert.match(
    FACTORY_SCOPE,
    /origin_device_id, factory_id\s*\)/,
    "the trigger inserts into the new column"
  );
  assert.match(FACTORY_SCOPE, /new\.device_id,\s*new\.factory_id\s*\)/, "and takes it from the event row");
  assert.ok(
    !/factory_id = current_factory_id\(\)[^)]*\)\s*,/.test(FACTORY_SCOPE),
    "the trigger must not stamp the signed-in device's factory onto someone else's event"
  );
  // Against the STATEMENTS, not the prose: this file's own header discusses payload->>'factoryId'
  // as the thing it refuses to use, and a raw-text check would match the sentence explaining the
  // defect instead of the SQL. That is the trap sqlOnly exists for.
  assert.ok(
    !sqlOnly(FACTORY_SCOPE).includes('payload->>'),
    "nothing may be scoped by a factory read out of the client's own document"
  );

  // The constraint is what makes a null meaningful: a stated decision about carton identities,
  // never a production event that slipped through unlabelled.
  const constraint = /check \(\s*\(aggregate_type = 'PRODUCTION_PRODUCED' and factory_id is not null\)\s*or \(aggregate_type = 'QR_MASTER' and factory_id is null\)\s*\)/;
  assert.match(FACTORY_SCOPE, constraint, "the scope constraint must pin both event types");

  // The labels on rows that already exist come from the table, by id — never from the payload.
  assert.match(FACTORY_SCOPE, /from production_events as events\s*\n\s*where events\.id = log\.aggregate_id/);
});

test("the log's read policy filters by factory, and the append-only guarantee survives the backfill", () => {
  const expression = usingExpression(FACTORY_SCOPE, "device_reads_sync_event_log");
  assert.ok(expression.includes("is_enrolled_device()"), "enrolment is still required");
  assert.ok(expression.includes("current_factory_id()"), "and so is the caller's own factory");

  // 004's version, which this replaces, was enrolment and nothing else.
  assert.notEqual(expression.replace(/\s+/g, " "), "is_enrolled_device()");

  // The one write to history is fenced, and the fence is put back in the same transaction.
  const disabled = FACTORY_SCOPE.indexOf("disable trigger trg_sync_event_log_immutable");
  const update = FACTORY_SCOPE.indexOf("update sync_event_log");
  const enabled = FACTORY_SCOPE.indexOf("enable trigger trg_sync_event_log_immutable");
  assert.ok(disabled >= 0 && update > disabled && enabled > update, "the backfill is fenced by the trigger");
  assert.ok(FACTORY_SCOPE.trimEnd().endsWith("commit;"), "and it is all one transaction");
  assert.ok(
    !/drop trigger if exists trg_sync_event_log_immutable/.test(FACTORY_SCOPE),
    "the append-only trigger is disabled and re-enabled, never dropped"
  );

  // Order and position are untouched. The only statement naming seq is the index that makes the
  // new filter cheap: nothing alters the column, renumbers it or touches its sequence.
  const statements = sqlOnly(FACTORY_SCOPE);
  assert.ok(statements.includes('idx_sync_event_log_factory_seq on sync_event_log(factory_id, seq)'));
  assert.ok(!/alter column seq|drop column.*seq|setval|restart with/i.test(statements), 'seq is untouched');
});

test("the rollback restores exactly what 004 and 003 had, and says what it costs", () => {
  assert.equal(
    usingExpression(FACTORY_SCOPE_DOWN, "device_reads_sync_event_log").replace(/\s+/g, " "),
    "is_enrolled_device()",
    "the down file puts 004's policy back verbatim"
  );
  assert.match(FACTORY_SCOPE_DOWN, /drop constraint if exists sync_event_log_factory_scope/);
  assert.match(FACTORY_SCOPE_DOWN, /drop column if exists factory_id/);
  // The trigger has to stop writing the column before the column is dropped.
  assert.ok(
    FACTORY_SCOPE_DOWN.indexOf("create or replace function public.log_production_produced_insert") <
      FACTORY_SCOPE_DOWN.indexOf("drop column if exists factory_id"),
    "the trigger is restored before the column goes"
  );
  assert.match(FACTORY_SCOPE_DOWN, /RE-OPENS THE CROSS-FACTORY READ/, "and it warns what reversing means");
});

// ─── the isolation itself, evaluated ────────────────────────────────────────
//
// There is no PostgreSQL here, so the policy cannot be exercised against the real server. What
// CAN be done is better than a reimplementation: the `using (...)` expression is lifted out of
// the migration file as written and evaluated by SQLite against rows standing in for two
// factories' events. Only the two helper functions are substituted — is_enrolled_device() is the
// caller being enrolled, current_factory_id() is which factory they are enrolled for — and those
// are exactly what migration 004 defines them to return.
//
// It proves the EXPRESSION isolates. It does not prove Supabase applies it; applying the
// migration and reading as two different device accounts is the only thing that proves that.

/** Rows as the log would hold them after 005. */
const LOG_ROWS = [
  { seq: 1, aggregate_type: "QR_MASTER", aggregate_id: "SK9_BLACK_7/10_000001", factory_id: null },
  { seq: 2, aggregate_type: "PRODUCTION_PRODUCED", aggregate_id: "event-a1", factory_id: "factory-a" },
  { seq: 3, aggregate_type: "PRODUCTION_PRODUCED", aggregate_id: "event-b1", factory_id: "factory-b" },
  { seq: 4, aggregate_type: "PRODUCTION_PRODUCED", aggregate_id: "event-a2", factory_id: "factory-a" },
  { seq: 5, aggregate_type: "QR_MASTER", aggregate_id: "SK9_BLACK_7/10_000002", factory_id: null },
];

/** What one caller may see, by running the named migration's own predicate over those rows. */
function visibleTo(
  enrolled: boolean,
  factoryId: string | null,
  policySql: string = FACTORY_SCOPE
): Array<{ seq: number; aggregate_id: string }> {
  const predicate = usingExpression(policySql, "device_reads_sync_event_log")
    .replace(/is_enrolled_device\(\)/g, enrolled ? "1" : "0")
    .replace(/current_factory_id\(\)/g, factoryId === null ? "null" : `'${factoryId}'`);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "erp-factory-scope-"));
  const raw = new DatabaseSync(path.join(root, "policy.db"));
  try {
    raw.exec(
      `CREATE TABLE sync_event_log (
         seq INTEGER PRIMARY KEY, aggregate_type TEXT NOT NULL,
         aggregate_id TEXT NOT NULL, factory_id TEXT
       )`
    );
    const insert = raw.prepare(
      "INSERT INTO sync_event_log (seq, aggregate_type, aggregate_id, factory_id) VALUES (?, ?, ?, ?)"
    );
    for (const row of LOG_ROWS) insert.run(row.seq, row.aggregate_type, row.aggregate_id, row.factory_id);

    return raw
      .prepare(`SELECT seq, aggregate_id FROM sync_event_log WHERE ${predicate} ORDER BY seq ASC`)
      .all() as Array<{ seq: number; aggregate_id: string }>;
  } finally {
    raw.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("migration 004's policy leaked every factory's production events -- the defect, reproduced", () => {
  // The same rows, under the policy as 004 wrote it. This is what the fix is for, kept here so
  // that a future edit which quietly widens the predicate back out fails loudly instead of
  // passing because the other tests only check the new file.
  const underOldPolicy = visibleTo(true, "factory-a", POLICIES).map((row) => row.aggregate_id);
  assert.ok(
    underOldPolicy.includes("event-b1"),
    "004 showed a factory-A device factory B's production event -- the whole reason for 005"
  );
  assert.equal(underOldPolicy.length, LOG_ROWS.length, "it showed every row in the log");

  // And under 005 the same caller does not.
  assert.ok(!visibleTo(true, "factory-a").map((row) => row.aggregate_id).includes("event-b1"));
});

test("a device of factory A cannot read factory B's production events, and still reads its own", () => {
  const a = visibleTo(true, "factory-a");
  const b = visibleTo(true, "factory-b");

  assert.deepEqual(
    a.filter((row) => row.aggregate_id.startsWith("event-")).map((row) => row.aggregate_id),
    ["event-a1", "event-a2"],
    "A sees its own production and nothing of B's"
  );
  assert.deepEqual(
    b.filter((row) => row.aggregate_id.startsWith("event-")).map((row) => row.aggregate_id),
    ["event-b1"],
    "and B sees only its own"
  );
  assert.ok(!a.some((row) => row.aggregate_id === "event-b1"), "B's event is invisible to A");
  assert.ok(!b.some((row) => row.aggregate_id.startsWith("event-a")), "and A's are invisible to B");
});

test("a device that is not enrolled reads nothing at all, and cannot be enrolled without a factory", () => {
  assert.deepEqual(visibleTo(false, "factory-a"), [], "enrolment is the first gate, and it is absolute");

  // The policy's global branch does not re-check enrolment, so it would show the carton rows to
  // a caller who was enrolled but had no factory. That state cannot exist, and this is why: both
  // helpers read the same row under the same conditions, and the column they disagree about is
  // NOT NULL. If that ever stops being true, the branch needs its own guard.
  assert.ok(
    sqlOnly(POLICIES).includes("factory_id text not null references factories(id)"),
    "device_accounts.factory_id must stay NOT NULL, or an enrolled device could have no factory"
  );
});

test("carton identities stay global, deliberately, and only carton identities may be unlabelled", () => {
  const a = visibleTo(true, "factory-a");
  const b = visibleTo(true, "factory-b");
  const cartons = (rows: Array<{ aggregate_id: string }>) =>
    rows.filter((row) => row.aggregate_id.startsWith("SK9")).map((row) => row.aggregate_id);

  // A carton identity has no factory anywhere in the model, and the qr_master table it describes
  // is readable by every enrolled device. Scoping the log while the table stays open would
  // protect nothing, so these rows are global BY DECISION -- recorded here so that changing it
  // is a deliberate act with a failing test, not a silent drift.
  assert.deepEqual(cartons(a), ["SK9_BLACK_7/10_000001", "SK9_BLACK_7/10_000002"]);
  assert.deepEqual(cartons(b), cartons(a), "both factories see the same carton identities");

  // The constraint is what stops that decision leaking into production events: an unlabelled
  // PRODUCTION_PRODUCED row cannot exist, so it can never ride the global branch.
  const predicate = usingExpression(FACTORY_SCOPE, "device_reads_sync_event_log");
  assert.match(
    predicate.replace(/\s+/g, " "),
    /factory_id is null and aggregate_type = 'QR_MASTER'/,
    "the global branch is reachable only by a carton identity"
  );
});

test("the cursor still advances over the gaps scoping leaves behind", () => {
  // A sees positions 1, 2, 4, 5 and never learns that 3 exists. The puller advances its cursor
  // over the settled prefix of what it FETCHED, so an invisible position is not a hole it waits
  // at -- it is simply not there. (pull.ts already proves the waiting behaviour for a position
  // that IS fetched and cannot be applied; this is the weaker case.)
  const seen = visibleTo(true, "factory-a").map((row) => row.seq);
  assert.deepEqual(seen, [1, 2, 4, 5], "the run is sparse, and strictly increasing");
  assert.deepEqual([...seen].sort((left, right) => left - right), seen, "order by seq is unchanged");
});

// ─── migration 006: binding a cloud account to one computer ─────────────────
//
// STATIC CHECKS ONLY, like everything else in this file. They read the SQL and assert what it
// says. They do NOT run PostgreSQL, so none of them is evidence that the server enforces any
// of it — only that the file asks for it. Applying 006 and claiming the same enrolment from
// two accounts is the only thing that proves enforcement.
//
// 004 authorises a write on one question: is the caller enrolled? The answer comes from
// auth.uid(), which is two strings in an environment. Copy them and a second computer is
// indistinguishable. 006 binds the account to a device id and a workstation, makes every write
// prove a current claim, and takes the direct insert privilege away so there is no second path.

const CLAIMS = read("migrations/supabase/006_device_claims.up.sql");
const CLAIMS_DOWN = read("migrations/supabase/006_device_claims.down.sql");
const MIGRATION_README = read("migrations/supabase/README.md");
const VARIANT_PUSH = read("migrations/supabase/008_push_product_variant.up.sql");

/** The body of one `create or replace function public.<name>(...)` block, comments stripped. */
function functionBody(sql: string, name: string): string {
  const statements = sqlOnly(sql);
  const start = statements.indexOf(`create or replace function public.${name}(`);
  assert.ok(start >= 0, `${name} is not defined`);
  const open = statements.indexOf("$$", start);
  const close = statements.indexOf("$$", open + 2);
  assert.ok(open >= 0 && close > open, `${name} has no dollar-quoted body`);
  return statements.slice(open + 2, close);
}

const WRITE_RPCS = ["push_qr_master", "push_production_produced"] as const;

test("an account is bound to exactly one device and one workstation", () => {
  assert.match(CLAIMS, /alter table device_accounts add column if not exists device_id text/);
  // One device id to at most one account. The other direction is auth_user_id being the
  // primary key already, which 004 declares.
  assert.match(
    CLAIMS,
    /create unique index if not exists idx_device_accounts_device_id on device_accounts\(device_id\)/,
    "a device id must not be shared by two accounts"
  );
  assert.match(read("migrations/supabase/004_rls_policies.up.sql"), /auth_user_id uuid primary key/);

  // Nullable, because existing enrolments have none and inventing one would be guessing which
  // computer they are. Every function therefore has to refuse a null binding -- next test.
  assert.ok(!/add column if not exists device_id text not null/.test(CLAIMS));
});

test("a claim is monotonic, locked, and refuses every incomplete or revoked binding", () => {
  const claim = functionBody(CLAIMS, "claim_device");
  assert.ok(claim.includes("for update"), "the row lock is what stops two claims taking one epoch");
  assert.match(claim, /claim_epoch \+ 1/, "the epoch only ever goes up");
  assert.ok(claim.includes("gen_random_uuid()"), "each claim gets a fresh holder");

  for (const refusal of ["NOT_ENROLLED", "REVOKED", "BINDING_INCOMPLETE", "DEVICE_MISMATCH", "WORKSTATION_MISMATCH"]) {
    assert.ok(claim.includes(refusal), `a claim must refuse ${refusal}`);
  }
});

test("a call with no authenticated user is refused before anything is looked up or written", () => {
  const claim = functionBody(CLAIMS, "claim_device");

  // auth.uid() is null in the Supabase SQL editor (owner connection, no PostgREST request) and
  // for any JWT without a `sub`. Before the guard, the lookup found no row, the NOT_ENROLLED
  // branch tried to log the refusal, and device_claim_events.auth_user_id is `not null` -- so
  // the insert raised and the reasoned refusal never came back. Confirmed in the disposable
  // project on 2026-10-18.
  const guard = claim.indexOf("if auth.uid() is null then");
  assert.ok(guard >= 0, "claim_device must refuse a call that has no authenticated user");

  const lookup = claim.indexOf("select * into account");
  assert.ok(lookup >= 0, "the account lookup must still be there");
  assert.ok(guard < lookup, "the guard must come BEFORE the lookup, or the old path runs first");

  // And before every audit insert, which is the statement that actually failed.
  const firstInsert = claim.indexOf("insert into public.device_claim_events");
  assert.ok(firstInsert >= 0, "refusals are still audited");
  assert.ok(guard < firstInsert, "nothing may be written before the guard decides");

  // The reason the client already classifies, so no transport change is needed for it.
  assert.match(
    claim.slice(guard, lookup),
    /return jsonb_build_object\('ok', false, 'reason', 'NOT_ENROLLED'\)/,
    "the guard returns a refusal, and returns it rather than raising"
  );

  // THE FIXES THAT WERE NOT MADE. Each would have made the audit less trustworthy than no row.
  assert.match(CLAIMS, /auth_user_id uuid not null/, "auth_user_id must stay not null");
  assert.ok(
    !/coalesce\(auth\.uid\(\)/.test(sqlOnly(CLAIMS)),
    "no sentinel uuid stands in for a caller that did not identify itself"
  );
});

test("claim_is_current still refuses by raising, and never logs an audit row", () => {
  const guard = functionBody(CLAIMS, "claim_is_current");

  // It has the same null-uid path -- the lookup finds nothing -- but it RAISES rather than
  // inserting, so it was never affected and must not acquire an insert now. A write here would
  // be rolled back by the raise that follows it anyway, so an audit insert in this function
  // records nothing and can only reintroduce the not-null failure.
  assert.ok(
    !guard.includes("insert into public.device_claim_events"),
    "claim_is_current must not log: its own raise would roll the row back"
  );
  assert.ok(!guard.includes("insert into"), "it writes nothing at all");

  for (const refusal of ["NOT_ENROLLED", "REVOKED", "BINDING_INCOMPLETE", "NOT_CLAIMED", "CLAIM_SUPERSEDED"]) {
    assert.match(
      guard,
      new RegExp(`raise exception '${refusal}' using errcode = '42501'`),
      `${refusal} must stay a raise with an insufficient-privilege code`
    );
  }
  // It returns the account on success, so a caller cannot mistake a refusal for a row.
  assert.match(guard, /return account;/);
});

test("every supported write validates the claim in the same transaction as the write", () => {
  for (const rpc of WRITE_RPCS) {
    const body = functionBody(CLAIMS, rpc);
    assert.match(
      body,
      /account := public\.claim_is_current\(p_epoch, p_holder\);/,
      `${rpc} must validate the claim`
    );
    // Validated BEFORE anything is inserted, in the same function body, which PostgREST runs
    // as one transaction.
    assert.ok(
      body.indexOf("claim_is_current") < body.indexOf("insert into public."),
      `${rpc} must check the claim before it writes`
    );
    assert.ok(body.includes("on conflict"), `${rpc} must stay idempotent for a retried push`);
  }

  // The shared check takes a share lock, so a concurrent claim_device() -- which takes `for
  // update` -- waits for this write to commit. An epoch that validates is still current when
  // the row lands, which is the difference between atomic and merely close.
  const guard = functionBody(CLAIMS, "claim_is_current");
  assert.ok(guard.includes("for share"), "the guard must block a concurrent claim");
  for (const refusal of ["NOT_ENROLLED", "REVOKED", "BINDING_INCOMPLETE", "NOT_CLAIMED", "CLAIM_SUPERSEDED"]) {
    assert.ok(guard.includes(refusal), `a stale claim must be refused with ${refusal}`);
  }
});

test("there is no direct insert left that could skip the claim", () => {
  assert.match(
    sqlOnly(CLAIMS),
    /revoke insert on qr_master, production_events from authenticated/,
    "the privilege the whole file rests on"
  );
  // And nothing hands it back in the same file.
  assert.ok(
    !/grant insert on qr_master|grant select, insert on qr_master/.test(sqlOnly(CLAIMS)),
    "006 must not re-grant what it revokes"
  );
});

test("a production event must match the account's factory AND its workstation", () => {
  const body = functionBody(CLAIMS, "push_production_produced");
  assert.ok(body.includes("WRONG_FACTORY"), "the factory is checked");
  assert.ok(body.includes("WRONG_WORKSTATION"), "and so is the workstation, which 004 never did");
  assert.match(body, /item->>'factory_id' is distinct from account\.factory_id/);
  assert.match(body, /item->>'workstation_id' is distinct from account\.workstation_id/);
  assert.ok(body.includes("QR_NOT_REGISTERED_YET"), "the carton must already be registered");

  // The policy is brought into line too, so the two cannot drift if a grant ever returns.
  assert.match(CLAIMS, /workstation_id = current_workstation_id\(\)/);
  assert.match(CLAIMS, /create or replace function public\.current_workstation_id\(\) returns text/);
});

/** The per-row loop of a push RPC: everything between `loop` and `end loop`, comments stripped. */
function pushLoop(name: string): string {
  const body = functionBody(CLAIMS, name);
  const open = body.indexOf("loop");
  const close = body.indexOf("end loop");
  assert.ok(open >= 0 && close > open, `${name} has no per-row loop`);
  return body.slice(open + "loop".length, close);
}

test("a production event must also carry the account's own device id", () => {
  const loop = pushLoop("push_production_produced");

  // production_events.device_id is free text with no foreign key, and 004 had no way to check
  // it. Without this a legitimate claim holder could attribute work to any device id it liked,
  // as long as the factory and workstation were its own.
  assert.match(
    loop,
    /item->>'device_id' is distinct from account\.device_id/,
    "the submitted device id must be compared with the account's registered one"
  );
  assert.ok(loop.includes("WRONG_DEVICE"), "and a mismatch must be refused as WRONG_DEVICE");
  assert.ok(
    loop.indexOf("WRONG_DEVICE") < loop.indexOf("insert into public.production_events"),
    "checked before the write, like every other guard here"
  );

  // MATCHING: `is distinct from` is false when the two are equal, so a correct device id falls
  // straight through to the insert. Exactly one comparison of this column exists, so there is no
  // second rule that could refuse a matching one.
  assert.equal(
    [...loop.matchAll(/item->>'device_id' is distinct from/g)].length,
    1,
    "one rule for the device id, not two"
  );

  // NULL: `is distinct from` is TRUE against a non-null value, so a null submitted device id is
  // a mismatch and not an unanswered comparison. The only case that would let a null through is
  // null-against-null, and that cannot arise -- claim_is_current has already refused an account
  // whose own device_id is null, so the right-hand side is never null here.
  const guard = functionBody(CLAIMS, "claim_is_current");
  assert.match(guard, /account\.device_id is null or account\.workstation_id is null/);
  assert.ok(guard.includes("BINDING_INCOMPLETE"), "an unbound account never reaches a push");
  // A null is caught by the payload guard first, which is where its reason comes from.
  assert.match(loop, /item->>'device_id' is null/, "a null device id is PAYLOAD_INCOMPLETE");
});

test("an unacceptable production event is refused on its own, not at the batch's expense", () => {
  const loop = pushLoop("push_production_produced");

  // The two foreign keys 002 re-adds that nothing else in this function covered. Neither is
  // master data that synchronises -- the README's provisioning step says the owner creates each
  // computer's operators and the product_variants its cartons belong to -- so an unprovisioned
  // one is an expected condition, not a corrupt payload.
  assert.match(
    loop,
    /not exists \(select 1 from public\.product_variants pv where pv\.id = item->>'product_variant_id'\)/,
    "the product variant must be checked, as push_qr_master already checks it"
  );
  assert.ok(loop.includes("UNKNOWN_PRODUCT_VARIANT"));
  assert.match(
    loop,
    /item->>'operator_id' is not null\s+and not exists \(select 1 from public\.operators o where o\.id = item->>'operator_id'\)/,
    "a named operator must exist"
  );
  assert.ok(loop.includes("UNKNOWN_OPERATOR"));

  // Only a NAMED operator has to exist. The column is nullable and an event without one is
  // valid, which is why operator_id is absent from the payload-completeness list.
  assert.ok(!loop.includes("'operator_id' is null"), "a missing operator is not a refusal");

  for (const guard of ["UNKNOWN_PRODUCT_VARIANT", "UNKNOWN_OPERATOR"]) {
    assert.ok(
      loop.indexOf(guard) < loop.indexOf("insert into public.production_events"),
      `${guard} must be decided before the row is written`
    );
  }
});

test("no row in a push batch can abort the rows beside it", () => {
  for (const rpc of WRITE_RPCS) {
    const loop = pushLoop(rpc);

    // THIS IS THE PROPERTY THAT MATTERS. A raise inside the loop rolls the whole function back,
    // and the drain settles a thrown push as a TRANSIENT failure for every row it leased.
    // Transient attempts are unbounded by design, so such a row is never parked: one
    // unacceptable event would stall the outbox instead of being refused.
    assert.ok(!/\braise\b/.test(loop), `${rpc} must not raise from inside its per-row loop`);

    // And every refusal ends that row and only that row.
    const refusals = [...loop.matchAll(/'outcome', 'REFUSED'/g)].length;
    const continues = [...loop.matchAll(/\bcontinue;/g)].length;
    assert.ok(refusals > 0, `${rpc} must be able to refuse a row`);
    assert.equal(continues, refusals, `${rpc}: every REFUSED must continue to the next row`);
  }

  // A payload that is not an array still raises, and should: it is one answer about the whole
  // call, not a verdict on any row. Outside the loop, which is why the check above scopes to it.
  for (const rpc of WRITE_RPCS) {
    assert.match(functionBody(CLAIMS, rpc), /raise exception 'ROWS_NOT_AN_ARRAY'/);
  }
});

test("carton identities stay global, and their opening state is not the caller's to choose", () => {
  const body = functionBody(CLAIMS, "push_qr_master");
  // Option A, decided 2026-10-17: qr_master has no tenant column and 006 does not invent one.
  assert.ok(!body.includes("factory_id"), "push_qr_master must not scope cartons by factory");
  // The opening state is written here, so there is no parameter through which to ask for another.
  assert.match(body, /'PRODUCED', 'FACTORY', null/);
  assert.ok(body.includes("UNKNOWN_PRODUCT_VARIANT"), "the product must exist, as 004 required");
});

// ─── migration 008: a computer may send the products its cartons belong to ──
//
// Static, like everything above: these read the SQL. Only applying 008 and pushing the same new
// product from two computers proves the server behaves this way.

test("a variant push accepts no price at all, and writes the opening status itself", () => {
  const body = functionBody(VARIANT_PUSH, "push_product_variant");

  // No parameter can carry money, so the company's pricing cannot leave the building by mistake.
  assert.match(
    VARIANT_PUSH,
    /create or replace function public\.push_product_variant\(p_epoch bigint, p_holder uuid, p_rows jsonb\)/
  );
  for (const money of ["cost_price'", "selling_price'"]) {
    assert.ok(!body.includes(money), `a variant push must not read ${money} from the payload`);
  }
  // The columns are named in the insert only to write null into them.
  assert.match(body, /item->>'description', null, null,/);
  // ACTIVE is written here rather than accepted, as push_qr_master writes PRODUCED.
  assert.match(body, /'ACTIVE', \(item->>'created_at'\)::timestamptz/);

  // Insert-only: nothing about an arriving copy may rewrite a product already here.
  assert.ok(!/do update/i.test(body), "a variant push must never update an existing row");
  assert.match(body, /on conflict \(id\) do nothing/);

  // The claim is validated in the same transaction as the write, exactly as the other pushes do.
  assert.match(body, /account := public\.claim_is_current\(p_epoch, p_holder\)/);

  // Products belong to no factory, by the decision of 2026-10-17 recorded in 005.
  assert.ok(!body.includes("factory_id"), "a product is not scoped by factory");
});

test("the (article, color, size) clash is refused by name, and can never raise out of the loop", () => {
  const body = functionBody(VARIANT_PUSH, "push_product_variant");

  // product_variants carries UNIQUE (article, color, size) as well as its primary key, and
  // variant ids are generated wherever the product was created. Two computers creating SK46
  // BLACK 4/6 therefore hold the same product under different ids, and `on conflict (id)` does
  // not cover that constraint. Unhandled it raises, the drain calls the whole batch transient,
  // and transient attempts are unbounded -- so it would stall the outbox, not park one row.
  assert.match(body, /existing\.id is distinct from item->>'id'/);
  assert.match(body, /when unique_violation then/, "the race the pre-check cannot win is caught");

  // REFUSED, not DUPLICATE: calling it a duplicate would retire the queued row while the id the
  // cloud holds is still not the id this computer's cartons name, so every carton of that
  // product would then be refused with nothing left in the queue to explain why.
  const clashes = body.match(/VARIANT_IDENTITY_CLASH/g) ?? [];
  assert.equal(clashes.length, 2, "both the pre-check and the backstop answer with the reason");
  assert.ok(!/'DUPLICATE'[^;]*unique_violation/s.test(body));
});

test("the direct insert on product_variants is not reopened, and execute is granted on purpose", () => {
  // PostgreSQL grants EXECUTE to PUBLIC on a new function, and Supabase adds anon and
  // authenticated, so it has to be revoked by name before anything is given back.
  assert.match(
    VARIANT_PUSH,
    /revoke all on function public\.push_product_variant\(bigint, uuid, jsonb\) from public, anon, authenticated/
  );
  assert.match(
    VARIANT_PUSH,
    /grant execute on function public\.push_product_variant\(bigint, uuid, jsonb\) to authenticated/
  );
  // This RPC is the only way a client may add a product: 004 revoked the direct insert and
  // nothing here restores it.
  assert.ok(
    !/grant insert on (table )?(public\.)?product_variants/i.test(VARIANT_PUSH),
    "the direct insert stays closed"
  );
  // A security definer function bypasses RLS, so it must pin an empty search path.
  assert.match(VARIANT_PUSH, /security definer\s+set search_path = ''/);
});

test("every security definer function pins an empty search path and is granted on purpose", () => {
  const definers = [
    "current_workstation_id",
    "claim_device",
    "claim_is_current",
    "heartbeat_device",
    "push_qr_master",
    "push_production_produced",
  ];
  const statements = sqlOnly(CLAIMS);
  for (const name of definers) {
    const declaration = statements.slice(statements.indexOf(`create or replace function public.${name}(`));
    const header = declaration.slice(0, declaration.indexOf("$$"));
    assert.ok(header.includes("security definer"), `${name} must run as the owner`);
    assert.ok(header.includes("set search_path = ''"), `${name} must pin an EMPTY search path`);
    assert.match(statements, new RegExp(`revoke all on function public\\.${name}\\(`), `${name} must be revoked first`);
  }

  // Callable by a signed-in device; the internal guard and the log trigger are not.
  for (const callable of ["claim_device", "heartbeat_device", "push_qr_master", "push_production_produced", "current_workstation_id"]) {
    assert.match(statements, new RegExp(`grant execute on function public\\.${callable}\\(.*\\) to authenticated`));
  }
  for (const internal of ["claim_is_current", "refuse_claim_log_change"]) {
    assert.ok(
      !new RegExp(`grant execute on function public\\.${internal}\\(`).test(statements),
      `${internal} must stay owner-only`
    );
  }
});

test("the claim audit is append-only, unreadable by a client, and holds no secret", () => {
  assert.match(CLAIMS, /create table if not exists device_claim_events/);
  assert.match(CLAIMS, /alter table device_claim_events enable row level security/);
  assert.ok(
    !/create policy .* on device_claim_events/.test(sqlOnly(CLAIMS)),
    "no policy: RLS with none denies everything, which is what the owner's record wants"
  );
  assert.match(sqlOnly(CLAIMS), /revoke all on device_claim_events from anon, authenticated/);
  assert.match(sqlOnly(CLAIMS), /revoke all on sequence device_claim_events_seq_seq from anon, authenticated/);
  assert.match(CLAIMS, /create trigger trg_device_claim_events_immutable\s*\nbefore update or delete on device_claim_events/);
  assert.match(functionBody(CLAIMS, "refuse_claim_log_change"), /raise exception 'device_claim_events is append-only'/);

  // Columns hold ids and short machine-readable reasons. Nothing that could carry a token.
  for (const forbidden of ["token", "password", "secret", "anon_key", "refresh"]) {
    assert.ok(!sqlOnly(CLAIMS).toLowerCase().includes(forbidden), `006 must not mention ${forbidden}`);
  }
});

test("the rollback says what reversing it costs", () => {
  assert.match(CLAIMS_DOWN, /RE-OPENS UNBOUND ACCESS/);
  assert.match(CLAIMS_DOWN, /RE-ENABLES REVOKED DEVICES/);
  // The warning wraps across a comment line, so the prefix sits between the two words.
  assert.match(
    CLAIMS_DOWN,
    /Supabase[\s\S]{0,8}Auth user is ALSO disabled/,
    "revocation only survives a rollback if the auth user is disabled too"
  );
  assert.match(CLAIMS_DOWN, /DISCARDS THE AUDIT/);

  // And it really does restore what 004 had: the grant back, the policy without the
  // workstation clause, then the functions and columns in dependency order.
  assert.match(CLAIMS_DOWN, /grant insert on qr_master, production_events to authenticated/);
  const restored = sqlOnly(CLAIMS_DOWN);
  assert.ok(!/workstation_id = current_workstation_id\(\)/.test(restored), "004's policy had no workstation clause");
  assert.ok(
    restored.indexOf("grant insert on qr_master") < restored.indexOf("drop function if exists public.push_production_produced"),
    "the privilege returns before the functions that replaced it are dropped"
  );
  assert.ok(
    restored.indexOf("drop function if exists public.current_workstation_id") <
      restored.indexOf("alter table device_accounts drop column if exists device_id"),
    "nothing may still read a column that is about to go"
  );
});

test("both new files are one transaction, and the README states the order and the risk", () => {
  for (const file of [CLAIMS, CLAIMS_DOWN]) {
    assert.ok(file.trimStart().startsWith("--"), "each file explains itself first");
    assert.ok(sqlOnly(file).trimStart().startsWith("begin;"));
    assert.ok(file.trimEnd().endsWith("commit;"));
  }
  assert.match(MIGRATION_README, /`schema\.sql` → `002` → `003` → … → `019`/);
  // A migration that cuts off older clients has to say so where the order is read.
  assert.match(MIGRATION_README, /A client from before 018 cannot sync once it is applied/);
});

test("the README's apply order names every migration in the folder", () => {
  // It once stopped at 006 while twelve more were applied to test. Every up file is a row.
  const folder = path.join(ROOT, "migrations/supabase");
  const ups = fs.readdirSync(folder).filter((name) => /^0\d\d_.*\.up\.sql$/.test(name) && !name.startsWith("001_"));
  assert.ok(ups.length >= 17, "the folder holds 002 onwards");
  for (const name of ups) {
    assert.ok(MIGRATION_README.includes(`\`${name}\``), `${name} is missing from the README's apply order`);
  }
});

test("no PL/pgSQL if or elsif holds a bare case expression", () => {
  // PL/pgSQL reads an if's condition up to the first then outside parentheses -- a case's own
  // then included. 026 once failed to create on test for this. Parenthesised, the case is fine.
  // STATIC CHECK over one-line conditions. Only PostgreSQL creating the function proves it.
  const folder = path.join(ROOT, "migrations/supabase");
  for (const name of fs.readdirSync(folder).filter((file) => file.endsWith(".sql"))) {
    for (const line of sqlOnly(read(`migrations/supabase/${name}`)).split("\n")) {
      if (!/^\s*(if|elsif)\b/i.test(line)) continue;
      let bare = line;
      while (/\([^()]*\)/.test(bare)) bare = bare.replace(/\([^()]*\)/g, "");
      assert.doesNotMatch(bare, /\bcase\b/i, `${name}: wrap the case in parentheses -- ${line.trim()}`);
    }
  }
});

// ─── the claim holder is not readable through an ordinary query ─────────────
//
// Eviction only works because a superseded device cannot learn the epoch and holder that
// replaced its own. Two copies of one enrolment share one auth.uid(), and migration 004 grants
// a table-level select on device_accounts with a policy letting a device read its own row — so
// without the restriction below the evicted copy could SELECT the current claim state and keep
// writing, never calling claim_device and never being evicted. The mechanism would be
// decorative.
//
// STATIC CHECKS. They read the SQL. Whether PostgreSQL enforces the privileges this way is not
// something a text assertion can show.

/** The column list of one `grant select (...) on <table> to <role>` statement. */
function grantedColumns(sql: string, table: string, role: string): string[] {
  const pattern = new RegExp(`grant select \\(([^)]*)\\) on ${table} to ${role}`, "i");
  const match = pattern.exec(sqlOnly(sql));
  assert.ok(match, `no column-level select grant on ${table} to ${role}`);
  return (match[1] as string)
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "")
    .sort();
}

test("a device cannot read the claim epoch or the holder from the table", () => {
  const statements = sqlOnly(CLAIMS);

  // The table-level grant has to GO. A column-level revoke on its own would do nothing:
  // in PostgreSQL a table-level privilege dominates the column-level ones.
  assert.match(
    statements,
    /revoke select on device_accounts from authenticated/,
    "the dominating table-level grant must be removed, not merely narrowed"
  );
  assert.ok(
    !/revoke select \([^)]*\) on device_accounts from authenticated/i.test(statements),
    "a column-level revoke would be the wrong instrument here, and a misleading one"
  );

  const granted = grantedColumns(CLAIMS, "device_accounts", "authenticated");
  assert.ok(!granted.includes("claim_epoch"), "claim_epoch must not be granted");
  assert.ok(!granted.includes("claim_holder"), "claim_holder must not be granted");

  // And what IS granted is the enrolment a device may legitimately see.
  assert.deepEqual(granted, [
    "auth_user_id",
    "device_id",
    "enrolled_at",
    "factory_id",
    "is_active",
    "label",
    "last_seen_at",
    "last_seen_version",
    "replaced_by",
    "revoked_at",
    "workstation_id",
  ]);
});

test("nothing in the migration hands the table-level read back", () => {
  const statements = sqlOnly(CLAIMS);
  // Any `grant select on device_accounts` WITHOUT a column list would restore the domination
  // and silently undo the whole restriction.
  const tableLevel = /grant select\s+on\s+[^;]*device_accounts[^;]*to\s+authenticated/i;
  assert.ok(!tableLevel.test(statements), "006 must not re-grant a table-level select");

  // The revoke must come before the column grant, or the grant is wiped by it.
  assert.ok(
    statements.indexOf("revoke select on device_accounts from authenticated") <
      statements.indexOf("grant select ("),
    "the table-level grant is removed first, then the columns are given back"
  );

  // The holder appears nowhere a client could reach: not in a view, not in a returns clause of
  // anything granted to authenticated except the claim itself.
  const disclosures = [...statements.matchAll(/claim_holder/g)];
  assert.ok(disclosures.length > 0);
  assert.ok(!/create view|create materialized view/i.test(statements), "no view may expose it either");
});

test("the claim itself still issues the epoch and the holder to its caller", () => {
  const claim = functionBody(CLAIMS, "claim_device");
  assert.match(
    claim,
    /jsonb_build_object\('ok', true, 'epoch', new_epoch, 'holder', new_holder\)/,
    "the one authorised disclosure, to the caller it was just issued to"
  );
  // Still written atomically under the row lock.
  assert.ok(claim.includes("for update"));
  assert.match(claim, /set claim_epoch = new_epoch,\s*\n\s*claim_holder = new_holder/);
  // And it is still callable by a device, or nothing could ever claim.
  assert.match(
    sqlOnly(CLAIMS),
    /grant execute on function public\.claim_device\(text, text, text\) to authenticated/
  );
  // No second way to read it: the holder must never be handed out by a read RPC.
  for (const readRpc of ["current_workstation_id", "heartbeat_device"]) {
    assert.ok(
      !functionBody(CLAIMS, readRpc).includes("'holder'"),
      `${readRpc} must not disclose the holder`
    );
  }
});

test("the rollback puts 004's permissions back, deliberately and in order", () => {
  const restored = sqlOnly(CLAIMS_DOWN);
  assert.match(
    restored,
    /revoke select \([^)]*\) on device_accounts from authenticated/,
    "the column grants are cleared rather than left as residue"
  );
  assert.match(restored, /grant select on device_accounts to authenticated/, "004's table-level grant returns");
  assert.ok(
    restored.indexOf("revoke select (") < restored.indexOf("grant select on device_accounts to authenticated"),
    "the column grants go before the table-level grant that would dominate them"
  );
  // The column list names columns this file drops further down, so it must run before the drops.
  assert.ok(
    restored.indexOf("revoke select (") < restored.indexOf("alter table device_accounts drop column"),
    "columns cannot be named in a revoke after they have been dropped"
  );
});

// ─── F3: one device id, agreed between the account and the workstation ───────────────────────
//
// workstations.device_id already says which computer a station belongs to, and the desktop
// treats it as the authority — ensureOperationalContext writes it from the installation's own
// deviceId, and resolveInstallation reads the deviceId back out of it to adopt an existing
// database. device_accounts.device_id is the same fact recorded a second time, and 006 compares
// the two nowhere: claim_device checks the client's arguments against the account's own columns
// and never reads the workstations row. These tests pin the constraint that closes that.

/** The text of one `alter table ... add constraint <name> ...;` statement, comments stripped. */
function constraintClause(sql: string, name: string): string {
  const statements = sqlOnly(sql);
  const start = statements.indexOf(`add constraint ${name}`);
  assert.ok(start >= 0, `${name} is not declared`);
  const end = statements.indexOf(";", start);
  assert.ok(end > start, `${name} has no terminating semicolon`);
  return statements.slice(start, end);
}

const PAIR_FK = "device_accounts_workstation_device_fkey";

test("an account's device id must be the one its workstation belongs to", () => {
  const clause = constraintClause(CLAIMS, PAIR_FK);
  assert.match(
    clause,
    /foreign key \(workstation_id, device_id\) references workstations \(id, device_id\)/,
    "the pair must be constrained, not either column alone"
  );
  // On device_accounts, not on workstations: the account is the side that has to agree.
  assert.match(
    sqlOnly(CLAIMS),
    new RegExp(`alter table device_accounts\\s+add constraint ${PAIR_FK}`),
    "the constraint belongs to device_accounts"
  );
  // A single-column FK to workstations(device_id) would compile and prove the weaker thing:
  // that the device id names SOME workstation, not this account's.
  assert.ok(
    !/references workstations ?\(device_id\)/.test(sqlOnly(CLAIMS)),
    "a single-column reference does not enforce the pair"
  );
});

test("the foreign key's target index is created before the key that needs it", () => {
  const statements = sqlOnly(CLAIMS);
  const index = statements.indexOf("create unique index if not exists idx_workstations_id_device on workstations(id, device_id)");
  assert.ok(index >= 0, "the target index must exist: a composite FK needs one on exactly those columns");
  assert.ok(
    index < statements.indexOf(`add constraint ${PAIR_FK}`),
    "PostgreSQL rejects the constraint if its target index is not there yet"
  );
});

test("the pair constraint keeps every existing enrolment, so it must not be MATCH FULL", () => {
  const clause = constraintClause(CLAIMS, PAIR_FK);
  // MATCH SIMPLE -- the default -- is satisfied whenever ANY referencing column is null. That is
  // what lets the null device_id this migration leaves on every existing enrolment pass, so only
  // a RECORDED binding is checked. MATCH FULL would demand both columns, reject those rows, and
  // roll the whole migration back.
  assert.ok(!/match full/i.test(clause), "match full would reject the null bindings 006 creates");
  assert.ok(!/match partial/i.test(clause), "match partial is not implemented in PostgreSQL");
  // And the column itself stays nullable, which is the premise of all of the above.
  assert.ok(
    !/add column if not exists device_id text not null/.test(sqlOnly(CLAIMS)),
    "device_id must stay nullable: inventing one for an existing enrolment would be a guess"
  );
});

test("a workstation's device id cannot be re-pointed by a cascade", () => {
  const clause = constraintClause(CLAIMS, PAIR_FK);
  // Changing which computer a station belongs to must be a deliberate re-enrolment -- that is
  // what replaced_by is for. A cascade would carry the binding to a different physical machine
  // silently, which is the one outcome device binding exists to prevent.
  assert.ok(!/on update/i.test(clause), "no on-update action: the default NO ACTION must refuse");
  assert.ok(!/on delete/i.test(clause), "no on-delete action either");
  assert.ok(!/cascade/i.test(clause), "and no cascade under any spelling");
});

test("006 enforces the pair without touching a single workstation record", () => {
  const statements = sqlOnly(CLAIMS);
  // The owner's record of which computer a station belongs to is not this file's to correct. The
  // constraint is declared and existing rows are validated; nothing is written.
  for (const write of [
    "insert into workstations",
    "insert into public.workstations",
    "update workstations",
    "update public.workstations",
    "delete from workstations",
    "alter table workstations alter column",
    "alter table workstations drop",
  ]) {
    assert.ok(!statements.includes(write), `006 must not ${write}`);
  }
  // The only statement naming that table is the index the foreign key points at.
  const mentions = [...statements.matchAll(/^[^\n]*\bworkstations\b[^\n]*$/gm)]
    .map((hit) => hit[0].trim())
    .filter((line) => !line.startsWith("foreign key") && !line.includes("device_accounts"));
  assert.deepEqual(
    mentions,
    ["create unique index if not exists idx_workstations_id_device on workstations(id, device_id);"],
    "the index is the only thing 006 does to workstations"
  );
});

test("the pair constraint rests on a target column that is complete and unchanged", () => {
  // not null, so the referenced side is never half-missing; unique, so the baseline already
  // treats one device as belonging to one station.
  assert.match(
    CLOUD_BASELINE,
    /create table if not exists workstations \([\s\S]*?device_id text not null unique[\s\S]*?\n\);/,
    "workstations.device_id must be text not null unique in the baseline"
  );
  // 002 converts workstations.id and factory_id and deliberately leaves device_id alone. If that
  // ever changes, the null-safety and type arguments above stop holding.
  assert.ok(
    !/alter table workstations alter column device_id/.test(sqlOnly(ALIGNMENT)),
    "002 must not alter workstations.device_id"
  );
  assert.match(sqlOnly(ALIGNMENT), /alter table workstations alter column id type text/, "but it does convert the id");
  // And the reason devices(id) is not the anchor: 002 leaves it uuid, which a text column cannot
  // reference. If 002 ever converts it, revisit which table owns this fact.
  assert.ok(
    !/alter table devices alter column id type text/.test(sqlOnly(ALIGNMENT)),
    "devices.id stays uuid, so it cannot be the referent for a text device_id"
  );
});

test("the rollback removes the pair constraint before either side of it", () => {
  const restored = sqlOnly(CLAIMS_DOWN);
  const fk = restored.indexOf(`drop constraint if exists ${PAIR_FK}`);
  const target = restored.indexOf("drop index if exists idx_workstations_id_device");
  const column = restored.indexOf("alter table device_accounts drop column if exists device_id");
  assert.ok(fk >= 0, "the rollback must drop the constraint");
  assert.ok(target >= 0, "and the index it created as the target");
  assert.ok(fk < target, "the constraint stops referencing the index before the index goes");
  assert.ok(fk < column, "and before the column it references is dropped");
  // The rollback restores nothing in workstations because 006 changed nothing there.
  assert.ok(!/insert into workstations|update workstations/.test(restored), "there is no workstation row to restore");
});

// ─── 009: the log's types are rows, and 010 closes MAINTAIN ─────────────────────

const ANY_TYPE = read("migrations/supabase/009_sync_event_log_any_type.up.sql");
const CLOSE_MAINTAIN = read("migrations/supabase/010_close_maintain.up.sql");

/** The (type, factory_scoped) rows 009 seeds, read out of its insert. */
const seededTypes = (): Map<string, boolean> => {
  const seeds = new Map<string, boolean>();
  for (const match of ANY_TYPE.matchAll(/\('([A-Z_]+)', (true|false), '/g)) {
    seeds.set(match[1] ?? "", match[2] === "true");
  }
  return seeds;
};

test("009: every event type this computer can apply is a type the cloud log accepts", async () => {
  // Read at test time from the applier's own registry, so a contract added without its cloud row
  // fails here rather than as a refused log insert on a real computer.
  const { APPLY_CONTRACTS } = await import("./applyEnvelope.js");
  // Every cloud migration that seeds the log's types: 009 the first five, 013 the eight master
  // records, 015 stock movements, 020 and 021 the account types, 026 carton stock movements, 028 the
  // production-to-cash records, 029 the colour list, 030 the Stock Adjustment documents, 032 the completed production days, 033 the Move In vouchers, 034 the ledger archive statements, 036 the customer orders and their allocations, 037 the opening balances.
  const seeds = new Set(seededTypes().keys());
  for (const migration of [LEASED_RECORDS, STOCK_EVENTS, CLOUD_ACCOUNTS, PERMISSION_REQUESTS, CARTON_STOCK_EVENTS, PRODUCTION_TO_CASH, COLOR_TRANSLATIONS, ADJUSTMENT_DOCUMENTS, PRODUCTION_DAYS, STORE_HAND_VOUCHERS, LEDGER_ARCHIVE, CUSTOMER_ORDERS, OPENING_BALANCES, PURCHASE_VOUCHERS, PARTY_CLAIMS, SALE_RETURNS, ARCHIVE_PAGES, COLOUR_REQUESTS, EMPLOYEES, PICTURES, RECEIVING_SESSIONS, STOCK_TRANSFERS, SHOWROOM_BILLS]) {
    const insert = migration.slice(migration.indexOf("insert into public.sync_aggregate_types"));
    for (const match of insert.slice(0, insert.indexOf(";")).matchAll(/\('([A-Z_]+)', (true|false), '/g)) {
      seeds.add(match[1] ?? "");
    }
  }
  for (const contract of APPLY_CONTRACTS) {
    assert.ok(seeds.has(contract.aggregateType), `${contract.aggregateType} has an apply contract but no row in sync_aggregate_types`);
  }
});

test("009: the scope rule is 005's, generalised -- the two original types keep their rule", () => {
  const seeds = seededTypes();
  assert.equal(seeds.get(SYNC_AGGREGATE.PRODUCTION_PRODUCED), true, "a production scan names its factory");
  assert.equal(seeds.get(SYNC_AGGREGATE.QR_MASTER), false, "a carton identity is global (2026-10-17)");
  // The hard-wired constraints go only in the transaction that installs their replacement.
  const sql = sqlOnly(ANY_TYPE);
  const dropScope = sql.indexOf("drop constraint if exists sync_event_log_factory_scope");
  const trigger = sql.indexOf("create trigger trg_sync_event_log_scope");
  assert.ok(sql.indexOf("begin;") < dropScope && dropScope < trigger && trigger < sql.indexOf("commit;"));
  // The read policy reads "your factory, or none" -- the trigger is what makes "none" mean global.
  assert.match(sql, /factory_id = public\.current_factory_id\(\) or factory_id is null/);
  assert.doesNotMatch(sql, /aggregate_type = 'QR_MASTER'\s*\)\s*\)\s*;/, "no type is named in the policy any more");
});

test("009: no client can read or write the list of types", () => {
  const sql = sqlOnly(ANY_TYPE);
  assert.match(sql, /alter table public\.sync_aggregate_types enable row level security/);
  assert.match(sql, /revoke all on table public\.sync_aggregate_types from public, anon, authenticated/);
  assert.match(sql, /revoke all on function public\.enforce_sync_event_log_scope\(\) from public, anon, authenticated/);
});

test("010: MAINTAIN is revoked from the client roles, and new tables stop inheriting it", () => {
  const sql = sqlOnly(CLOSE_MAINTAIN);
  assert.match(sql, /revoke maintain on all tables in schema public from anon, authenticated/);
  assert.match(sql, /alter default privileges for role postgres in schema public\s+revoke truncate, references, trigger, maintain on tables from anon, authenticated/);
});

// ─── 011: the write lease ───────────────────────────────────────────────────

const LEASES = read("migrations/supabase/011_domain_leases.up.sql");
const LEASES_DOWN = read("migrations/supabase/011_domain_leases.down.sql");
const LEASE_FUNCTIONS = ["last_seq_written_by", "lease_holds", "current_leases", "release_domain_lease", "grant_domain_lease"];

/** One function's whole declaration, header to closing `$$;`, comments stripped. */
const declarationOf = (sql: string, name: string): string => {
  const found = new RegExp(String.raw`create or replace function public\.${name}\([\s\S]*?\n\$\$;`).exec(sqlOnly(sql));
  assert.ok(found, `${name} must be declared, schema-qualified`);
  return found?.[0] ?? "";
};

test("011: the cloud's lease domains are exactly this computer's", () => {
  // 011 seeds the first six; 026 adds CARTON_STOCK, 035 PARTIES, 042 ORDERS, 066 PICTURES and 067 SALARIES, each read from its lease_domains insert alone.
  const insertOf = (sql: string): string => {
    const from = sql.slice(sql.indexOf("insert into public.lease_domains"));
    return from.slice(0, from.indexOf(";"));
  };
  const seeded = [LEASES, insertOf(CARTON_STOCK_EVENTS), insertOf(PARTIES_LEASE), insertOf(ORDERS_LEASE), insertOf(PICTURES_LEASE), insertOf(SALARIES_LEASE), insertOf(STOCK_TRANSFERS)].flatMap((sql) =>
    [...sql.matchAll(/^\s+\('([A-Z_]+)', '/gm)].map((match) => match[1])
  );
  assert.deepEqual([...seeded].sort(), Object.values(LEASE_DOMAIN).sort());
  // Carton IDENTITIES stay multi-writer (owner, 2026-10-23): no carton identity type may ever gain a
  // lease. The carton stock FIGURE is leased (docs/42), and is a different type.
  for (const carton of [SYNC_AGGREGATE.QR_MASTER, SYNC_AGGREGATE.PRODUCTION_PRODUCED]) {
    assert.ok(!seeded.includes(carton), `${carton} must stay unleased`);
  }
});

test("011: every lease function is security definer with an empty search path", () => {
  for (const fn of LEASE_FUNCTIONS) {
    const declaration = declarationOf(LEASES, fn);
    assert.match(declaration, /security definer/, `${fn} must be security definer`);
    assert.match(declaration, /set search_path = ''/, `${fn} must pin an empty search path`);
    assert.doesNotMatch(declaration, /(from|into|join|update)\s+(?!public\.)(domain_leases|lease_domains|domain_lease_events|sync_event_log|device_accounts)\b/,
      `${fn} must name every table by its full name`);
  }
});

test("011: the lease check locks the row it reads, so it must be volatile", () => {
  // A grant or release must not slip between a push's check and its write. PostgreSQL refuses a
  // row lock inside a stable function, so stable here fails at the first push, not at apply time.
  const holds = declarationOf(LEASES, "lease_holds");
  assert.match(holds, /for share/);
  assert.match(holds, /\bvolatile\b/);
  assert.doesNotMatch(holds, /\bstable\b/);
  // The device alone is not enough: a lease that went A to B and back to A would accept A's
  // unpushed first-tenure writes on top of B's. The write's own lease epoch must still be current.
  assert.match(holds, /lease\.holder_device_id = p_device_id/);
  assert.match(holds, /lease\.epoch = p_lease_epoch/);
});

test("011: a device may read leases and release its own, and never grant one", () => {
  const sql = sqlOnly(LEASES);
  for (const fn of LEASE_FUNCTIONS) {
    assert.match(sql, new RegExp(String.raw`revoke all on function public\.${fn}\([^)]*\) from public, anon, authenticated;`),
      `${fn} must be taken from every client role first`);
  }
  const granted = [...sql.matchAll(/grant execute on function public\.([a-z_]+)\(/g)].map((match) => match[1]);
  assert.deepEqual(granted.sort(), ["current_leases", "release_domain_lease"]);
  assert.doesNotMatch(sql, /to anon/, "nothing is granted to anon");
  // Releasing proves the device first, with the same claim every push uses.
  const release = declarationOf(LEASES, "release_domain_lease");
  assert.ok(release.indexOf("public.claim_is_current(p_epoch, p_holder)") < release.indexOf("update public.domain_leases"));
  assert.match(release, /for update/);
  // Reading names who holds what: enrolled devices only.
  assert.match(declarationOf(LEASES, "current_leases"), /if not public\.is_enrolled_device\(\) then\s+return;/);
});

test("011: the tables are closed to clients and the lease history cannot be rewritten", () => {
  const sql = sqlOnly(LEASES);
  for (const table of ["lease_domains", "domain_leases", "domain_lease_events"]) {
    assert.match(sql, new RegExp(String.raw`alter table public\.${table} enable row level security`));
    assert.match(sql, new RegExp(String.raw`revoke all on table public\.${table} from public, anon, authenticated`));
  }
  assert.match(sql, /revoke all on sequence public\.domain_lease_events_seq_seq from public, anon, authenticated/);
  assert.match(sql, /before update or delete on public\.domain_lease_events/);
  // A grant may only name a device that is still enrolled and bound.
  assert.match(declarationOf(LEASES, "grant_domain_lease"), /is_active and revoked_at is null and workstation_id is not null/);
  // A takeover is recorded as one, with the barrier where the old holder stopped writing.
  assert.match(declarationOf(LEASES, "grant_domain_lease"), /'TAKEN_OVER'/);
});

test("011: one transaction each way, and the rollback drops the functions before the tables", () => {
  for (const sql of [sqlOnly(LEASES), sqlOnly(LEASES_DOWN)]) {
    assert.ok(sql.trim().startsWith("begin;") && sql.includes("commit;"));
  }
  const down = sqlOnly(LEASES_DOWN);
  assert.ok(down.indexOf("drop function if exists public.grant_domain_lease") < down.indexOf("drop table if exists public.domain_leases"));
  assert.match(LEASES_DOWN, /WHAT THIS COSTS/);
});

// ─── 012: raw-material label runs and packets ───────────────────────────────

const RM_IDENTITY = read("migrations/supabase/012_raw_material_identity.up.sql");
const RM_IDENTITY_DOWN = read("migrations/supabase/012_raw_material_identity.down.sql");
const RM_PUSHES = ["push_raw_material_qr_batch", "push_raw_material_qr"] as const;

/**
 * The payload a log trigger would write for `row`, built from the trigger's own
 * jsonb_build_object pairs. A key the trigger names, mapped to the column it reads.
 */
const payloadFromTrigger = (trigger: string, row: Record<string, unknown>, migration: string = RM_IDENTITY): Record<string, unknown> => {
  const body = functionBody(migration, trigger);
  const built = body.slice(body.indexOf("jsonb_build_object("));
  const payload: Record<string, unknown> = {};
  for (const [, key, column] of built.matchAll(/'([A-Za-z]+)', new\.([a-z_]+)/g)) {
    assert.ok(key !== undefined && column !== undefined);
    assert.ok(column in row, `${trigger} reads new.${column}, which the sample row does not have`);
    payload[key] = row[column];
  }
  return payload;
};

test("012: the cloud log's payloads are ones the receiving computer accepts, field for field", () => {
  // Column values as PostgreSQL would hand them to jsonb_build_object: integers and double
  // precision as JSON numbers, text as strings, null as null.
  const run = {
    id: "rmb-1", party_id: "party-1", item_id: "item-1", start_sequence: 11, end_sequence: 13, quantity: 3,
    created_at: "2026-10-25T05:00:00.000Z", created_by: "user-1", requested_by: null,
  };
  assert.deepEqual(readRawMaterialQrBatchPayload(payloadFromTrigger("log_raw_material_qr_batch_insert", run)), {
    batchId: "rmb-1", partyId: "party-1", itemId: "item-1", startSequence: 11, endSequence: 13, quantity: 3,
    createdAt: "2026-10-25T05:00:00.000Z", createdBy: "user-1", requestedBy: null,
  });

  const packet = {
    id: "rmq-12", batch_id: "rmb-1", party_id: "party-1", item_id: "item-1", sequence: 12,
    packing_quantity: 2.5, packing_unit_id: "unit-kg", created_at: "2026-10-25T05:00:00.000Z",
  };
  assert.deepEqual(readRawMaterialQrPayload(payloadFromTrigger("log_raw_material_qr_insert", packet)), {
    qrId: "rmq-12", batchId: "rmb-1", partyId: "party-1", itemId: "item-1", sequence: 12,
    packingQuantity: 2.5, packingUnitId: "unit-kg", createdAt: "2026-10-25T05:00:00.000Z",
  });
  // A packet printed before packing existed travels with both halves null, and is still accepted.
  const oldPacket = { ...packet, packing_quantity: null, packing_unit_id: null };
  assert.notEqual(readRawMaterialQrPayload(payloadFromTrigger("log_raw_material_qr_insert", oldPacket)), null);
});

test("012: the cloud builds the same dedupe keys the local outbox builds, unscoped as 009 seeded", () => {
  assert.equal(rawMaterialQrBatchDedupeKey("rmb-1"), "RAW_MATERIAL_QR_BATCH:rmb-1");
  assert.equal(rawMaterialQrDedupeKey("rmq-12"), "RAW_MATERIAL_QR:rmq-12");
  assert.ok(RM_IDENTITY.includes("'RAW_MATERIAL_QR_BATCH:' || new.id"));
  assert.ok(RM_IDENTITY.includes("'RAW_MATERIAL_QR:' || new.id"));
  // factory_id null, which the 009 scope trigger accepts only for an unscoped type.
  const seeds = seededTypes();
  assert.equal(seeds.get(SYNC_AGGREGATE.RAW_MATERIAL_QR_BATCH), false);
  assert.equal(seeds.get(SYNC_AGGREGATE.RAW_MATERIAL_QR), false);
  for (const trigger of ["log_raw_material_qr_batch_insert", "log_raw_material_qr_insert"]) {
    const body = functionBody(RM_IDENTITY, trigger);
    assert.ok(body.indexOf("pg_advisory_xact_lock(777, 1)") < body.indexOf("insert into public.sync_event_log"),
      `${trigger} must take the log lock before it takes a position`);
    assert.match(body, /on conflict \(dedupe_key\) do nothing/);
  }
});

test("012: every push proves the device, then the store lease, before it writes anything", () => {
  for (const push of RM_PUSHES) {
    const body = functionBody(RM_IDENTITY, push);
    const claim = body.indexOf("public.claim_is_current(p_epoch, p_holder)");
    const lease = body.indexOf(`public.lease_holds('${LEASE_DOMAIN.RAW_MATERIAL_STORE}', account.device_id, (item->>'lease_epoch')::bigint)`);
    const write = body.indexOf("insert into public.");
    assert.ok(claim >= 0 && lease > claim && write > lease, `${push}: claim, then lease, then write`);
    // The origin is the proven device, never a value the client sends.
    assert.ok(!body.includes("item->>'origin_device_id'"), `${push} must not take the origin from the client`);
    // Nothing in the loop raises: one bad row must not stall the rows beside it.
    assert.ok(!body.slice(body.indexOf("for item in")).includes("raise exception"), `${push} must refuse per row`);
  }
});

test("012: the mirrors are closed to every client, and only the two pushes are callable", () => {
  const sql = sqlOnly(RM_IDENTITY);
  for (const table of ["raw_material_qr_batches", "raw_material_qrs"]) {
    assert.match(sql, new RegExp(String.raw`alter table public\.${table} enable row level security`));
    assert.match(sql, new RegExp(String.raw`revoke all on table public\.${table} from public, anon, authenticated`));
  }
  assert.doesNotMatch(sql, /create policy/, "computers read the log, not the mirrors");
  assert.doesNotMatch(sql, /grant (select|insert|update|delete)/);
  const granted = [...sql.matchAll(/grant execute on function public\.([a-z_]+)\(/g)].map((match) => match[1]);
  assert.deepEqual(granted.sort(), [...RM_PUSHES].sort());
  // The revokes follow the triggers: EXECUTE is checked when a trigger is created.
  assert.ok(sql.lastIndexOf("create trigger") < sql.indexOf("revoke all on function"));
});

test("012: the cloud relays runs without judging master data it does not hold", () => {
  // Owner decision "wait for it": a run naming a supplier the cloud has not seen is relayed, and the
  // receiving computer parks it until the supplier arrives. A foreign key here would refuse it.
  assert.doesNotMatch(sqlOnly(RM_IDENTITY), /references public\.(parties|inventory_items|inventory_units)/);
  // What the cloud does judge is the event itself.
  for (const reason of ["RUN_DOES_NOT_ADD_UP", "PACKET_OUTSIDE_ITS_RUN", "SERIAL_CLASH", "IDENTITY_CONFLICT", "NOT_LEASE_HOLDER"]) {
    assert.ok(RM_IDENTITY.includes(`'${reason}'`), `refuses ${reason}`);
  }
});

test("012: one transaction each way, and the rollback leaves the log alone", () => {
  for (const sql of [sqlOnly(RM_IDENTITY), sqlOnly(RM_IDENTITY_DOWN)]) {
    assert.ok(sql.trim().startsWith("begin;") && sql.includes("commit;"));
  }
  const down = sqlOnly(RM_IDENTITY_DOWN);
  assert.ok(down.indexOf("drop function if exists public.push_raw_material_qr(") < down.indexOf("drop table if exists public.raw_material_qrs"));
  assert.ok(down.indexOf("drop table if exists public.raw_material_qrs;") < down.indexOf("drop table if exists public.raw_material_qr_batches;"));
  assert.doesNotMatch(down, /sync_event_log/, "the log is append-only and stays");
  assert.match(RM_IDENTITY_DOWN, /WHAT THIS COSTS/);
});

// ─── 013: leased records -- master data, whole, by revision ─────────────────

const LEASED_RECORDS = read("migrations/supabase/013_leased_records.up.sql");
const PRODUCTION_TO_CASH = read("migrations/supabase/028_production_to_cash_records.up.sql");
const COLOR_TRANSLATIONS = read("migrations/supabase/029_color_translation_records.up.sql");
const ADJUSTMENT_DOCUMENTS = read("migrations/supabase/030_carton_stock_adjustment_records.up.sql");
const RAW_MATERIAL_MASTER = read("migrations/supabase/031_raw_material_master_on_store_lease.up.sql");
const PRODUCTION_DAYS = read("migrations/supabase/032_production_day_records.up.sql");
const STORE_HAND_VOUCHERS = read("migrations/supabase/033_store_hand_voucher_records.up.sql");
const LEDGER_ARCHIVE = read("migrations/supabase/034_ledger_archive_records.up.sql");
const OPENING_BALANCES = read("migrations/supabase/037_party_opening_balance_records.up.sql");
const PURCHASE_VOUCHERS = read("migrations/supabase/038_purchase_voucher_records.up.sql");
const PARTY_CLAIMS = read("migrations/supabase/039_party_claim_records.up.sql");
const SALE_RETURNS = read("migrations/supabase/040_sale_return_records.up.sql");
const ARCHIVE_PAGES = read("migrations/supabase/041_ledger_archive_page_records.up.sql");
const PARTIES_LEASE = read("migrations/supabase/035_parties_lease.up.sql");
const PARTIES_LEASE_DOWN = read("migrations/supabase/035_parties_lease.down.sql");
const ORDERS_LEASE = read("migrations/supabase/042_orders_lease.up.sql");
const PICTURES_LEASE = read("migrations/supabase/066_pictures_lease.up.sql");
const PICTURES_LEASE_DOWN = read("migrations/supabase/066_pictures_lease.down.sql");
const SALARIES_LEASE = read("migrations/supabase/067_salaries_lease.up.sql");
const SALARIES_LEASE_DOWN = read("migrations/supabase/067_salaries_lease.down.sql");
const CUSTOMER_ORDERS = read("migrations/supabase/036_customer_order_records.up.sql");
const COLOUR_REQUESTS = read("migrations/supabase/043_article_color_request_records.up.sql");
const EMPLOYEES = read("migrations/supabase/044_employee_records.up.sql");
const PICTURES = read("migrations/supabase/045_pictures.up.sql");
const RECEIVING_SESSIONS = read("migrations/supabase/060_receiving_session_records.up.sql");
const STOCK_TRANSFERS = read("migrations/supabase/072_stock_transfers.up.sql");
const SHOWROOM_BILLS = read("migrations/supabase/073_showroom_cash_bills.up.sql");
const SHOWROOM_BILLS_DOWN = read("migrations/supabase/073_showroom_cash_bills.down.sql");
const LEASED_RECORDS_DOWN = read("migrations/supabase/013_leased_records.down.sql");

/** The (type, lease domain) rows 013 seeds into leased_record_types. */
const leasedRecordTypes = (): Map<string, string> => {
  const types = new Map<string, string>();
  for (const migration of [LEASED_RECORDS, PRODUCTION_TO_CASH, COLOR_TRANSLATIONS, ADJUSTMENT_DOCUMENTS, PRODUCTION_DAYS, STORE_HAND_VOUCHERS, LEDGER_ARCHIVE, CUSTOMER_ORDERS, OPENING_BALANCES, PURCHASE_VOUCHERS, PARTY_CLAIMS, SALE_RETURNS, ARCHIVE_PAGES, COLOUR_REQUESTS, EMPLOYEES, PICTURES, RECEIVING_SESSIONS, STOCK_TRANSFERS, SHOWROOM_BILLS]) {
    const insert = migration.slice(migration.indexOf("insert into public.leased_record_types"));
    for (const match of insert.slice(0, insert.indexOf(";")).matchAll(/\('([A-Z_]+)', '([A-Z_]+)'\)/g)) {
      types.set(match[1] ?? "", match[2] ?? "");
    }
  }
  // 031 moves the raw-material taxonomy to the store's lease, 035 parties to their own, 042 customer orders to theirs,
  // 066 pictures to theirs, 067 employees to theirs: applied as the cloud applies them, in order, after the inserts.
  for (const [name, migration] of [["031", RAW_MATERIAL_MASTER], ["035", PARTIES_LEASE], ["042", ORDERS_LEASE], ["066", PICTURES_LEASE], ["067", SALARIES_LEASE]] as const) {
    const moved = /set lease_domain = '([A-Z_]+)'\s+where aggregate_type in \(([^)]*)\)/.exec(migration);
    assert.ok(moved, `${name} says which types move, and to which lease`);
    for (const type of [...(moved[2] ?? "").matchAll(/'([A-Z_]+)'/g)].map((match) => match[1] ?? "")) {
      assert.ok(types.has(type), `${name} moves ${type}, a record type 013 or 028 seeded`);
      types.set(type, moved[1] ?? "");
    }
  }
  return types;
};

test("013: every record type is a log type, unscoped, under a lease this computer knows", () => {
  const types = leasedRecordTypes();
  assert.equal(types.size, 42, "013's eight master-data record types of docs/37 W.1, 028's ten, 029's colour list, 030's Stock Adjustment documents, 032's completed production days, 033's Move In vouchers, 034's ledger archive statements, 036's customer orders and allocations, 037's opening balances, 038's purchase bills, 039's claim requests, claims and rejections, 040's sale returns, 041's ledger archive pages, 043's colour requests, 044's employees, 045's pictures, 060's receiving sessions, 072's stock transfers and returns, and 073's showroom cash bills, closed days and the two kinds of payment confirmation");
  const logTypes = [LEASED_RECORDS, PRODUCTION_TO_CASH, COLOR_TRANSLATIONS, ADJUSTMENT_DOCUMENTS, PRODUCTION_DAYS, STORE_HAND_VOUCHERS, LEDGER_ARCHIVE, CUSTOMER_ORDERS, OPENING_BALANCES, PURCHASE_VOUCHERS, PARTY_CLAIMS, SALE_RETURNS, ARCHIVE_PAGES, COLOUR_REQUESTS, EMPLOYEES, PICTURES, RECEIVING_SESSIONS, STOCK_TRANSFERS, SHOWROOM_BILLS].map((migration) => migration.slice(migration.indexOf("insert into public.sync_aggregate_types"))).join("\n");
  for (const [type, domain] of types) {
    assert.match(logTypes, new RegExp(String.raw`\('${type}', false, '`), `${type} is seeded into the log's types, unscoped`);
    assert.ok((Object.values(LEASE_DOMAIN) as string[]).includes(domain), `${type}'s domain ${domain} is a lease domain`);
  }
  // This computer captures exactly these records, each under the same lease the cloud checks.
  const local = Object.fromEntries(Object.entries(LEASED_AGGREGATE_DOMAIN).filter(([type]) => types.has(type)));
  assert.deepEqual(local, Object.fromEntries(types));
  assert.equal(types.get("GATEPASS"), types.get("SALE_VOUCHER"), "a bill is locked to its gatepass: one lease");
  // A table split between two senders (Stock Transfer and its return, docs/65) captures both records.
  const captured = new Set(MASTER_CAPTURE.flatMap((capture) => [capture.record as string, ...(capture.split ? [capture.split.record as string] : [])]));
  assert.deepEqual([...captured].sort(), [...types.keys()].sort(), "every cloud record type is captured here, and nothing else");
});

test("013: the push proves the device, then the record type's own lease, before it writes", () => {
  const body = functionBody(LEASED_RECORDS, "push_leased_record");
  const claim = body.indexOf("public.claim_is_current(p_epoch, p_holder)");
  const type = body.indexOf("from public.leased_record_types");
  const lease = body.indexOf("public.lease_holds(v_domain, account.device_id, (item->>'lease_epoch')::bigint)");
  const write = body.indexOf("insert into public.leased_records");
  assert.ok(claim >= 0 && type > claim && lease > type && write > lease, "claim, then the type's domain, then the lease, then write");
  assert.ok(!body.slice(body.indexOf("for item in")).includes("raise exception"), "refuses per row");
  assert.ok(!body.includes("item->>'origin_device_id'"), "the origin is the proven device");
  // The row is locked before its revision is compared, so two pushes cannot both pass the check.
  assert.ok(body.indexOf("for update") < body.indexOf("update public.leased_records"));
});

test("013: a revision only moves forward, and an older one is acknowledged, never applied", () => {
  const body = functionBody(LEASED_RECORDS, "push_leased_record");
  const older = body.indexOf("if v_revision < existing.revision then");
  const same = body.indexOf("elsif v_revision = existing.revision then");
  const update = body.indexOf("update public.leased_records");
  assert.ok(older >= 0 && same > older && update > same, "older, then equal, then newer -- only newer writes");
  assert.ok(body.slice(older, same).includes("'SUPERSEDED'") && !body.slice(older, same).includes("update "));
  assert.ok(body.slice(same, update).includes("'DUPLICATE'") && body.slice(same, update).includes("'REVISION_CONFLICT'"));
  // Every revision is its own log event, so a reader that missed one converges on the next.
  assert.ok(LEASED_RECORDS.includes("new.aggregate_type || ':' || new.record_id || ':' || new.revision::text"));
  assert.match(sqlOnly(LEASED_RECORDS), /after insert or update of revision on public\.leased_records/);
});

test("013: no variable in the push shares a name with a column", () => {
  // PL/pgSQL refuses an ambiguous reference at RUN time, not when the function is created: a
  // variable named revision, deleted or body would pass the paste and fail the first push.
  const body = functionBody(LEASED_RECORDS, "push_leased_record");
  const declared = body.slice(body.indexOf("declare"), body.indexOf("begin"));
  const variables = [...declared.matchAll(/^\s+([a-z_]+)\s/gm)].map((match) => match[1]);
  for (const column of ["aggregate_type", "record_id", "revision", "deleted", "body", "lease_epoch", "origin_device_id", "domain", "lease_domain"]) {
    assert.ok(!variables.includes(column), `the variable ${column} would be ambiguous with a column`);
  }
});

test("013: the records are closed to clients, and only the push is callable", () => {
  const sql = sqlOnly(LEASED_RECORDS);
  for (const table of ["leased_record_types", "leased_records"]) {
    assert.match(sql, new RegExp(String.raw`alter table public\.${table} enable row level security`));
    assert.match(sql, new RegExp(String.raw`revoke all on table public\.${table} from public, anon, authenticated`));
  }
  assert.doesNotMatch(sql, /create policy/);
  const granted = [...sql.matchAll(/grant execute on function public\.([a-z_]+)\(/g)].map((match) => match[1]);
  assert.deepEqual(granted, ["push_leased_record"]);
  assert.ok(sql.lastIndexOf("create trigger") < sql.indexOf("revoke all on function"));
  assert.match(sql, /octet_length\(v_body::text\) > 262144/, "a record's size is bounded");
});

test("013: the rollback keeps the log and the types the log refers to", () => {
  const down = sqlOnly(LEASED_RECORDS_DOWN);
  assert.ok(down.trim().startsWith("begin;") && down.includes("commit;"));
  assert.ok(down.indexOf("drop function if exists public.push_leased_record") < down.indexOf("drop table if exists public.leased_records"));
  assert.ok(down.indexOf("drop table if exists public.leased_records;") < down.indexOf("drop table if exists public.leased_record_types;"));
  assert.doesNotMatch(down, /sync_event_log|sync_aggregate_types/);
  assert.match(LEASED_RECORDS_DOWN, /WHAT THIS COSTS/);
});

// ─── 014: each computer's sync health, one row each ─────────────────────────

const SYNC_HEALTH = read("migrations/supabase/014_device_sync_health.up.sql");
const SYNC_HEALTH_DOWN = read("migrations/supabase/014_device_sync_health.down.sql");

test("014: one row per computer, overwritten -- a report can never add a row or touch another computer's", () => {
  const sql = sqlOnly(SYNC_HEALTH);
  assert.match(sql, /device_id text primary key,/, "keyed by the device alone");
  assert.doesNotMatch(sql, /\b(bigserial|serial|identity|nextval)\b/i, "nothing sequence-fed: it is not a log");
  const report = functionBody(SYNC_HEALTH, "report_sync_health");
  assert.match(report, /on conflict \(device_id\) do update set/);
  // Whose row is written comes from the proven claim, never from the report.
  assert.ok(report.indexOf("public.claim_is_current(p_epoch, p_holder)") < report.indexOf("insert into public.device_sync_health"));
  assert.match(report, /account\.device_id, account\.factory_id, account\.label/);
  assert.doesNotMatch(report, /p_report->>'(deviceId|device_id|factoryId|factory_id)'/);
});

test("014: a report is bounded and validated whole", () => {
  const report = functionBody(SYNC_HEALTH, "report_sync_health");
  assert.match(report, /octet_length\(p_report::text\) > 8192/);
  assert.match(report, /limit 5/, "at most five items kept");
  assert.match(sqlOnly(SYNC_HEALTH), /jsonb_array_length\(sample\) <= 5/, "and the table refuses more anyway");
  assert.match(report, /jsonb_typeof\(item->'needs'\) = 'string' and length\(item->>'needs'\) <= 200/, "the record that would end a wait is kept only as short text");
  for (const field of ["waiting", "stuck", "stale", "deadLetters", "unsentMarks"]) {
    assert.match(report, new RegExp(String.raw`public\.sync_health_count\(p_report->'${field}'\)`), `${field} is checked`);
  }
});

test("014: read by the computers of one factory, written only through the report", () => {
  const sql = sqlOnly(SYNC_HEALTH);
  assert.match(sql, /revoke all on table public\.device_sync_health from public, anon, authenticated/);
  assert.match(sql, /grant select on table public\.device_sync_health to authenticated/);
  assert.doesNotMatch(sql, /grant (insert|update|delete)/);
  assert.match(sql, /using \(public\.is_enrolled_device\(\) and factory_id = public\.current_factory_id\(\)\)/);
  const granted = [...sql.matchAll(/grant execute on function public\.([a-z_]+)\(/g)].map((match) => match[1]);
  assert.deepEqual(granted, ["report_sync_health"]);
  assert.match(sql, /revoke all on function public\.sync_health_count\(jsonb\) from public, anon, authenticated/);
  const down = sqlOnly(SYNC_HEALTH_DOWN);
  assert.ok(down.indexOf("drop function if exists public.report_sync_health") < down.indexOf("drop table if exists public.device_sync_health"));
});

// ─── 015: stock movements, with the balance change their origin made ────────

const STOCK_EVENTS = read("migrations/supabase/015_stock_events.up.sql");
const STOCK_EVENTS_DOWN = read("migrations/supabase/015_stock_events.down.sql");

// 020 and 021 seed the account types (docs/41): PERSON, ACCOUNT_ROLE, PERMISSION_REQUEST.
const CLOUD_ACCOUNTS = read("migrations/supabase/020_cloud_accounts.up.sql");
const PERMISSION_REQUESTS = read("migrations/supabase/021_permission_requests.up.sql");

// 026 carton stock movements (docs/42): the figure's every change, under the carton lease.
const CARTON_STOCK_EVENTS = read("migrations/supabase/026_carton_stock_events.up.sql");
const CARTON_STOCK_EVENTS_DOWN = read("migrations/supabase/026_carton_stock_events.down.sql");

test("015: the cloud log's payload is one the receiving computer accepts, field for field", () => {
  const scanOut = {
    id: "e-1", item_id: "i-1", event_type: "TRANSFER_OUT", quantity: 2, unit_id: "u-kg", note: "Issued", created_by: "user-1",
    created_at: "2026-10-26T05:00:00.000Z", party_id: null, machine_program_id: "mp-9", balance_delta: -2,
  };
  assert.deepEqual(readStockEventPayload(payloadFromTrigger("log_stock_event_insert", scanOut, STOCK_EVENTS)), {
    eventId: "e-1", itemId: "i-1", eventType: "TRANSFER_OUT", quantity: 2, unitId: "u-kg", note: "Issued", createdBy: "user-1",
    createdAt: "2026-10-26T05:00:00.000Z", partyId: null, machineProgramId: "mp-9", balanceDelta: -2,
  });
});

test("015: the cloud builds the local dedupe key, unscoped, and the type is under the store lease here too", () => {
  assert.equal(stockEventDedupeKey("e-1"), "STOCK_EVENT:e-1");
  assert.ok(STOCK_EVENTS.includes("'STOCK_EVENT:' || new.id"));
  assert.match(sqlOnly(STOCK_EVENTS), /\('STOCK_EVENT', false, '/, "seeded unscoped: factory_id is null");
  assert.equal(LEASED_AGGREGATE_DOMAIN[SYNC_AGGREGATE.STOCK_EVENT], LEASE_DOMAIN.RAW_MATERIAL_STORE);
  const body = functionBody(STOCK_EVENTS, "log_stock_event_insert");
  assert.ok(body.indexOf("pg_advisory_xact_lock(777, 1)") < body.indexOf("insert into public.sync_event_log"));
  assert.match(body, /on conflict \(dedupe_key\) do nothing/);
});

test("015: the push proves the device, then the store lease, before it writes, and refuses per row", () => {
  const body = functionBody(STOCK_EVENTS, "push_stock_event");
  const claim = body.indexOf("public.claim_is_current(p_epoch, p_holder)");
  const lease = body.indexOf(`public.lease_holds('${LEASE_DOMAIN.RAW_MATERIAL_STORE}', account.device_id, (item->>'lease_epoch')::bigint)`);
  const write = body.indexOf("insert into public.");
  assert.ok(claim >= 0 && lease > claim && write > lease, "claim, then lease, then write");
  assert.ok(!body.includes("item->>'origin_device_id'"), "the origin is the proven device");
  assert.ok(!body.slice(body.indexOf("for item in")).includes("raise exception"), "one bad row must not stall the rest");
  for (const reason of ["PAYLOAD_INCOMPLETE", "DELTA_DOES_NOT_MATCH", "NOT_LEASE_HOLDER", "IDENTITY_CONFLICT"]) {
    assert.ok(body.includes(`'${reason}'`), `refuses ${reason}`);
  }
});

test("015: the sign is the origin's -- the cloud checks only the delta's size, and never the unit as identity", () => {
  const sql = sqlOnly(STOCK_EVENTS);
  assert.match(sql, /check \(abs\(balance_delta\) = abs\(quantity\)\)/);
  const body = functionBody(STOCK_EVENTS, "push_stock_event");
  assert.match(body, /if abs\(v_delta\) <> abs\(v_quantity\) then/);
  assert.doesNotMatch(body, /TRANSFER_OUT'? and/, "no sign rule is re-derived in the cloud");
  const identity = body.slice(body.indexOf("if found then"), body.indexOf("continue;", body.indexOf("if found then")));
  assert.doesNotMatch(identity, /unit_id/, "a unit correction on the store PC must not make its movements conflict");
  // The cloud relays movements without judging master data it does not hold: they wait on arrival.
  assert.doesNotMatch(sql, /references public\.(parties|inventory_items|inventory_units|machine_programs)/);
});

test("015: no variable in the push shares a name with a column", () => {
  const body = functionBody(STOCK_EVENTS, "push_stock_event");
  const declared = body.slice(body.indexOf("declare"), body.indexOf("begin"));
  const variables = [...declared.matchAll(/^\s+([a-z_]+)\s/gm)].map((match) => match[1]);
  for (const column of ["id", "item_id", "event_type", "quantity", "unit_id", "note", "created_by", "created_at",
    "party_id", "machine_program_id", "balance_delta", "origin_device_id", "received_at"]) {
    assert.ok(!variables.includes(column), `the variable ${column} would be ambiguous with a column`);
  }
});

test("015: the movements are closed to every client, only the push is callable, and the rollback keeps the log", () => {
  const sql = sqlOnly(STOCK_EVENTS);
  assert.match(sql, /alter table public\.inventory_stock_events enable row level security/);
  assert.match(sql, /revoke all on table public\.inventory_stock_events from public, anon, authenticated/);
  assert.doesNotMatch(sql, /create policy/);
  assert.doesNotMatch(sql, /grant (select|insert|update|delete)/);
  const granted = [...sql.matchAll(/grant execute on function public\.([a-z_]+)\(/g)].map((match) => match[1]);
  assert.deepEqual(granted, ["push_stock_event"]);
  assert.ok(sql.lastIndexOf("create trigger") < sql.indexOf("revoke all on function"));
  for (const text of [sql, sqlOnly(STOCK_EVENTS_DOWN)]) assert.ok(text.trim().startsWith("begin;") && text.includes("commit;"));
  const down = sqlOnly(STOCK_EVENTS_DOWN);
  assert.ok(down.indexOf("drop function if exists public.push_stock_event") < down.indexOf("drop table if exists public.inventory_stock_events"));
  assert.doesNotMatch(down, /sync_event_log|sync_aggregate_types/);
  assert.match(STOCK_EVENTS_DOWN, /WHAT THIS COSTS/);
});

// ─── 016: the realtime doorbell ─────────────────────────────────────────────

const DOORBELL = read("migrations/supabase/016_sync_log_doorbell.up.sql");
const DOORBELL_DOWN = read("migrations/supabase/016_sync_log_doorbell.down.sql");

test("016: only the doorbell is published to Realtime, never the log and its payloads", () => {
  const sql = sqlOnly(DOORBELL);
  const published = [...sql.matchAll(/alter publication supabase_realtime add table public\.([a-z_]+)/g)].map((match) => match[1]);
  assert.deepEqual(published, ["sync_log_doorbell"]);
  assert.doesNotMatch(sql, /add table public\.sync_event_log/);
  // A position and a device: nothing a reader could act on without the validated pull.
  const table = sql.slice(sql.indexOf("create table if not exists public.sync_log_doorbell"), sql.indexOf(");", sql.indexOf("create table if not exists public.sync_log_doorbell")));
  assert.doesNotMatch(table, /payload|jsonb/);
});

test("016: the log rings once per transaction per scope, after the row is written", () => {
  const sql = sqlOnly(DOORBELL);
  assert.match(sql, /create trigger trg_sync_event_log_doorbell\s+after insert on public\.sync_event_log\s+for each row/);
  const ring = functionBody(DOORBELL, "ring_sync_log_doorbell");
  assert.match(ring, /current_setting\('erp\.doorbell_rung', true\)/);
  assert.match(ring, /set_config\('erp\.doorbell_rung', v_rung \|\| '\|' \|\| v_scope \|\| '\|', true\)/, "transaction-local, per scope");
  assert.match(ring, /greatest\(public\.sync_log_doorbell\.last_seq, excluded\.last_seq\)/, "never moves backwards");
});

test("016: read by the computers of one factory, written only by the trigger", () => {
  const sql = sqlOnly(DOORBELL);
  assert.match(sql, /alter table public\.sync_log_doorbell enable row level security/);
  assert.match(sql, /revoke all on table public\.sync_log_doorbell from public, anon, authenticated/);
  assert.match(sql, /grant select on table public\.sync_log_doorbell to authenticated/);
  assert.doesNotMatch(sql, /grant (insert|update|delete)/);
  assert.match(sql, /using \(public\.is_enrolled_device\(\) and \(factory_id = public\.current_factory_id\(\) or factory_id is null\)\)/);
  assert.doesNotMatch(sql, /grant execute/);
  assert.match(sql, /revoke all on function public\.ring_sync_log_doorbell\(\) from public, anon, authenticated/);
  for (const text of [sql, sqlOnly(DOORBELL_DOWN)]) assert.ok(text.trim().startsWith("begin;") && text.includes("commit;"));
  const down = sqlOnly(DOORBELL_DOWN);
  assert.ok(down.indexOf("alter publication supabase_realtime drop table public.sync_log_doorbell") < down.indexOf("drop table if exists public.sync_log_doorbell"));
  assert.doesNotMatch(down, /delete from/, "the rollback removes the doorbell, never log rows");
});

test("026: the cloud log's payload is one the receiving computer accepts, field for field", () => {
  const issue = {
    id: "ce-1", product_variant_id: "v-1", event_type: "GATEPASS_ISSUE", quantity: 5, balance_delta: -5, location_type: "WAREHOUSE",
    location_id: "factory-777", created_by: "clerk", created_at: "2026-11-03T05:00:00.000Z",
    manual_production_entry_id: null, gatepass_id: "g-1", gatepass_line_id: "gl-1",
  };
  assert.deepEqual(readCartonStockEventPayload(payloadFromTrigger("log_carton_stock_event_insert", issue, CARTON_STOCK_EVENTS)), {
    eventId: "ce-1", productVariantId: "v-1", eventType: "GATEPASS_ISSUE", quantity: 5, balanceDelta: -5, locationType: "WAREHOUSE",
    locationId: "factory-777", createdBy: "clerk", createdAt: "2026-11-03T05:00:00.000Z",
    manualProductionEntryId: null, gatepassId: "g-1", gatepassLineId: "gl-1", reason: null, saleVoucherId: null, transfer: null, showroomSale: null,
  });
});

const CARTON_ADJUSTMENTS = read("migrations/supabase/027_carton_stock_adjustments.up.sql");

test("027: an adjustment in the cloud's log is one the receiving computer accepts, with its reason", () => {
  const adjustment = {
    id: "ce-2", product_variant_id: "v-1", event_type: "CARTON_ADJUST_OUT", quantity: 3, balance_delta: -3, location_type: "WAREHOUSE",
    location_id: "factory-777", created_by: "owner", created_at: "2026-11-06T05:00:00.000Z",
    manual_production_entry_id: null, gatepass_id: null, gatepass_line_id: null, reason: "counted",
  };
  assert.deepEqual(readCartonStockEventPayload(payloadFromTrigger("log_carton_stock_event_insert", adjustment, CARTON_ADJUSTMENTS)), {
    eventId: "ce-2", productVariantId: "v-1", eventType: "CARTON_ADJUST_OUT", quantity: 3, balanceDelta: -3, locationType: "WAREHOUSE",
    locationId: "factory-777", createdBy: "owner", createdAt: "2026-11-06T05:00:00.000Z",
    manualProductionEntryId: null, gatepassId: null, gatepassLineId: null, reason: "counted", saleVoucherId: null, transfer: null, showroomSale: null,
  });
});

test("027: the cloud knows the adjustment types, by the same sign, and stores the reason it is sent", () => {
  for (const type of ["MANUAL_PRODUCE", "GATEPASS_ISSUE", "GATEPASS_CANCEL", "MANUAL_PRODUCTION_VOID", "CARTON_ADJUST_IN", "CARTON_ADJUST_OUT"]) {
    const listed = CARTON_ADJUSTMENTS.match(new RegExp(`'${type}'`, "g")) ?? [];
    assert.ok(listed.length >= 2, `${type} is in the table's check and the push's`);
  }
  assert.ok(CARTON_ADJUSTMENTS.includes("then -v_quantity else v_quantity"));
  assert.match(CARTON_ADJUSTMENTS, /'GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT'\) then -v_quantity/);
  assert.ok(CARTON_ADJUSTMENTS.includes("item->>'reason', account.device_id"), "the push stores the reason");
  assert.ok(!/\brevoke\b/i.test(sqlOnly(CARTON_ADJUSTMENTS)), "create or replace keeps the grants, so it needs none");
});

const B_STOCK = read("migrations/supabase/070_b_stock.up.sql");

test("070: the cloud knows every movement type the computers do, B bills included, by the same sign, and stores the bill", () => {
  // 070 is history for the showroom's movements: 072 and 073 add them on top of it (tested below).
  for (const type of Object.values(CARTON_STOCK_EVENT_TYPE).filter((known) => !isCartonTransferMovement(known) && !isShowroomSaleMovement(known))) {
    const listed = B_STOCK.match(new RegExp(`'${type}'`, "g")) ?? [];
    assert.ok(listed.length >= 2, `${type} is in the table's check and the push's`);
  }
  assert.match(B_STOCK, /'GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT', 'B_ADJUST_OUT', 'B_BILL_ISSUE'\) then -v_quantity/);
  assert.match(B_STOCK, /'GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT', 'B_ADJUST_OUT', 'B_BILL_ISSUE'\) then -quantity/);
  assert.ok(B_STOCK.includes("item->>'reason', item->>'sale_voucher_id', account.device_id"), "the push stores the bill");
  assert.ok(!/\brevoke\b/i.test(sqlOnly(B_STOCK)), "create or replace keeps the grants, so it needs none");
});

test("070: a B bill movement in the cloud's log is one the receiving computer accepts, with its bill", () => {
  const out = {
    id: "ce-3", product_variant_id: "v-b", event_type: "B_BILL_ISSUE", quantity: 4, balance_delta: -4, location_type: "WAREHOUSE",
    location_id: "factory-777", created_by: null, created_at: "2026-12-29T05:00:00.000Z",
    manual_production_entry_id: null, gatepass_id: null, gatepass_line_id: null, reason: null, sale_voucher_id: "sv-1",
  };
  assert.deepEqual(readCartonStockEventPayload(payloadFromTrigger("log_carton_stock_event_insert", out, B_STOCK)), {
    eventId: "ce-3", productVariantId: "v-b", eventType: "B_BILL_ISSUE", quantity: 4, balanceDelta: -4, locationType: "WAREHOUSE",
    locationId: "factory-777", createdBy: null, createdAt: "2026-12-29T05:00:00.000Z",
    manualProductionEntryId: null, gatepassId: null, gatepassLineId: null, reason: null, saleVoucherId: "sv-1", transfer: null, showroomSale: null,
  });
  assert.equal(readCartonStockEventPayload({ ...payloadFromTrigger("log_carton_stock_event_insert", out, B_STOCK), saleVoucherId: null }), null, "a B movement must name its bill");
});

test("072 and 073 keep 070's B maal, and 072's way back puts back exactly 070's carton functions", () => {
  const down = read("migrations/supabase/072_stock_transfers.down.sql");
  const lines = (sql: string, name: string): string =>
    functionBody(sql, name).split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("--")).join("\n");
  for (const name of ["log_carton_stock_event_insert", "carton_stock_event_problem", "push_carton_stock_event"]) {
    assert.equal(lines(down, name), lines(B_STOCK, name), `072's down restores 070's ${name}`);
    for (const sql of [STOCK_TRANSFERS, SHOWROOM_BILLS]) assert.ok(functionBody(sql, name).includes("sale_voucher_id"), `${name} keeps the B bill`);
  }
  for (const type of ["B_ADJUST_IN", "B_ADJUST_OUT", "B_BILL_ISSUE", "B_BILL_RETURN"]) {
    assert.ok(STOCK_TRANSFERS.includes(`'${type}'`) && SHOWROOM_BILLS.includes(`'${type}'`), `${type} stays allowed`);
  }
});

test("026: the cloud builds the local dedupe key, unscoped, under the log's one ordering lock, and the type is under the carton lease", () => {
  assert.equal(cartonStockEventDedupeKey("ce-1"), "CARTON_STOCK_EVENT:ce-1");
  assert.ok(CARTON_STOCK_EVENTS.includes("'CARTON_STOCK_EVENT:' || new.id"));
  assert.match(sqlOnly(CARTON_STOCK_EVENTS), /\('CARTON_STOCK_EVENT', false, '/, "seeded unscoped: factory_id is null");
  assert.equal(LEASED_AGGREGATE_DOMAIN[SYNC_AGGREGATE.CARTON_STOCK_EVENT], LEASE_DOMAIN.CARTON_STOCK);
  const body = functionBody(CARTON_STOCK_EVENTS, "log_carton_stock_event_insert");
  assert.ok(body.indexOf("pg_advisory_xact_lock(777, 1)") < body.indexOf("insert into public.sync_event_log"), "003's lock, never a key of its own");
  assert.doesNotMatch(sqlOnly(CARTON_STOCK_EVENTS), /pg_advisory_xact_lock\((?!777, 1\))/);
  assert.match(body, /on conflict \(dedupe_key\) do nothing/);
  assert.match(sqlOnly(CARTON_STOCK_EVENTS), /insert into public\.domain_leases \(domain\) values \('CARTON_STOCK'\)/, "the lease has its row to be granted");
});

test("026: the push proves the device, then the carton lease, before it writes, and answers per row", () => {
  const body = functionBody(CARTON_STOCK_EVENTS, "push_carton_stock_event");
  const claim = body.indexOf("public.claim_is_current(p_epoch, p_holder)");
  const lease = body.indexOf(`public.lease_holds('${LEASE_DOMAIN.CARTON_STOCK}', account.device_id, (item->>'lease_epoch')::bigint)`);
  const write = body.indexOf("insert into public.");
  assert.ok(claim >= 0 && lease > claim && write > lease, "claim, then lease, then write");
  assert.ok(!body.includes("item->>'origin_device_id'"), "the origin is the proven device");
  assert.ok(!body.slice(body.indexOf("for item in")).includes("raise exception"), "one bad row must not stall the rest");
  assert.match(body, /on conflict do nothing;/, "a second void or cancel meets a unique key and is answered, never raised");
  const shape = functionBody(CARTON_STOCK_EVENTS, "carton_stock_event_problem");
  for (const reason of ["PAYLOAD_INCOMPLETE", "DELTA_DOES_NOT_MATCH"]) assert.ok(shape.includes(`'${reason}'`), `refuses ${reason}`);
  for (const reason of ["NOT_LEASE_HOLDER", "IDENTITY_CONFLICT", "MOVEMENT_ALREADY_RECORDED"]) assert.ok(body.includes(`'${reason}'`), `refuses ${reason}`);
});

test("026: the sign is the type's, in the cloud exactly as on every computer, and the source documents are references only", () => {
  const sql = sqlOnly(CARTON_STOCK_EVENTS);
  assert.match(sql, /check \(balance_delta = case when event_type in \('GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID'\) then -quantity else quantity end\)/);
  assert.doesNotMatch(sql, /references public\.(gatepasses|manual_production_entries|product_variants)/, "nothing it names must exist in the cloud");
  for (const index of ["idx_carton_stock_events_entry_once", "idx_carton_stock_events_line_once"]) {
    assert.ok(sql.includes(index), `${index}: a void, and a cancel, once`);
  }
});

test("026: the movements are closed to every client, only the push is callable, and the rollback keeps the log", () => {
  const sql = sqlOnly(CARTON_STOCK_EVENTS);
  assert.match(sql, /alter table public\.carton_stock_events enable row level security;/);
  assert.match(sql, /revoke all on table public\.carton_stock_events from public, anon, authenticated;/);
  for (const fn of ["log_carton_stock_event_insert()", "carton_stock_event_problem(jsonb)", "push_carton_stock_event(bigint, uuid, jsonb)"]) {
    assert.ok(sql.includes(`revoke all on function public.${fn} from public, anon, authenticated;`), `${fn} revoked`);
  }
  assert.equal([...sql.matchAll(/grant execute on function/g)].length, 1, "the push alone is granted");
  const down = sqlOnly(CARTON_STOCK_EVENTS_DOWN);
  assert.doesNotMatch(down, /delete from public\.(sync_event_log|domain_lease_events)/, "both logs are append-only");
  assert.match(down, /raise exception 'CARTON_STOCK is held by a computer/, "a held lease is released first, never dropped");
});

test("066: pictures move to their own lease, granted to nobody; the bucket's writes follow; MASTER_DATA keeps the rest", () => {
  const sql = sqlOnly(PICTURES_LEASE);
  const types = leasedRecordTypes();
  assert.equal(types.get("PICTURE"), LEASE_DOMAIN.PICTURES);
  for (const stays of ["MACHINE", "ARTICLE_SIZE", "PRODUCT_GROUP", "COLOR_TRANSLATION"]) assert.equal(types.get(stays), LEASE_DOMAIN.MASTER_DATA, `${stays} stays under MASTER_DATA`);
  // This computer pushes pictures under the same lease the cloud now checks.
  assert.equal(LEASED_AGGREGATE_DOMAIN.PICTURE, LEASE_DOMAIN.PICTURES);
  // Held by nobody, made once, its barrier at the last picture already in the log.
  assert.doesNotMatch(sql, /grant_domain_lease|release_domain_lease|domain_lease_events|holder_device_id = '/);
  assert.match(sql, /insert into public\.domain_leases \(domain, barrier_seq\)/);
  assert.match(sql, /coalesce\(max\(l\.seq\), 0\)\s+from public\.sync_event_log l\s+where l\.aggregate_type = 'PICTURE'/);
  assert.match(sql, /on conflict \(domain\) do nothing;\s*update public\.leased_record_types/);
  // The picture store's writes go with the lease: both write policies name PICTURES, none still names MASTER_DATA.
  assert.equal([...sql.matchAll(/l\.domain = 'PICTURES'/g)].length, 2);
  assert.doesNotMatch(sql, /l\.domain = 'MASTER_DATA'/);
  assert.doesNotMatch(sql, /revoke\s|grant\s+execute|create\s+(table|function)/i);
  // The way back returns pictures and the bucket to MASTER_DATA and removes the unheld domain.
  const down = sqlOnly(PICTURES_LEASE_DOWN);
  assert.match(down, /set lease_domain = 'MASTER_DATA'\s+where aggregate_type in \('PICTURE'\)/);
  assert.equal([...down.matchAll(/l\.domain = 'MASTER_DATA'/g)].length, 2);
  assert.match(down, /delete from public\.lease_domains where domain = 'PICTURES'/);
});

test("067: employees move to their own lease, granted to nobody; ACCOUNTS keeps the rest", () => {
  const sql = sqlOnly(SALARIES_LEASE);
  const types = leasedRecordTypes();
  assert.equal(types.get("EMPLOYEE"), LEASE_DOMAIN.SALARIES);
  for (const stays of ["CASH_VOUCHER", "PARTY_CLAIM", "PURCHASE_VOUCHER"]) {
    if (types.has(stays)) assert.equal(types.get(stays), LEASE_DOMAIN.ACCOUNTS, `${stays} stays under ACCOUNTS`);
  }
  // This computer pushes employees under the same lease the cloud now checks.
  assert.equal(LEASED_AGGREGATE_DOMAIN.EMPLOYEE, LEASE_DOMAIN.SALARIES);
  // Held by nobody, made once, its barrier at the last employee already in the log.
  assert.doesNotMatch(sql, /grant_domain_lease|release_domain_lease|domain_lease_events|holder_device_id = '/);
  assert.match(sql, /insert into public\.domain_leases \(domain, barrier_seq\)/);
  assert.match(sql, /coalesce\(max\(l\.seq\), 0\)\s+from public\.sync_event_log l\s+where l\.aggregate_type = 'EMPLOYEE'/);
  assert.match(sql, /on conflict \(domain\) do nothing;\s*update public\.leased_record_types/);
  assert.doesNotMatch(sql, /revoke\s|grant\s+execute|create\s+(table|function|policy)/i);
  // The way back returns employees to ACCOUNTS and removes the unheld domain.
  const down = sqlOnly(SALARIES_LEASE_DOWN);
  assert.match(down, /set lease_domain = 'ACCOUNTS'\s+where aggregate_type in \('EMPLOYEE'\)/);
  assert.match(down, /delete from public\.lease_domains where domain = 'SALARIES'/);
});

test("068: PC1 moves a lease only off a holder that proved it has nothing left to send, unless forced; the report is 061's plus the count", () => {
  const up = read("migrations/supabase/068_move_domain_lease.up.sql").replace(/\r\n/g, "\n");
  const down = read("migrations/supabase/068_move_domain_lease.down.sql").replace(/\r\n/g, "\n");
  const report061 = read("migrations/supabase/061_device_signed_in.up.sql").replace(/\r\n/g, "\n");
  const fnOf = (text: string): string => {
    const start = text.indexOf("create or replace function public.report_sync_health");
    return text.slice(start, text.indexOf("$$;", start) + 3);
  };
  // The report is 061's, line for line, with only the outbox count added; the way back is 061's exactly.
  const added = fnOf(up).split("\n").filter((line) => !fnOf(report061).split("\n").includes(line));
  assert.ok(added.every((line) => /outbox/i.test(line) || /^\s*(end if;|return jsonb_build_object\('accepted', false, 'reason', 'REPORT_UNREADABLE'\);|-- .*)$/.test(line)), added.join("\n"));
  assert.equal(fnOf(down), fnOf(report061));
  assert.match(sqlOnly(down), /drop function if exists public\.move_domain_lease\(bigint, uuid, text, text, text, boolean\)/);

  const move = sqlOnly(up.slice(up.indexOf("create or replace function public.move_domain_lease")));
  // Proves the caller (claim), then that it is the factory's controller (062's table), before anything else.
  assert.ok(move.indexOf("claim_is_current") < move.indexOf("screen_policy_controllers"));
  assert.ok(move.indexOf("NOT_CONTROLLER") < move.indexOf("for update"));
  // The target is an active, bound computer of the same factory.
  assert.match(move, /d\.factory_id = account\.factory_id\s+and d\.is_active and d\.revoked_at is null and d\.workstation_id is not null/);
  // A held lease moves only after a fresh report of nothing to send, unless forced; a released one moves with no check.
  assert.match(move, /if lease\.holder_device_id is not null and p_force is not true then/);
  assert.match(move, /health\.outbox_pending is null or health\.reported_at < now\(\) - interval '20 minutes'/);
  assert.match(move, /if health\.outbox_pending > 0 then/);
  // The barrier and the log are grant_domain_lease's own.
  assert.match(move, /else public\.last_seq_written_by\(lease\.holder_device_id\)/);
  assert.match(move, /insert into public\.domain_lease_events/);
  // Granted to signed-in computers; grant_domain_lease stays owner-only.
  assert.match(up, /grant execute on function public\.move_domain_lease\(bigint, uuid, text, text, text, boolean\) to authenticated;/);
  assert.doesNotMatch(sqlOnly(up), /grant execute on function public\.grant_domain_lease/);
});

test("035: parties move to their own lease, granted to nobody, with every other lease untouched", () => {
  const sql = sqlOnly(PARTIES_LEASE);
  // Exactly the two party types move, to PARTIES. Products, sizes, machines and colours stay MASTER_DATA.
  const types = leasedRecordTypes();
  assert.equal(types.get("PARTY"), LEASE_DOMAIN.PARTIES);
  assert.equal(types.get("PARTY_GROUP"), LEASE_DOMAIN.PARTIES);
  for (const stays of ["MACHINE", "WORK_SECTION", "MAIN_GROUP", "PRODUCT_GROUP", "ARTICLE_SERIES", "PRODUCT_TYPE", "PRODUCT_SUB_GROUP", "ARTICLE_SIZE", "COLOR_TRANSLATION"]) {
    assert.equal(types.get(stays), LEASE_DOMAIN.MASTER_DATA, `${stays} stays under MASTER_DATA`);
  }
  // This computer captures parties under the same lease the cloud now checks.
  assert.equal(LEASED_AGGREGATE_DOMAIN.PARTY, LEASE_DOMAIN.PARTIES);
  assert.equal(LEASED_AGGREGATE_DOMAIN.PARTY_GROUP, LEASE_DOMAIN.PARTIES);

  // Nothing is granted, released or taken over: no lease function is called, and the only change to domain_leases is
  // the new row, made once, with no holder.
  assert.doesNotMatch(sql, /grant_domain_lease|release_domain_lease|domain_lease_events/);
  assert.doesNotMatch(sql, /update\s+public\.domain_leases|delete\s+from/i);
  assert.match(sql, /insert into public\.domain_leases \(domain, barrier_seq\)/);
  assert.doesNotMatch(sql, /holder_device_id/, "PARTIES starts held by nobody");
  assert.match(sql, /on conflict \(domain\) do nothing;\s*update public\.leased_record_types/, "a second run makes no second row and moves no barrier");
  // The holder must have pulled every party the office computer wrote before it writes one.
  assert.match(sql, /coalesce\(max\(l\.seq\), 0\)\s+from public\.sync_event_log l\s+where l\.aggregate_type in \('PARTY', 'PARTY_GROUP'\)/);
  // Rows only: no business table, no function, no grant to a client role.
  assert.doesNotMatch(sql, /create\s|alter\s|revoke\s|grant\s+execute|leased_records\b(?!_)|sync_event_log\s+set/i);

  // The way back returns both types to MASTER_DATA and removes the unheld domain.
  const down = sqlOnly(PARTIES_LEASE_DOWN);
  assert.match(down, /set lease_domain = 'MASTER_DATA'\s+where aggregate_type in \('PARTY', 'PARTY_GROUP'\)/);
  assert.match(down, /delete from public\.domain_leases where domain = 'PARTIES'/);
});

test("072: the cloud knows a Stock Transfer's movements, by the same sign, and stores and sends their transfer", () => {
  const body = sqlOnly(STOCK_TRANSFERS);
  // The showroom's sale movements came with 073 (tested below).
  for (const type of Object.values(CARTON_STOCK_EVENT_TYPE).filter((type) => !type.startsWith("SHOWROOM_SALE"))) {
    assert.ok((body.match(new RegExp(`'${type}'`, "g")) ?? []).length >= 2, `${type} is in the table's check and the push's`);
  }
  assert.match(body, /'CARTON_ADJUST_OUT', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'TRANSFER_OUT'\) then -v_quantity/, "a transfer out takes, as here, and B maal's as 070");
  for (const step of Object.values(TRANSFER_STEP)) assert.ok(body.includes(`'${step}'`), `the cloud knows the step ${step}`);
  // Sent down under the keys every receiver's reader reads (readCartonStockEventPayload).
  for (const key of ["transferId", "transferLineId", "transferStep", "transferDirection", "transferRevision"]) {
    assert.ok(body.includes(`'${key}', new.`), `the log sends ${key}`);
  }
  assert.ok(body.includes("item->>'transfer_revision')::integer\n    )"), "the push stores the transfer's revision");
  assert.ok(!/\brevoke\b[^;]*push_carton_stock_event/i.test(body), "create or replace keeps the push's grants");
});

test("072: each step is checked against its one writer's lease, as this computer captures it", () => {
  const lease = functionBody(STOCK_TRANSFERS, "carton_movement_lease");
  for (const direction of Object.values(STOCK_TRANSFER_DIRECTION)) {
    for (const step of Object.values(TRANSFER_STEP)) {
      const showroom = writerSite(direction, step) === "SHOWROOM";
      const clause = new RegExp(String.raw`transfer_direction' = '${direction}' and item->>'transfer_step' in \(([^)]*)\)`).exec(lease);
      const listed = (clause?.[1] ?? "").includes(`'${step}'`);
      assert.equal(listed, showroom, `${direction} ${step} goes under ${showroom ? "SHOWROOM_STOCK" : "CARTON_STOCK"}`);
    }
  }
  assert.ok(functionBody(STOCK_TRANSFERS, "push_carton_stock_event").includes("public.lease_holds(public.carton_movement_lease(item)"));
  // The same order rule, with the same answers, as @erp/domain transferOrderProblem.
  const order = functionBody(STOCK_TRANSFERS, "transfer_step_problem");
  for (const answer of ["UNKNOWN_TRANSFER", "STALE_REVISION", "TRANSFER_CLOSED", "ALREADY_RECEIVED"]) assert.ok(order.includes(`'${answer}'`), answer);
});

test("073: the cloud knows every carton movement there is, a showroom sale movement by the same sign, and stores and sends its bill", () => {
  const body = sqlOnly(SHOWROOM_BILLS);
  for (const type of Object.values(CARTON_STOCK_EVENT_TYPE)) {
    assert.ok((body.match(new RegExp(`'${type}'`, "g")) ?? []).length >= 2, `${type} is in the table's check and the push's`);
  }
  assert.match(body, /'TRANSFER_OUT', 'SHOWROOM_SALE'\) then -v_quantity/, "a showroom sale takes, as here");
  for (const key of ["showroomBillId", "showroomBillItemId", "transferId", "transferRevision"]) {
    assert.ok(body.includes(`'${key}', new.`), `the log sends ${key}`);
  }
  assert.ok(body.includes("item->>'showroom_bill_id', item->>'showroom_bill_item_id'\n    )"), "the push stores the bill");
  assert.ok(!/\brevoke\b[^;]*push_carton_stock_event/i.test(body), "create or replace keeps the push's grants");
  // A showroom sale movement is the showroom's own: checked against its lease, as this computer captures it.
  assert.match(functionBody(SHOWROOM_BILLS, "carton_movement_lease"), /item->>'event_type' in \('SHOWROOM_SALE', 'SHOWROOM_SALE_CANCEL'\)\s+then 'SHOWROOM_STOCK'/);
  // Every transfer step keeps its writer's lease, as in 072.
  const lease = functionBody(SHOWROOM_BILLS, "carton_movement_lease");
  for (const direction of Object.values(STOCK_TRANSFER_DIRECTION)) {
    for (const step of Object.values(TRANSFER_STEP)) {
      const clause = new RegExp(String.raw`transfer_direction' = '${direction}' and item->>'transfer_step' in \(([^)]*)\)`).exec(lease);
      assert.equal((clause?.[1] ?? "").includes(`'${step}'`), writerSite(direction, step) === "SHOWROOM", `${direction} ${step}`);
    }
  }
  assert.ok(functionBody(SHOWROOM_BILLS, "push_carton_stock_event").includes("public.transfer_step_problem("), "transfers keep their order");
  assert.match(sqlOnly(SHOWROOM_BILLS_DOWN), /raise exception 'SHOWROOM_BILLS_EXIST/);
});

test("073: a showroom sale movement in the cloud's log is one the receiving computer accepts, with its bill", () => {
  const sale = {
    id: "ce-9", product_variant_id: "v-1", event_type: "SHOWROOM_SALE", quantity: 4, balance_delta: -4, location_type: "SHOWROOM",
    location_id: "SHOWROOM", created_by: "showroom", created_at: "2026-12-17T05:00:00.000Z",
    manual_production_entry_id: null, gatepass_id: null, gatepass_line_id: null, reason: null, sale_voucher_id: null,
    transfer_id: null, transfer_line_id: null, transfer_step: null, transfer_direction: null, transfer_revision: null,
    showroom_bill_id: "sb-1", showroom_bill_item_id: "sbi-1",
  };
  assert.deepEqual(readCartonStockEventPayload(payloadFromTrigger("log_carton_stock_event_insert", sale, SHOWROOM_BILLS))?.showroomSale, {
    billId: "sb-1", itemId: "sbi-1",
  });
});

test("072: a transfer's movement in the cloud's log is one the receiving computer accepts, with its transfer", () => {
  const receipt = {
    id: "ce-3", product_variant_id: "v-1", event_type: "TRANSFER_IN", quantity: 4, balance_delta: 4, location_type: "SHOWROOM",
    location_id: "SHOWROOM", created_by: "showroom", created_at: "2026-12-17T05:00:00.000Z",
    manual_production_entry_id: null, gatepass_id: null, gatepass_line_id: null, reason: null, sale_voucher_id: null,
    transfer_id: "st-1", transfer_line_id: "stl-1", transfer_step: "RECEIVE", transfer_direction: "TO_SHOWROOM", transfer_revision: 2,
  };
  assert.deepEqual(readCartonStockEventPayload(payloadFromTrigger("log_carton_stock_event_insert", receipt, STOCK_TRANSFERS))?.transfer, {
    transferId: "st-1", lineId: "stl-1", step: "RECEIVE", direction: "TO_SHOWROOM", revision: 2,
  });
});
