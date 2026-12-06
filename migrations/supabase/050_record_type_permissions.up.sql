-- 050: which permission a write needs, per record type and action (docs/57 §4.2.6, docs/58 §4 and U3; Stage 2).
--
-- The same table ships in @erp/domain (recordPermissions.ts). The rows below are generated from it, and a test reads
-- this file back and compares it row by row, so the app and the cloud ask one question.
--
-- A (type, action) pair has one or more ALTERNATIVES (alternative 1, 2, ...); each alternative's codes are ALL
-- required. '@admin' is a row only an administrator passes. An administrator passes every row except one naming a
-- 'system-' code, which only the automatic system actor holds (053, docs/58 U10).
--
-- Owner's decisions of 5 Dec 2026 are in it: M1, M3, M4, M5 keep today's rule; M2 lets Enter Orders ask for a colour.
--
-- NOTHING READS IT TO DECIDE A WRITE YET: computer leases still decide (docs/57 §14). person_may_write() is the check
-- the person guard and push_record will use (Stage 3); no client may call it. Re-running is harmless.

begin;

create table if not exists public.record_type_permissions (
  aggregate_type text not null references public.sync_aggregate_types(aggregate_type),
  action text not null check (action ~ '^[a-z][a-z-]{1,40}$'),
  alternative smallint not null check (alternative between 1 and 9),
  permission_codes text[] not null check (cardinality(permission_codes) between 1 and 5),
  primary key (aggregate_type, action, alternative)
);

alter table public.record_type_permissions enable row level security;
revoke all on public.record_type_permissions from anon, authenticated;

-- PICTURE is the 35th type once 045 is applied (docs/58 §4). Until its log type exists its rows are left out;
-- re-running this migration after 045 adds them.

