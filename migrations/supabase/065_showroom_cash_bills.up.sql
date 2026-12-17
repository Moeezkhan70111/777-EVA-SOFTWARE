-- The showroom's gatepass and cash bill reach the cloud (docs/65 phase 4 step 4.2, local 142).
--
-- GATEPASS, THEN BILL. A walk-in's cartons leave the showroom on a gatepass, by SHOWROOM_GATEPASS_ISSUE movements (and
-- come back by SHOWROOM_GATEPASS_CANCEL when it is cancelled), stored with every other carton movement in
-- carton_stock_events and sent down as CARTON_STOCK_EVENT. Each is at the showroom and names its gatepass and line.
-- The gatepass and the bill made from it travel as leased records, SHOWROOM_GATEPASS and SHOWROOM_BILL, under the
-- showroom's lease (SHOWROOM_STOCK). A bill moves no stock. No ledger: the customer pays cash.
--
-- The showroom gives out only what it has received: never below zero, here or on any computer.
--
-- Replaces 064's movement checks, the lease a movement is checked against, the push and the log with the same
-- definitions plus a showroom gatepass's. Requires 064. No revoke on replaced functions: create or replace keeps their
-- grants. TEST project first.

begin;

insert into public.sync_aggregate_types (aggregate_type, factory_scoped, note) values
  ('SHOWROOM_GATEPASS', false, 'A showroom gatepass with its lines (065, docs/65 phase 4): its cartons leave the showroom by SHOWROOM_GATEPASS_ISSUE movements.'),
  ('SHOWROOM_BILL', false, 'A showroom cash bill with its lines (065, docs/65 phase 4), made from one showroom gatepass. It moves no stock.')
on conflict (aggregate_type) do nothing;

insert into public.leased_record_types (aggregate_type, lease_domain) values
  ('SHOWROOM_GATEPASS', 'SHOWROOM_STOCK'),
  ('SHOWROOM_BILL', 'SHOWROOM_STOCK')
on conflict (aggregate_type) do nothing;

-- ── A showroom gatepass movement in carton_stock_events────────────────────────────────────────────────────────────────────────
alter table public.carton_stock_events add column if not exists showroom_gatepass_id text;
alter table public.carton_stock_events add column if not exists showroom_gatepass_line_id text;

alter table public.carton_stock_events drop constraint if exists carton_stock_events_event_type_check;
alter table public.carton_stock_events add constraint carton_stock_events_event_type_check
  check (event_type in ('MANUAL_PRODUCE', 'GATEPASS_ISSUE', 'GATEPASS_CANCEL', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT',
                        'TRANSFER_OUT', 'TRANSFER_IN', 'SHOWROOM_GATEPASS_ISSUE', 'SHOWROOM_GATEPASS_CANCEL'));

alter table public.carton_stock_events drop constraint if exists carton_stock_events_check;
alter table public.carton_stock_events add constraint carton_stock_events_check
  check (balance_delta = case when event_type in ('GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT', 'TRANSFER_OUT', 'SHOWROOM_GATEPASS_ISSUE') then -quantity else quantity end);

-- A transfer's movement names all of its transfer and no gatepass; a showroom gatepass movement is at the showroom and names its gatepass
-- and line and no transfer; every other movement is in the store and names neither.
alter table public.carton_stock_events drop constraint if exists carton_stock_events_transfer_named;
alter table public.carton_stock_events add constraint carton_stock_events_transfer_named
  check (
    (event_type in ('TRANSFER_OUT', 'TRANSFER_IN')
      and transfer_id is not null and transfer_line_id is not null
      and transfer_step in ('SEND', 'REVERSE', 'CANCEL', 'RECEIVE', 'EXTRA', 'SETTLE')
      and transfer_direction in ('TO_SHOWROOM', 'TO_FACTORY')
      and transfer_revision >= 1
      and showroom_gatepass_id is null and showroom_gatepass_line_id is null)
    or (event_type in ('SHOWROOM_GATEPASS_ISSUE', 'SHOWROOM_GATEPASS_CANCEL')
      and location_type = 'SHOWROOM'
      and showroom_gatepass_id is not null and showroom_gatepass_line_id is not null
      and transfer_id is null and transfer_line_id is null and transfer_step is null
      and transfer_direction is null and transfer_revision is null)
    or (event_type not in ('TRANSFER_OUT', 'TRANSFER_IN', 'SHOWROOM_GATEPASS_ISSUE', 'SHOWROOM_GATEPASS_CANCEL')
      and location_type = 'WAREHOUSE'
      and transfer_id is null and transfer_line_id is null and transfer_step is null
      and transfer_direction is null and transfer_revision is null
      and showroom_gatepass_id is null and showroom_gatepass_line_id is null)
  );

create index if not exists idx_carton_stock_events_showroom_gatepass on public.carton_stock_events (showroom_gatepass_id);
-- A gatepass line is issued once and cancelled once: a resend can never move it twice.
create unique index if not exists idx_carton_stock_events_showroom_line_once
  on public.carton_stock_events (showroom_gatepass_line_id, event_type) where showroom_gatepass_line_id is not null;

