-- 051: a person session key at every sign-in, and the cloud's check of a signed change (docs/57 §10.1, docs/58 U1;
-- Stage 2).
--
-- WHY. A computer's cloud login is shared by everyone who uses it, so it cannot say which PERSON made a change pushed
-- hours later. At every online sign-in (sign_up, claim_existing_account, verify_login: all of them end in
-- issue_person_token) the cloud now also issues a SESSION KEY for that person on that computer: a key id and a 32-byte
-- secret, returned once, kept here. The computer signs each change the person queues with it (packages/sync
-- recordSignature.ts); verify_record_signature checks it with the same HMAC-SHA256 over the same text.
--
-- A key lives 7 days (the "signed in there in the last 7 days" of docs/57 §10.1). It is REVOKED -- marked, never
-- deleted, so a change signed before can still be judged -- when the person is revoked or rejected, or their password
-- changes or is reset (credential_version rises).
--
-- The secret must be readable here to check an HMAC, so it is kept as it is, in a table no client can read (RLS on,
-- nothing granted), like the verifier in people.
--
-- NOTHING CHECKS A PUSH WITH IT YET: push_leased_record takes no signature; push_record, which will, is Stage 3.
-- verify_record_signature has no client grant. The sign-in answers gain a sessionKey field; v0.6.26 never calls them
-- (CLOUD_ACCOUNTS_SWITCH_READY is false) and reads them leniently. Re-running is harmless.

begin;

create table if not exists public.person_session_keys (
  key_id uuid primary key default gen_random_uuid(),
  person_id text not null references public.people(id),
  device_id text not null,
  auth_user_id uuid not null,
  secret bytea not null check (octet_length(secret) = 32),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  revoked_reason text check (revoked_reason in ('REVOKED', 'REJECTED', 'CREDENTIAL_CHANGED', 'SYSTEM_KEY_REPLACED'))
);

create index if not exists idx_person_session_keys_person on public.person_session_keys(person_id);

alter table public.person_session_keys enable row level security;
revoke all on public.person_session_keys from anon, authenticated;

-- A session key for the person on the calling computer. Returns null outside a computer's login (the SQL editor).
create or replace function public.issue_person_session_key(p_person_id text) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  device public.device_accounts;
  secret bytea := extensions.gen_random_bytes(32);
  issued public.person_session_keys;
begin
  device := public.account_caller();
  if device.auth_user_id is null then return null; end if;
  insert into public.person_session_keys (person_id, device_id, auth_user_id, secret, expires_at)
  values (p_person_id, device.device_id, device.auth_user_id, secret, now() + interval '7 days')
  returning * into issued;
  return jsonb_build_object('keyId', issued.key_id, 'secret', encode(secret, 'hex'), 'expiresAt', issued.expires_at);
end;
$$;

-- 020's token, and now a session key with it. Every sign-in path calls this, so every sign-in gets a key.
create or replace function public.issue_person_token(p_person_id text) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  token text := encode(extensions.gen_random_bytes(32), 'hex');
  expires timestamptz := now() + interval '12 hours';
  session_key jsonb;
begin
  delete from public.person_tokens where person_id = p_person_id and expires_at <= now();
  insert into public.person_tokens (token_hash, person_id, auth_user_id, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), p_person_id, auth.uid(), expires);
  session_key := public.issue_person_session_key(p_person_id);
  return jsonb_build_object('token', token, 'expiresAt', expires)
         || case when session_key is null then '{}'::jsonb else jsonb_build_object('sessionKey', session_key) end;
end;
$$;

-- Revoked, rejected, or a new password: every live key of theirs stops.
create or replace function public.revoke_person_session_keys() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  reason text;
begin
  if new.status in ('REVOKED', 'REJECTED') and old.status is distinct from new.status then
    reason := new.status;
  elsif new.credential_version is distinct from old.credential_version then
    reason := 'CREDENTIAL_CHANGED';
  end if;
  if reason is not null then
    update public.person_session_keys set revoked_at = now(), revoked_reason = reason
     where person_id = new.id and revoked_at is null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_people_revoke_session_keys on public.people;
create trigger trg_people_revoke_session_keys
after update on public.people
for each row execute procedure public.revoke_person_session_keys();

-- The text a signature covers: recordSignature.ts signatureMessage, field for field.
create or replace function public.record_signature_message(
  p_change_id text, p_aggregate_type text, p_record_id text, p_base_revision bigint, p_body text,
  p_person_id text, p_device_id text, p_permission_version bigint
) returns text
language sql
immutable
set search_path = ''
as $$
  select concat_ws(E'\n',
    '777-record-signature-v1',
    p_change_id,
    p_aggregate_type,
    p_record_id,
    coalesce(p_base_revision::text, ''),
    encode(extensions.digest(convert_to(p_body, 'UTF8'), 'sha256'), 'hex'),
    p_person_id,
    p_device_id,
    p_permission_version::text);
$$;

-- Whether a change was signed with the named key, by that person, on that computer. Answers, never raises:
--   VALID, BAD_SIGNATURE, UNKNOWN_KEY, KEY_NOT_FOR_THIS_PERSON, KEY_NOT_FOR_THIS_DEVICE, FIELDS_INVALID.
-- keyRevoked and keyExpired say what has happened to the key SINCE; whether a change signed before still counts is
-- push_record's rule (Stage 3), not this check's.
create or replace function public.verify_record_signature(
  p_key_id uuid, p_change_id text, p_aggregate_type text, p_record_id text, p_base_revision bigint, p_body text,
  p_person_id text, p_device_id text, p_permission_version bigint, p_signature text
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  k public.person_session_keys;
  expected text;
begin
  if p_body is null or p_signature is null or p_signature !~ '^[0-9a-f]{64}$'
     or p_permission_version is null or p_permission_version < 1
     or (p_base_revision is not null and p_base_revision < 0)
     or exists (select 1 from unnest(array[p_change_id, p_aggregate_type, p_record_id, p_person_id, p_device_id]) f
                 where f is null or f !~ '^[^\n\r]{1,200}$') then
    return jsonb_build_object('result', 'FIELDS_INVALID');
  end if;

  select * into k from public.person_session_keys where key_id = p_key_id;
  if not found then return jsonb_build_object('result', 'UNKNOWN_KEY'); end if;
  if k.person_id <> p_person_id then return jsonb_build_object('result', 'KEY_NOT_FOR_THIS_PERSON'); end if;
  if k.device_id <> p_device_id then return jsonb_build_object('result', 'KEY_NOT_FOR_THIS_DEVICE'); end if;

  expected := encode(extensions.hmac(
    convert_to(public.record_signature_message(p_change_id, p_aggregate_type, p_record_id, p_base_revision, p_body,
                                               p_person_id, p_device_id, p_permission_version), 'UTF8'),
    k.secret, 'sha256'), 'hex');

  return jsonb_build_object(
    'result', case when expected = p_signature then 'VALID' else 'BAD_SIGNATURE' end,
    'keyRevoked', k.revoked_at is not null,
    'keyExpired', k.expires_at <= now());
end;
$$;

revoke all on function public.issue_person_session_key(text) from public, anon, authenticated;
revoke all on function public.issue_person_token(text) from public, anon, authenticated;
revoke all on function public.revoke_person_session_keys() from public, anon, authenticated;
revoke all on function public.record_signature_message(text, text, text, bigint, text, text, text, bigint) from public, anon, authenticated;
revoke all on function public.verify_record_signature(uuid, text, text, text, bigint, text, text, text, bigint, text) from public, anon, authenticated;

commit;
