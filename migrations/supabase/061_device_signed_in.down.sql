-- Undo 061: report_sync_health as 014 wrote it, and the column dropped. Who was signed in where is
-- forgotten; nothing else is.

begin;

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
  v_oldest timestamptz;
  v_sample jsonb;
  item jsonb;
begin
  account := public.claim_is_current(p_epoch, p_holder);

  if jsonb_typeof(p_report) is distinct from 'object' or octet_length(p_report::text) > 8192 then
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

  insert into public.device_sync_health (
    device_id, factory_id, label, waiting, stuck, stale, oldest_waiting_since, sample, dead_letters, unsent_marks, reported_at
  ) values (
    account.device_id, account.factory_id, account.label, v_waiting, v_stuck, v_stale, v_oldest, v_sample, v_dead, v_unsent, now()
  )
  on conflict (device_id) do update set
    factory_id = excluded.factory_id, label = excluded.label, waiting = excluded.waiting, stuck = excluded.stuck,
    stale = excluded.stale, oldest_waiting_since = excluded.oldest_waiting_since, sample = excluded.sample,
    dead_letters = excluded.dead_letters, unsent_marks = excluded.unsent_marks, reported_at = excluded.reported_at;

  return jsonb_build_object('accepted', true);
end;
$$;

alter table public.device_sync_health drop constraint if exists device_sync_health_signed_in_check;
alter table public.device_sync_health drop column if exists signed_in;

commit;
