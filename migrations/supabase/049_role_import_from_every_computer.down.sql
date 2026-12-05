-- 049 down: 020's one-time role import and 023's one-role suggestion, bodies copied unchanged. Roles already imported
-- stay; nothing is deleted.

begin;

drop function if exists public.admin_import_roles(text, jsonb, text, jsonb);
drop function if exists public.same_screens(text[], text[]);

create or replace function public.admin_import_roles(p_token text, p_roles jsonb) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  item jsonb;
  perms text[];
  imported integer := 0;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;

  if exists (select 1 from public.account_roles) then return public.account_refusal('ROLES_ALREADY_PRESENT'); end if;
  if p_roles is null or jsonb_typeof(p_roles) <> 'array' or jsonb_array_length(p_roles) not between 1 and 50 then
    return public.account_refusal('ROLES_INVALID');
  end if;

  for item in select value from jsonb_array_elements(p_roles) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item->'permissions') is distinct from 'array' then
      raise exception 'ROLES_INVALID';
    end if;
    perms := array(select jsonb_array_elements_text(item->'permissions'));
    if not public.account_permissions_ok(perms) then raise exception 'ROLES_INVALID'; end if;
    -- The table's own checks judge code, name, description and policy; a failure undoes the import.
    insert into public.account_roles (role_code, role_name, description, login_policy, permissions, changed_by_device)
    values (item->>'code', btrim(item->>'name'), nullif(btrim(coalesce(item->>'description', '')), ''),
            coalesce(item->>'loginPolicy', 'ALWAYS_LOGGED_IN'), perms, device.device_id);
    imported := imported + 1;
  end loop;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('IMPORTED_ROLES', admin.id, device.device_id, 'catalogue', jsonb_build_object('count', imported));

  return jsonb_build_object('ok', true, 'imported', imported);
exception
  when others then
    -- Every statement above is undone. The reason is a code, never the payload.
    return public.account_refusal('ROLES_INVALID');
end;
$$;

create or replace function public.account_suggestion(p jsonb) returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  extras jsonb;
  authority numeric;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return null; end if;
  extras := coalesce(p->'extraPermissions', '[]'::jsonb);
  if jsonb_typeof(extras) <> 'array' or jsonb_array_length(extras) > 100 then return null; end if;
  if exists (select 1 from jsonb_array_elements(extras) e
              where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z0-9-]{1,64}$') then
    return null;
  end if;
  if jsonb_typeof(p->'roleCode') not in ('null', 'string') then return null; end if;
  if jsonb_typeof(p->'roleCode') = 'string' and (p->>'roleCode') !~ '^[a-z0-9-]{1,64}$' then return null; end if;
  if jsonb_typeof(p->'jobRole') is distinct from 'string' or char_length(p->>'jobRole') > 80 then return null; end if;
  if jsonb_typeof(p->'authorityLevel') is distinct from 'number' then return null; end if;
  authority := (p->>'authorityLevel')::numeric;
  if authority <> trunc(authority) or authority not between 1 and 99 then return null; end if;
  return jsonb_build_object(
    'roleCode', p->'roleCode',
    'extraPermissions', extras,
    'jobRole', btrim(p->>'jobRole'),
    'authorityLevel', authority::int
  );
end;
$$;

revoke all on function public.account_suggestion(jsonb) from public, anon, authenticated;
revoke all on function public.admin_import_roles(text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_import_roles(text, jsonb) to authenticated;

commit;
