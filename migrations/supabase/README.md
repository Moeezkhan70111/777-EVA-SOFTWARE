# Cloud schema — apply order

**Where each project stands (test 1 Nov 2026; production 31 Oct 2026):**

- **Test** (`wpkrhgqsizjjdaztijwv`): the baseline and `002`–`025` are applied. 020–023 on 1 Nov;
  `check_accounts.sql`, `check_permission_requests.sql`, `check_first_admin.sql`, `check_suggested_access.sql`
  and `check_number_blocks.sql` pass. `024` is applied (its email check is in `make_first_admin`).
  `025` applied 3 Nov: `check_role_codes.sql` stopped at its step 3 before it and passes after it;
  `check_accounts.sql` passes after it too. `026` applied to test 3 Nov, `027` on 6 Nov, `028` on 7 Nov; `check_carton_stock_events.sql` covers 026 and 027.
- **Production** (`ykhvbmhmeefdtrzqeoxm`): the baseline and `002`–`018` applied 31 Oct, `factory-777`
  seeded, `verify_applied_state.sql` 34/34. No devices enrolled and no business data yet. The
  `check_*.sql` scripts are never run here.

Apply in this order, in the Supabase SQL editor, on an **empty** project, one file at a time:

`schema.sql` → `002` → `003` → … → `019` → `020` → `021` → `022` → `023` → `024` → `025` → `026` → `027` → `028` → `029` → `030` → `031` → `032` → `033` → `034` → `035` → `036` → `037` → `038` → `039` → `040` → `041` → `042` → `043` → `044` (file order. The order to apply them to production is in docs/55)

After each one, run `verify_applied_state.sql`. Its header lists exactly which checks a project
one migration behind fails, so a half-applied project is diagnosed rather than guessed at. The
`check_*.sql` files are functional checks for one migration each, **for the test project only**:
each one leaves nothing behind (it ends by raising, so everything rolls back) and reports
`..._CHECK_PASSED` on success.

`reset_accounts_on_test.sql` resets cloud accounts **on test** to a fresh 020–024 state, for a
rehearsal from a clean start: the account data and the account events in the log (which undoing
020–024 would leave behind, making every computer ignore the restarted revisions). It refuses on a
project without the rehearsal computers. Paste it into an empty tab and run it with nothing
highlighted: the SQL editor runs only highlighted text. Run on test 2026-11-02.

**Once `005` has been applied, never run `003` again.** This is an ordering hazard, not a fault
in either file and not a reason to rerun or edit a migration that is already applied.

`003` defines `log_production_produced_insert()` with no `factory_id` in its insert
(`003_sync_event_log.up.sql`, the `insert into public.sync_event_log (...)` column list). `005`
replaces that function with one that writes `factory_id`, and adds the
`sync_event_log_factory_scope` check constraint requiring every `PRODUCTION_PRODUCED` row to
have one. Both files use `create or replace function`, so re-running `003` silently reinstates
the older body.

The damage shows up later, at the worst moment: the next production scan inserts into
`production_events`, the trigger writes a log row with a null `factory_id`, the check constraint
rejects it, and because the trigger raises, **the `production_events` insert fails too**. Scans
start being refused by the database, and nothing about the error points at `003`.

If `003` is ever re-run by accident, re-apply `005` — it is written to be safe to repeat
(`add column if not exists`, `drop constraint if exists`, `create or replace`, and a backfill
guarded by `factory_id is null`), and its function block is what puts the correct body back.