-- The showroom writes its gatepass movements under its own lease.
create or replace function public.carton_movement_lease(item jsonb) returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when (item->>'transfer_direction' = 'TO_SHOWROOM' and item->>'transfer_step' in ('RECEIVE', 'EXTRA'))
      or (item->>'transfer_direction' = 'TO_FACTORY' and item->>'transfer_step' in ('SEND', 'REVERSE', 'CANCEL'))
      or item->>'event_type' in ('SHOWROOM_GATEPASS_ISSUE', 'SHOWROOM_GATEPASS_CANCEL')
    then 'SHOWROOM_STOCK'
    else 'CARTON_STOCK'
  end;
$$;

-- ── The movement as sent: 064's checks, and a showroom gatepass's ───────────────────────────────────────────────────────
create or replace function public.carton_stock_event_problem(item jsonb) returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_quantity integer;
  v_transfer boolean := item->>'event_type' in ('TRANSFER_OUT', 'TRANSFER_IN');
  v_showroom_gp boolean := item->>'event_type' in ('SHOWROOM_GATEPASS_ISSUE', 'SHOWROOM_GATEPASS_CANCEL');
begin
  if item->>'id' is null or item->>'product_variant_id' is null
     or coalesce(item->>'event_type', '') not in ('MANUAL_PRODUCE', 'GATEPASS_ISSUE', 'GATEPASS_CANCEL', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT',
                                                 'TRANSFER_OUT', 'TRANSFER_IN', 'SHOWROOM_GATEPASS_ISSUE', 'SHOWROOM_GATEPASS_CANCEL')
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
       or item->>'manual_production_entry_id' is not null or item->>'gatepass_id' is not null
       or item->>'showroom_gatepass_id' is not null then
      return 'PAYLOAD_INCOMPLETE';
    end if;
  elsif v_showroom_gp then
    if item->>'location_type' is distinct from 'SHOWROOM'
       or item->>'showroom_gatepass_id' is null or item->>'showroom_gatepass_line_id' is null
       or item->>'transfer_id' is not null or item->>'transfer_step' is not null
       or item->>'manual_production_entry_id' is not null or item->>'gatepass_id' is not null then
      return 'PAYLOAD_INCOMPLETE';
    end if;
  elsif item->>'location_type' is distinct from 'WAREHOUSE'
     or item->>'transfer_id' is not null or item->>'transfer_step' is not null or item->>'showroom_gatepass_id' is not null then
    return 'PAYLOAD_INCOMPLETE';
  end if;
  if item->>'event_type' in ('MANUAL_PRODUCE', 'MANUAL_PRODUCTION_VOID') and item->>'manual_production_entry_id' is null then
    return 'PAYLOAD_INCOMPLETE';
  end if;
  if item->>'event_type' in ('GATEPASS_ISSUE', 'GATEPASS_CANCEL') and (item->>'gatepass_id' is null or item->>'gatepass_line_id' is null) then
    return 'PAYLOAD_INCOMPLETE';
  end if;
  if item->>'event_type' in ('CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT')
     and (char_length(btrim(coalesce(item->>'reason', ''))) = 0 or char_length(btrim(coalesce(item->>'created_by', ''))) = 0) then
    return 'PAYLOAD_INCOMPLETE';
  end if;
  v_quantity := (item->>'quantity')::integer;
  if (item->>'balance_delta')::integer
     <> (case when item->>'event_type' in ('GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT', 'TRANSFER_OUT', 'SHOWROOM_GATEPASS_ISSUE') then -v_quantity else v_quantity end) then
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

    -- ON CONFLICT with no target: a second void of one entry, a second cancel of one issued line, a line's step moving
    -- one place twice, or a showroom gatepass line issued or cancelled twice, meets a unique key and is answered for, never raised.
    insert into public.carton_stock_events (
      id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id,
      created_by, created_at, manual_production_entry_id, gatepass_id, gatepass_line_id, reason, origin_device_id,
      transfer_id, transfer_line_id, transfer_step, transfer_direction, transfer_revision,
      showroom_gatepass_id, showroom_gatepass_line_id
    ) values (
      item->>'id', item->>'product_variant_id', item->>'event_type', (item->>'quantity')::integer,
      (item->>'balance_delta')::integer, item->>'location_type', item->>'location_id', item->>'created_by',
      item->>'created_at', item->>'manual_production_entry_id', item->>'gatepass_id', item->>'gatepass_line_id',
      item->>'reason', account.device_id,
      item->>'transfer_id', item->>'transfer_line_id', item->>'transfer_step', item->>'transfer_direction',
      (item->>'transfer_revision')::integer,
      item->>'showroom_gatepass_id', item->>'showroom_gatepass_line_id'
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

-- Sent down with its transfer or its showroom gatepass, as every receiver's reader (@erp/data readCartonStockEventPayload) reads it.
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
      'transferId', new.transfer_id,
      'transferLineId', new.transfer_line_id,
      'transferStep', new.transfer_step,
      'transferDirection', new.transfer_direction,
      'transferRevision', new.transfer_revision,
      'showroomGatepassId', new.showroom_gatepass_id,
      'showroomGatepassLineId', new.showroom_gatepass_line_id
    ),
    new.origin_device_id,
    null
  )
  on conflict (dedupe_key) do nothing;
  return new;
end;
$$;

commit;
