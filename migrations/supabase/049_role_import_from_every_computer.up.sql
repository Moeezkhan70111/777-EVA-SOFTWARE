-- 049: roles come up from EVERY computer, and a moving account brings all it had (docs/57 §12, F1 and F2; docs/58 D8).
--
-- F1. 020's admin_import_roles worked once, while the catalogue was empty: only the first computer's roles reached the
-- cloud, and a role with the same code but other screens on the next computer was silently the cloud's. Now each
-- computer's roles are merged in as it switches, never overwriting:
--   * a code the cloud does not have: added;
--   * a code the cloud has with the SAME screens: the same role, nothing to do;
--   * a code the cloud has with DIFFERENT screens, or a name another role already has: the import stops and returns
--     each difference for the admin to decide. Offered first: KEEP_BOTH (owner, 5 Dec 2026, D8) -- the computer's role
--     arrives under its own code and name, "accounts-pc3" / "Accounts (PC3)", so nobody gains a screen they did not have.
--     MERGE gives the cloud's role the union of both lists of screens, for everyone holding it.
-- Nothing is written until every difference has a decision: all or nothing. The answer maps each code the computer
-- sent to the code it now has in the cloud, so the computer can point its people at the right roles.
--
-- F2. A claim's suggestion carries every role the account held (roleCodes) and every screen it had, including screens
-- kept only in its old permissions_json (the computer sends those as extra screens). Still a suggestion, never access.
-- roleCode stays, for a build that sends one role.
--
-- Under 048's lock. Re-running is harmless.

begin;

drop function if exists public.admin_import_roles(text, jsonb);

-- Two lists of screens are the same role when they hold the same codes, in any order.
create or replace function public.same_screens(a text[], b text[]) returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce((select array_agg(distinct x order by x) from unnest(a) x), '{}')
       = coalesce((select array_agg(distinct x order by x) from unnest(b) x), '{}');
$$;

create or replace function public.admin_import_roles(p_token text, p_roles jsonb, p_source text, p_decisions jsonb default '{}'::jsonb) returns jsonb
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
  code text;
  incoming_name text;
  decision text;
  existing public.account_roles;
  name_holder text;
  conflicts jsonb := '[]'::jsonb;
  mapping jsonb := '{}'::jsonb;
  imported integer := 0;
  merged integer := 0;
  kept_code text;
  kept_name text;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  perform public.take_access_lock();
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;

  if p_source is null or p_source !~ '^[a-z0-9]{1,12}$' then return public.account_refusal('SOURCE_INVALID'); end if;
  if p_decisions is null or jsonb_typeof(p_decisions) <> 'object' then return public.account_refusal('DECISIONS_INVALID'); end if;
  if p_roles is null or jsonb_typeof(p_roles) <> 'array' or jsonb_array_length(p_roles) not between 1 and 50 then
    return public.account_refusal('ROLES_INVALID');
  end if;

  -- First: read everything, find every difference. Nothing is written in this loop.
  for item in select value from jsonb_array_elements(p_roles) loop
    if jsonb_typeof(item) <> 'object' or jsonb_typeof(item->'permissions') is distinct from 'array' then return public.account_refusal('ROLES_INVALID'); end if;
    perms := array(select jsonb_array_elements_text(item->'permissions'));
    code := item->>'code';
    incoming_name := btrim(coalesce(item->>'name', ''));
    if not public.account_permissions_ok(perms) or code is null or code !~ '^[a-z0-9-]{1,64}$' or char_length(incoming_name) not between 1 and 60 then
      return public.account_refusal('ROLES_INVALID');
    end if;
    if public.is_system_code(code) or exists (select 1 from unnest(perms) c where public.is_system_code(c)) then
      return public.account_refusal('SYSTEM_RESERVED');
    end if;
    decision := p_decisions->>code;
    if decision is not null and decision not in ('KEEP_BOTH', 'MERGE') then return public.account_refusal('DECISIONS_INVALID'); end if;

    select * into existing from public.account_roles where role_code = code and not deleted;
    select r.role_code into name_holder from public.account_roles r
     where lower(btrim(r.role_name)) = lower(incoming_name) and not r.deleted and r.role_code <> code;

    if existing.role_code is not null and not public.same_screens(existing.permissions, perms) and decision is null then
      conflicts := conflicts || jsonb_build_object('code', code, 'kind', 'SCREENS_DIFFER', 'name', incoming_name,
        'cloudName', existing.role_name, 'cloudPermissions', to_jsonb(existing.permissions), 'incomingPermissions', to_jsonb(perms),
        'offered', 'KEEP_BOTH', 'keepBothCode', code || '-' || p_source, 'keepBothName', incoming_name || ' (' || upper(p_source) || ')');
    elsif existing.role_code is null and name_holder is not null and decision is distinct from 'KEEP_BOTH' then
      conflicts := conflicts || jsonb_build_object('code', code, 'kind', 'NAME_TAKEN', 'name', incoming_name, 'takenBy', name_holder,
        'incomingPermissions', to_jsonb(perms), 'offered', 'KEEP_BOTH',
        'keepBothCode', code, 'keepBothName', incoming_name || ' (' || upper(p_source) || ')');
    end if;
  end loop;

  if jsonb_array_length(conflicts) > 0 then
    return public.account_refusal('ROLES_DIFFER') || jsonb_build_object('conflicts', conflicts);
  end if;

  -- Then write, every difference decided.
  for item in select value from jsonb_array_elements(p_roles) loop
    perms := array(select jsonb_array_elements_text(item->'permissions'));
    code := item->>'code';
    incoming_name := btrim(item->>'name');
    decision := p_decisions->>code;
    select * into existing from public.account_roles where role_code = code and not deleted;

    if existing.role_code is not null and public.same_screens(existing.permissions, perms) then
      mapping := mapping || jsonb_build_object(code, code);
    elsif existing.role_code is not null and decision = 'MERGE' then
      update public.account_roles
         set permissions = array(select distinct x from unnest(existing.permissions || perms) x order by x),
             revision = revision + 1, changed_by_device = device.device_id, updated_at = now()
       where role_code = code;
      merged := merged + 1;
      mapping := mapping || jsonb_build_object(code, code);
    else
      -- New, or kept beside the cloud's role under its own code and name.
      kept_code := case when existing.role_code is not null then code || '-' || p_source else code end;
      kept_name := case when decision = 'KEEP_BOTH' and (existing.role_code is not null or exists (
                          select 1 from public.account_roles r where lower(btrim(r.role_name)) = lower(incoming_name) and not r.deleted))
                        then incoming_name || ' (' || upper(p_source) || ')' else incoming_name end;
      select * into existing from public.account_roles where role_code = kept_code and not deleted;
      if existing.role_code is not null then
        -- An earlier import from this computer already kept it.
        if not public.same_screens(existing.permissions, perms) then raise exception 'ROLES_DIFFER'; end if;
      else
        insert into public.account_roles (role_code, role_name, description, login_policy, permissions, changed_by_device)
        values (kept_code, kept_name, nullif(btrim(coalesce(item->>'description', '')), ''),
                coalesce(item->>'loginPolicy', 'ALWAYS_LOGGED_IN'), perms, device.device_id)
        on conflict (role_code) do update
           set role_name = excluded.role_name, description = excluded.description, login_policy = excluded.login_policy,
               permissions = excluded.permissions, deleted = false, revision = public.account_roles.revision + 1,
               changed_by_device = excluded.changed_by_device, updated_at = now();
        imported := imported + 1;
      end if;
      mapping := mapping || jsonb_build_object(code, kept_code);
    end if;
  end loop;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('IMPORTED_ROLES', admin.id, device.device_id, 'catalogue',
          jsonb_build_object('source', p_source, 'imported', imported, 'merged', merged, 'mapping', mapping, 'decisions', p_decisions));

  return jsonb_build_object('ok', true, 'imported', imported, 'merged', merged, 'mapping', mapping);
