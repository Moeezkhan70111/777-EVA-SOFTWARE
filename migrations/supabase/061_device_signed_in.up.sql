-- 061: each computer also says who is signed in on it, so the Profile page's Computers tab on PC1 can
-- show how many and which accounts are signed in on every computer, and the screens each can open there (owner, 16 Dec 2026).
--
-- ONE COLUMN AND ONE FUNCTION, nothing else. device_sync_health (014) gains signed_in: up to twenty
-- { username, active, screens? } objects, overwritten with each report like the rest of the row. Who may read it
-- is 014's policy, unchanged: enrolled computers of the same factory. It holds account names, which
-- every computer of the factory already holds, and no token or password.
--
-- report_sync_health keeps its signature, so its grants are unchanged; its body is 014's (generated
-- from it, not retyped) with the list added, and the report may now be 64 KB instead of 8 KB, room
-- for twenty accounts' screens. A computer on an older version sends no list and is
-- stored with none. Re-running is harmless.
--
-- Paste whole in the SQL editor, TEST project first.

begin;

alter table public.device_sync_health add column if not exists signed_in jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'device_sync_health_signed_in_check') then
    alter table public.device_sync_health add constraint device_sync_health_signed_in_check
      check (jsonb_typeof(signed_in) = 'array' and jsonb_array_length(signed_in) <= 20);
  end if;
end;
$$;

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
            if jsonb_typeof(screen) = 'string' and (screen #>> '{}') ~ '^[a-z0-9-]{1,60}
      end if;
    end loop;
  end if;

  insert into public.device_sync_health (
    device_id, factory_id, label, waiting, stuck, stale, oldest_waiting_since, sample, dead_letters, unsent_marks, signed_in, reported_at
  ) values (
    account.device_id, account.factory_id, account.label, v_waiting, v_stuck, v_stale, v_oldest, v_sample, v_dead, v_unsent, v_signed_in, now()
  )
  on conflict (device_id) do update set
    factory_id = excluded.factory_id, label = excluded.label, waiting = excluded.waiting, stuck = excluded.stuck,
    stale = excluded.stale, oldest_waiting_since = excluded.oldest_waiting_since, sample = excluded.sample,
    dead_letters = excluded.dead_letters, unsent_marks = excluded.unsent_marks,
    signed_in = excluded.signed_in, reported_at = excluded.reported_at;

  return jsonb_build_object('accepted', true);
end;
$$;

commit;
 then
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
    device_id, factory_id, label, waiting, stuck, stale, oldest_waiting_since, sample, dead_letters, unsent_marks, signed_in, reported_at
  ) values (
    account.device_id, account.factory_id, account.label, v_waiting, v_stuck, v_stale, v_oldest, v_sample, v_dead, v_unsent, v_signed_in, now()
  )
  on conflict (device_id) do update set
    factory_id = excluded.factory_id, label = excluded.label, waiting = excluded.waiting, stuck = excluded.stuck,
    stale = excluded.stale, oldest_waiting_since = excluded.oldest_waiting_since, sample = excluded.sample,
    dead_letters = excluded.dead_letters, unsent_marks = excluded.unsent_marks,
    signed_in = excluded.signed_in, reported_at = excluded.reported_at;

  return jsonb_build_object('accepted', true);
end;
$$;

commit;
