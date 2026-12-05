-- 053 down: no new system actor, sign-in and tokens as 024 and 020 left them.
--
-- System actors already made are REVOKED, not deleted: the log (append-only) and account_events name them, and a
-- revoked person can do nothing. Their keys stop with it (051's trigger). Their role is marked deleted. Run before
-- 052, 051, 050, 049, 048 and 047 down.

begin;

update public.people set status = 'REVOKED', revision = revision + 1, updated_at = now() where is_system and status <> 'REVOKED';
update public.account_roles set deleted = true, revision = revision + 1, updated_at = now() where role_code = 'system-article-colours' and not deleted;

drop function if exists public.issue_system_actor_key();
drop function if exists public.admin_create_system_actor(text, text);
drop function if exists public.system_actor_id(text);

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

  -- The password was right: the count of wrong ones starts again, whatever the answer below.
  update public.people set failed_attempts = 0, locked_until = null where id = person.id;

  if person.status = 'REVOKED' then return public.account_refusal('ACCESS_REVOKED'); end if;
  if person.status = 'REJECTED' then return public.account_refusal('ACCESS_REJECTED'); end if;

  -- 024: a sign-in is recorded only once it is let in. A refused one is not their last sign-in.
  update public.people set last_login_at = now() where id = person.id;

  return jsonb_build_object('ok', true, 'person', public.person_snapshot(person))
         || public.issue_person_token(person.id);
end;
$$;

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
     and t.expires_at > now();
$$;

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
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;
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

revoke all on function public.verify_login(text, text) from public, anon, authenticated;
revoke all on function public.person_from_token(text) from public, anon, authenticated;
revoke all on function public.admin_reset_password(text, text, text) from public, anon, authenticated;
grant execute on function public.verify_login(text, text) to authenticated;
grant execute on function public.admin_reset_password(text, text, text) to authenticated;

commit;
