-- 051 down: sign-ins issue a token only (020's issue_person_token), and the keys and their check go.
-- Run 053 and 052 down first.

begin;

drop function if exists public.verify_record_signature(uuid, text, text, text, bigint, text, text, text, bigint, text);
drop function if exists public.record_signature_message(text, text, text, bigint, text, text, text, bigint);
drop trigger if exists trg_people_revoke_session_keys on public.people;
drop function if exists public.revoke_person_session_keys();

create or replace function public.issue_person_token(p_person_id text) returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  token text := encode(extensions.gen_random_bytes(32), 'hex');
  expires timestamptz := now() + interval '12 hours';
begin
  delete from public.person_tokens where person_id = p_person_id and expires_at <= now();
  insert into public.person_tokens (token_hash, person_id, auth_user_id, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), p_person_id, auth.uid(), expires);
  return jsonb_build_object('token', token, 'expiresAt', expires);
end;
$$;
revoke all on function public.issue_person_token(text) from public, anon, authenticated;

drop function if exists public.issue_person_session_key(text);
drop table if exists public.person_session_keys;

commit;
