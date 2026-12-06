-- 054: the write path's foundation (docs/57 §6.1, §13, §14; docs/58 Stage 3; docs/62 Stage 3a). Built on 011 and
-- 047-053, which stay as written.
--
-- WHAT THIS ADDS, and what it does not.
--   * accepted_changes        one row per change the cloud accepted, keyed by the change id the computer made when the
--                             person saved. A retry of an accepted change (app killed mid-push, lost reply) finds its
--                             row and gets back the FIRST answer, word for word. Append-only.
--   * record_conflicts        one row per change the cloud refused (revision conflict, not permitted, bad signature, a
--                             taken name), with both bodies. Append-only: never edited, never deleted.
--   * record_conflict_resolutions   how a conflict was settled (redone on the latest, or dropped), at most once per
--                             conflict. Append-only. A conflict is open while it has no row here.
--   * accept_change_once(), record_conflict_once()   the two writes, each idempotent by change id. Owner-only: no
--                             client role may call them. push_record (Stage 3b) will call them inside its transaction.
--   * domain_leases.mode      LEASE or PERSON. Every domain is LEASE, and nothing here sets PERSON.
-- It does NOT change any push, current_leases(), lease_holds() or who may write. Leases still decide. No function
-- reads accepted_changes, record_conflicts or mode yet, apart from the two helpers.
--
-- WHY THE HELPERS RETURN THE STORED ANSWER. "Same change id" must mean "same answer", or a retry after a lost reply
-- looks like a second change: it would be a conflict with itself. The first accepted answer is kept whole (result) and
-- returned to every retry with duplicate = true. A change id reused for a DIFFERENT record is never an honest retry:
-- it is refused (CHANGE_ID_REUSED), never answered with another record's result.
--
-- A CHANGE IS EITHER ACCEPTED OR REFUSED, NEVER BOTH. Each helper refuses a change id the other table already holds.
--
-- Paste whole in the SQL editor, TEST project only (docs/58 §7). Contains revoke, which the MCP tools refuse.

begin;

-- ── Every domain says how it is written: by its lease holder (today) or by people (docs/57 §14) ──

alter table public.domain_leases add column if not exists mode text not null default 'LEASE';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'domain_leases_mode_check') then
    alter table public.domain_leases add constraint domain_leases_mode_check check (mode in ('LEASE', 'PERSON'));
  end if;
end;
$$;

-- ── Changes the cloud accepted ──