delete from public.record_type_permissions;
insert into public.record_type_permissions (aggregate_type, action, alternative, permission_codes)
select v.aggregate_type, v.action, v.alternative, v.permission_codes
  from (values
  ('PARTY', 'create', 1, array['party-form']::text[]),
  ('PARTY', 'change', 1, array['party-form']::text[]),
  ('PARTY', 'change-discounts', 1, array['discount-policy']::text[]),
  ('PARTY', 'cancel', 1, array['party-form']::text[]),
  ('PARTY_GROUP', 'create', 1, array['party-form']::text[]),
  ('ARTICLE_SIZE', 'create', 1, array['product-form']::text[]),
  ('ARTICLE_SIZE', 'change', 1, array['product-form']::text[]),
  ('ARTICLE_SIZE', 'cancel', 1, array['product-form']::text[]),
  ('ARTICLE_SIZE', 'change-colours', 1, array['@admin']::text[]),
  ('ARTICLE_SIZE', 'fill-colour-gaps', 1, array['system-article-colours']::text[]),
  ('ARTICLE_SERIES', 'create', 1, array['product-form']::text[]),
  ('PRODUCT_GROUP', 'create', 1, array['product-form']::text[]),
  ('PRODUCT_SUB_GROUP', 'create', 1, array['product-form']::text[]),
  ('PRODUCT_SUB_GROUP', 'change', 1, array['product-form']::text[]),
  ('PRODUCT_TYPE', 'create', 1, array['product-form']::text[]),
  ('MAIN_GROUP', 'create', 1, array['product-form']::text[]),
  ('COLOR_TRANSLATION', 'create', 1, array['settings']::text[]),
  ('COLOR_TRANSLATION', 'create', 2, array['raw-material-setup']::text[]),
  ('COLOR_TRANSLATION', 'change', 1, array['settings']::text[]),
  ('COLOR_TRANSLATION', 'change', 2, array['raw-material-setup']::text[]),
  ('COLOR_TRANSLATION', 'cancel', 1, array['settings']::text[]),
  ('COLOR_TRANSLATION', 'cancel', 2, array['raw-material-setup']::text[]),
  ('MACHINE', 'create-machine', 1, array['stock']::text[]),
  ('MACHINE', 'add-machine', 1, array['machine-program']::text[]),
  ('MACHINE', 'change-status', 1, array['stock']::text[]),
  ('MACHINE', 'assign-contractor', 1, array['machine-program']::text[]),
  ('WORK_SECTION', 'create', 1, array['settings']::text[]),
  ('WORK_SECTION', 'create', 2, array['raw-material-setup']::text[]),
  ('INVENTORY_UNIT', 'create', 1, array['settings']::text[]),
  ('INVENTORY_UNIT', 'create', 2, array['raw-material-setup']::text[]),
  ('INVENTORY_UNIT', 'change', 1, array['settings']::text[]),
  ('INVENTORY_UNIT', 'change', 2, array['raw-material-setup']::text[]),
  ('UNIT_LADDER_PRESET', 'create', 1, array['stock']::text[]),
  ('UNIT_LADDER_PRESET', 'change', 1, array['stock']::text[]),
  ('UNIT_LADDER_PRESET', 'cancel', 1, array['stock']::text[]),
  ('INVENTORY_CATEGORY', 'create', 1, array['settings']::text[]),
  ('INVENTORY_CATEGORY', 'create', 2, array['raw-material-setup']::text[]),
  ('INVENTORY_CATEGORY', 'change', 1, array['settings']::text[]),
  ('INVENTORY_CATEGORY', 'change', 2, array['raw-material-setup']::text[]),
  ('INVENTORY_CATEGORY', 'cancel', 1, array['@admin']::text[]),
  ('INVENTORY_ITEM', 'create', 1, array['stock']::text[]),
  ('INVENTORY_ITEM', 'change', 1, array['stock']::text[]),
  ('INVENTORY_ITEM', 'change-movement-config', 1, array['stock']::text[]),
  ('INVENTORY_ITEM', 'cancel', 1, array['stock']::text[]),
  ('INVENTORY_ITEM', 'remove-for-good', 1, array['store-scanning']::text[]),
  ('INVENTORY_ITEM', 'approve-removal', 1, array['@admin']::text[]),
  ('STORE_HAND_VOUCHER', 'create', 1, array['store-scanning']::text[]),
  ('STORE_HAND_VOUCHER', 'change', 1, array['store-scanning']::text[]),
  ('STORE_HAND_VOUCHER', 'cancel', 1, array['store-scanning']::text[]),
  ('PARTY_CLAIM_REQUEST', 'create', 1, array['store-scanning']::text[]),
  ('MANUAL_PRODUCTION_ENTRY', 'create', 1, array['live-production']::text[]),
  ('MANUAL_PRODUCTION_ENTRY', 'change', 1, array['live-production']::text[]),
  ('MANUAL_PRODUCTION_ENTRY', 'cancel', 1, array['live-production']::text[]),
  ('PRODUCTION_DAY', 'create', 1, array['live-production']::text[]),
  ('CARTON_STOCK_ADJUSTMENT', 'create', 1, array['@admin']::text[]),
  ('GATEPASS', 'create', 1, array['gatepass']::text[]),
  ('GATEPASS', 'change', 1, array['gatepass', 'gatepass-edit']::text[]),
  ('GATEPASS', 'delivery-proof', 1, array['gatepass']::text[]),
  ('GATEPASS', 'cancel', 1, array['gatepass', 'gatepass-cancel']::text[]),
  ('GATEPASS', 'delete', 1, array['gatepass', 'gatepass-delete']::text[]),
  ('GATEPASS_ORDER_ALLOCATION', 'create', 1, array['gatepass']::text[]),
  ('GATEPASS_ORDER_ALLOCATION', 'change', 1, array['gatepass', 'gatepass-edit']::text[]),
  ('SALE_VOUCHER', 'create', 1, array['sale-voucher-form']::text[]),
  ('SALE_VOUCHER', 'change', 1, array['sale-voucher-form']::text[]),
  ('SALE_VOUCHER', 'cancel', 1, array['sale-voucher-form']::text[]),
  ('SALE_RETURN', 'create', 1, array['live-return']::text[]),
  ('CUSTOMER_ORDER', 'create', 1, array['orders-enter']::text[]),
  ('CUSTOMER_ORDER', 'change', 1, array['orders-enter']::text[]),
  ('CUSTOMER_ORDER', 'cancel', 1, array['orders-cancel']::text[]),
  ('ARTICLE_COLOR_REQUEST', 'create', 1, array['orders-enter']::text[]),
  ('ARTICLE_COLOR_REQUEST', 'fulfil', 1, array['system-article-colours']::text[]),
  ('CASH_VOUCHER', 'create', 1, array['cash-voucher-form']::text[]),
  ('CASH_VOUCHER', 'change', 1, array['cash-voucher-form']::text[]),
  ('CASH_VOUCHER', 'cancel', 1, array['cash-voucher-form']::text[]),
  ('PURCHASE_VOUCHER', 'create', 1, array['purchase-voucher-form']::text[]),
  ('PURCHASE_VOUCHER', 'change', 1, array['purchase-voucher-form']::text[]),
  ('PURCHASE_VOUCHER', 'cancel', 1, array['purchase-voucher-form']::text[]),
  ('EMPLOYEE', 'create', 1, array['salaries']::text[]),
  ('EMPLOYEE', 'change', 1, array['salaries']::text[]),
  ('PARTY_OPENING_BALANCE', 'create', 1, array['@admin']::text[]),
  ('PARTY_OPENING_BALANCE', 'change', 1, array['@admin']::text[]),
  ('PARTY_OPENING_BALANCE', 'cancel', 1, array['@admin']::text[]),
  ('LEDGER_ARCHIVE_STATEMENT', 'create', 1, array['cash-voucher-form']::text[]),
  ('LEDGER_ARCHIVE_STATEMENT', 'cancel', 1, array['@admin']::text[]),
  ('LEDGER_ARCHIVE_ENTRY_PAGE', 'create', 1, array['cash-voucher-form']::text[]),
  ('LEDGER_ARCHIVE_ENTRY_PAGE', 'cancel', 1, array['@admin']::text[]),
  ('PARTY_CLAIM', 'create', 1, array['@admin']::text[]),
  ('PARTY_CLAIM', 'cancel', 1, array['@admin']::text[]),
  ('PARTY_CLAIM_REJECTION', 'create', 1, array['@admin']::text[]),
  ('PICTURE', 'create', 1, array['pictures']::text[]),
  ('PICTURE', 'change', 1, array['pictures']::text[]),
  ('PICTURE', 'cancel', 1, array['pictures']::text[])
  ) as v(aggregate_type, action, alternative, permission_codes)
 where exists (select 1 from public.sync_aggregate_types t where t.aggregate_type = v.aggregate_type);

-- Whether this person may make this write: the rule of recordPermissions.ts mayWriteRecord, in the cloud.
create or replace function public.person_may_write(p_person_id text, p_aggregate_type text, p_action text) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.people p
      join public.record_type_permissions r on r.aggregate_type = p_aggregate_type and r.action = p_action
     where p.id = p_person_id
       and p.status = 'APPROVED'
       and (
         (p.is_admin and not exists (select 1 from unnest(r.permission_codes) c where c like 'system-%'))
         or (not ('@admin' = any (r.permission_codes))
             and r.permission_codes <@ public.person_effective_permissions(p.id))
       )
  );
$$;

revoke all on function public.person_may_write(text, text, text) from public, anon, authenticated;

commit;
