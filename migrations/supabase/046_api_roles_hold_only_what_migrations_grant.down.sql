-- Undoing 046 would hand anon and authenticated SELECT, INSERT, UPDATE and DELETE on the baseline tables, and
-- service_role everything, which no migration wants and Production has never had. So this restores only the future
-- defaults of a project created granting everything, and grants nothing on existing objects.
--
-- There is no reason to run this except to return a project to that Supabase setting deliberately.

begin;

alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  grant execute on functions to public, anon, authenticated, service_role;

commit;
