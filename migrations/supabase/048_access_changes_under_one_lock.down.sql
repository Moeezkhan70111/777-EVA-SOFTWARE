-- 048 down: back to 020's whole-person access and 025's role save, without the lock or expected revisions.
-- Bodies copied from 020 and 025 unchanged, except that 020's admin_set_access writes person_roles while 047 is still
-- in place: run this before 047 down. Nothing is deleted.

begin;

drop function if exists public.admin_change_access(text, text, jsonb);
drop function if exists public.admin_set_status(text, text, text, bigint);
drop function if exists public.admin_set_admin(text, text, boolean, bigint);
drop function if exists public.admin_save_role(text, text, text, text, text, text[], bigint);
drop function if exists public.admin_delete_role(text, text, bigint);

-- 020's body. With 047 still present, role_code is written but person_roles is not: keep the two the same.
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

  delete from public.person_roles where person_id = target.id;
  if p_role_code is not null then insert into public.person_roles (person_id, role_code, assigned_by) values (target.id, p_role_code, admin.id); end if;

  if loses_access then delete from public.person_tokens where person_id = target.id; end if;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('SET_ACCESS', admin.id, device.device_id, target.id, public.person_snapshot(target));

  return jsonb_build_object('ok', true, 'person', public.person_snapshot(target));
end;
$$;

-- 025's body.
create or replace function public.admin_save_role(
  p_token text,
  p_role_code text,
  p_name text,
  p_description text,
  p_login_policy text,
  p_permissions text[]
) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  code text;
  saved public.account_roles;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;

  if p_name is null or char_length(btrim(p_name)) not between 1 and 60 then return public.account_refusal('NAME_INVALID'); end if;
  if p_description is not null and char_length(p_description) > 300 then return public.account_refusal('DESCRIPTION_INVALID'); end if;
  if p_login_policy is null or p_login_policy not in ('ALWAYS_LOGGED_IN', 'DAILY_LOGIN') then
    return public.account_refusal('LOGIN_POLICY_INVALID');
  end if;
  if not public.account_permissions_ok(p_permissions) then return public.account_refusal('PERMISSIONS_INVALID'); end if;

  code := coalesce(p_role_code, btrim(regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '-', 'g'), '-'));
  if code is null or code !~ '^[a-z0-9-]{1,64}$' then return public.account_refusal('ROLE_CODE_INVALID'); end if;

  -- Its name is free; its CODE may not be. A role keeps its code when renamed, so the code a new
  -- name makes can still belong to a live role under another name. That is refused below.
  if exists (select 1 from public.account_roles
              where lower(btrim(role_name)) = lower(btrim(p_name)) and not deleted and role_code <> code) then
    return public.account_refusal('ROLE_NAME_TAKEN');
  end if;

  insert into public.account_roles (role_code, role_name, description, login_policy, permissions, changed_by_device)
  values (code, btrim(p_name), nullif(btrim(coalesce(p_description, '')), ''), p_login_policy, p_permissions, device.device_id)
  on conflict (role_code) do update
     set role_name = excluded.role_name,
         description = excluded.description,
         login_policy = excluded.login_policy,
         permissions = excluded.permissions,
         deleted = false,
         revision = public.account_roles.revision + 1,
         changed_by_device = excluded.changed_by_device,
         updated_at = now()
   where p_role_code is not null or public.account_roles.deleted
  returning * into saved;

  -- No row: a new role whose code a live role already has. Nothing was written, logged or audited.
  if saved.role_code is null then return public.account_refusal('ROLE_CODE_TAKEN'); end if;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('SAVED_ROLE', admin.id, device.device_id, saved.role_code, public.account_role_snapshot(saved));

  return jsonb_build_object('ok', true, 'role', public.account_role_snapshot(saved));
end;
$$;

-- 020's body, with the role-in-use check reading person_roles while 047 is present.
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

  if exists (select 1 from public.person_roles where role_code = p_role_code) then return public.account_refusal('ROLE_IN_USE'); end if;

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

drop function if exists public.is_system_code(text);
drop function if exists public.changed_since_refusal(text);
drop function if exists public.take_access_lock();

revoke all on function public.admin_set_access(text, text, text, boolean, text, text[], text, integer) from public, anon, authenticated;
revoke all on function public.admin_save_role(text, text, text, text, text, text[]) from public, anon, authenticated;
revoke all on function public.admin_delete_role(text, text) from public, anon, authenticated;
grant execute on function public.admin_set_access(text, text, text, boolean, text, text[], text, integer) to authenticated;
grant execute on function public.admin_save_role(text, text, text, text, text, text[]) to authenticated;
grant execute on function public.admin_delete_role(text, text) to authenticated;

commit;
