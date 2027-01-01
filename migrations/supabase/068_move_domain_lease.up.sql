-- 068: an administrator on PC1 moves any write lease to any computer, from the Profile page's Computers tab
-- (owner, 22 Dec 2026: "admin can directly make PC1 or PC2 or anyone writer of any page or any lease").
--
-- Until now a lease was moved only from the SQL editor (grant_domain_lease, 011, owner only), after someone
-- checked by hand that the computer giving it up had sent everything. This file lets the factory's
-- controller computer do the same, with that check made by the cloud.
--
-- WHO MAY MOVE A LEASE. The same one computer per factory that hides screens (062: screen_policy_controllers,
-- PC1), with an administrator signed in on it (the app refuses anyone else before it calls). Every other
-- computer is refused NOT_CONTROLLER, whoever is signed in there. The cloud still knows computers, not
-- people (011), so the computer is what it checks; the account's name is recorded with the move.
--
-- NOTHING UNSENT IS LOST. Taking a lease from a computer that still holds unsent changes would park them in its
-- dead letters (011, docs/37 W.3). So each computer now also reports how many changes it still has to send
-- (outbox_pending, below), and a move is refused while the current holder
--   * reported changes still to send                  HOLDER_HAS_UNSENT
--   * has not reported a count in the last 20 minutes  HOLDER_NOT_REPORTED (off, offline, or an older version)
-- The administrator may move it anyway ("force"), knowingly, for a computer that is broken or gone: what it had
-- not sent then parks in its dead letters, visible, never merged. A lease held by nobody moves with no check.
--
-- THE CATCH-UP BARRIER is set exactly as grant_domain_lease sets it: the new holder writes only after it has
-- pulled everything the old one wrote. Every move is kept in domain_lease_events, as every grant is.
--
--   1. device_sync_health gains outbox_pending (null: not reported).
--   2. report_sync_health keeps its signature and grants; its body is 061's (generated from it, not retyped)
--      with outboxPending added. A report without it is stored with null.
--   3. move_domain_lease, for the controller computer only.
--
-- Requires 011, 014, 061, 062. Contains revoke: paste whole in the SQL editor, TEST project first. Re-running is
-- harmless. PREPARED, NOT APPLIED to either project.

begin;

alter table public.device_sync_health add column if not exists outbox_pending integer
  check (outbox_pending is null or outbox_pending >= 0);

