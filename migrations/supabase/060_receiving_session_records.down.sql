-- Undo 060: the cloud forgets RAW_MATERIAL_RECEIVING_SESSION. Only while no session is in leased_records or the log:
-- the foreign keys refuse otherwise.

begin;

delete from public.leased_record_types where aggregate_type = 'RAW_MATERIAL_RECEIVING_SESSION';
delete from public.sync_aggregate_types where aggregate_type = 'RAW_MATERIAL_RECEIVING_SESSION';

commit;
