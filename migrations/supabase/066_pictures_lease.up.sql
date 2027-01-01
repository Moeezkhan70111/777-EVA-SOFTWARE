-- Pictures get their own write lease, PICTURES (owner, 21 Dec 2026: "make picture lease permission separate because I
-- want it on another computer, not on PC4").
--
-- Since 045 a picture is a leased record under MASTER_DATA, with products, article sizes, machines, groups and
-- colours, and only MASTER_DATA's holder may put a picture's files in the storage bucket. MASTER_DATA is on PC4
-- (docs: pc4-temporary-writer). Pictures now travel under a lease of their own, as parties did in 035, so who adds
-- pictures is a decision of its own. Everything else stays under MASTER_DATA.
--
--   PICTURE                                                     MASTER_DATA -> PICTURES
--   storage bucket "pictures": insert and update                MASTER_DATA's holder -> PICTURES' holder
--   products, article sizes, machines, groups, colours          MASTER_DATA, unchanged
--
-- WHAT THIS DOES:
--   1. lease_domains gains PICTURES.
--   2. domain_leases gains its row, HELD BY NOBODY. Nothing is granted here: until the owner grants PICTURES to the
--      computer of their choice, no computer may add, rename or remove a picture, and every computer still shows them.
--      Grant it straight after this runs, in the same sitting.
--   3. Its barrier starts at the last PICTURE revision already in the log, so the computer granted PICTURES refuses its
--      own picture writes until it has pulled every picture written under MASTER_DATA (011's catch-up rule).
--   4. leased_record_types moves PICTURE to PICTURES. push_leased_record reads it on every push, so its rules, lease
--      check, log trigger and doorbell are unchanged. Stored pictures keep their rows and their history.
--   5. The bucket's two write policies name PICTURES instead of MASTER_DATA. Reading stays open to every device.
--
-- No picture row, file, or log row is touched. MASTER_DATA's holder, epoch and barrier are not touched.
--
-- APPLY ONLY AFTER every computer runs the release that knows PICTURES, and after PC4 has sent every picture change it
-- holds. A picture revision still stamped MASTER_DATA is refused NOT_LEASE_HOLDER after this, visibly, in that
-- computer's dead letters. Reading is unaffected: a release that does not know PICTURES skips it in current_leases()
-- and still shows every picture.
--
-- Requires 011, 013 and 045. Contains no revoke, so it runs through execute_sql as well as the SQL editor. TEST project
-- first. Safe to run twice: a second run changes nothing (the barrier is only set when the row is first made).
-- PREPARED, NOT APPLIED to either project.

begin;

insert into public.lease_domains (domain, note) values
  ('PICTURES', 'The Pictures page (066): pictures added, renamed and removed on a computer of their own, apart from products (MASTER_DATA).')
on conflict (domain) do nothing;

insert into public.domain_leases (domain, barrier_seq)
select 'PICTURES', coalesce(max(l.seq), 0)
  from public.sync_event_log l
 where l.aggregate_type = 'PICTURE'
on conflict (domain) do nothing;

update public.leased_record_types
   set lease_domain = 'PICTURES'
 where aggregate_type in ('PICTURE');

update public.sync_aggregate_types
   set note = 'One picture of the Pictures page (045): a leased record, its own PICTURES lease since 066. Its files are in the storage bucket pictures. Moves no stock or money.'
 where aggregate_type in ('PICTURE');

drop policy if exists "pictures: master data holder writes" on storage.objects;
drop policy if exists "pictures: pictures holder writes" on storage.objects;
create policy "pictures: pictures holder writes" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'pictures'
    and exists (
      select 1 from public.device_accounts d
      join public.domain_leases l on l.domain = 'PICTURES' and l.holder_device_id = d.device_id and l.released_at is null
      where d.auth_user_id = auth.uid() and d.is_active and d.revoked_at is null
    )
  );

-- An upload with x-upsert replaces an object of the same name: storage asks for UPDATE too, under the same rule.
drop policy if exists "pictures: master data holder replaces" on storage.objects;
drop policy if exists "pictures: pictures holder replaces" on storage.objects;
create policy "pictures: pictures holder replaces" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'pictures'
    and exists (
      select 1 from public.device_accounts d
      join public.domain_leases l on l.domain = 'PICTURES' and l.holder_device_id = d.device_id and l.released_at is null
      where d.auth_user_id = auth.uid() and d.is_active and d.revoked_at is null
    )
  );

commit;
