-- 048: changing access safely when there are several admins (docs/57 §4.3, F4 and F5; docs/58 Stage 2).
--
-- ONE LOCK (F4). Every function that changes who may do what first takes pg_advisory_xact_lock(777, 2), and only then
-- reads the caller, the target and the rest. (777, 1) is the sync-log lock every log trigger takes (003 onwards), so
-- the order is always (777, 2) then (777, 1), never the reverse, and the two cannot deadlock. Two admins acting at once
-- are taken one after the other: the second sees what the first did. So the company can never be left with no admin,
-- and a deleted role can never be assigned.
--
-- DELTAS (F5). An admin's change to a person's roles and screens is sent as what changed -- add a role, remove a role,
-- add an extra screen, remove one -- never as the whole person. Changes to different things commute, so two admins
-- changing different things both keep their change. Deltas carry no revision.
--
-- STATE CHANGES CARRY THE REVISION THE ADMIN SAW: approve, reject, revoke, make or remove admin (people.revision), and
-- an edit of a role's screens (account_roles.revision). Changed since: refused as CHANGED_SINCE, naming who changed it
-- and when, and the screen reloads.
--
-- LAST ADMIN and OWN ACCESS stay in these functions, under the lock. The screen is never the guard.
--
-- THE SYSTEM ACTOR (053) is not a person: its roles, admin flag and password cannot be changed here (SYSTEM_ACCOUNT),
-- and role codes and screens starting with "system-" are reserved for it (SYSTEM_RESERVED).
--
-- 020's admin_set_access stays, for a build that sends the whole person: it now takes the lock, writes person_roles
-- (its one role replaces the roles held) and refuses the system actor. admin_save_role and admin_delete_role gain an
-- optional expected revision; called without it they behave as before. Re-running is harmless.

begin;

-- ── Shared ──

create or replace function public.take_access_lock() returns void
language sql
volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(777, 2);
$$;

-- The refusal for a person or role changed since the admin read it: who changed it, and when.
create or replace function public.changed_since_refusal(p_subject text) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.account_refusal('CHANGED_SINCE') || coalesce((
    select jsonb_build_object('changedBy', coalesce(p.display_name, 'the owner'), 'changedAt', e.logged_at)
      from public.account_events e left join public.people p on p.id = e.actor_person_id
     where e.subject = p_subject
     order by e.seq desc
     limit 1
  ), '{}'::jsonb);
$$;

create or replace function public.is_system_code(p_code text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_code, '') like 'system-%';
$$;

-- ── Roles and screens, as deltas ──
--
-- p_changes: [{"op":"addRole","code":"accounts"}, {"op":"removeRole","code":"store"}, {"op":"addExtra","code":"pictures"},
--             {"op":"removeExtra","code":"logs"}, {"op":"setJobRole","value":"Munshi"}, {"op":"setAuthorityLevel","value":20}]
-- Every change is checked before any is made: all or nothing. Adding what is held, or removing what is not, is no change.

create or replace function public.admin_change_access(p_token text, p_person_id text, p_changes jsonb) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  target public.people;
  item jsonb;
  op text;
  code text;
  extras text[];
  job text;
  authority integer;
  roles_changed boolean := false;
  added integer;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  perform public.take_access_lock();
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;

  select * into target from public.people where id = p_person_id for update;
  if not found then return public.account_refusal('PERSON_NOT_FOUND'); end if;
  if target.is_system then return public.account_refusal('SYSTEM_ACCOUNT'); end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) not between 1 and 50 then
    return public.account_refusal('CHANGES_INVALID');
  end if;

  -- Check every change first.
  if cardinality(target.extra_permissions) + (select count(*) from jsonb_array_elements(p_changes) e where e->>'op' = 'addExtra') > 100 then
    return public.account_refusal('PERMISSIONS_INVALID');
  end if;
  for item in select value from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(item) <> 'object' then return public.account_refusal('CHANGES_INVALID'); end if;
    op := item->>'op';
    code := item->>'code';
    if op in ('addRole', 'removeRole', 'addExtra', 'removeExtra') then
      if code is null or not public.account_permissions_ok(array[code]) then return public.account_refusal('CHANGES_INVALID'); end if;
      if public.is_system_code(code) then return public.account_refusal('SYSTEM_RESERVED'); end if;
      if op = 'addRole' and not exists (select 1 from public.account_roles where role_code = code and not deleted) then
        return public.account_refusal('ROLE_NOT_FOUND');
      end if;
    elsif op = 'setJobRole' then
      if jsonb_typeof(item->'value') <> 'string' or char_length(item->>'value') > 80 then return public.account_refusal('JOB_ROLE_INVALID'); end if;
    elsif op = 'setAuthorityLevel' then
      if jsonb_typeof(item->'value') <> 'number' or (item->>'value') !~ '^[0-9]{1,2}$' or (item->>'value')::int not between 1 and 99 then
        return public.account_refusal('AUTHORITY_INVALID');
      end if;
    else
      return public.account_refusal('CHANGES_INVALID');
    end if;
  end loop;

  -- Then make them, in order.
  extras := target.extra_permissions;
  job := target.job_role;
  authority := target.authority_level;
  for item in select value from jsonb_array_elements(p_changes) loop
    op := item->>'op';
    code := item->>'code';
    if op = 'addRole' then
      insert into public.person_roles (person_id, role_code, assigned_by) values (target.id, code, admin.id) on conflict do nothing;
      get diagnostics added = row_count;
      roles_changed := roles_changed or added > 0;
    elsif op = 'removeRole' then
      delete from public.person_roles where person_id = target.id and role_code = code;
      get diagnostics added = row_count;
      roles_changed := roles_changed or added > 0;
    elsif op = 'addExtra' then
      if not (code = any (extras)) then extras := array_append(extras, code); end if;
    elsif op = 'removeExtra' then
      extras := array_remove(extras, code);
    elsif op = 'setJobRole' then
      job := btrim(item->>'value');
    elsif op = 'setAuthorityLevel' then
      authority := (item->>'value')::int;
    end if;
  end loop;

  if not roles_changed and extras = target.extra_permissions and job = target.job_role and authority = target.authority_level then
    return jsonb_build_object('ok', true, 'person', public.person_snapshot(target));
  end if;

  update public.people
     set extra_permissions = extras,
         job_role = job,
         authority_level = authority,
         permission_version = permission_version + (case when roles_changed then 1 else 0 end),
         revision = revision + 1,
         changed_by_device = device.device_id,
         updated_at = now()
   where id = target.id
  returning * into target;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('CHANGED_ACCESS', admin.id, device.device_id, target.id, jsonb_build_object('changes', p_changes));

  return jsonb_build_object('ok', true, 'person', public.person_snapshot(target));