create or replace function public.report_sync_health(p_epoch bigint, p_holder uuid, p_report jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  account public.device_accounts%rowtype;
  v_waiting integer;
  v_stuck integer;
  v_stale integer;
  v_dead integer;
  v_unsent integer;
  v_outbox integer;
  v_oldest timestamptz;
  v_sample jsonb;
  v_signed_in jsonb;
  v_screens jsonb;
  screen jsonb;
  item jsonb;
begin
  account := public.claim_is_current(p_epoch, p_holder);

  if jsonb_typeof(p_report) is distinct from 'object' or octet_length(p_report::text) > 65536 then
    return jsonb_build_object('accepted', false, 'reason', 'REPORT_UNREADABLE');
  end if;
  v_waiting := public.sync_health_count(p_report->'waiting');
  v_stuck := public.sync_health_count(p_report->'stuck');
  v_stale := public.sync_health_count(p_report->'stale');
  v_dead := public.sync_health_count(p_report->'deadLetters');
  v_unsent := public.sync_health_count(p_report->'unsentMarks');
  if v_waiting is null or v_stuck is null or v_stale is null or v_dead is null or v_unsent is null then
    return jsonb_build_object('accepted', false, 'reason', 'REPORT_UNREADABLE');
  end if;
  -- The changes this computer still has to send (068). A computer on an older version sends none and is stored with
  -- null: "not known", which move_domain_lease treats as not proven empty.
  v_outbox := null;
  if p_report ? 'outboxPending' then
    v_outbox := public.sync_health_count(p_report->'outboxPending');
    if v_outbox is null then
      return jsonb_build_object('accepted', false, 'reason', 'REPORT_UNREADABLE');
    end if;
  end if;

  if p_report->>'oldestWaitingSince' is null then
    v_oldest := null;
  elsif (p_report->>'oldestWaitingSince') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$' then
    v_oldest := (p_report->>'oldestWaitingSince')::timestamptz;
  else
    return jsonb_build_object('accepted', false, 'reason', 'REPORT_UNREADABLE');
  end if;

  -- Up to five items, each three short strings and, optionally, the record that would end the wait
  -- (needs, "TYPE:id"). Nothing else is kept from the client.
  v_sample := '[]'::jsonb;
  if jsonb_typeof(p_report->'sample') = 'array' then
    for item in select * from jsonb_array_elements(p_report->'sample') limit 5 loop
      if jsonb_typeof(item) = 'object'
         and jsonb_typeof(item->'subject') = 'string' and length(item->>'subject') <= 200
         and jsonb_typeof(item->'waitingFor') = 'string' and length(item->>'waitingFor') <= 200
         and jsonb_typeof(item->'since') = 'string' and length(item->>'since') <= 40 then
        v_sample := v_sample || jsonb_build_array(jsonb_build_object(
          'subject', item->>'subject', 'waitingFor', item->>'waitingFor', 'since', item->>'since')
          || case when jsonb_typeof(item->'needs') = 'string' and length(item->>'needs') <= 200
                  then jsonb_build_object('needs', item->>'needs') else '{}'::jsonb end);
      end if;
    end loop;
  end if;

  -- Who is signed in on this computer (061): up to twenty accounts, each a name, whether it is the
  -- one on screen, and the screens it can open there (up to eighty route ids such as
  -- "manual-production"; an id of any other shape is dropped). A report without the list (a computer
  -- on an older version) keeps none.
  v_signed_in := '[]'::jsonb;
  if jsonb_typeof(p_report->'signedIn') = 'array' then
    for item in select * from jsonb_array_elements(p_report->'signedIn') limit 20 loop
      if jsonb_typeof(item) = 'object'
         and jsonb_typeof(item->'username') = 'string' and length(btrim(item->>'username')) between 1 and 80
         and jsonb_typeof(item->'active') = 'boolean' then
        v_screens := null;
        if jsonb_typeof(item->'screens') = 'array' then
          v_screens := '[]'::jsonb;
          for screen in select * from jsonb_array_elements(item->'screens') limit 80 loop
            if jsonb_typeof(screen) = 'string' and (screen #>> '{}') ~ '^[a-z0-9-]{1,60}$' then
              v_screens := v_screens || jsonb_build_array(screen);
            end if;
          end loop;
        end if;
        v_signed_in := v_signed_in || jsonb_build_array(jsonb_build_object(
          'username', btrim(item->>'username'), 'active', (item->>'active')::boolean)
          || case when v_screens is null then '{}'::jsonb else jsonb_build_object('screens', v_screens) end);
      end if;
    end loop;
  end if;

  insert into public.device_sync_health (
    device_id, factory_id, label, waiting, stuck, stale, oldest_waiting_since, sample, dead_letters, unsent_marks, signed_in, outbox_pending, reported_at
  ) values (
    account.device_id, account.factory_id, account.label, v_waiting, v_stuck, v_stale, v_oldest, v_sample, v_dead, v_unsent, v_signed_in, v_outbox, now()
  )
  on conflict (device_id) do update set
    factory_id = excluded.factory_id, label = excluded.label, waiting = excluded.waiting, stuck = excluded.stuck,
    stale = excluded.stale, oldest_waiting_since = excluded.oldest_waiting_since, sample = excluded.sample,
    dead_letters = excluded.dead_letters, unsent_marks = excluded.unsent_marks,
    signed_in = excluded.signed_in, outbox_pending = excluded.outbox_pending, reported_at = excluded.reported_at;

  return jsonb_build_object('accepted', true);
end;
$$;

-- Moves one domain to one computer, from the controller. Returns accepted, or a reason; never moves a lease halfway.
create or replace function public.move_domain_lease(
  p_epoch bigint, p_holder uuid, p_domain text, p_device_id text, p_by text, p_force boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  account public.device_accounts%rowtype;
  target public.device_accounts%rowtype;
  lease public.domain_leases%rowtype;
  health public.device_sync_health%rowtype;
  controller text;
  barrier bigint;
  by_whom text;
begin
  account := public.claim_is_current(p_epoch, p_holder);

  select c.controller_device_id into controller from public.screen_policy_controllers c where c.factory_id = account.factory_id;
  if controller is null or controller <> account.device_id then
    return jsonb_build_object('accepted', false, 'reason', 'NOT_CONTROLLER');
  end if;
  -- Only an active, bound computer of the same factory may hold a lease (011's rule, and the factory's).
  select * into target from public.device_accounts d
   where d.device_id = p_device_id and d.factory_id = account.factory_id
     and d.is_active and d.revoked_at is null and d.workstation_id is not null;
  if not found then
    return jsonb_build_object('accepted', false, 'reason', 'NOT_AN_ACTIVE_DEVICE');
  end if;

  select * into lease from public.domain_leases where domain = p_domain for update;
  if not found then
    return jsonb_build_object('accepted', false, 'reason', 'UNKNOWN_DOMAIN');
  end if;
  if lease.holder_device_id = p_device_id then
    return jsonb_build_object('accepted', true, 'unchanged', true, 'epoch', lease.epoch);
  end if;

  -- The holder must have proved, lately, that it has nothing left to send. Unless the administrator forces it.
  if lease.holder_device_id is not null and p_force is not true then
    select * into health from public.device_sync_health h where h.device_id = lease.holder_device_id;
    if not found or health.outbox_pending is null or health.reported_at < now() - interval '20 minutes' then
      return jsonb_build_object('accepted', false, 'reason', 'HOLDER_NOT_REPORTED',
                                'reportedAt', case when found then health.reported_at end);
    end if;
    if health.outbox_pending > 0 then
      return jsonb_build_object('accepted', false, 'reason', 'HOLDER_HAS_UNSENT', 'pending', health.outbox_pending);
    end if;
  end if;

  -- From here on, exactly grant_domain_lease (011): released keeps its barrier; held is a takeover.
  barrier := case
    when lease.holder_device_id is null then lease.barrier_seq
    else public.last_seq_written_by(lease.holder_device_id)
  end;
  by_whom := left(coalesce(nullif(btrim(p_by), ''), 'an administrator'), 80) || ' on ' || account.label
             || case when p_force is true and lease.holder_device_id is not null then ' (forced)' else '' end;
  update public.domain_leases
     set holder_device_id = p_device_id, holder_label = target.label, epoch = epoch + 1,
         granted_at = now(), released_at = null, barrier_seq = barrier
   where domain = p_domain;
  insert into public.domain_lease_events (domain, event, device_id, previous_device_id, epoch, barrier_seq, by_label)
  values (
    p_domain,
    case when lease.holder_device_id is null then 'GRANTED' else 'TAKEN_OVER' end,
    p_device_id, lease.holder_device_id, lease.epoch + 1, barrier, by_whom
  );

  return jsonb_build_object('accepted', true, 'epoch', lease.epoch + 1, 'barrierSeq', barrier,
                            'tookOverFrom', lease.holder_device_id);
end;
$$;

revoke all on function public.move_domain_lease(bigint, uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.move_domain_lease(bigint, uuid, text, text, text, boolean) to authenticated;

commit;