| Step | File | What it does |
|---|---|---|
| 1 | `../../supabase/schema.sql` | The baseline tables, indexes and `updated_at` triggers. Turns RLS on and defines **no policies**, so everything is denied until step 4. |
| 2 | `002_align_with_local_model.up.sql` | Makes the tables able to hold what the local SQLite tables contain: ids as text, the gate statuses, timestamps and `metadata_json` as text, and stops the cloud rewriting `qr_master.updated_at`. |
| 3 | `003_sync_event_log.up.sql` | The ordered log a second computer reads from, filled by triggers on `qr_master` and `production_events` and append-only. **Do not re-run this after `005`** — it would reinstate a `log_production_produced_insert()` that omits `factory_id` and make later production scans fail at the check constraint. See the warning above. |
| 4 | `004_rls_policies.up.sql` | Who may read and write what. Creates `device_accounts`, the two policy helper functions, and every policy. **Nothing works before this.** |
| 5 | `005_sync_event_log_factory_scope.up.sql` | Gives `sync_event_log` a `factory_id` of its own, written by the production trigger and required by a check constraint, and filters the read policy by it. Without this a device can read another factory's production events out of the log, which 004 denies on the table itself. |
| 6 | `006_device_claims.up.sql` | Binds each enrolled account to one device id and one workstation, adds a monotonic claim epoch and holder, and moves both supported writes behind `push_qr_master` / `push_production_produced`, which validate the claim in the same transaction as the write. Revokes the direct `insert` on `qr_master` and `production_events`. |
| 7 | `007_close_leftover_grants.up.sql` | Closes three grants found by verifying the applied schema rather than trusting it. |
| 8 | `008_push_product_variant.up.sql` | `push_product_variant`: a computer may send the products its cartons belong to. |
| 9 | `009_sync_event_log_any_type.up.sql` | The log stops being hard-wired to two event types: its types become rows in `sync_aggregate_types`, and the factory scope a trigger. |
| 10 | `010_close_maintain.up.sql` | Closes the PostgreSQL 17 `MAINTAIN` privilege, which 007 could not have known about. |
| 11 | `011_domain_leases.up.sql` | The write lease: one computer at a time writes each leased domain. Check: `check_leases.sql`. |
| 12 | `012_raw_material_identity.up.sql` | Raw-material label runs and packets reach the cloud from the store computer. Check: `check_raw_material_identity.sql`. |
| 13 | `013_leased_records.up.sql` | Master data travels as whole records, replaced by revision. Check: `check_leased_records.sql`. |
| 14 | `014_device_sync_health.up.sql` | Each computer reports, in one row, whether it is waiting on anything. Check: `check_sync_health.sql`. |
| 15 | `015_stock_events.up.sql` | Raw-material stock movements reach the other computers. Check: `check_stock_events.sql`. |
| 16 | `016_sync_log_doorbell.up.sql` | A doorbell on the log, so a reading computer pulls within seconds. Check: `check_doorbell.sql`. |
| 17 | `017_product_variant_log.up.sql` | Product variants reach the log, so a new computer can hold the cartons of them. |
| 18 | `018_number_block_registry.up.sql` | The number-block registry: the cloud refuses a second computer on a number block already taken (the PC2/PC3 incident, docs/39 §4.4). Check: `check_number_blocks.sql`. **A client from before 018 cannot sync once it is applied.** |
| 19 | `019_close_rls_auto_enable.up.sql` | Takes `EXECUTE` on Supabase's own `rls_auto_enable()` away from `anon` and `authenticated`. Its event trigger still switches RLS on for every new table. |
| 20 | `020_cloud_accounts.up.sql` | Cloud accounts (docs/41): people sign up on an enrolled PC, an admin approves them once, and the account works on every PC. Adds `people`, `account_roles`, `person_tokens`, `account_events` and the `PERSON` and `ACCOUNT_ROLE` log types. Check: `check_accounts.sql`. **Test only until after PC2's cutover**; production stays at `019`. Then `make_first_admin` is run once, by the owner, in the SQL editor. |
| 21 | `021_permission_requests.up.sql` | Permission requests go to the cloud (docs/41 §8): a request for one more screen is made and decided here, and an approval reaches every PC as the person's next `PERSON` revision. Adds `account_permission_requests`, the `PERMISSION_REQUEST` log type, and `account_state()`: the whole account state, read once by a PC switching to cloud accounts. Check: `check_permission_requests.sql`. **Test only until after PC2's cutover.** |
| 22 | `022_first_admin_designation.up.sql` | The first admin can be named before they exist, at the one enrolled computer they will claim from: `select make_first_admin('<email>', '<device id>')`. That claim arrives as an approved admin, once, while no admin exists; the same email anywhere else arrives PENDING. Lets the owner switch PC2 by hand with an admin already in place (docs/41 §12). Check: `check_first_admin.sql`. **Test only until after PC2's cutover.** |
| 23 | `023_suggested_access.up.sql` | An account that moves up brings the role, screens, job role and authority it had on its computer, as a suggestion the cloud keeps while it waits; the admin approving it on any computer starts from it. Never access: cleared the moment the person is decided. Check: `check_suggested_access.sql`. **Test only until after PC2's cutover.** |
| 24 | `024_login_bookkeeping.up.sql` | Two rehearsal findings (2 Nov): `verify_login` records a sign-in only once the person is let in (a revoked person's right password was recorded as their last sign-in), and `make_first_admin` refuses anything that is not an email address (the placeholder `<your email>` was run as it stood). Signatures unchanged. Check: `check_login_bookkeeping.sql`. **Test only until after PC2's cutover.** |
| 25 | `025_role_create_never_overwrites.up.sql` | A new role never overwrites an existing one. `admin_save_role` with no code (the Roles screen's "new role") codes it from its name; a role keeps its code when renamed, so creating a role under a name another role once had replaced that role's screens. Now a create whose code a live role holds is refused as `ROLE_CODE_TAKEN`; editing by code and bringing back a deleted role are unchanged. Signature unchanged. Check: `check_role_codes.sql`. **Test only until after PC2's cutover.** |
| 26 | `026_carton_stock_events.up.sql` | Carton stock movements reach every computer (docs/42): Manual Production, its void, a gatepass taking its cartons out when made, and its cancel. Adds `carton_stock_events`, the `CARTON_STOCK_EVENT` log type (unscoped, 003's ordering lock) and the `CARTON_STOCK` lease, under which `push_carton_stock_event` accepts them. Gatepass and Manual Production ids travel as references only. Check: `check_carton_stock_events.sql`. **Not on production until after PC2's cutover AND the cloud-accounts release; ships with local migration 101.** |

Each file is a single transaction and each has a matching `.down.sql`. The down files are only
safe on a project that has never been written to — once real rows exist, reversing the type
changes would have to discard data to succeed, and they are written to fail instead.

`027_carton_stock_adjustments.up.sql` follows `026`: an administrator's carton adjustment reaches every computer, with who and why (docs/42 section 11). Test only. Not on production.

`028_production_to_cash_records.up.sql` follows `027`: products, Manual Production entries, gatepasses, bills and cash vouchers become leased records under 013's push (docs/43). Rows only, no new function. Test only. Not on production.

`029_color_translation_records.up.sql` follows `028`: the English-to-Urdu colour list becomes a leased master-data record (docs/45, local migration 106). Rows only, no new function. **Prepared, not applied to test or production.** Until it is, a colour revision waits as `UNKNOWN_RECORD_TYPE` without holding up anything else.

`030_carton_stock_adjustment_records.up.sql` follows `029` (it does not need it): Opening Stock and Stock Adjustment documents become a leased record under the carton lease (docs/46, local migration 107). Rows only, no new function; their cartons move by `CARTON_ADJUST_IN` / `CARTON_ADJUST_OUT`, which `027` already accepts. **Applied to PRODUCTION on 12 Nov 2026 and to TEST on 21 Nov 2026 (history 20261121111156).** Before it was, a document waited as `UNKNOWN_RECORD_TYPE` while its movements travel.

`031_raw_material_master_on_store_lease.up.sql` follows `030`: units, unit ladder presets, categories and materials move from MASTER_DATA to RAW_MATERIAL_STORE in `leased_record_types` (docs/47), so the store computer writes its materials with their stock. Rows only. **Applied to PRODUCTION before 21 Nov 2026 (run directly) and to TEST on 21 Nov 2026 (history 20261121111217).** Apply before the store computer runs the release that writes them under the store lease.

`032_production_day_records.up.sql` follows `031` (it does not need it): a day whose production was marked complete on the Manual Production page becomes a leased record under the carton lease (docs/48, local migration 109). Rows only, no new function, and no stock moves by it. **Applied to PRODUCTION (`ykhvbmhmeefdtrzqeoxm`) on 14 Nov 2026 on the owner's explicit authorisation; NOT applied to TEST** (owner: production only). Before: `CARTON_STOCK` present in `lease_domains`, neither `PRODUCTION_DAY` row present. After: `sync_aggregate_types` (`PRODUCTION_DAY`, `factory_scoped = false`) and `leased_record_types` (`PRODUCTION_DAY` → `CARTON_STOCK`) both present; nothing else changed. Applied through Supabase's migration call, so it is recorded in production's migration history as `20261114105620 032_production_day_records` — the first entry there: `002`–`031` were run directly and are not recorded in that history. The file's own header still reads "PREPARED, NOT APPLIED": it is left exactly as the text that was applied. A computer on a release without local 109 sends no completed day; one that waited before this was applied now delivers on its next retry.

`033_store_hand_voucher_records.up.sql` follows `032` (it does not need it): a store hand voucher (Store > Move in / Move out > By hand: SIV- and SOV-), with its lines, becomes a leased record under the store lease (docs/49, local migration 110). Rows only, no new function, and no stock moves by it: each line and each reversal travels as its own `STOCK_EVENT`. **Applied to PRODUCTION (`ykhvbmhmeefdtrzqeoxm`) on 15 Nov 2026 UTC on the owner's explicit authorisation, and to TEST on 21 Nov 2026 (history 20261121111220).** Recorded in production's migration history as `20261115195518 033_store_hand_voucher_records`. The file keeps the text that was applied. Apply before the store computer runs the release that carries local 110; until then a voucher waits as `UNKNOWN_RECORD_TYPE` and the stock still travels.

`034_ledger_archive_records.up.sql` follows `033` (it does not need it): a customer's historical ledger statement from the previous accounting software, with its rows, becomes a leased record under the ACCOUNTS lease (docs/50, local migration 111). Rows only, no new function. An archive, never accounting: no balance, cash book or stock in the cloud is worked out from it. **Applied to TEST on 19 Nov 2026 and to PRODUCTION on 21 Nov 2026 (history 20261121085647).** Apply before the accounts computer runs the release that carries local 111; until then an imported statement waits as `UNKNOWN_RECORD_TYPE` and nothing else is held up.

`035_parties_lease.up.sql` follows `034` (it does not need it; it needs `011` and `013`): parties and party groups move from MASTER_DATA to a new lease, PARTIES, written on the accounts computer, PC1 (docs/51, **revised by docs/55**: it was first written for the store computer, which must never hold PARTIES). Rows only: `lease_domains` gains PARTIES, `domain_leases` gains its row **held by nobody** with its barrier at the last party revision in the log, and `leased_record_types` moves PARTY and PARTY_GROUP to it. Nothing is granted, released or taken over; MASTER_DATA is not touched. **Prepared, not applied to test or production.** Apply only after every computer runs the release that knows PARTIES and the office computer has sent its party changes, then grant PARTIES to **PC1** straight away (docs/55). A release that knows PARTIES refuses party writes on PC1 (`NO_LEASE_INFO`) until this is applied and granted, so the release reaching PC1, this, and the grant belong in one sitting. Its down file is refused once PARTIES has been granted, by design.

`036_customer_order_records.up.sql` follows `035` (it needs neither `034` nor `035`; it needs `011` and `013`): a customer order (Enter Orders) with its lines, and what each gatepass dispatched against orders with its lines, become two leased records under the sales lease (docs/52, local migration 112). Rows only, no new function, and neither moves stock, money or a ledger. **Applied to TEST on 19 Nov 2026 and to PRODUCTION on 21 Nov 2026 (history 20261121085649).** Apply before the computer holding SALES_DISPATCH runs the release that carries local 112; until then an order and an allocation wait as `UNKNOWN_RECORD_TYPE` and gatepasses, bills and stock still travel.

`037_party_opening_balance_records.up.sql` follows `035` (it needs `034`, `013` and `011`, not `035` or `036`): a customer's or supplier's opening balance from the previous accounting software, with every posting and reversal, becomes a leased record under the ACCOUNTS lease (docs/53, local migration 113). Rows only, no new function. It counts only in that party's balance. **Applied to TEST on 19 Nov 2026 and to PRODUCTION on 21 Nov 2026 (history 20261121085650).** Apply `034` and this before the accounts computer runs the release that carries local 113; until then an opening balance waits as `UNKNOWN_RECORD_TYPE` and nothing else is held up.

`038_purchase_voucher_records.up.sql` follows `037` (it needs only `013` and `011`): a supplier's purchase bill with its lines becomes a leased record under the ACCOUNTS lease (docs/54). Rows only, like `037`. It moves no stock or cash. **Applied to PRODUCTION on 21 Nov 2026 (history 20261121085652) and to TEST on 21 Nov 2026 (history 20261121111222).** Apply it before the release carrying local `115` reaches the accounts computer.

`039_party_claim_records.up.sql` follows `038` (it needs only `013` and `011`): claims are asked for by the store and posted by Accounts (docs/55, local migration 116). Three leased records: `PARTY_CLAIM_REQUEST` under RAW_MATERIAL_STORE (written when a program closes, no money), `PARTY_CLAIM` and `PARTY_CLAIM_REJECTION` under ACCOUNTS. Rows only. None moves stock or cash. **Applied to PRODUCTION on 21 Nov 2026 (history 20261121085653) and to TEST on 21 Nov 2026 (history 20261121111223); `check_party_claim_records.sql` passes on TEST.** Apply before the release carrying local `116` reaches the store or the accounts computer. Claims the store posted itself before that release are not sent (docs/55, Historical claims).

`040_sale_return_records.up.sql` follows `039` (it needs `013` and `028`): a customer's carton return credit becomes `SALE_RETURN` under SALES_DISPATCH, a stock document sent only after Carton Cloud activation (docs/55, local migration 116). Rows only. **Applied to PRODUCTION on 21 Nov 2026 (history 20261121085654) and to TEST on 21 Nov 2026 (history 20261121111224).** Apply before the release carrying local `116` reaches the sales computer, and before the carton QR hold is lifted.

`041_ledger_archive_page_records.up.sql` follows `040` (it needs `013`, `011` and `034`): an archived statement's rows travel as `LEDGER_ARCHIVE_ENTRY_PAGE`, pages of 50 under ACCOUNTS, and the statement as its header alone (docs/50, local migration 117). A whole statement was one record, and the cloud refuses a record over 256 KB (`RECORD_TOO_LARGE`, about 480 rows), so a long ledger imported on PC1 on 22 Nov 2026 never left it. Rows only. **Applied to PRODUCTION on 23 Nov 2026 (history 20261123075736), on the owner's instruction; NOT applied to TEST** (its connection needed signing in again). Apply it before the release carrying local `117` reaches the accounts computer, and install that release on every other computer FIRST: a build without 117 refuses a page as permanent and moves past it for good.

`042_orders_lease.up.sql` follows `041` (it needs `011`, `013` and `036`): customer orders (`CUSTOMER_ORDER`) move from SALES_DISPATCH to a lease of their own, ORDERS, so the boss enters orders on PC3 while PC1 keeps every gatepass and bill (owner, 24 Nov 2026; docs/52). A gatepass's allocation against orders stays SALES_DISPATCH. Rows only, as `035`: the lease is created held by nobody, its barrier at the last order revision in the log. **Apply only after every computer runs the release that knows ORDERS (0.6.4 onward) and PC1 has sent every order it holds; then grant ORDERS to PC3 in the same sitting.** Not yet applied to either project.

`043_article_color_request_records.up.sql` follows `042` (it needs `013` and `042`): a new colour asked for from Enter Orders on the orders computer (`ARTICLE_COLOR_REQUEST`, under ORDERS) reaches PC1, which adds it to Product Master by itself (owner, 27 Nov 2026; local 121). Rows only, as `036`. Until it is applied a request waits on PC3 as UNKNOWN_RECORD_TYPE and nothing else is held up. **Apply before or with the release that carries local 121.** Applied to production 27 Nov 2026 (not to TEST).

`044_employee_records.up.sql` follows `043` (it needs `011` and `013`): employees and their monthly salaries (`EMPLOYEE`, under ACCOUNTS), from the Salaries page (owner, 27 Nov 2026; local 124). Rows only, as `036`. Until it is applied an employee waits on PC1 as UNKNOWN_RECORD_TYPE and nothing else is held up. Applied to production 28 Nov 2026 (not to TEST).

`045_pictures.up.sql` follows `044` (it needs `011`, `013` and the `device_accounts` and `domain_leases` tables): the Pictures page (owner, 29 Nov 2026; local 128). The `PICTURE` record under MASTER_DATA (rows, as `036`), and the private storage bucket `pictures` for its files (15 MB, JPEG/PNG/WEBP) with three policies: every active device account reads; only the device holding MASTER_DATA uploads or replaces; nobody deletes. Until it is applied a picture waits on PC1 as UNKNOWN_RECORD_TYPE and its files are not uploaded. **Applied to PRODUCTION on 16 Dec 2026; not on TEST.**

`060_receiving_session_records.up.sql` follows `045` (it needs `011` and `013`): Raw Material Input sessions (`RAW_MATERIAL_RECEIVING_SESSION`, under RAW_MATERIAL_STORE) with the packets each received for the first time, for Pending Supplier Bills (owner, 13 Dec 2026; local 138). Rows only, as `036`. Numbered 060 because `046` to `059` are the person-authorization work (Stage 2 and 3, on TEST only): it needs none of them, and they none of it, so either may be applied to production first. Until it is applied a session waits on the store computer as UNKNOWN_RECORD_TYPE and nothing else is held up. **Applied to PRODUCTION on 13 Dec 2026 (history 20261213170804); not on TEST.**

`061_device_signed_in.up.sql` follows `060` (it needs `014`): each computer's sync-health report also names who is signed in on it, so the Profile page's Computers tab shows how many and which accounts are signed in on every computer (owner, 16 Dec 2026). One column on `device_sync_health` (`signed_in`, up to twenty `{ username, active, screens }`; reports may be 64 KB) and `report_sync_health` re-created with the same signature, so its grants stand. Until it is applied the cloud ignores the list and the tab says the accounts show once the computer is updated. **Applied to PRODUCTION on 16 Dec 2026; not on TEST.**

`062_device_screen_policies.up.sql` follows `061` (it needs `006` and `014`): screens hidden on each computer, set from PC1's Computers tab (owner, 16 Dec 2026). `device_screen_policies` (one list per computer, readable by the factory's enrolled computers), `screen_policy_controllers` (the one computer per factory allowed to change them, named by the owner in the SQL editor after applying; the file's footer has the statement), the append-only `device_screen_policy_events`, and `set_device_hidden_screens`, which refuses every computer but the controller. Until it is applied every computer shows all its pages and the Hide screens control says the cloud is not ready. **Applied to PRODUCTION on 16 Dec 2026; not on TEST.**

**Reverse in the opposite order: `044` → `043` → `042` → `041` → `040` → `039` → `038` → `037` → `036` → `035` → `034` → `033` → `032` → `031` → `030` → `029` → `028` → `027` → `026` → `025` → `024` → `023` → `022` → `021` → `020` → `019` → `018` → … → `003` → `002`.** Each down file's header
says what reversing it costs: `018`'s re-opens the PC2/PC3 failure, for example. Reversing `005`
re-opens the cross-factory read, and reversing `006` re-opens unbound access, re-enables any
device revoked before the rollback and discards the claim audit. Both headers say so. `004_rls_policies.down.sql` revokes a
privilege on `sync_event_log`, which `003` created — running `003`'s down first drops the table
and then `004`'s down fails on a table that is no longer there.

**Paste these into the Supabase SQL editor, not through a script that splits on semicolons.**
Migration `003` defines two `$$`-quoted function bodies that contain semicolons of their own. The
SQLite migration runner in this repository splits statements naively on `;` and would shred them;
it is for `migrations/sqlite/` only and must never be pointed at this folder.

`001_initial_schema.up.sql` is the original placeholder and applies nothing.

## After the SQL, before anything syncs

1. **Seed the one factory.** `insert into factories (id, code, name, timezone, is_active, created_at, updated_at) values ('factory-777', '777', '777 Manufacturing', 'Asia/Karachi', true, …)`. The id must be exactly `factory-777` — that is what the local installations already use.
2. **Create one Supabase Auth user per computer** (Authentication → Users → Add user). These are device accounts, not people.
3. **Enrol each one**: add a `device_accounts` row giving its `auth_user_id`, `factory_id` and `workstation_id`. An account that is not enrolled can authenticate and still read and write nothing.
4. **Provision the master data** each computer will need — its `workstations` row, the `operators` it names, and the `product_variants` its cartons belong to. None of this synchronises: a computer that meets a carton naming a product it does not have refuses it visibly rather than inventing one.

## What the push code must send

Migration 002 drops the `now()` defaults on the columns the contracts carry, so these are `not
null` with no default and the insert has to supply every one of them:

* `qr_master`: `qr_id`, `product_variant_id`, `created_at`, `updated_at`, `current_status`,
  `current_location_type`. The contract carries only the first three — `updated_at` is written
  from `createdAt`, and the last two come from `QR_MASTER_OPENING_STATE` in
  `packages/data/src/database/syncEvents.ts`, exactly as the local applier writes them. The
  insert policy refuses any value other than `PRODUCED` / `FACTORY`.
* `production_events`: every field the `PRODUCTION_PRODUCED` payload carries, plus
  `event_type = 'PRODUCED'`, which the insert policy also requires. `sync_status`, `retry_count`
  and `source_app` have defaults, and `source_app` is carried anyway.

## What must never be done

* **Never turn RLS off** to make something work. If a query is denied, the policy is wrong or the
  device is not enrolled.
* **Never put the `service_role` key in the desktop application.** It bypasses RLS entirely. The
  anon key is designed to ship and is worth nothing on its own here, because `anon` has no policy.
* **Never grant `update` or `delete`** on `production_events`, `qr_master` or `sync_event_log` to
  a client. History is corrected with a new event, never by editing an old one.

## What is still not covered

Only two event types have contracts: `QR_MASTER` and `PRODUCTION_PRODUCED`. Dispatch, returns,
store movements, damage and adjustments still share the old catch-all name locally and are
refused by both the policies and the receiving code. Billing, gatepasses, cash, purchases,
parties, raw materials, machine programs and users are entirely local. Stock quantities are
counters that must be recomputed from events, never carried as values.

## Carton identities are not scoped per factory

Decided 2026-10-17. `qr_master` and `product_variants` have no tenant column, so a carton
identity belongs to no factory, and migration 005 leaves its log rows global rather than
inventing an owner for them. Every enrolled device can therefore see every carton QR id and
product-variant id in the project — which is already true of the `qr_master` table itself.
Production events ARE scoped, and a check constraint makes an unlabelled one impossible.

Changing this is a schema change (a tenant column on `qr_master` and `product_variants`, a
backfill, and policies on both tables), not a policy change. A test in
`packages/sync/src/cloudSchema.test.ts` pins the current behaviour so that changing it fails
loudly.

`066_pictures_lease.up.sql` follows `062` (it needs `011`, `013` and `045`): pictures (`PICTURE`) move from MASTER_DATA to a lease of their own, PICTURES, so the Pictures page can be written on a computer other than the one holding Product Master (owner, 21 Dec 2026). The `pictures` bucket's upload and replace policies follow the lease. Rows and policies only, as `035`: the lease is created held by nobody, its barrier at the last picture in the log. Numbered 066 because `063` to `065` were held for the showroom work, which became `071` to `073`. **Apply only after every computer runs the release that knows PICTURES and the MASTER_DATA holder has sent every picture it holds; then grant PICTURES to the chosen computer in the same sitting. TEST first.** Not applied yet.

`067_salaries_lease.up.sql` follows `066` (it needs `011`, `013` and `044`): employees (`EMPLOYEE`, with their salary history inside the record) move from ACCOUNTS to a lease of their own, SALARIES, so the Salaries page can be written on PC1 while another computer holds the accounts (owner, 22 Dec 2026). Rows only, as `066`: the lease is created held by nobody, its barrier at the last employee in the log. **Apply only after every computer runs the release that knows SALARIES and the ACCOUNTS holder has sent every employee change it holds; then grant SALARIES to PC1 in the same sitting. TEST first.** Not applied yet.

`068_move_domain_lease.up.sql` follows `067` (it needs `011`, `014`, `061` and `062`): an administrator on PC1 moves any write lease to any active computer from the Profile page's Computers tab (owner, 22 Dec 2026). `device_sync_health` gains `outbox_pending` (what each computer still has to send; null from older versions), `report_sync_health` is 061's body plus that count, and `move_domain_lease` accepts only the factory's controller (062's `screen_policy_controllers`) and refuses while the current holder has changes unsent or has not reported a count in 20 minutes, unless the administrator forces it. Barrier and log as `grant_domain_lease`. Contains revoke: SQL editor. **TEST first.** Until applied, the Change write rights button says the cloud is not ready. Not applied yet.

`070_b_stock.up.sql` follows `068` (it needs `026` and `027`): B maal gets its own carton stock (owner, 29 Dec 2026, local 143). B maal has no colour: it is per article + size, the sum of its own movements, which never move a colour's figure. Four more carton movement types: `B_ADJUST_IN` and `B_ADJUST_OUT` (Add B on the B Maal tab, with a reason), `B_BILL_ISSUE` (a B bill takes B maal out, below zero allowed) and `B_BILL_RETURN` (it gives back what it stops billing), under the CARTON_STOCK lease, and `sale_voucher_id` naming the bill. The table's checks, the log trigger, the payload check and the push are 027's plus these. Numbered 070 because `069` is the voucher leases split. No revoke: execute_sql or the SQL editor. **Apply before any computer runs the release with local 143, or the cloud refuses its B movements.** APPLIED to production 29 Dec 2026 (not TEST).

`071_sites.up.sql` follows `070` (it needs `006`, `011` and `062`; numbered after `070` so the showroom work applies after everything released before it): sites, the showroom phase 1 (owner, 17 Dec 2026; docs/65). `factory_sites` (FACTORY and SHOWROOM, seeded for every factory), `device_sites` (one row per computer whose site was set; no row means FACTORY, so nothing existing is rewritten), the append-only `device_site_events`, `current_site_id()` (unused until phase 6), and `set_device_site`, which refuses every computer but 062's controller, refuses to make the controller a showroom computer, and refuses it for a computer holding any lease. Until it is applied every computer shows as Factory and the Computers tab offers no change. Not applied yet; TEST first (TEST also needs `061` and `062` before it).

`072_stock_transfers.up.sql` follows `071` (it needs `026`, `027` and `071`): Stock Transfers between the factory and the showroom (docs/65 phase 3, local 145). A new lease, `SHOWROOM_STOCK`, for the showroom's own steps; transfer movements (`TRANSFER_OUT`, `TRANSFER_IN`) in `carton_stock_events` with their transfer, line, step, direction and revision, pushed through the same `push_carton_stock_event`, which checks each against its one writer's lease (`carton_movement_lease`) and keeps each transfer's steps in order (`stock_transfer_states`, `transfer_step_problem`: whichever reaches the cloud first stands); the log sends the transfer with the movement; leased record types `STOCK_TRANSFER` (CARTON_STOCK) and `STOCK_RETURN` (SHOWROOM_STOCK) for the sender's document. Its carton checks, payload check, push and log are `070`'s (B maal) plus a transfer's, so B maal keeps working; its down migration puts back exactly `070`'s. The down migration refuses once a transfer reached the cloud. Not applied yet; TEST first, after `061` to `071`.

`073_showroom_cash_bills.up.sql` follows `072`: the showroom's cash customer bill (docs/65 phase 4 step 4.2, local 146). Saving a walk-in's bill takes its cartons out of the showroom: `SHOWROOM_SALE` and `SHOWROOM_SALE_CANCEL` movements in `carton_stock_events`, at the showroom, each naming its bill and item, pushed through the same `push_carton_stock_event` under the showroom's lease (`carton_movement_lease`); the log sends the bill with the movement; leased record type `SHOWROOM_BILL` (SHOWROOM_STOCK). 072's checks, push and log (with `070`'s B maal) are replaced with the same definitions plus a showroom sale's. The down migration refuses once a showroom bill reached the cloud. Not applied yet; TEST first, after `072`.
