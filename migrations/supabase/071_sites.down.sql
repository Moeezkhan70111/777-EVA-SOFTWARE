-- Undo 071: every computer is a factory computer again, and the history of site changes is lost with it.

begin;

drop function if exists public.set_device_site(bigint, uuid, text, text);
drop function if exists public.current_site_id();
drop table if exists public.device_site_events;
drop function if exists public.refuse_device_site_event_change();
drop table if exists public.device_sites;
drop table if exists public.factory_sites;

commit;
