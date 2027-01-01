-- Stock Transfers between the factory and the showroom reach the cloud (docs/65 phase 3, local 145).
--
-- THE MOVEMENTS ARE THE RECORD. A transfer's cartons move by TRANSFER_OUT and TRANSFER_IN movements, stored with every
-- other carton movement in carton_stock_events and sent down as CARTON_STOCK_EVENT (log_carton_stock_event_insert).
-- Each names its transfer, line, step, direction and revision. Only the sender's document travels besides, as a leased
-- record: STOCK_TRANSFER (the factory's, CARTON_STOCK) or STOCK_RETURN (the showroom's, SHOWROOM_STOCK).
--
-- EACH STEP HAS ONE WRITER (@erp/domain writerSite): the sender sends, edits (REVERSE then SEND at the next revision)
-- and cancels, the receiver receives (RECEIVE, EXTRA), and the factory settles a short (SETTLE). The factory writes
-- under CARTON_STOCK, the showroom under the new SHOWROOM_STOCK lease. A showroom movement is pushed through the same
-- push_carton_stock_event: the lease it is checked against is worked out from its step and direction.
--
-- EACH TRANSFER'S STEPS ARE KEPT IN ORDER (stock_transfer_states, @erp/domain transferOrderProblem, the same rule in
-- words). Whichever reaches the cloud first stands: a receipt of a revision since edited or cancelled is refused
-- (STALE_REVISION, TRANSFER_CLOSED), and so is an edit or cancel once a receipt is here (ALREADY_RECEIVED).
--
-- Requires 026, 027 and 071. No revoke on replaced functions: create or replace keeps their grants. TEST project first.

begin;

-- ── The showroom's lease ────────────────────────────────────────────────────────────────────────────────────────────
insert into public.lease_domains (domain, note) values
  ('SHOWROOM_STOCK', 'The showroom''s carton steps (072, docs/65): receiving a transfer, and sending cartons back. One showroom computer holds it.')
on conflict (domain) do nothing;

-- A new holder must first have every carton movement there is: the showroom's figure stands on the factory's sends.
insert into public.domain_leases (domain, barrier_seq)
select 'SHOWROOM_STOCK', coalesce(max(l.seq), 0)
  from public.sync_event_log l
 where l.aggregate_type in ('CARTON_STOCK_EVENT', 'STOCK_TRANSFER', 'STOCK_RETURN')
on conflict (domain) do nothing;

insert into public.sync_aggregate_types (aggregate_type, factory_scoped, note) values
  ('STOCK_TRANSFER', false, 'A Stock Transfer the factory sent to the showroom, with its lines (072, docs/65): the sender''s document. Its cartons move by CARTON_STOCK_EVENT.'),
  ('STOCK_RETURN', false, 'Cartons the showroom sent back to the factory, with its lines (072, docs/65): the sender''s document, under SHOWROOM_STOCK.')
on conflict (aggregate_type) do nothing;

insert into public.leased_record_types (aggregate_type, lease_domain) values
  ('STOCK_TRANSFER', 'CARTON_STOCK'),
  ('STOCK_RETURN', 'SHOWROOM_STOCK')
on conflict (aggregate_type) do nothing;

-- ── Transfer movements in carton_stock_events ───────────────────────────────────────────────────────────────────────
alter table public.carton_stock_events add column if not exists transfer_id text;
alter table public.carton_stock_events add column if not exists transfer_line_id text;
alter table public.carton_stock_events add column if not exists transfer_step text;
alter table public.carton_stock_events add column if not exists transfer_direction text;
alter table public.carton_stock_events add column if not exists transfer_revision integer;

alter table public.carton_stock_events drop constraint if exists carton_stock_events_event_type_check;
alter table public.carton_stock_events add constraint carton_stock_events_event_type_check
  check (event_type in ('MANUAL_PRODUCE', 'GATEPASS_ISSUE', 'GATEPASS_CANCEL', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT', 'B_ADJUST_IN', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'B_BILL_RETURN',
                        'TRANSFER_OUT', 'TRANSFER_IN'));

