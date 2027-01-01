-- 071: sites. The showroom is the factory's child site (owner, 17 Dec 2026; docs/65).
--
-- Every computer belongs to a site, FACTORY or SHOWROOM. A computer with no row in device_sites is a
-- FACTORY computer, so every computer and record that exists today stays factory without being
-- rewritten. Phase 1 only records the site; nothing reads it yet but the Computers tab.
--
-- WHO MAY CHANGE IT. The factory's controller (screen_policy_controllers, from 062): PC1 today.
-- set_device_site refuses every other computer, whoever is signed in on it. The controller itself
-- stays a factory computer, and a computer holding any lease must give its work away first, so a
-- showroom computer never holds factory work.
--
-- WHO MAY READ IT. Enrolled computers of the same factory, as 062.
--
-- HISTORY. Every change is kept in device_site_events, append-only.
--
-- Requires 006, 011 and 062. Paste whole in the SQL editor, TEST project first. Contains revoke.

begin;

create table if not exists public.factory_sites (
  factory_id text not null references public.factories (id),
  site_id text not null check (site_id ~ '^[A-Z][A-Z0-9_]{1,29}$'),
  kind text not null check (kind in ('FACTORY', 'SHOWROOM')),
  name text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now(),
  primary key (factory_id, site_id)
);
alter table public.factory_sites enable row level security;
revoke all on table public.factory_sites from public, anon, authenticated;
grant select on table public.factory_sites to authenticated;

drop policy if exists device_reads_factory_sites on public.factory_sites;
create policy device_reads_factory_sites on public.factory_sites
for select to authenticated
using (public.is_enrolled_device() and factory_id = public.current_factory_id());

insert into public.factory_sites (factory_id, site_id, kind, name)
select f.id, s.site_id, s.kind, s.name
  from public.factories f
 cross join (values ('FACTORY', 'FACTORY', 'Factory'), ('SHOWROOM', 'SHOWROOM', 'Showroom')) as s (site_id, kind, name)
on conflict (factory_id, site_id) do nothing;

create table if not exists public.device_sites (
  device_id text primary key check (btrim(device_id) <> ''),
  factory_id text not null,
  site_id text not null,
  changed_by_device text not null,
  changed_at timestamptz not null default now(),
  version bigint not null default 1 check (version >= 1),
  foreign key (factory_id, site_id) references public.factory_sites (factory_id, site_id)
);
alter table public.device_sites enable row level security;
revoke all on table public.device_sites from public, anon, authenticated;
grant select on table public.device_sites to authenticated;

drop policy if exists device_reads_device_sites on public.device_sites;
create policy device_reads_device_sites on public.device_sites
for select to authenticated
using (public.is_enrolled_device() and factory_id = public.current_factory_id());

create table if not exists public.device_site_events (
  seq bigint generated always as identity primary key,
  device_id text not null,
  factory_id text not null,
  site_id text not null,
  changed_by_device text not null,
  logged_at timestamptz not null default now()
);
alter table public.device_site_events enable row level security;
revoke all on table public.device_site_events from public, anon, authenticated;

create or replace function public.refuse_device_site_event_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'device_site_events is append-only';
end;
$$;

drop trigger if exists trg_device_site_events_immutable on public.device_site_events;
create trigger trg_device_site_events_immutable
before update or delete on public.device_site_events
for each row execute procedure public.refuse_device_site_event_change();

-- The caller's site: FACTORY when none was set, null when the caller is not an enrolled computer.
-- Phase 6's policies ask it; nothing does in phase 1.
create or replace function public.current_site_id() returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(s.site_id, 'FACTORY')
    from public.device_accounts d
    left join public.device_sites s on s.device_id = d.device_id and s.factory_id = d.factory_id
   where d.auth_user_id = auth.uid()
     and d.is_active
     and d.revoked_at is null
   limit 1;
$$;

-- Sets one computer's site. The caller proves it is itself (the claim) and must be its factory's
-- controller; the target must be a computer of the same factory.
create or replace function public.set_device_site(p_epoch bigint, p_holder uuid, p_device_id text, p_site_id text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  account public.device_accounts%rowtype;
  controller text;
  site_kind text;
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
  select s.kind into site_kind from public.factory_sites s where s.factory_id = account.factory_id and s.site_id = p_site_id;
  if site_kind is null then
    return jsonb_build_object('accepted', false, 'reason', 'UNKNOWN_SITE');
  end if;
  if site_kind <> 'FACTORY' and p_device_id = controller then
    return jsonb_build_object('accepted', false, 'reason', 'CONTROLLER_STAYS_FACTORY');
  end if;
  if site_kind <> 'FACTORY' and exists (select 1 from public.domain_leases l where l.holder_device_id = p_device_id) then
    return jsonb_build_object('accepted', false, 'reason', 'HOLDS_FACTORY_WORK');
  end if;

  insert into public.device_sites (device_id, factory_id, site_id, changed_by_device)
  values (p_device_id, account.factory_id, p_site_id, account.device_id)
  on conflict (device_id) do update set
    site_id = excluded.site_id, changed_by_device = excluded.changed_by_device,
    changed_at = now(), version = public.device_sites.version + 1
  returning version into stored;

  insert into public.device_site_events (device_id, factory_id, site_id, changed_by_device)
  values (p_device_id, account.factory_id, p_site_id, account.device_id);

  return jsonb_build_object('accepted', true, 'version', stored);
end;
$$;

revoke all on function public.refuse_device_site_event_change() from public, anon, authenticated;
revoke all on function public.current_site_id() from public, anon, authenticated;
grant execute on function public.current_site_id() to authenticated;
revoke all on function public.set_device_site(bigint, uuid, text, text) from public, anon, authenticated;
grant execute on function public.set_device_site(bigint, uuid, text, text) to authenticated;

commit;
