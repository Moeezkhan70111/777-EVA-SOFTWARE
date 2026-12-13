-- Raw Material Input sessions reach the cloud (owner, 13 Dec 2026: Pending Supplier Bills). Local 138.
--
--   RAW_MATERIAL_RECEIVING_SESSION    RAW_MATERIAL_STORE    one session (RMI-) and the packets it received for the first
--                                                           time: supplier, material, quantity and unit per packet
--
-- Written where the store is (PC2, RAW_MATERIAL_STORE), as its hand vouchers are (033), and read on the accounts
-- computer, which prices each closed session into a purchase bill. Like 036 to 045, rows in sync_aggregate_types and
-- leased_record_types and nothing else: push_leased_record, its revision rules, its lease check, its log trigger and
-- its doorbell ring are 013's and 016's, unchanged. A session moves no stock (its stock events do, under 015).
--
-- NUMBERED 060, NOT 046: 046 to 059 belong to the person-authorization work (Stage 2 and 3), applied to TEST only. This
-- file needs nothing of theirs and they need nothing of it, so the two can be applied to production in either order.
--
-- UNTIL THIS IS APPLIED a session is answered UNKNOWN_RECORD_TYPE, which the client treats as a deployment-order wait
-- (supabaseTransport.ts): it stays queued on the store computer, nothing else is held up, and it goes once this runs.
--
-- UNSCOPED, like every leased record: one factory.
--
-- Requires 013 (leased_record_types) and 011 (the RAW_MATERIAL_STORE domain). No revoke, so it runs through execute_sql
-- as well as the SQL editor. Safe to run twice.

begin;

insert into public.sync_aggregate_types (aggregate_type, factory_scoped, note) values
  ('RAW_MATERIAL_RECEIVING_SESSION', false, 'One Raw Material Input session and its first-time packets (060, Pending Supplier Bills): a leased record, store lease. Moves no stock.')
on conflict (aggregate_type) do nothing;

insert into public.leased_record_types (aggregate_type, lease_domain) values
  ('RAW_MATERIAL_RECEIVING_SESSION', 'RAW_MATERIAL_STORE')
on conflict (aggregate_type) do nothing;

commit;
