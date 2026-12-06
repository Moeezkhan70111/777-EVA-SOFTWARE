-- Stage 3a rehearsal: 054 exercised end to end, on TEST ONLY (docs/62).
--
-- Every check is recorded PASS or FAIL. The block then RAISES its results, so everything it made -- a person, accepted
-- changes, conflicts, a resolution -- is rolled back and TEST is left exactly as it was (append-only tables included:
-- the rollback is the transaction's, not a delete). The error text IS the report: "STAGE3A_REHEARSAL passed=N
-- failed=M" and one line per check. Sequences (record_conflicts.id) move on and are not rolled back, as Postgres does.
--
-- Never on Production. Needs 011, 013, 020-025, 047-053 and 054.

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail text default '') returns text
language sql
as $$ select case when coalesce(p_ok, false) then 'PASS ' || p_name else 'FAIL ' || p_name || ' :: ' || coalesce(p_detail, '(null)') end $$;

-- True when p_sql raises an error whose text contains p_expect.
create or replace function pg_temp.refused(p_sql text, p_expect text) returns boolean
language plpgsql
as $$
begin
  execute p_sql;
  return false;
exception when others then
  return position(p_expect in sqlerrm) > 0;
end;
$$;

do $rehearsal$
declare
  r text[] := '{}';
  c1 constant text := 'a0000000-0000-4000-8000-000000000001';
  c2 constant text := 'a0000000-0000-4000-8000-000000000002';
  c3 constant text := 'a0000000-0000-4000-8000-000000000003';
  c4 constant text := 'a0000000-0000-4000-8000-000000000004';
  j jsonb; j2 jsonb;
  n integer;
  conflict bigint;
  leases_before integer;
