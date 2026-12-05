-- 053: the automatic system actor, for the work a computer does on its own (docs/58 U10; Stage 2).
--
-- PC1 writes with nobody at the keyboard: it fills the colour gaps of an article at start and after each pull
-- (fillArticleColourGaps, 0.6.16) and adds the colours asked for from PC3 (0.6.11). Under people every write needs a
-- person, so each such computer gets a SYSTEM ACTOR: a row in people that is not a person.
--
--   id           system-<device_id>                 email  system+<device_id>@777.invalid (".invalid" can never
--   is_system    true                                      receive mail, RFC 2606)
--   role         system-article-colours, holding only the permission of that name (050 gives it ARTICLE_SIZE
--                fill-colour-gaps and ARTICLE_COLOR_REQUEST fulfil, and nothing else)
--
-- IT CANNOT BECOME A LOGIN. Its password is random and never shown. verify_login refuses it before any password is
-- compared; claim_existing_account and sign_up meet its email as taken (052, 020); person_from_token never returns it,
-- so no admin call, request or password change can act as it; admin_reset_password and every access change refuse it
-- (048: SYSTEM_ACCOUNT); no human can be given a "system-" role or screen (048, 049: SYSTEM_RESERVED). An admin may
-- still revoke it (admin_set_status), which stops its key.
--
-- ITS KEY is a session key (051) the computer itself asks for, with its own cloud login (issue_system_actor_key): the
-- system actor of THAT computer only, never another's. A new one replaces the old, which is marked, not deleted.
--
-- Made by an admin for a named computer (admin_create_system_actor). Which computer runs the automatic jobs stays as
-- it is today; making it a setting is later work. Nothing writes as the system actor yet: PC1's colour work still
-- goes through its leases, unchanged. Re-running is harmless.

begin;

-- The system actor's id for a computer, or null when the device id cannot be one.
create or replace function public.system_actor_id(p_device_id text) returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_device_id ~ '^[A-Za-z0-9_-]{1,57}$' then 'system-' || p_device_id else null end;
$$;

create or replace function public.admin_create_system_actor(p_token text, p_device_id text) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  target_device public.device_accounts;
  actor_id text := public.system_actor_id(p_device_id);
  actor public.people;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  perform public.take_access_lock();
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;

  select * into target_device from public.device_accounts
   where device_id = p_device_id and is_active and revoked_at is null;
  if target_device.device_id is null or actor_id is null then return public.account_refusal('DEVICE_NOT_FOUND'); end if;

  select * into actor from public.people where id = actor_id;
  if found then
    if not actor.is_system then return public.account_refusal('ID_TAKEN'); end if;
    return jsonb_build_object('ok', true, 'created', false, 'person', public.person_snapshot(actor));
  end if;

  insert into public.account_roles (role_code, role_name, description, login_policy, permissions, changed_by_device)
  values ('system-article-colours', 'Automatic: article colours',
          'Held only by a computer''s system actor (053). Fills colour gaps and adds requested colours.',
          'ALWAYS_LOGGED_IN', array['system-article-colours'], device.device_id)
  on conflict (role_code) do update
     set deleted = false, revision = public.account_roles.revision + 1, changed_by_device = excluded.changed_by_device, updated_at = now()
   where public.account_roles.deleted;

  insert into public.people (id, email, display_name, verifier, status, is_admin, is_system, job_role, authority_level,
                             created_on_device, changed_by_device)
  values (actor_id, 'system+' || p_device_id || '@777.invalid',
          left('Automatic (' || coalesce(nullif(btrim(target_device.label), ''), p_device_id) || ')', 80),
          extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf', 10)),
          'APPROVED', false, true, 'Automatic', 1, device.device_id, device.device_id)
  returning * into actor;

  insert into public.person_roles (person_id, role_code, assigned_by) values (actor.id, 'system-article-colours', admin.id);
  -- One more revision, so the PERSON entry on the log carries the role just given.
  update public.people set revision = revision + 1, updated_at = now() where id = actor.id returning * into actor;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('CREATED_SYSTEM_ACTOR', admin.id, device.device_id, actor.id, jsonb_build_object('forDevice', p_device_id));
  return jsonb_build_object('ok', true, 'created', true, 'person', public.person_snapshot(actor));
end;
$$;

-- The calling computer's own system actor key. Nothing but the computer's cloud login is needed: that login is what
-- the system actor stands for.
create or replace function public.issue_system_actor_key() returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  actor public.people;
  secret bytea := extensions.gen_random_bytes(32);
  issued public.person_session_keys;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  select * into actor from public.people where id = public.system_actor_id(device.device_id) and is_system;
  if not found then return public.account_refusal('SYSTEM_ACTOR_NOT_FOUND'); end if;
  if actor.status <> 'APPROVED' then return public.account_refusal('ACCESS_REVOKED'); end if;

  update public.person_session_keys set revoked_at = now(), revoked_reason = 'SYSTEM_KEY_REPLACED'
   where person_id = actor.id and revoked_at is null;
  insert into public.person_session_keys (person_id, device_id, auth_user_id, secret, expires_at)
  values (actor.id, device.device_id, device.auth_user_id, secret, now() + interval '30 days')
  returning * into issued;

  insert into public.account_events (action, device_id, subject) values ('ISSUED_SYSTEM_KEY', device.device_id, actor.id);
  return jsonb_build_object('ok', true, 'personId', actor.id, 'permissionVersion', actor.permission_version,
    'sessionKey', jsonb_build_object('keyId', issued.key_id, 'secret', encode(secret, 'hex'), 'expiresAt', issued.expires_at));