exception
  when others then
    -- Every statement above is undone. The reason is a code, never the payload.
    return public.account_refusal('ROLES_INVALID');
end;
$$;

-- ── F2: the suggestion carries every role, and dotted screens ──

create or replace function public.account_suggestion(p jsonb) returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  extras jsonb;
  roles jsonb;
  authority numeric;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return null; end if;
  extras := coalesce(p->'extraPermissions', '[]'::jsonb);
  if jsonb_typeof(extras) <> 'array' or jsonb_array_length(extras) > 100 then return null; end if;
  if exists (select 1 from jsonb_array_elements(extras) e
              where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z0-9][a-z0-9.-]{0,63}$') then
    return null;
  end if;
  -- roleCodes (049), or the one roleCode an older build sends.
  roles := case
    when jsonb_typeof(p->'roleCodes') = 'array' then p->'roleCodes'
    when jsonb_typeof(p->'roleCode') = 'string' then jsonb_build_array(p->'roleCode')
    when p->'roleCode' is null or jsonb_typeof(p->'roleCode') = 'null' then '[]'::jsonb
    else null end;
  if roles is null or jsonb_array_length(roles) > 20 then return null; end if;
  if exists (select 1 from jsonb_array_elements(roles) r where jsonb_typeof(r) <> 'string' or (r #>> '{}') !~ '^[a-z0-9-]{1,64}$') then
    return null;
  end if;
  if jsonb_typeof(p->'jobRole') is distinct from 'string' or char_length(p->>'jobRole') > 80 then return null; end if;
  if jsonb_typeof(p->'authorityLevel') is distinct from 'number' then return null; end if;
  authority := (p->>'authorityLevel')::numeric;
  if authority <> trunc(authority) or authority not between 1 and 99 then return null; end if;
  return jsonb_build_object(
    'roleCode', roles->0,
    'roleCodes', roles,
    'extraPermissions', extras,
    'jobRole', btrim(p->>'jobRole'),
    'authorityLevel', authority::int
  );
end;
$$;

revoke all on function public.same_screens(text[], text[]) from public, anon, authenticated;
revoke all on function public.account_suggestion(jsonb) from public, anon, authenticated;
revoke all on function public.admin_import_roles(text, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_import_roles(text, jsonb, text, jsonb) to authenticated;

commit;
