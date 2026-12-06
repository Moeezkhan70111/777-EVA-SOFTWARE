import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// STAGE 3a ON THE CLOUD, READ AS TEXT (docs/62; cloud 054). The behaviour is rehearsed in Postgres
// (migrations/supabase/rehearse_stage3a_on_test.sql). This file holds 054 to what Stage 3a may do: add, never grant,
// never switch a domain to PERSON, and never change how a lease decides a write.

const CLOUD = path.resolve(import.meta.dirname, "../../../migrations/supabase");
const read = (file: string): string => fs.readFileSync(path.join(CLOUD, file), "utf8").replace(/\r/g, "");
const UP = read("054_accepted_changes_and_conflicts.up.sql");
const DOWN = read("054_accepted_changes_and_conflicts.down.sql");
/** The SQL without its comments, so a word in a comment proves nothing. */
const code = (sql: string): string => sql.split("\n").map((line) => line.replace(/--.*$/, "")).join("\n");

const createdFunctions = (sql: string): string[] =>
  [...code(sql).matchAll(/create or replace function public\.([a-z_]+)\s*\(/g)].map((m) => m[1] as string);

test("054 grants nothing to any client role", () => {
  assert.doesNotMatch(code(UP), /\bgrant\b/i);
  for (const fn of createdFunctions(UP)) {
    assert.match(code(UP), new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated;`), `${fn} is closed to clients`);
  }
  for (const table of ["accepted_changes", "record_conflicts", "record_conflict_resolutions"]) {
    assert.match(code(UP), new RegExp(`alter table public\\.${table} enable row level security;`));
    assert.match(code(UP), new RegExp(`revoke all on table public\\.${table} from public, anon, authenticated;`));
  }
});

test("054 adds the lease mode as LEASE for every domain, and nothing in it switches one to PERSON", () => {
  assert.match(code(UP), /add column if not exists mode text not null default 'LEASE'/);
  assert.doesNotMatch(code(UP), /update public\.domain_leases/i);
  assert.doesNotMatch(code(UP), /mode\s*=\s*'PERSON'/i);
});

test("054 only adds: it redefines no function an earlier migration made, and leaves every lease function as it was", () => {
  const earlier = fs.readdirSync(CLOUD).filter((name) => /^0\d\d_.*\.up\.sql$/.test(name) && name < "054_");
  const before = new Set(earlier.flatMap((name) => createdFunctions(read(name))));
  assert.deepEqual(createdFunctions(UP).filter((fn) => before.has(fn)), []);
  for (const lease of ["lease_holds", "current_leases", "grant_domain_lease", "release_domain_lease", "push_leased_record"]) {
    assert.doesNotMatch(code(UP), new RegExp(`\\b${lease}\\b`), `${lease} untouched`);
  }
});

test("the three history tables are append-only, against update, delete and truncate", () => {
  for (const table of ["accepted_changes", "record_conflicts", "record_conflict_resolutions"]) {
    assert.match(code(UP), new RegExp(`before update or delete on public\\.${table}\\s+for each row execute procedure public\\.refuse_write_path_history_change\\(\\)`));
    assert.match(code(UP), new RegExp(`before truncate on public\\.${table}\\s+for each statement execute procedure public\\.refuse_write_path_history_change\\(\\)`));
  }
});

test("054 down refuses to lose history or a PERSON domain, and undoes everything 054 made", () => {
  assert.match(code(DOWN), /if exists \(select 1 from public\.accepted_changes\) or exists \(select 1 from public\.record_conflicts\)/);
  assert.match(code(DOWN), /exists \(select 1 from public\.domain_leases where mode <> 'LEASE'\)/);
  for (const fn of createdFunctions(UP)) assert.match(code(DOWN), new RegExp(`drop function if exists public\\.${fn}\\(`), `${fn} dropped`);
  for (const table of ["accepted_changes", "record_conflicts", "record_conflict_resolutions"]) {
    assert.match(code(DOWN), new RegExp(`drop table if exists public\\.${table};`));
  }
  assert.match(code(DOWN), /drop column if exists mode;/);
});

test("the rehearsal reports itself by raising, so it leaves TEST as it found it", () => {
  const rehearsal = read("rehearse_stage3a_on_test.sql");
  assert.match(rehearsal, /raise exception 'STAGE3A_REHEARSAL passed=% failed=% %'/);
  assert.doesNotMatch(code(rehearsal), /\bcommit\b/i);
});
