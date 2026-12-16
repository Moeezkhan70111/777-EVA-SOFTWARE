-- 062: screens hidden on each computer, set from PC1 (owner, 16 Dec 2026).
--
-- The Profile page's Computers tab on PC1 can hide any page on any computer of the factory. The
-- computer follows its own list: the page leaves its sidebar and Home, and is refused if opened
-- another way, for every account there, administrators too. Dashboard and Profile cannot be hidden
-- (the app never offers them), so nobody is locked out of the place this is changed from.
--
-- WHO MAY CHANGE IT. One computer per factory, named in screen_policy_controllers by the owner in the
-- SQL editor (this file names none). set_device_hidden_screens refuses every other computer, whoever
-- is signed in on it. Hiding a page is a view setting, not a permission: what an account may do is
-- still decided where it always was.
--
-- WHO MAY READ IT. Enrolled computers of the same factory, as device_sync_health (014): each computer
-- reads its own list, and PC1 reads every list to show it.
--
-- HISTORY. Every change is kept in device_screen_policy_events, append-only.
--
-- Requires 006 (the claim) and 014. Paste whole in the SQL editor, TEST project first. Contains revoke.

begin;

create table if not exists public.screen_policy_controllers (
  factory_id text primary key references public.factories (id),
  controller_device_id text not null check (btrim(controller_device_id) <> ''),
  set_at timestamptz not null default now()
);
alter table public.screen_policy_controllers enable row level security;
revoke all on table public.screen_policy_controllers from public, anon, authenticated;
grant select on table public.screen_policy_controllers to authenticated;

drop policy if exists device_reads_screen_controller on public.screen_policy_controllers;
create policy device_reads_screen_controller on public.screen_policy_controllers
for select to authenticated
using (public.is_enrolled_device() and factory_id = public.current_factory_id());

create table if not exists public.device_screen_policies (
  device_id text primary key check (btrim(device_id) <> ''),
  factory_id text not null references public.factories (id),
  -- Route ids such as "manual-production", at most one hundred.
  hidden_screens jsonb not null default '[]'::jsonb
    check (jsonb_typeof(hidden_screens) = 'array' and jsonb_array_length(hidden_screens) <= 100),
  changed_by_device text not null,
  changed_at timestamptz not null default now(),
  version bigint not null default 1 check (version >= 1)
);
alter table public.device_screen_policies enable row level security;
revoke all on table public.device_screen_policies from public, anon, authenticated;
grant select on table public.device_screen_policies to authenticated;

drop policy if exists device_reads_screen_policies on public.device_screen_policies;
create policy device_reads_screen_policies on public.device_screen_policies
for select to authenticated
using (public.is_enrolled_device() and factory_id = public.current_factory_id());

create table if not exists public.device_screen_policy_events (
  seq bigint generated always as identity primary key,
  device_id text not null,
  factory_id text not null,
  hidden_screens jsonb not null,
  changed_by_device text not null,
  logged_at timestamptz not null default now()
);
alter table public.device_screen_policy_events enable row level security;
revoke all on table public.device_screen_policy_events from public, anon, authenticated;

create or replace function public.refuse_screen_policy_event_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'device_screen_policy_events is append-only';
end;
$$;

drop trigger if exists trg_screen_policy_events_immutable on public.device_screen_policy_events;
create trigger trg_screen_policy_events_immutable
before update or delete on public.device_screen_policy_events
for each row execute procedure public.refuse_screen_policy_event_change();

-- Replaces one computer's whole list. The caller proves it is itself (the claim) and must be its
-- factory's controller; the target must be an enrolled computer of the same factory.
create or replace function public.set_device_hidden_screens(p_epoch bigint, p_holder uuid, p_device_id text, p_screens jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  account public.device_accounts%rowtype;
  controller text;
  screens jsonb;
  item jsonb;
  stored bigint;
begin
  account := public.claim_is_current(p_epoch, p_holder);

  select c.controller_device_id into controller from public.screen_policy_controllers c where c.factory_id = account.factory_id;
  if controller is null or controller <> account.device_id then
    return jsonb_build_object('accepted', false, 'reason', 'NOT_CONTROLLER');
  end if;
  if not exists (select 1 from public.device_accounts d where d.device_id = p_device_id and d.factory_id = account.factory_id) then
    return jsonb_build_object('accepted', false, 'reason', 'UNKNOWN_DEVICE');
  end if;
  if jsonb_typeof(p_screens) is distinct from 'array' or jsonb_array_length(p_screens) > 100 then
    return jsonb_build_object('accepted', false, 'reason', 'SCREENS_UNREADABLE');
  end if;
  for item in select * from jsonb_array_elements(p_screens) loop
    if jsonb_typeof(item) <> 'string' or (item #>> '{}') !~ '^[a-z0-9-]{1,60}$' then
      return jsonb_build_object('accepted', false, 'reason', 'SCREENS_UNREADABLE');
    end if;
  end loop;
  select coalesce(jsonb_agg(distinct value order by value), '[]'::jsonb) into screens from jsonb_array_elements_text(p_screens);

  insert into public.device_screen_policies (device_id, factory_id, hidden_screens, changed_by_device)
  values (p_device_id, account.factory_id, screens, account.device_id)
  on conflict (device_id) do update set
    hidden_screens = excluded.hidden_screens, changed_by_device = excluded.changed_by_device,
    changed_at = now(), version = public.device_screen_policies.version + 1
  returning version into stored;

  insert into public.device_screen_policy_events (device_id, factory_id, hidden_screens, changed_by_device)
  values (p_device_id, account.factory_id, screens, account.device_id);

  return jsonb_build_object('accepted', true, 'version', stored);
end;
$$;

revoke all on function public.refuse_screen_policy_event_change() from public, anon, authenticated;
revoke all on function public.set_device_hidden_screens(bigint, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.set_device_hidden_screens(bigint, uuid, text, jsonb) to authenticated;

commit;

-- THEN, once, the owner names PC1 (its device id is in Settings → Cloud on PC1):
--   insert into public.screen_policy_controllers (factory_id, controller_device_id)
--   select factory_id, device_id from public.device_accounts where device_id = '<PC1 device id>'
--   on conflict (factory_id) do update set controller_device_id = excluded.controller_device_id, set_at = now();