alter table public.carton_stock_events drop constraint if exists carton_stock_events_check;
alter table public.carton_stock_events add constraint carton_stock_events_check
  check (balance_delta = case when event_type in ('GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'TRANSFER_OUT') then -quantity else quantity end);

alter table public.carton_stock_events drop constraint if exists carton_stock_events_location_type_check;
alter table public.carton_stock_events add constraint carton_stock_events_location_type_check
  check (location_type in ('WAREHOUSE', 'SHOWROOM', 'TRANSIT'));

-- A transfer's movement names all of its transfer. Every other movement is in the store and names none.
alter table public.carton_stock_events drop constraint if exists carton_stock_events_transfer_named;
alter table public.carton_stock_events add constraint carton_stock_events_transfer_named
  check (
    (event_type in ('TRANSFER_OUT', 'TRANSFER_IN')
      and transfer_id is not null and transfer_line_id is not null
      and transfer_step in ('SEND', 'REVERSE', 'CANCEL', 'RECEIVE', 'EXTRA', 'SETTLE')
      and transfer_direction in ('TO_SHOWROOM', 'TO_FACTORY')
      and transfer_revision >= 1)
    or (event_type not in ('TRANSFER_OUT', 'TRANSFER_IN')
      and location_type = 'WAREHOUSE'
      and transfer_id is null and transfer_line_id is null and transfer_step is null
      and transfer_direction is null and transfer_revision is null)
  );

create index if not exists idx_carton_stock_events_transfer on public.carton_stock_events (transfer_id);
-- A line's step moves each place once: a resend can never move it twice.
create unique index if not exists idx_carton_stock_events_transfer_step_once
  on public.carton_stock_events (transfer_line_id, transfer_step, location_type) where transfer_line_id is not null;

-- ── Each transfer's steps in order ──────────────────────────────────────────────────────────────────────────────────
create table if not exists public.stock_transfer_states (
  transfer_id text primary key,
  direction text not null check (direction in ('TO_SHOWROOM', 'TO_FACTORY')),
  revision integer not null check (revision >= 1),
  status text not null check (status in ('SENT', 'REVERSED', 'RECEIVED', 'CANCELLED')),
  updated_at timestamptz not null default now()
);
alter table public.stock_transfer_states enable row level security;
revoke all on table public.stock_transfer_states from public, anon, authenticated;

-- The lease a movement is written under: the showroom's for its own steps, the factory's carton lease for every other.
create or replace function public.carton_movement_lease(item jsonb) returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when (item->>'transfer_direction' = 'TO_SHOWROOM' and item->>'transfer_step' in ('RECEIVE', 'EXTRA'))
      or (item->>'transfer_direction' = 'TO_FACTORY' and item->>'transfer_step' in ('SEND', 'REVERSE', 'CANCEL'))
    then 'SHOWROOM_STOCK'
    else 'CARTON_STOCK'
  end;
$$;

-- The state after a step of a revision, or the problem with it. The rule of @erp/domain transferOrderProblem.
create or replace function public.transfer_step_problem(p_state public.stock_transfer_states, p_step text, p_revision integer)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_state.transfer_id is null then
    return case when p_step = 'SEND' then null else 'UNKNOWN_TRANSFER' end;
  end if;
  if p_revision < p_state.revision then return 'STALE_REVISION'; end if;
  if p_step = 'SEND' then
    if p_state.status in ('RECEIVED', 'CANCELLED') then return 'TRANSFER_CLOSED'; end if;
    if p_revision = p_state.revision and p_state.status <> 'SENT' then return 'STALE_REVISION'; end if;
    if p_revision > p_state.revision and p_state.status <> 'REVERSED' then return 'STALE_REVISION'; end if;
    return null;
  end if;
  if p_revision <> p_state.revision then return 'STALE_REVISION'; end if;
  if (p_step = 'REVERSE' and p_state.status in ('SENT', 'REVERSED'))
     or (p_step = 'CANCEL' and p_state.status in ('SENT', 'CANCELLED'))
     or (p_step in ('RECEIVE', 'EXTRA') and p_state.status in ('SENT', 'RECEIVED'))
     or (p_step = 'SETTLE' and p_state.status = 'RECEIVED') then
    return null;
  end if;
  return case when p_state.status = 'RECEIVED' then 'ALREADY_RECEIVED' else 'TRANSFER_CLOSED' end;
end;
$$;

-- Records a step that was accepted: the transfer's state after it.
create or replace function public.keep_transfer_step(item jsonb) returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status text := case item->>'transfer_step'
    when 'SEND' then 'SENT' when 'REVERSE' then 'REVERSED' when 'CANCEL' then 'CANCELLED' else 'RECEIVED' end;
begin
  insert into public.stock_transfer_states (transfer_id, direction, revision, status)
  values (item->>'transfer_id', item->>'transfer_direction', (item->>'transfer_revision')::integer, v_status)
  on conflict (transfer_id) do update
    set revision = excluded.revision, status = excluded.status, updated_at = now();
end;
$$;
revoke all on function public.keep_transfer_step(jsonb) from public, anon, authenticated;

-- ── The movement as sent: 027's checks, and a transfer's ────────────────────────────────────────────────────────────
create or replace function public.carton_stock_event_problem(item jsonb) returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_quantity integer;
  v_transfer boolean := item->>'event_type' in ('TRANSFER_OUT', 'TRANSFER_IN');
begin
  if item->>'id' is null or item->>'product_variant_id' is null
     or coalesce(item->>'event_type', '') not in ('MANUAL_PRODUCE', 'GATEPASS_ISSUE', 'GATEPASS_CANCEL', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT', 'B_ADJUST_IN', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'B_BILL_RETURN',
                                                 'TRANSFER_OUT', 'TRANSFER_IN')
     or char_length(btrim(coalesce(item->>'location_id', ''))) = 0
     or jsonb_typeof(item->'quantity') is distinct from 'number'
     or jsonb_typeof(item->'balance_delta') is distinct from 'number'
     or coalesce(item->>'quantity', '') !~ '^[1-9][0-9]{0,8}$'
     or coalesce(item->>'balance_delta', '') !~ '^-?[1-9][0-9]{0,8}$'
     or coalesce(item->>'created_at', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$'
     or coalesce(item->>'lease_epoch', '') !~ '^[0-9]{1,18}$' then
    return 'PAYLOAD_INCOMPLETE';
  end if;
  if v_transfer then
    if coalesce(item->>'location_type', '') not in ('WAREHOUSE', 'SHOWROOM', 'TRANSIT')
       or item->>'transfer_id' is null or item->>'transfer_line_id' is null
       or coalesce(item->>'transfer_step', '') not in ('SEND', 'REVERSE', 'CANCEL', 'RECEIVE', 'EXTRA', 'SETTLE')
       or coalesce(item->>'transfer_direction', '') not in ('TO_SHOWROOM', 'TO_FACTORY')
       or coalesce(item->>'transfer_revision', '') !~ '^[1-9][0-9]{0,8}$'
       or item->>'manual_production_entry_id' is not null or item->>'gatepass_id' is not null or item->>'sale_voucher_id' is not null then
      return 'PAYLOAD_INCOMPLETE';
    end if;
  elsif item->>'location_type' is distinct from 'WAREHOUSE'
     or item->>'transfer_id' is not null or item->>'transfer_step' is not null then
    return 'PAYLOAD_INCOMPLETE';
  end if;
  if item->>'event_type' in ('MANUAL_PRODUCE', 'MANUAL_PRODUCTION_VOID') and item->>'manual_production_entry_id' is null then
    return 'PAYLOAD_INCOMPLETE';
  end if;
  if item->>'event_type' in ('GATEPASS_ISSUE', 'GATEPASS_CANCEL') and (item->>'gatepass_id' is null or item->>'gatepass_line_id' is null) then
    return 'PAYLOAD_INCOMPLETE';
  end if;
  if item->>'event_type' in ('CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT', 'B_ADJUST_IN', 'B_ADJUST_OUT')
     and (char_length(btrim(coalesce(item->>'reason', ''))) = 0 or char_length(btrim(coalesce(item->>'created_by', ''))) = 0) then
    return 'PAYLOAD_INCOMPLETE';
  end if;
  if item->>'event_type' in ('B_BILL_ISSUE', 'B_BILL_RETURN') and char_length(btrim(coalesce(item->>'sale_voucher_id', ''))) = 0 then
    return 'PAYLOAD_INCOMPLETE';
  end if;
  v_quantity := (item->>'quantity')::integer;
  if (item->>'balance_delta')::integer
     <> (case when item->>'event_type' in ('GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'TRANSFER_OUT') then -v_quantity else v_quantity end) then
    return 'DELTA_DOES_NOT_MATCH';
  end if;
  return null;
end;
$$;

create or replace function public.push_carton_stock_event(p_epoch bigint, p_holder uuid, p_rows jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  account public.device_accounts%rowtype;
  item jsonb;
  problem text;
  existing public.carton_stock_events%rowtype;
  state public.stock_transfer_states%rowtype;
  outcomes jsonb := '[]'::jsonb;
  inserted int;
begin
  account := public.claim_is_current(p_epoch, p_holder);
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'ROWS_NOT_AN_ARRAY' using errcode = '22023';
  end if;

  for item in select * from jsonb_array_elements(p_rows) loop
    problem := public.carton_stock_event_problem(item);
    if problem is null and not public.lease_holds(public.carton_movement_lease(item), account.device_id, (item->>'lease_epoch')::bigint) then
      problem := 'NOT_LEASE_HOLDER';
    end if;
    if problem is not null then
      outcomes := outcomes || jsonb_build_object('id', item->>'id', 'outcome', 'REFUSED', 'reason', problem);
      continue;
    end if;

    select * into existing from public.carton_stock_events where id = item->>'id';
    if found then
      if existing.product_variant_id = item->>'product_variant_id'
         and existing.event_type = item->>'event_type'
         and existing.quantity = (item->>'quantity')::integer
         and existing.location_type = item->>'location_type'
         and existing.location_id = item->>'location_id'
         and existing.created_at = item->>'created_at' then
        outcomes := outcomes || jsonb_build_object('id', item->>'id', 'outcome', 'DUPLICATE');
      else
        outcomes := outcomes || jsonb_build_object('id', item->>'id', 'outcome', 'REFUSED', 'reason', 'IDENTITY_CONFLICT');
      end if;
      continue;
    end if;

    -- A transfer's step must follow the steps already here, under a lock on its transfer: two computers' steps of
    -- one transfer are judged one after the other.
    if item->>'transfer_id' is not null then
      perform pg_advisory_xact_lock(778, hashtext(item->>'transfer_id'));
      select * into state from public.stock_transfer_states where transfer_id = item->>'transfer_id';
      if not found then state := null; end if;
      if state.transfer_id is not null and state.direction <> item->>'transfer_direction' then
        problem := 'DIRECTION_CONFLICT';
      else
        problem := public.transfer_step_problem(state, item->>'transfer_step', (item->>'transfer_revision')::integer);
      end if;
      if problem is not null then
        outcomes := outcomes || jsonb_build_object('id', item->>'id', 'outcome', 'REFUSED', 'reason', problem);
        continue;
      end if;
    end if;

    -- ON CONFLICT with no target: a second void of one entry, a second cancel of one issued line, or a line's step
    -- moving one place twice, meets a unique key and is answered for, never raised.
    insert into public.carton_stock_events (
      id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id,
      created_by, created_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason, sale_voucher_id, origin_device_id,
      transfer_id, transfer_line_id, transfer_step, transfer_direction, transfer_revision
    ) values (
      item->>'id', item->>'product_variant_id', item->>'event_type', (item->>'quantity')::integer,
      (item->>'balance_delta')::integer, item->>'location_type', item->>'location_id', item->>'created_by',
      item->>'created_at', item->>'manual_production_entry_id', item->>'gatepass_id', item->>'gatepass_line_id',
      item->>'reason', item->>'sale_voucher_id', account.device_id,
      item->>'transfer_id', item->>'transfer_line_id', item->>'transfer_step', item->>'transfer_direction',
      (item->>'transfer_revision')::integer
    )
    on conflict do nothing;
    get diagnostics inserted = row_count;
    if inserted > 0 then
      if item->>'transfer_id' is not null then perform public.keep_transfer_step(item); end if;
      outcomes := outcomes || jsonb_build_object('id', item->>'id', 'outcome', 'INSERTED');
    else
      outcomes := outcomes || jsonb_build_object('id', item->>'id', 'outcome', 'REFUSED', 'reason', 'MOVEMENT_ALREADY_RECORDED');
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'epoch', account.claim_epoch, 'results', outcomes);
end;
$$;

-- Sent down with its transfer, as every receiver's reader (@erp/data readCartonStockEventPayload) reads it.
create or replace function public.log_carton_stock_event_insert() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(777, 1);
  insert into public.sync_event_log (
    dedupe_key, aggregate_type, aggregate_id, payload, origin_device_id, factory_id
  )
  values (
    'CARTON_STOCK_EVENT:' || new.id,
    'CARTON_STOCK_EVENT',
    new.id,
    jsonb_build_object(
      'eventId', new.id,
      'productVariantId', new.product_variant_id,
      'eventType', new.event_type,
      'quantity', new.quantity,
      'balanceDelta', new.balance_delta,
      'locationType', new.location_type,
      'locationId', new.location_id,
      'createdBy', new.created_by,
      'createdAt', new.created_at,
      'manualProductionEntryId', new.manual_production_entry_id,
      'gatepassId', new.gatepass_id,
      'gatepassLineId', new.gatepass_line_id,
      'reason', new.reason,
      'saleVoucherId', new.sale_voucher_id,
      'transferId', new.transfer_id,
      'transferLineId', new.transfer_line_id,
      'transferStep', new.transfer_step,
      'transferDirection', new.transfer_direction,
      'transferRevision', new.transfer_revision
    ),
    new.origin_device_id,
    null
  )
  on conflict (dedupe_key) do nothing;
  return new;
end;
$$;

commit;