end;
$$;

-- ── It cannot sign in, and no token is ever its ──

-- 024's verify_login, refusing a system actor before any password is compared.
create or replace function public.verify_login(p_email text, p_password text) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  person public.people;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;

  select * into person from public.people where lower(email) = lower(btrim(coalesce(p_email, ''))) for update;
  if not found then
    perform extensions.crypt(coalesce(p_password, ''), extensions.gen_salt('bf', 10));
    return public.account_refusal('WRONG_CREDENTIALS');
  end if;

  -- 053: the automatic system actor is not a login.
  if person.is_system then return public.account_refusal('SYSTEM_ACCOUNT'); end if;

  if person.locked_until is not null and person.locked_until > now() then
    return public.account_refusal('LOCKED')
           || jsonb_build_object('retryAfterSeconds', ceil(extract(epoch from person.locked_until - now()))::int);
  end if;

  if person.verifier <> extensions.crypt(coalesce(p_password, ''), person.verifier) then
    if person.failed_attempts + 1 >= 5 then
      update public.people set failed_attempts = 0, locked_until = now() + interval '15 minutes' where id = person.id;
      insert into public.account_events (action, device_id, subject) values ('LOCKED', device.device_id, person.id);
      return public.account_refusal('LOCKED') || jsonb_build_object('retryAfterSeconds', 900);
    end if;
    update public.people set failed_attempts = failed_attempts + 1 where id = person.id;
    return public.account_refusal('WRONG_CREDENTIALS');
  end if;

  update public.people set failed_attempts = 0, locked_until = null where id = person.id;

  if person.status = 'REVOKED' then return public.account_refusal('ACCESS_REVOKED'); end if;
  if person.status = 'REJECTED' then return public.account_refusal('ACCESS_REJECTED'); end if;

  update public.people set last_login_at = now() where id = person.id;

  return jsonb_build_object('ok', true, 'person', public.person_snapshot(person))
         || public.issue_person_token(person.id);
end;
$$;

-- 020's person_from_token, never a system actor.
create or replace function public.person_from_token(p_token text) returns public.people
language sql
stable
security definer
set search_path = ''
as $$
  select p.* from public.person_tokens t
    join public.people p on p.id = t.person_id
   where t.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and t.auth_user_id = auth.uid()
     and t.expires_at > now()
     and not p.is_system;
$$;

-- 020's admin_reset_password, refusing a system actor, under 048's lock.
create or replace function public.admin_reset_password(p_token text, p_person_id text, p_new_password text) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  target public.people;
  problem text;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  perform public.take_access_lock();
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;
  if exists (select 1 from public.people where id = p_person_id and is_system) then return public.account_refusal('SYSTEM_ACCOUNT'); end if;
  problem := public.account_password_problem(p_new_password);
  if problem is not null then return public.account_refusal(problem); end if;

  update public.people
     set verifier = extensions.crypt(p_new_password, extensions.gen_salt('bf', 10)),
         credential_version = credential_version + 1,
         failed_attempts = 0,
         locked_until = null,
         revision = revision + 1,
         changed_by_device = device.device_id,
         updated_at = now()
   where id = p_person_id
  returning * into target;
  if target.id is null then return public.account_refusal('PERSON_NOT_FOUND'); end if;

  delete from public.person_tokens where person_id = target.id;

  insert into public.account_events (action, actor_person_id, device_id, subject)
  values ('RESET_PASSWORD', admin.id, device.device_id, target.id);

  return jsonb_build_object('ok', true, 'person', public.person_snapshot(target));
end;
$$;

revoke all on function public.system_actor_id(text) from public, anon, authenticated;
revoke all on function public.admin_create_system_actor(text, text) from public, anon, authenticated;
revoke all on function public.issue_system_actor_key() from public, anon, authenticated;
revoke all on function public.verify_login(text, text) from public, anon, authenticated;
revoke all on function public.person_from_token(text) from public, anon, authenticated;
revoke all on function public.admin_reset_password(text, text, text) from public, anon, authenticated;
grant execute on function public.admin_create_system_actor(text, text) to authenticated;
grant execute on function public.issue_system_actor_key() to authenticated;
grant execute on function public.verify_login(text, text) to authenticated;
grant execute on function public.admin_reset_password(text, text, text) to authenticated;

commit;
