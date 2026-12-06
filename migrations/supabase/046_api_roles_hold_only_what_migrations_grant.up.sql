-- 046: the API roles hold only what a migration grants them, as on Production.
--
-- FOUND 4 Dec 2026 (docs/59 T11) by building a new TEST project from this repository and comparing it with Production.
-- Every function, table, column, policy, trigger and index matched. The grants did not:
--
--                                   Production                       new TEST, built from 001-044
--   anon, authenticated              only what 004/006/014/016 grant  + SELECT, INSERT, UPDATE, DELETE on the 13
--                                                                    baseline tables nothing synchronises
--   service_role, tables             TRUNCATE, REFERENCES, TRIGGER,   everything
--                                    MAINTAIN only
--   service_role, sequences          nothing                          USAGE, SELECT, UPDATE
--   service_role, functions          nothing (set_updated_at aside)   EXECUTE on every one
--
-- WHY. A Supabase project is created either granting the API roles everything on every new table, sequence and
-- function in public, or granting them nothing (the project's Data API setting at creation). Production was created
-- granting nothing; the new TEST was created granting everything. Every migration here revokes what it does not want
-- and grants what it does, so Production holds exactly what the migrations say -- but no migration ever revoked the
-- baseline tables' SELECT, INSERT, UPDATE and DELETE, because on Production there was nothing to revoke. A project
-- created the other way is therefore looser than Production, and docs/36's "anon: none at all" was untrue of it.
--
-- WHAT THIS DOES. Takes away from anon, authenticated and service_role every privilege on public's tables, sequences
-- and functions that no migration grants, and sets the defaults for future objects to grant them nothing, exactly as
-- Production's defaults are. Then it gives back, by name, the grants 004, 006, 008, 011-016, 018 and 026 make, so it
-- can run on any project in any state and leave the one Production has.
--
-- ON PRODUCTION THIS CHANGES NOTHING: it already holds exactly this. Do not apply it there without a reason; check 5
-- and check 7 of verify_applied_state.sql already prove it.
--
-- service_role: the application never holds that key (cloudConfig.ts refuses it) and the SQL editor runs as postgres,
-- so nothing loses an ability it uses. It keeps BYPASSRLS; that is a role attribute, not a grant.
--
-- set_updated_at is left as it is: on Production it has the default (PUBLIC may execute), it is a trigger function,
-- and check 14 covers it.
--
-- Paste whole in the SQL editor, TEST project. Contains revoke, which the MCP tools refuse. Re-running is harmless.

begin;

-- ── 1. Nothing for the API roles but what is granted below ──

revoke select, insert, update, delete on all tables in schema public from anon, authenticated, service_role;
revoke all on all sequences in schema public from anon, authenticated, service_role;
do $$
declare
  fn record;
begin
  for fn in
    select p.oid::regprocedure as sig
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname <> 'set_updated_at'
       and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', fn.sig);
  end loop;
end;
$$;

-- ── 2. And nothing for them on objects made later ──

alter default privileges for role postgres in schema public
  revoke select, insert, update, delete on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated, service_role;

-- ── 3. What the migrations grant, given back by name ──

-- Tables: 004 (read), 006 (device_accounts by column), 014 (sync health), 016 (doorbell).
grant select on public.factories, public.workstations, public.operators, public.product_variants,
  public.qr_master, public.production_events, public.sync_event_log,
  public.device_sync_health, public.sync_log_doorbell to authenticated;
grant select (
  auth_user_id, factory_id, workstation_id, device_id, label, is_active, enrolled_at, revoked_at,
  replaced_by, last_seen_at, last_seen_version
) on public.device_accounts to authenticated;

-- Functions: what a policy evaluates (004, 006), and the claim, push, lease and health calls (006, 008, 011-015,
-- 018, 026). Every other function stays the owner's.
grant execute on function public.is_enrolled_device() to authenticated;
grant execute on function public.current_factory_id() to authenticated;
grant execute on function public.current_workstation_id() to authenticated;
grant execute on function public.claim_device(text, text, text, integer) to authenticated;
grant execute on function public.heartbeat_device(bigint, uuid) to authenticated;
grant execute on function public.push_qr_master(bigint, uuid, jsonb) to authenticated;
grant execute on function public.push_production_produced(bigint, uuid, jsonb) to authenticated;
grant execute on function public.push_product_variant(bigint, uuid, jsonb) to authenticated;
grant execute on function public.current_leases() to authenticated;
grant execute on function public.release_domain_lease(bigint, uuid, text, bigint) to authenticated;
grant execute on function public.push_raw_material_qr_batch(bigint, uuid, jsonb) to authenticated;
grant execute on function public.push_raw_material_qr(bigint, uuid, jsonb) to authenticated;
grant execute on function public.push_leased_record(bigint, uuid, jsonb) to authenticated;
grant execute on function public.report_sync_health(bigint, uuid, jsonb) to authenticated;
grant execute on function public.push_stock_event(bigint, uuid, jsonb) to authenticated;
grant execute on function public.push_carton_stock_event(bigint, uuid, jsonb) to authenticated;

commit;

-- PROVED BY verify_applied_state.sql: checks 5, 7, 8, 9, 10, 12, 24, 25, 33 and 35, and by comparing every table,
-- sequence and function access list with Production's (docs/59 §5).
