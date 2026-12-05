-- 047 down: back to one role per person (023's snapshot, 020's code check).
--
-- Each person keeps ONE of the roles they held (the first in code order) in people.role_code, so nobody is left with no
-- role; a person who held several loses the others, which is what one role per person means. Nothing else is deleted.
-- Run 048 down (and every later down) first.

begin;

drop trigger if exists trg_account_roles_holders_version on public.account_roles;
drop trigger if exists trg_people_permission_version on public.people;
drop function if exists public.raise_holders_permission_version();
drop function if exists public.raise_permission_version();

update public.people p
   set role_code = (select min(r.role_code) from public.person_roles r where r.person_id = p.id)
 where p.role_code is distinct from (select min(r.role_code) from public.person_roles r where r.person_id = p.id);

create or replace function public.person_snapshot(p public.people) returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'personId', p.id,
    'revision', p.revision,
    'email', p.email,
    'displayName', p.display_name,
    'status', p.status,
    'isAdmin', p.is_admin,
    'roleCode', p.role_code,
    'extraPermissions', to_jsonb(p.extra_permissions),
    'jobRole', p.job_role,
    'authorityLevel', p.authority_level,
    'credentialVersion', p.credential_version,
    'suggestedAccess', case when p.status = 'PENDING' then p.suggested_access else null end
  );
$$;
alter function public.person_snapshot(public.people) security invoker;

drop function if exists public.person_effective_permissions(text);
drop function if exists public.person_role_codes(text);
drop table if exists public.person_roles;

alter table public.people drop constraint if exists people_permission_version_check;
alter table public.people drop column if exists permission_version;
alter table public.people drop column if exists is_system;

create or replace function public.account_permissions_ok(p_permissions text[]) returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_permissions is not null
     and cardinality(p_permissions) <= 100
     and not exists (select 1 from unnest(p_permissions) code where code is null or code !~ '^[a-z0-9-]{1,64}$');
$$;


-- 048 down left these two writing person_roles; with it gone they go back to 020's bodies exactly.
create or replace function public.admin_set_access(
  p_token text,
  p_person_id text,
  p_status text,
  p_is_admin boolean,
  p_role_code text,
  p_extra_permissions text[],
  p_job_role text,
  p_authority_level integer
) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  target public.people;
  loses_access boolean;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;

  select * into target from public.people where id = p_person_id for update;
  if not found then return public.account_refusal('PERSON_NOT_FOUND'); end if;

  if p_status is null or p_status not in ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED') then
    return public.account_refusal('STATUS_INVALID');
  end if;
  if p_is_admin is null then return public.account_refusal('ADMIN_FLAG_INVALID'); end if;
  if p_role_code is not null
     and not exists (select 1 from public.account_roles where role_code = p_role_code and not deleted) then
    return public.account_refusal('ROLE_NOT_FOUND');
  end if;
  if not public.account_permissions_ok(p_extra_permissions) then return public.account_refusal('PERMISSIONS_INVALID'); end if;
  if p_job_role is null or char_length(p_job_role) > 80 then return public.account_refusal('JOB_ROLE_INVALID'); end if;
  if p_authority_level is null or p_authority_level not between 1 and 99 then
    return public.account_refusal('AUTHORITY_INVALID');
  end if;

  if target.id = admin.id and (p_status <> 'APPROVED' or not p_is_admin) then
    return public.account_refusal('CANNOT_CHANGE_OWN_ACCESS');
  end if;
  if target.status = 'APPROVED' and target.is_admin and not (p_status = 'APPROVED' and p_is_admin)
     and not exists (select 1 from public.people where status = 'APPROVED' and is_admin and id <> target.id) then
    return public.account_refusal('LAST_ADMIN');
  end if;

  loses_access := p_status in ('REVOKED', 'REJECTED') and target.status not in ('REVOKED', 'REJECTED');

  update public.people
     set status = p_status,
         is_admin = p_is_admin,
         role_code = p_role_code,
         extra_permissions = p_extra_permissions,
         job_role = btrim(p_job_role),
         authority_level = p_authority_level,
         credential_version = credential_version + (case when loses_access then 1 else 0 end),
         revision = revision + 1,
         changed_by_device = device.device_id,
         updated_at = now()
   where id = target.id
  returning * into target;

  if loses_access then delete from public.person_tokens where person_id = target.id; end if;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('SET_ACCESS', admin.id, device.device_id, target.id, public.person_snapshot(target));

  return jsonb_build_object('ok', true, 'person', public.person_snapshot(target));
end;
$$;

create or replace function public.admin_delete_role(p_token text, p_role_code text) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  removed public.account_roles;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;

  if exists (select 1 from public.people where role_code = p_role_code) then return public.account_refusal('ROLE_IN_USE'); end if;

  update public.account_roles
     set deleted = true, revision = revision + 1, changed_by_device = device.device_id, updated_at = now()
   where role_code = p_role_code and not deleted
  returning * into removed;
  if removed.role_code is null then return public.account_refusal('ROLE_NOT_FOUND'); end if;

  insert into public.account_events (action, actor_person_id, device_id, subject)
  values ('DELETED_ROLE', admin.id, device.device_id, removed.role_code);

  return jsonb_build_object('ok', true, 'role', public.account_role_snapshot(removed));
end;
$$;

revoke all on function public.person_snapshot(public.people) from public, anon, authenticated;
revoke all on function public.account_permissions_ok(text[]) from public, anon, authenticated;

commit;
