-- 047: a person holds any number of roles, and a permission version says when their access changed
-- (docs/57 §4.2, F3; docs/58 Stage 2). Built on 020–025, which stay as written.
--
-- MANY ROLES. person_roles (person, role) replaces people.role_code as the record of who holds what. Filled here from
-- people.role_code; role_code is kept and never written again (docs/58 U6), so old snapshots stay readable. The PERSON
-- snapshot gains roleCodes (every role held) and permissionVersion; its old roleCode field now names the first of the
-- roles held, so a build that reads one role sees one the person really holds, and never more access than they have.
--
-- THE PERMISSION VERSION. people.permission_version rises whenever the person's EFFECTIVE permissions change: a role
-- added or removed, extras changed, the admin flag, the status, and an edit to the screens of any role they hold. It is
-- separate from people.revision, which also rises on password changes. A queued change is stamped with it (Stage 3), so
-- the cloud can tell a write made after access was removed on an offline computer (docs/57 §10.2).
--
-- DOTTED CODES. stock.upper.view and stock.dana.view (local 0.4.x) are real permission codes, but 020's check accepted
-- only [a-z0-9-]: a role holding them could not move up. The check now accepts a dot after the first character.
--
-- is_system marks the automatic system actor (053). Added here so the access functions of 048 can refuse to treat it
-- as a person.
--
-- Nothing reads person_roles to decide a write yet: computer leases still decide (docs/57 §14). Re-running is harmless.

begin;

-- ── Codes with a dot ──

create or replace function public.account_permissions_ok(p_permissions text[]) returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_permissions is not null
     and cardinality(p_permissions) <= 100
     and not exists (select 1 from unnest(p_permissions) code where code is null or code !~ '^[a-z0-9][a-z0-9.-]{0,63}$');
$$;

-- ── Many roles ──

create table if not exists public.person_roles (
  person_id text not null references public.people(id),
  role_code text not null references public.account_roles(role_code),
  assigned_by text,
  assigned_at timestamptz not null default now(),
  primary key (person_id, role_code)
);

create index if not exists idx_person_roles_role on public.person_roles(role_code);

alter table public.person_roles enable row level security;
revoke all on public.person_roles from anon, authenticated;

insert into public.person_roles (person_id, role_code, assigned_by, assigned_at)
select p.id, p.role_code, null, p.updated_at from public.people p where p.role_code is not null
on conflict do nothing;

alter table public.people add column if not exists permission_version bigint not null default 1;
alter table public.people add column if not exists is_system boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'people_permission_version_check') then
    alter table public.people add constraint people_permission_version_check check (permission_version >= 1);
  end if;
end $$;

-- Every role a person holds, in code order.
create or replace function public.person_role_codes(p_person_id text) returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(r.role_code order by r.role_code), '{}') from public.person_roles r where r.person_id = p_person_id;
$$;

-- What the person may open: every held (live) role's screens, and their extras. An admin holds everything, which the
-- callers decide from is_admin; this is the list itself.
create or replace function public.person_effective_permissions(p_person_id text) returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct code order by code), '{}') from (
    select unnest(ar.permissions) as code
      from public.person_roles pr join public.account_roles ar on ar.role_code = pr.role_code and not ar.deleted
     where pr.person_id = p_person_id
    union
    select unnest(p.extra_permissions) from public.people p where p.id = p_person_id
  ) codes;
$$;

-- 023's snapshot, with every role and the permission version. STABLE now: it reads person_roles.
create or replace function public.person_snapshot(p public.people) returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'personId', p.id,
    'revision', p.revision,
    'email', p.email,
    'displayName', p.display_name,
    'status', p.status,
    'isAdmin', p.is_admin,
    'roleCode', (select min(r.role_code) from public.person_roles r where r.person_id = p.id),
    'roleCodes', to_jsonb(public.person_role_codes(p.id)),
    'extraPermissions', to_jsonb(p.extra_permissions),
    'jobRole', p.job_role,
    'authorityLevel', p.authority_level,
    'credentialVersion', p.credential_version,
    'permissionVersion', p.permission_version,
    'isSystem', p.is_system,
    'suggestedAccess', case when p.status = 'PENDING' then p.suggested_access else null end
  );
$$;

-- ── The permission version rises with the access ──

-- On the person's own row: the admin flag, the status or the extras changed.
create or replace function public.raise_permission_version() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_admin is distinct from old.is_admin
     or new.status is distinct from old.status
     or (select coalesce(array_agg(x order by x), '{}') from unnest(new.extra_permissions) x)
        is distinct from (select coalesce(array_agg(x order by x), '{}') from unnest(old.extra_permissions) x) then
    new.permission_version := old.permission_version + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_people_permission_version on public.people;
create trigger trg_people_permission_version
before update on public.people
for each row execute procedure public.raise_permission_version();

-- A role's screens changed, or the role was deleted: everyone holding it has new access. Their revision rises too, so
-- every computer learns the new permission version through PERSON.
create or replace function public.raise_holders_permission_version() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted is distinct from old.deleted
     or (select coalesce(array_agg(x order by x), '{}') from unnest(new.permissions) x)
        is distinct from (select coalesce(array_agg(x order by x), '{}') from unnest(old.permissions) x) then
    update public.people
       set permission_version = permission_version + 1,
           revision = revision + 1,
           changed_by_device = new.changed_by_device,
           updated_at = now()
     where id in (select person_id from public.person_roles where role_code = new.role_code);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_account_roles_holders_version on public.account_roles;
create trigger trg_account_roles_holders_version
after update on public.account_roles
for each row execute procedure public.raise_holders_permission_version();

-- ── Who may call what ──

revoke all on function public.person_role_codes(text) from public, anon, authenticated;
revoke all on function public.person_effective_permissions(text) from public, anon, authenticated;
revoke all on function public.person_snapshot(public.people) from public, anon, authenticated;
revoke all on function public.raise_permission_version() from public, anon, authenticated;
revoke all on function public.raise_holders_permission_version() from public, anon, authenticated;
revoke all on function public.account_permissions_ok(text[]) from public, anon, authenticated;

commit;