end;
$$;

-- ── Status, with the revision the admin saw ──

create or replace function public.admin_set_status(p_token text, p_person_id text, p_status text, p_expected_revision bigint) returns jsonb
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
  perform public.take_access_lock();
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;
  if p_status is null or p_status not in ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED') then return public.account_refusal('STATUS_INVALID'); end if;

  select * into target from public.people where id = p_person_id for update;
  if not found then return public.account_refusal('PERSON_NOT_FOUND'); end if;
  if p_expected_revision is null or target.revision <> p_expected_revision then return public.changed_since_refusal(target.id); end if;
  if target.status = p_status then return jsonb_build_object('ok', true, 'person', public.person_snapshot(target)); end if;
  if target.id = admin.id then return public.account_refusal('CANNOT_CHANGE_OWN_ACCESS'); end if;
  if target.status = 'APPROVED' and target.is_admin and p_status <> 'APPROVED'
     and not exists (select 1 from public.people where status = 'APPROVED' and is_admin and id <> target.id) then
    return public.account_refusal('LAST_ADMIN');
  end if;

  loses_access := p_status in ('REVOKED', 'REJECTED') and target.status not in ('REVOKED', 'REJECTED');
  update public.people
     set status = p_status,
         credential_version = credential_version + (case when loses_access then 1 else 0 end),
         revision = revision + 1,
         changed_by_device = device.device_id,
         updated_at = now()
   where id = target.id
  returning * into target;
  if loses_access then delete from public.person_tokens where person_id = target.id; end if;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('SET_STATUS', admin.id, device.device_id, target.id, jsonb_build_object('status', p_status));

  return jsonb_build_object('ok', true, 'person', public.person_snapshot(target));
end;
$$;

-- ── The admin flag, with the revision the admin saw ──

create or replace function public.admin_set_admin(p_token text, p_person_id text, p_is_admin boolean, p_expected_revision bigint) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  target public.people;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  perform public.take_access_lock();
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;
  if p_is_admin is null then return public.account_refusal('ADMIN_FLAG_INVALID'); end if;

  select * into target from public.people where id = p_person_id for update;
  if not found then return public.account_refusal('PERSON_NOT_FOUND'); end if;
  if target.is_system then return public.account_refusal('SYSTEM_ACCOUNT'); end if;
  if p_expected_revision is null or target.revision <> p_expected_revision then return public.changed_since_refusal(target.id); end if;
  if target.is_admin = p_is_admin then return jsonb_build_object('ok', true, 'person', public.person_snapshot(target)); end if;
  if target.id = admin.id then return public.account_refusal('CANNOT_CHANGE_OWN_ACCESS'); end if;
  if target.status = 'APPROVED' and target.is_admin and not p_is_admin
     and not exists (select 1 from public.people where status = 'APPROVED' and is_admin and id <> target.id) then
    return public.account_refusal('LAST_ADMIN');
  end if;

  update public.people
     set is_admin = p_is_admin, revision = revision + 1, changed_by_device = device.device_id, updated_at = now()
   where id = target.id
  returning * into target;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('SET_ADMIN', admin.id, device.device_id, target.id, jsonb_build_object('isAdmin', p_is_admin));

  return jsonb_build_object('ok', true, 'person', public.person_snapshot(target));
