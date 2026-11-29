-- Undo 045: the picture store's policies go, and the cloud forgets PICTURE. Only while no picture is in leased_records
-- or the log: the foreign keys refuse otherwise. The bucket and its files are kept (a bucket with files cannot be
-- dropped by SQL, and pictures are not deleted).

begin;

drop policy if exists "pictures: devices read" on storage.objects;
drop policy if exists "pictures: master data holder writes" on storage.objects;
drop policy if exists "pictures: master data holder replaces" on storage.objects;

delete from public.leased_record_types where aggregate_type = 'PICTURE';
delete from public.sync_aggregate_types where aggregate_type = 'PICTURE';

commit;
