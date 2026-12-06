-- 050 down: the permission table and its check go; nothing else used them.

begin;

drop function if exists public.person_may_write(text, text, text);
drop table if exists public.record_type_permissions;

commit;
