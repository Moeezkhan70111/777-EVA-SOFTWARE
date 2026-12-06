-- 052: one person, the old local accounts they had on each computer (docs/57 §12 F6; docs/58 D5).
--
-- Before the switch each computer had its own app_users. Someone who used two computers had two accounts, and 020's
-- claim refused the second (EMAIL_TAKEN): their history on that computer would have stayed under an account nobody
-- signs in to. Now the old account is LINKED to the person, by one of two routes:
--   * the admin maps it (D5, the owner's decision of 5 Dec 2026, the main route): admin_link_local_account;
--   * the person claims on that computer with their CLOUD password, after the app has checked their old LOCAL password
--     there (claim_existing_account, when the email is already a person's).
-- The first claim records its own link, so every person's computers are in one list.
--
-- A link can be undone (admin_unlink_local_account): it is marked, never deleted, and nothing old is rewritten (20
-- local tables refer to app_users; none is touched). The automatic system actor (053) is never linked.
--
-- Travels as PERSON_LOCAL_ACCOUNT, so each computer can show old history under the person's name. Under 048's lock.
-- Re-running is harmless.

begin;

create table if not exists public.person_local_accounts (
  device_id text not null,
  local_user_id text not null check (local_user_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  person_id text not null references public.people(id),
  local_username text check (local_username is null or char_length(btrim(local_username)) between 1 and 80),
  linked_by text,
  linked_at timestamptz not null default now(),
  unlinked_by text,
  unlinked_at timestamptz,
  revision bigint not null default 1 check (revision >= 1),
  primary key (device_id, local_user_id)
);

create index if not exists idx_person_local_accounts_person on public.person_local_accounts(person_id);

alter table public.person_local_accounts enable row level security;
revoke all on public.person_local_accounts from anon, authenticated;

insert into public.sync_aggregate_types (aggregate_type, factory_scoped, note) values
  ('PERSON_LOCAL_ACCOUNT', false, 'An old local account linked to a person, by revision (052). Global, like the person.')
on conflict (aggregate_type) do nothing;

create or replace function public.person_local_account_snapshot(a public.person_local_accounts) returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'deviceId', a.device_id,
    'localUserId', a.local_user_id,
    'personId', a.person_id,
    'localUsername', a.local_username,
    'linkedAt', a.linked_at,
    'linked', a.unlinked_at is null,
    'revision', a.revision
  );
$$;

create or replace function public.log_person_local_account_revision() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(777, 1);
  insert into public.sync_event_log (dedupe_key, aggregate_type, aggregate_id, payload, origin_device_id, factory_id)
  values ('PERSON_LOCAL_ACCOUNT:' || new.device_id || ':' || new.local_user_id || ':' || new.revision::text,
          'PERSON_LOCAL_ACCOUNT', new.device_id || ':' || new.local_user_id,
          public.person_local_account_snapshot(new), new.device_id, null)
  on conflict (dedupe_key) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_person_local_accounts_log on public.person_local_accounts;
create trigger trg_person_local_accounts_log
after insert or update of revision on public.person_local_accounts
for each row execute procedure public.log_person_local_account_revision();

-- Links (device, local id) to a person. Idempotent for the same person; refuses one already linked to someone else.
-- The caller has checked who may link. Returns null when linked, or the refusal.
create or replace function public.link_local_account(
  p_person_id text, p_device_id text, p_local_user_id text, p_local_username text, p_linked_by text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  existing public.person_local_accounts;
begin
  if p_local_user_id is null or p_local_user_id !~ '^[A-Za-z0-9_-]{1,64}$' then return public.account_refusal('ID_INVALID'); end if;
  if p_local_username is not null and char_length(btrim(p_local_username)) not between 1 and 80 then
    return public.account_refusal('NAME_INVALID');
  end if;
  if exists (select 1 from public.people where id = p_person_id and is_system) then return public.account_refusal('SYSTEM_ACCOUNT'); end if;

  select * into existing from public.person_local_accounts
   where device_id = p_device_id and local_user_id = p_local_user_id for update;
  if found and existing.unlinked_at is null then
    if existing.person_id = p_person_id then return null; end if;
    return public.account_refusal('LINKED_TO_ANOTHER_PERSON');
  end if;

  if found then
    update public.person_local_accounts
       set person_id = p_person_id, local_username = coalesce(btrim(p_local_username), local_username),
           linked_by = p_linked_by, linked_at = now(), unlinked_by = null, unlinked_at = null, revision = revision + 1
     where device_id = p_device_id and local_user_id = p_local_user_id;
  else
    insert into public.person_local_accounts (device_id, local_user_id, person_id, local_username, linked_by)
    values (p_device_id, p_local_user_id, p_person_id, nullif(btrim(coalesce(p_local_username, '')), ''), p_linked_by);
  end if;
  return null;
end;
$$;

-- ── The admin maps (D5) ──

create or replace function public.admin_link_local_account(
  p_token text, p_person_id text, p_device_id text, p_local_user_id text, p_local_username text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  refusal jsonb;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  perform public.take_access_lock();
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;
  if not exists (select 1 from public.people where id = p_person_id) then return public.account_refusal('PERSON_NOT_FOUND'); end if;
  if p_device_id is null or not exists (select 1 from public.device_accounts where device_id = p_device_id) then
    return public.account_refusal('DEVICE_NOT_FOUND');
  end if;

  refusal := public.link_local_account(p_person_id, p_device_id, p_local_user_id, p_local_username, admin.id);
  if refusal is not null then return refusal; end if;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('LINKED_LOCAL_ACCOUNT', admin.id, device.device_id, p_person_id,
          jsonb_build_object('deviceId', p_device_id, 'localUserId', p_local_user_id));
  return jsonb_build_object('ok', true, 'localAccount', (
    select public.person_local_account_snapshot(a) from public.person_local_accounts a
     where a.device_id = p_device_id and a.local_user_id = p_local_user_id));
end;
$$;

create or replace function public.admin_unlink_local_account(
  p_token text, p_device_id text, p_local_user_id text, p_expected_revision bigint
) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  admin public.people;
  existing public.person_local_accounts;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  perform public.take_access_lock();
  admin := public.admin_from_token(p_token);
  if admin.id is null then return public.account_refusal('ADMIN_REQUIRED'); end if;

  select * into existing from public.person_local_accounts
   where device_id = p_device_id and local_user_id = p_local_user_id and unlinked_at is null for update;
  if not found then return public.account_refusal('NOT_LINKED'); end if;
  if p_expected_revision is null or existing.revision <> p_expected_revision then
    return public.changed_since_refusal(existing.person_id);
  end if;

  update public.person_local_accounts
     set unlinked_by = admin.id, unlinked_at = now(), revision = revision + 1
   where device_id = p_device_id and local_user_id = p_local_user_id
  returning * into existing;

  insert into public.account_events (action, actor_person_id, device_id, subject, detail)
  values ('UNLINKED_LOCAL_ACCOUNT', admin.id, device.device_id, existing.person_id,
          jsonb_build_object('deviceId', p_device_id, 'localUserId', p_local_user_id));
  return jsonb_build_object('ok', true, 'localAccount', public.person_local_account_snapshot(existing));
end;
$$;

-- ── Claiming: links instead of refusing (023's body otherwise) ──

drop function if exists public.claim_existing_account(text, text, text, text, jsonb);

create or replace function public.claim_existing_account(
  p_local_id text,
  p_email text,
  p_password text,
  p_display_name text,
  p_suggested jsonb default null,
  p_local_username text default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  problem text;
  person public.people;
  first_admin boolean;
  refusal jsonb;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;

  if p_local_id is null or p_local_id !~ '^[A-Za-z0-9_-]{1,64}$' then return public.account_refusal('ID_INVALID'); end if;
  problem := coalesce(public.account_email_problem(p_email), public.account_password_problem(p_password));
  if problem is not null then return public.account_refusal(problem); end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 80 then
    return public.account_refusal('NAME_INVALID');
  end if;

  -- 048's lock first, before any person row: (777, 2) is always taken before a row lock or the log's (777, 1).
  perform public.take_access_lock();

  -- 052: the email is already a person's. With that person's cloud password (the app has checked the old local
  -- password on this computer), this computer's old account is linked to them. Counted like a sign-in.
  select * into person from public.people where lower(email) = lower(btrim(p_email)) for update;
  if found then
    if person.is_system then return public.account_refusal('EMAIL_TAKEN'); end if;
    if person.locked_until is not null and person.locked_until > now() then
      return public.account_refusal('LOCKED')
             || jsonb_build_object('retryAfterSeconds', ceil(extract(epoch from person.locked_until - now()))::int);
    end if;
    if person.verifier <> extensions.crypt(p_password, person.verifier) then
      if person.failed_attempts + 1 >= 5 then
        update public.people set failed_attempts = 0, locked_until = now() + interval '15 minutes' where id = person.id;
        insert into public.account_events (action, device_id, subject) values ('LOCKED', device.device_id, person.id);
        return public.account_refusal('LOCKED') || jsonb_build_object('retryAfterSeconds', 900);
      end if;
      update public.people set failed_attempts = failed_attempts + 1 where id = person.id;
      return public.account_refusal('EMAIL_TAKEN');
    end if;
    update public.people set failed_attempts = 0, locked_until = null where id = person.id;
    if person.status = 'REVOKED' then return public.account_refusal('ACCESS_REVOKED'); end if;
    if person.status = 'REJECTED' then return public.account_refusal('ACCESS_REJECTED'); end if;

    refusal := public.link_local_account(person.id, device.device_id, p_local_id, p_local_username, person.id);
    if refusal is not null then return refusal; end if;
    insert into public.account_events (action, actor_person_id, device_id, subject, detail)
    values ('LINKED_LOCAL_ACCOUNT', person.id, device.device_id, person.id, jsonb_build_object('localUserId', p_local_id));
    update public.people set last_login_at = now() where id = person.id;
    return jsonb_build_object('ok', true, 'linked', true, 'person', public.person_snapshot(person))
           || public.issue_person_token(person.id);
  end if;

  if exists (select 1 from public.people where id = p_local_id) then return public.account_refusal('ID_TAKEN'); end if;

  first_admin := public.take_first_admin_designation(p_email, device.device_id);
  insert into public.people (id, email, display_name, verifier, status, is_admin, suggested_access, created_on_device, changed_by_device)
  values (p_local_id, btrim(p_email), btrim(p_display_name), extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
          case when first_admin then 'APPROVED' else 'PENDING' end, first_admin,
          case when first_admin then null else public.account_suggestion(p_suggested) end, device.device_id, device.device_id)
  returning * into person;

  -- 052: the claiming computer's own account is the person's first link.
  refusal := public.link_local_account(person.id, device.device_id, p_local_id, p_local_username, person.id);
  if refusal is not null then raise exception 'claim could not link its own account: %', refusal->>'reason'; end if;

  insert into public.account_events (action, device_id, subject)
  values (case when first_admin then 'FIRST_ADMIN_CLAIMED' else 'CLAIMED_EXISTING' end, device.device_id, person.id);

  return jsonb_build_object('ok', true, 'person', public.person_snapshot(person))
         || public.issue_person_token(person.id);
end;
$$;

-- ── Every computer reads the links with the rest of the accounts (021's account_state, plus localAccounts) ──

create or replace function public.account_state() returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;
  return jsonb_build_object(
    'ok', true,
    'roles', coalesce((select jsonb_agg(public.account_role_snapshot(r) order by r.role_code) from public.account_roles r), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(public.person_snapshot(p) order by p.id) from public.people p), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(public.permission_request_snapshot(q) order by q.requested_at, q.id)
                            from public.account_permission_requests q), '[]'::jsonb),
    'localAccounts', coalesce((select jsonb_agg(public.person_local_account_snapshot(a) order by a.device_id, a.local_user_id)
                                 from public.person_local_accounts a), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.person_local_account_snapshot(public.person_local_accounts) from public, anon, authenticated;
revoke all on function public.log_person_local_account_revision() from public, anon, authenticated;
revoke all on function public.link_local_account(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_link_local_account(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_unlink_local_account(text, text, text, bigint) from public, anon, authenticated;
revoke all on function public.claim_existing_account(text, text, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.account_state() from public, anon, authenticated;
grant execute on function public.admin_link_local_account(text, text, text, text, text) to authenticated;
grant execute on function public.admin_unlink_local_account(text, text, text, bigint) to authenticated;
grant execute on function public.claim_existing_account(text, text, text, text, jsonb, text) to authenticated;
grant execute on function public.account_state() to authenticated;

commit;
