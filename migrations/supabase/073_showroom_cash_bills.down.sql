-- Undoes 073. Refused once any showroom bill or its movements is in the cloud: they would be left meaning nothing.

begin;

do $$
begin
  if exists (select 1 from public.carton_stock_events where showroom_bill_id is not null)
     or exists (select 1 from public.sync_event_log where aggregate_type in ('SHOWROOM_BILL', 'SHOWROOM_DAY_CLOSE', 'SHOWROOM_PAYMENT_CONFIRM', 'OFFICE_PAYMENT_CONFIRM')) then
    raise exception 'SHOWROOM_BILLS_EXIST: 073 cannot be undone once a showroom bill reached the cloud';
  end if;
end;
$$;

-- 072's definitions, as they were.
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

drop index if exists public.idx_carton_stock_events_showroom_item_once;
drop index if exists public.idx_carton_stock_events_showroom_bill;
alter table public.carton_stock_events drop column if exists showroom_bill_item_id;
alter table public.carton_stock_events drop column if exists showroom_bill_id;

delete from public.leased_record_types where aggregate_type in ('SHOWROOM_BILL', 'SHOWROOM_DAY_CLOSE', 'SHOWROOM_PAYMENT_CONFIRM', 'OFFICE_PAYMENT_CONFIRM');
delete from public.sync_aggregate_types where aggregate_type in ('SHOWROOM_BILL', 'SHOWROOM_DAY_CLOSE', 'SHOWROOM_PAYMENT_CONFIRM', 'OFFICE_PAYMENT_CONFIRM');

commit;
