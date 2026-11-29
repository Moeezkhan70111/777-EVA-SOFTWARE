-- The Pictures page reaches the cloud (owner, 29 Nov 2026: "make a card named pictures. inside that make a way to upload
-- an image ... search ... filters (With rate, without rate, Posters)"). Local 128.
--
--   PICTURE                 MASTER_DATA   one picture's record: name, kind, file type, size, SHA-256, and where its files
--                                         are in the picture store. Like 036 to 044: rows in sync_aggregate_types and
--                                         leased_record_types, and push_leased_record's own rules, lease check, log
--                                         trigger and doorbell, unchanged.
--   storage bucket pictures               the files: each picture and its thumbnail, PRIVATE (no public link), at most
--                                         15 MB each, JPEG, PNG or WEBP only.
--
-- WHO MAY DO WHAT WITH THE FILES (storage.objects policies, bucket "pictures" only):
--   read     any ACTIVE, not revoked device account of the factory: every computer downloads every picture.
--   write    only the device account of the computer that holds MASTER_DATA now (domain_leases), the one that adds
--            pictures, as its records are written. An upload of the same name replaces it (the same bytes again).
--   delete   nobody: a removed picture is marked on its record, and its files stay, as every record's history does.
--
-- UNTIL THIS IS APPLIED a picture's record waits on PC1 as UNKNOWN_RECORD_TYPE and its files are not uploaded (the
-- store answers that there is no such bucket). Nothing else is held up.
--
-- Requires 013 (leased_record_types), 011 (MASTER_DATA), the device_accounts and domain_leases tables. Safe to run
-- twice.

begin;

insert into public.sync_aggregate_types (aggregate_type, factory_scoped, note) values
  ('PICTURE', false, 'One picture of the Pictures page (045): a leased record, master-data lease. Its files are in the storage bucket pictures. Moves no stock or money.')
on conflict (aggregate_type) do nothing;

insert into public.leased_record_types (aggregate_type, lease_domain) values
  ('PICTURE', 'MASTER_DATA')
on conflict (aggregate_type) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pictures', 'pictures', false, 15728640, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "pictures: devices read" on storage.objects;
create policy "pictures: devices read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'pictures'
    and exists (
      select 1 from public.device_accounts d
      where d.auth_user_id = auth.uid() and d.is_active and d.revoked_at is null
    )
  );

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

-- An upload with x-upsert replaces an object of the same name: storage asks for UPDATE too, under the same rule.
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

commit;