end;
$$;

-- ── 020's whole-person call, under the lock, writing person_roles ──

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
  roles_changed boolean;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  perform public.take_access_lock();
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;

  select * into target from public.people where id = p_person_id for update;
  if not found then return public.account_refusal('PERSON_NOT_FOUND'); end if;
  if target.is_system then return public.account_refusal('SYSTEM_ACCOUNT'); end if;

  if p_status is null or p_status not in ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED') then
    return public.account_refusal('STATUS_INVALID');
  end if;
  if p_is_admin is null then return public.account_refusal('ADMIN_FLAG_INVALID'); end if;
  if p_role_code is not null
     and not exists (select 1 from public.account_roles where role_code = p_role_code and not deleted) then
    return public.account_refusal('ROLE_NOT_FOUND');
  end if;
  if public.is_system_code(p_role_code) or exists (select 1 from unnest(p_extra_permissions) c where public.is_system_code(c)) then
    return public.account_refusal('SYSTEM_RESERVED');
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

  roles_changed := public.person_role_codes(target.id) is distinct from
                   (case when p_role_code is null then '{}'::text[] else array[p_role_code] end);
  if roles_changed then
    delete from public.person_roles where person_id = target.id;
    if p_role_code is not null then
      insert into public.person_roles (person_id, role_code, assigned_by) values (target.id, p_role_code, admin.id);
    end if;
  end if;

  loses_access := p_status in ('REVOKED', 'REJECTED') and target.status not in ('REVOKED', 'REJECTED');

  update public.people
     set status = p_status,
         is_admin = p_is_admin,
         extra_permissions = p_extra_permissions,
         job_role = btrim(p_job_role),
         authority_level = p_authority_level,
         credential_version = credential_version + (case when loses_access then 1 else 0 end),
         permission_version = permission_version + (case when roles_changed then 1 else 0 end),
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

-- ── Roles: 025's save, under the lock, with an optional expected revision ──

drop function if exists public.admin_save_role(text, text, text, text, text, text[]);

create or replace function public.admin_save_role(
  p_token text,
  p_role_code text,
  p_name text,
  p_description text,
  p_login_policy text,
  p_permissions text[],
  p_expected_revision bigint default null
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
  existing_role public.account_roles;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  perform public.take_access_lock();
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
  if public.is_system_code(code) or exists (select 1 from unnest(p_permissions) c where public.is_system_code(c)) then
    return public.account_refusal('SYSTEM_RESERVED');
  end if;

  if p_role_code is not null and p_expected_revision is not null then
    select * into existing_role from public.account_roles where role_code = p_role_code;
    if found and existing_role.revision <> p_expected_revision then return public.changed_since_refusal(p_role_code); end if;
  end if;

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

  if saved.role_code is null then return public.account_refusal('ROLE_CODE_TAKEN'); end if;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('SAVED_ROLE', admin.id, device.device_id, saved.role_code, public.account_role_snapshot(saved));

  return jsonb_build_object('ok', true, 'role', public.account_role_snapshot(saved));
end;
$$;

-- ── Deleting a role: never while anyone holds it, under the lock ──

drop function if exists public.admin_delete_role(text, text);

create or replace function public.admin_delete_role(p_token text, p_role_code text, p_expected_revision bigint default null) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  removed public.account_roles;
  existing_role public.account_roles;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  perform public.take_access_lock();
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;
  if public.is_system_code(p_role_code) then return public.account_refusal('SYSTEM_RESERVED'); end if;

  if p_expected_revision is not null then
    select * into existing_role from public.account_roles where role_code = p_role_code;
    if found and existing_role.revision <> p_expected_revision then return public.changed_since_refusal(p_role_code); end if;
  end if;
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

-- ── Who may call what ──

revoke all on function public.take_access_lock() from public, anon, authenticated;
revoke all on function public.changed_since_refusal(text) from public, anon, authenticated;
revoke all on function public.is_system_code(text) from public, anon, authenticated;
revoke all on function public.admin_change_access(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.admin_set_status(text, text, text, bigint) from public, anon, authenticated;
revoke all on function public.admin_set_admin(text, text, boolean, bigint) from public, anon, authenticated;
revoke all on function public.admin_save_role(text, text, text, text, text, text[], bigint) from public, anon, authenticated;
revoke all on function public.admin_delete_role(text, text, bigint) from public, anon, authenticated;

grant execute on function public.admin_change_access(text, text, jsonb) to authenticated;
grant execute on function public.admin_set_status(text, text, text, bigint) to authenticated;
grant execute on function public.admin_set_admin(text, text, boolean, bigint) to authenticated;
grant execute on function public.admin_save_role(text, text, text, text, text, text[], bigint) to authenticated;
grant execute on function public.admin_delete_role(text, text, bigint) to authenticated;

commit;
