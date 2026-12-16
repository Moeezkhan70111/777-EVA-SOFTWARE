-- Undo 062: every computer shows its pages again, and the history of who hid what is lost with it.

begin;

drop function if exists public.set_device_hidden_screens(bigint, uuid, text, jsonb);
drop table if exists public.device_screen_policy_events;
drop function if exists public.refuse_screen_policy_event_change();
drop table if exists public.device_screen_policies;
drop table if exists public.screen_policy_controllers;

commit;