create table if not exists public.accepted_changes (
  change_id text primary key check (change_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  aggregate_type text not null references public.sync_aggregate_types (aggregate_type),
  record_id text not null check (btrim(record_id) <> ''),
  revision bigint not null check (revision > 0),
  device_id text not null check (btrim(device_id) <> ''),
  -- Null for a change made under a lease, which names a computer and no person.
  person_id text references public.people (id),
  permission_version bigint check (permission_version is null or permission_version >= 1),
  -- The answer the first push got. Every retry gets exactly this back.
  result jsonb not null check (jsonb_typeof(result) = 'object'),
  accepted_at timestamptz not null default now(),
  unique (aggregate_type, record_id, revision)
);

alter table public.accepted_changes enable row level security;
revoke all on table public.accepted_changes from public, anon, authenticated;

-- ── Changes the cloud refused, kept with both bodies (docs/57 §6.1, §10.2) ──

create table if not exists public.record_conflicts (
  id bigint generated always as identity primary key,
  change_id text not null unique check (change_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  aggregate_type text not null references public.sync_aggregate_types (aggregate_type),
  record_id text not null check (btrim(record_id) <> ''),
  reason text not null check (reason in ('REVISION_CONFLICT', 'NOT_PERMITTED', 'BAD_SIGNATURE', 'NAME_TAKEN')),
  -- The revision the change started from (0 for a new record), and the one the cloud held when it refused.
  base_revision bigint not null check (base_revision >= 0),
  current_revision bigint check (current_revision is null or current_revision >= 0),
  attempted_body jsonb not null,
  current_body jsonb,
  -- Who made it, through which computer, under which permission version. Null person: a lease-era change.
  person_id text references public.people (id),
  device_id text not null check (btrim(device_id) <> ''),
  permission_version bigint check (permission_version is null or permission_version >= 1),
  detail text check (detail is null or length(detail) <= 500),
  detected_at timestamptz not null default now()
);

create index if not exists idx_record_conflicts_person on public.record_conflicts (person_id, id);
create index if not exists idx_record_conflicts_record on public.record_conflicts (aggregate_type, record_id);

alter table public.record_conflicts enable row level security;
revoke all on table public.record_conflicts from public, anon, authenticated;

create table if not exists public.record_conflict_resolutions (
  conflict_id bigint primary key references public.record_conflicts (id),
  outcome text not null check (outcome in ('REDONE', 'DROPPED')),
  resolved_by_person text not null references public.people (id),
  -- REDONE: the change id of the new change made on the latest revision.
  redo_change_id text check (redo_change_id is null or redo_change_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  note text check (note is null or length(note) <= 500),
  resolved_at timestamptz not null default now(),
  check ((outcome = 'REDONE') = (redo_change_id is not null))
);

alter table public.record_conflict_resolutions enable row level security;
revoke all on table public.record_conflict_resolutions from public, anon, authenticated;

-- ── Append-only, all three ──

create or replace function public.refuse_write_path_history_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name;
end;
$$;

drop trigger if exists trg_accepted_changes_immutable on public.accepted_changes;
create trigger trg_accepted_changes_immutable
before update or delete on public.accepted_changes
for each row execute procedure public.refuse_write_path_history_change();

drop trigger if exists trg_accepted_changes_no_truncate on public.accepted_changes;
create trigger trg_accepted_changes_no_truncate
before truncate on public.accepted_changes
for each statement execute procedure public.refuse_write_path_history_change();

drop trigger if exists trg_record_conflicts_immutable on public.record_conflicts;
create trigger trg_record_conflicts_immutable
before update or delete on public.record_conflicts
for each row execute procedure public.refuse_write_path_history_change();

drop trigger if exists trg_record_conflicts_no_truncate on public.record_conflicts;
create trigger trg_record_conflicts_no_truncate
before truncate on public.record_conflicts
for each statement execute procedure public.refuse_write_path_history_change();

drop trigger if exists trg_record_conflict_resolutions_immutable on public.record_conflict_resolutions;
create trigger trg_record_conflict_resolutions_immutable
before update or delete on public.record_conflict_resolutions
for each row execute procedure public.refuse_write_path_history_change();

drop trigger if exists trg_record_conflict_resolutions_no_truncate on public.record_conflict_resolutions;
create trigger trg_record_conflict_resolutions_no_truncate
before truncate on public.record_conflict_resolutions
for each statement execute procedure public.refuse_write_path_history_change();

-- ── Accepting a change, once ──

-- Returns the stored answer with duplicate = false the first time and true on every retry. Refuses a change id that
-- names another record, or that was already refused. A retry's own p_revision and p_result are ignored: the first
-- answer stands. Concurrent retries of one change: the second waits
-- for the first's insert, finds it, and returns the same answer.
create or replace function public.accept_change_once(
  p_change_id text,
  p_aggregate_type text,
  p_record_id text,
  p_revision bigint,
  p_device_id text,
  p_person_id text,
  p_permission_version bigint,
  p_result jsonb
) returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  stored public.accepted_changes;
  inserted boolean;
begin
  if exists (select 1 from public.record_conflicts where change_id = p_change_id) then
    raise exception 'CHANGE_ALREADY_REFUSED: change % was refused and kept as a conflict', p_change_id;
  end if;

  insert into public.accepted_changes (change_id, aggregate_type, record_id, revision, device_id, person_id, permission_version, result)
  values (p_change_id, p_aggregate_type, p_record_id, p_revision, p_device_id, p_person_id, p_permission_version, p_result)
  on conflict (change_id) do nothing;
  inserted := found;

  select * into stored from public.accepted_changes where change_id = p_change_id;
  if stored.aggregate_type <> p_aggregate_type or stored.record_id <> p_record_id then
    raise exception 'CHANGE_ID_REUSED: change % belongs to another record', p_change_id;
  end if;

  return stored.result || jsonb_build_object('changeId', stored.change_id, 'revision', stored.revision, 'duplicate', not inserted);
end;
$$;

-- ── Keeping a refused change, once ──

-- Returns the conflict's id with duplicate = false the first time and true on every retry: a refused change pushed
-- again is not a second conflict. Refuses a change id that was accepted, or that names another record.
create or replace function public.record_conflict_once(
  p_change_id text,
  p_aggregate_type text,
  p_record_id text,
  p_reason text,
  p_base_revision bigint,
  p_current_revision bigint,
  p_attempted_body jsonb,
  p_current_body jsonb,
  p_person_id text,
  p_device_id text,
  p_permission_version bigint,
  p_detail text
) returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  stored public.record_conflicts;
  inserted boolean;
begin
  if exists (select 1 from public.accepted_changes where change_id = p_change_id) then
    raise exception 'CHANGE_ALREADY_ACCEPTED: change % was accepted and cannot become a conflict', p_change_id;
  end if;

  insert into public.record_conflicts (change_id, aggregate_type, record_id, reason, base_revision, current_revision,
                                       attempted_body, current_body, person_id, device_id, permission_version, detail)
  values (p_change_id, p_aggregate_type, p_record_id, p_reason, p_base_revision, p_current_revision,
          p_attempted_body, p_current_body, p_person_id, p_device_id, p_permission_version, p_detail)
  on conflict (change_id) do nothing;
  inserted := found;

  select * into stored from public.record_conflicts where change_id = p_change_id;
  if stored.aggregate_type <> p_aggregate_type or stored.record_id <> p_record_id then
    raise exception 'CHANGE_ID_REUSED: change % belongs to another record', p_change_id;
  end if;

  return jsonb_build_object('conflictId', stored.id, 'reason', stored.reason, 'duplicate', not inserted);
end;
$$;

-- ── Nobody but the owner, and the functions Stage 3b adds, may call these ──

revoke all on function public.refuse_write_path_history_change() from public, anon, authenticated;
revoke all on function public.accept_change_once(text, text, text, bigint, text, text, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.record_conflict_once(text, text, text, text, bigint, bigint, jsonb, jsonb, text, text, bigint, text) from public, anon, authenticated;

commit;

-- PROVED BY checks/C1_after_054.sql in the Stage 3a TEST package: the three tables exist with RLS and no client
-- grants, the helpers are callable by no client role, every domain is LEASE, and the lease count is unchanged.
