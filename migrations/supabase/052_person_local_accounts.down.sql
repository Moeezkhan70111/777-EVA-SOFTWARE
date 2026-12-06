-- 052 down: claims refuse an email already taken again (023's claim_existing_account), account_state loses
-- localAccounts (021's), and the links go. The PERSON_LOCAL_ACCOUNT log type stays while the log, which is
-- append-only, still holds entries of it. Run 053 down first.

begin;

drop function if exists public.claim_existing_account(text, text, text, text, jsonb, text);

create or replace function public.claim_existing_account(
  p_local_id text,
  p_email text,
  p_password text,
  p_display_name text,
  p_suggested jsonb default null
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
begin
  device := public.account_caller();
  if device.auth_user_id is null then return public.account_refusal('NOT_ENROLLED'); end if;

  if p_local_id is null or p_local_id !~ '^[A-Za-z0-9_-]{1,64}$' then return public.account_refusal('ID_INVALID'); end if;
  problem := coalesce(public.account_email_problem(p_email), public.account_password_problem(p_password));
  if problem is not null then return public.account_refusal(problem); end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 80 then
    return public.account_refusal('NAME_INVALID');
  end if;
  if exists (select 1 from public.people where id = p_local_id) then return public.account_refusal('ID_TAKEN'); end if;
  if exists (select 1 from public.people where lower(email) = lower(btrim(p_email))) then
    return public.account_refusal('EMAIL_TAKEN');
  end if;

  first_admin := public.take_first_admin_designation(p_email, device.device_id);
  insert into public.people (id, email, display_name, verifier, status, is_admin, suggested_access, created_on_device, changed_by_device)
  values (p_local_id, btrim(p_email), btrim(p_display_name), extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
          case when first_admin then 'APPROVED' else 'PENDING' end, first_admin,
          case when first_admin then null else public.account_suggestion(p_suggested) end, device.device_id, device.device_id)
  returning * into person;

  insert into public.account_events (action, device_id, subject)
  values (case when first_admin then 'FIRST_ADMIN_CLAIMED' else 'CLAIMED_EXISTING' end, device.device_id, person.id);

  return jsonb_build_object('ok', true, 'person', public.person_snapshot(person))
         || public.issue_person_token(person.id);
end;
$$;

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
                            from public.account_permission_requests q), '[]'::jsonb)
  );
end;
$$;

drop function if exists public.admin_unlink_local_account(text, text, text, bigint);
drop function if exists public.admin_link_local_account(text, text, text, text, text);
drop function if exists public.link_local_account(text, text, text, text, text);
drop trigger if exists trg_person_local_accounts_log on public.person_local_accounts;
drop function if exists public.log_person_local_account_revision();
drop function if exists public.person_local_account_snapshot(public.person_local_accounts);
drop table if exists public.person_local_accounts;
delete from public.sync_aggregate_types t where t.aggregate_type = 'PERSON_LOCAL_ACCOUNT'
   and not exists (select 1 from public.sync_event_log l where l.aggregate_type = t.aggregate_type);

revoke all on function public.claim_existing_account(text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.claim_existing_account(text, text, text, text, jsonb) to authenticated;
revoke all on function public.account_state() from public, anon, authenticated;
grant execute on function public.account_state() to authenticated;

commit;