begin
  select count(*) into leases_before from public.domain_leases;
  insert into public.people (id, email, display_name, verifier) values ('rh3a-person', 'rh3a@rh.test', 'RH 3a', 'x');

  -- ── Domain mode: every domain LEASE, nothing else allowed ──
  r := r || pg_temp.chk('every domain is LEASE', not exists (select 1 from public.domain_leases where mode <> 'LEASE'), '');
  r := r || pg_temp.chk('mode defaults to LEASE',
    (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'domain_leases' and column_name = 'mode') like '''LEASE''%', '');
  r := r || pg_temp.chk('an unknown mode is refused',
    pg_temp.refused($q$update public.domain_leases set mode = 'SOMETHING' where domain = 'MASTER_DATA'$q$, 'domain_leases_mode_check'), '');
  r := r || pg_temp.chk('lease count unchanged', (select count(*) from public.domain_leases) = leases_before, '');
  -- current_leases() answers enrolled computers only, so a made-up one asks, as the app does.
  insert into public.factories (id, code, name) values ('rh3a-factory', 'RH3A', 'Rehearsal 3a factory');
  insert into public.workstations (id, factory_id, workstation_code, device_id, name) values ('rh3a-ws', 'rh3a-factory', 'RH3A-A', 'rh3a-dev', 'Rehearsal 3a');
  insert into public.device_accounts (auth_user_id, factory_id, workstation_id, label, device_id)
    values ('00000000-0000-4000-8000-0000000003a1', 'rh3a-factory', 'rh3a-ws', 'RH3A-PC', 'rh3a-dev');
  perform set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-4000-8000-0000000003a1', 'role', 'authenticated')::text, true);
  r := r || pg_temp.chk('current_leases answers every domain exactly as the lease table holds it',
    (select array_agg(row(domain, holder_device_id, epoch, barrier_seq)::text order by domain) from public.current_leases())
    = (select array_agg(row(domain, holder_device_id, epoch, barrier_seq)::text order by domain) from public.domain_leases), '');
  perform set_config('request.jwt.claims', '{}', true);

  -- ── Accepting a change, once ──
  j := public.accept_change_once(c1, 'PARTY', 'rh3a-party', 1, 'rh-dev-a', null, null, '{"ok": true, "note": "first"}');
  r := r || pg_temp.chk('first accept is not a duplicate', (j->>'duplicate')::boolean = false and j->>'note' = 'first' and (j->>'revision')::bigint = 1, j::text);
  j2 := public.accept_change_once(c1, 'PARTY', 'rh3a-party', 7, 'rh-dev-b', 'rh3a-person', 3, '{"ok": true, "note": "second"}');
  r := r || pg_temp.chk('a retry gets the FIRST answer back', (j2->>'duplicate')::boolean and j2->>'note' = 'first' and (j2->>'revision')::bigint = 1, j2::text);
  r := r || pg_temp.chk('a retry writes nothing', (select count(*) from public.accepted_changes where change_id = c1) = 1
    and (select device_id from public.accepted_changes where change_id = c1) = 'rh-dev-a', '');
  r := r || pg_temp.chk('a change id reused for another record is refused',
    pg_temp.refused(format($q$select public.accept_change_once(%L, 'PARTY', 'other-party', 1, 'rh-dev-a', null, null, '{}')$q$, c1), 'CHANGE_ID_REUSED'), '');
  r := r || pg_temp.chk('two changes cannot share one revision of a record',
    pg_temp.refused(format($q$select public.accept_change_once(%L, 'PARTY', 'rh3a-party', 1, 'rh-dev-a', null, null, '{}')$q$, c2), 'accepted_changes_aggregate_type_record_id_revision_key'), '');
  r := r || pg_temp.chk('a change id must be a uuid',
    pg_temp.refused($q$select public.accept_change_once('not-a-uuid', 'PARTY', 'rh3a-party', 2, 'rh-dev-a', null, null, '{}')$q$, 'accepted_changes_change_id_check'), '');
  r := r || pg_temp.chk('an unknown record type is refused',
    pg_temp.refused(format($q$select public.accept_change_once(%L, 'NO_SUCH_TYPE', 'x', 1, 'rh-dev-a', null, null, '{}')$q$, c4), 'accepted_changes_aggregate_type_fkey'), '');
  r := r || pg_temp.chk('accepted changes cannot be edited',
    pg_temp.refused(format($q$update public.accepted_changes set revision = 9 where change_id = %L$q$, c1), 'append-only'), '');
  r := r || pg_temp.chk('accepted changes cannot be deleted',
    pg_temp.refused(format($q$delete from public.accepted_changes where change_id = %L$q$, c1), 'append-only'), '');
  r := r || pg_temp.chk('accepted changes cannot be truncated', pg_temp.refused('truncate public.accepted_changes', 'append-only'), '');

  -- ── Keeping a refused change, once ──
  j := public.record_conflict_once(c3, 'PARTY', 'rh3a-party', 'REVISION_CONFLICT', 1, 2, '{"name": "mine"}', '{"name": "theirs"}',
                                   'rh3a-person', 'rh-dev-b', 3, 'Ahmed changed it first');
  conflict := (j->>'conflictId')::bigint;
  r := r || pg_temp.chk('first conflict is not a duplicate', (j->>'duplicate')::boolean = false and conflict is not null, j::text);
  j2 := public.record_conflict_once(c3, 'PARTY', 'rh3a-party', 'REVISION_CONFLICT', 1, 2, '{"name": "mine"}', '{"name": "theirs"}',
                                    'rh3a-person', 'rh-dev-b', 3, 'pushed again');
  r := r || pg_temp.chk('a refused change pushed again is the same conflict',
    (j2->>'duplicate')::boolean and (j2->>'conflictId')::bigint = conflict and (select count(*) from public.record_conflicts where change_id = c3) = 1, j2::text);
  r := r || pg_temp.chk('both bodies are kept',
    (select attempted_body->>'name' = 'mine' and current_body->>'name' = 'theirs' from public.record_conflicts where id = conflict), '');
  r := r || pg_temp.chk('an accepted change cannot become a conflict',
    pg_temp.refused(format($q$select public.record_conflict_once(%L, 'PARTY', 'rh3a-party', 'NOT_PERMITTED', 0, null, '{}', null, null, 'rh-dev-a', null, null)$q$, c1), 'CHANGE_ALREADY_ACCEPTED'), '');
  r := r || pg_temp.chk('a refused change cannot then be accepted',
    pg_temp.refused(format($q$select public.accept_change_once(%L, 'PARTY', 'rh3a-party', 2, 'rh-dev-b', null, null, '{}')$q$, c3), 'CHANGE_ALREADY_REFUSED'), '');
  r := r || pg_temp.chk('an unknown reason is refused',
    pg_temp.refused(format($q$select public.record_conflict_once(%L, 'PARTY', 'x', 'BECAUSE', 0, null, '{}', null, null, 'rh-dev-a', null, null)$q$, c4), 'record_conflicts_reason_check'), '');
  r := r || pg_temp.chk('conflicts cannot be edited',
    pg_temp.refused(format('update public.record_conflicts set reason = %L where id = %s', 'NOT_PERMITTED', conflict), 'append-only'), '');
  r := r || pg_temp.chk('conflicts cannot be deleted',
    pg_temp.refused(format('delete from public.record_conflicts where id = %s', conflict), 'append-only'), '');
  r := r || pg_temp.chk('conflicts cannot be truncated', pg_temp.refused('truncate public.record_conflicts cascade', 'append-only'), '');

  -- ── Settling a conflict: once, and never edited ──
  r := r || pg_temp.chk('REDONE needs the new change id',
    pg_temp.refused(format($q$insert into public.record_conflict_resolutions (conflict_id, outcome, resolved_by_person) values (%s, 'REDONE', 'rh3a-person')$q$, conflict), 'record_conflict_resolutions_check'), '');
  insert into public.record_conflict_resolutions (conflict_id, outcome, resolved_by_person, redo_change_id) values (conflict, 'REDONE', 'rh3a-person', c2);
  r := r || pg_temp.chk('a conflict is settled once',
    pg_temp.refused(format($q$insert into public.record_conflict_resolutions (conflict_id, outcome, resolved_by_person) values (%s, 'DROPPED', 'rh3a-person')$q$, conflict), 'record_conflict_resolutions_pkey'), '');
  r := r || pg_temp.chk('a resolution cannot be edited',
    pg_temp.refused(format($q$update public.record_conflict_resolutions set outcome = 'DROPPED' where conflict_id = %s$q$, conflict), 'append-only'), '');
  r := r || pg_temp.chk('a resolution cannot be deleted',
    pg_temp.refused(format('delete from public.record_conflict_resolutions where conflict_id = %s', conflict), 'append-only'), '');

  -- ── No client role reaches any of it ──
  select count(*) into n from (values ('anon'), ('authenticated')) role(name), (values
    ('public.accept_change_once(text, text, text, bigint, text, text, bigint, jsonb)'),
    ('public.record_conflict_once(text, text, text, text, bigint, bigint, jsonb, jsonb, text, text, bigint, text)'),
    ('public.refuse_write_path_history_change()')) fn(sig)
   where has_function_privilege(role.name, fn.sig, 'execute');
  r := r || pg_temp.chk('no client role may call the 054 functions', n = 0, n::text);
  select count(*) into n from (values ('anon'), ('authenticated')) role(name), (values
    ('public.accepted_changes'), ('public.record_conflicts'), ('public.record_conflict_resolutions')) t(tbl)
   where has_table_privilege(role.name, t.tbl, 'select, insert, update, delete');
  r := r || pg_temp.chk('no client role may read or write the 054 tables', n = 0, n::text);
  r := r || pg_temp.chk('the 054 tables have row level security',
    (select bool_and(relrowsecurity) from pg_class where oid in ('public.accepted_changes'::regclass, 'public.record_conflicts'::regclass, 'public.record_conflict_resolutions'::regclass)), '');
  r := r || pg_temp.chk('leased pushes and lease reads are still granted as before',
    has_function_privilege('authenticated', 'public.push_leased_record(bigint, uuid, jsonb)', 'execute')
    and has_function_privilege('authenticated', 'public.current_leases()', 'execute')
    and not has_function_privilege('authenticated', 'public.grant_domain_lease(text, text, text)', 'execute'), '');

  raise exception 'STAGE3A_REHEARSAL passed=% failed=% %',
    (select count(*) from unnest(r) x where x like 'PASS%'), (select count(*) from unnest(r) x where x like 'FAIL%'),
    E'\n' || array_to_string(r, E'\n');
end;
$rehearsal$;
