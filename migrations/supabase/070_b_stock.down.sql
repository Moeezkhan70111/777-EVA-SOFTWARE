-- Undoes 070. A B bill movement already in the cloud stops it: the old check would refuse the row, and the log is
-- append-only, so nothing can pretend it did not happen. Reapply 027's functions after this.

begin;

do $$
begin
  if exists (select 1 from public.carton_stock_events where event_type in ('B_ADJUST_IN', 'B_ADJUST_OUT', 'B_BILL_ISSUE', 'B_BILL_RETURN')) then
    raise exception 'B maal movements are in the cloud and every computer has applied them. 070 cannot be undone.';
  end if;
end;
$$;

drop index if exists public.idx_carton_stock_events_sale_voucher;

alter table public.carton_stock_events drop constraint if exists carton_stock_events_b_bill_names_its_bill;

alter table public.carton_stock_events drop constraint if exists carton_stock_events_adjustment_said_why;
alter table public.carton_stock_events add constraint carton_stock_events_adjustment_said_why
  check (event_type not in ('CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT')
         or (char_length(btrim(coalesce(reason, ''))) > 0 and char_length(btrim(coalesce(created_by, ''))) > 0));

alter table public.carton_stock_events drop constraint if exists carton_stock_events_check;
alter table public.carton_stock_events add constraint carton_stock_events_check
  check (balance_delta = case when event_type in ('GATEPASS_ISSUE', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_OUT') then -quantity else quantity end);

alter table public.carton_stock_events drop constraint if exists carton_stock_events_event_type_check;
alter table public.carton_stock_events add constraint carton_stock_events_event_type_check
  check (event_type in ('MANUAL_PRODUCE', 'GATEPASS_ISSUE', 'GATEPASS_CANCEL', 'MANUAL_PRODUCTION_VOID', 'CARTON_ADJUST_IN', 'CARTON_ADJUST_OUT'));

alter table public.carton_stock_events drop column if exists sale_voucher_id;

commit;
