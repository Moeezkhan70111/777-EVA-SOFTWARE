-- Undoes 066: pictures go back under MASTER_DATA, the bucket's writes go back to MASTER_DATA's holder, and the PICTURES
-- lease is removed.
--
-- Refused while anything names PICTURES: domain_lease_events once it has been granted (a grant is history and is never
-- deleted), so after a grant this is not reversible by rows alone, by design. Before a grant it removes cleanly.
-- Picture records, files and the log are not touched. After it, picture revisions are accepted again only from
-- MASTER_DATA's holder, so a computer that wrote pictures under PICTURES must stop before this runs.

begin;

update public.leased_record_types
   set lease_domain = 'MASTER_DATA'
 where aggregate_type in ('PICTURE');

update public.sync_aggregate_types
   set note = 'One picture of the Pictures page (045): a leased record, master-data lease. Its files are in the storage bucket pictures. Moves no stock or money.'
 where aggregate_type in ('PICTURE');

drop policy if exists "pictures: pictures holder writes" on storage.objects;
drop policy if exists "pictures: master data holder writes" on storage.objects;
create policy "pictures: master data holder writes" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'pictures'
    and exists (
      select 1 from public.device_accounts d
      join public.domain_leases l on l.domain = 'MASTER_DATA' and l.holder_device_id = d.device_id and l.released_at is null
      where d.auth_user_id = auth.uid() and d.is_active and d.revoked_at is null
    )
  );

drop policy if exists "pictures: pictures holder replaces" on storage.objects;
drop policy if exists "pictures: master data holder replaces" on storage.objects;
create policy "pictures: master data holder replaces" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'pictures'
    and exists (
      select 1 from public.device_accounts d
      join public.domain_leases l on l.domain = 'MASTER_DATA' and l.holder_device_id = d.device_id and l.released_at is null
      where d.auth_user_id = auth.uid() and d.is_active and d.revoked_at is null
    )
  );

delete from public.domain_leases where domain = 'PICTURES';
delete from public.lease_domains where domain = 'PICTURES';

commit;
