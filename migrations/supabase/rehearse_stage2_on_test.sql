-- Stage 2 rehearsal: 047-053 exercised end to end, on TEST ONLY (docs/61).
--
-- Two made-up computers (rh-dev-a, rh-dev-b) act through the same functions the app calls, as the `authenticated` role
-- with their own JWT claims. Every check is recorded PASS or FAIL. The block then RAISES its results, so everything it
-- made -- people, roles, keys, links, log entries -- is rolled back and TEST is left exactly as it was. The error text
-- IS the report: "STAGE2_REHEARSAL passed=N failed=M" and one line per check.
--
-- Never on Production: it would roll back there too, but it has no business there. Needs 020-025 and 047-053.

create or replace function pg_temp.chk(p_name text, p_ok boolean, p_detail text default '') returns text
language sql
as $$ select case when coalesce(p_ok, false) then 'PASS ' || p_name else 'FAIL ' || p_name || ' :: ' || coalesce(p_detail, '(null)') end $$;

do $rehearsal$
declare
  r text[] := '{}';
  dev_a constant uuid := '00000000-0000-4000-8000-0000000000a1';
  dev_b constant uuid := '00000000-0000-4000-8000-0000000000b1';
  j jsonb; j2 jsonb;
  admin_token text; p1_token text; p2_token text;
  v1 bigint; v2 bigint; rev bigint;
  n integer; ok boolean; detail text;
  row record;
  sk_id uuid; secret text; sig text;
  leases_before integer;
begin
  -- ── Fixtures, as the owner ──
  select count(*) into leases_before from public.domain_leases;
  insert into public.factories (id, code, name) values ('rh-factory', 'RH', 'Rehearsal factory');
  insert into public.workstations (id, factory_id, workstation_code, device_id, name) values
    ('rh-ws-a', 'rh-factory', 'RH-A', 'rh-dev-a', 'Rehearsal A'), ('rh-ws-b', 'rh-factory', 'RH-B', 'rh-dev-b', 'Rehearsal B');
  insert into public.device_accounts (auth_user_id, factory_id, workstation_id, label, device_id) values
    (dev_a, 'rh-factory', 'rh-ws-a', 'RH-PC-A', 'rh-dev-a'), (dev_b, 'rh-factory', 'rh-ws-b', 'RH-PC-B', 'rh-dev-b');
  insert into public.account_roles (role_code, role_name, permissions) values
    ('rh-store', 'RH Store', array['store-scanning', 'stock.upper.view']),
    ('rh-accounts', 'RH Accounts', array['cash-voucher-form', 'party-form']),
    ('rh-orders', 'RH Orders', array['orders-enter']);
  perform public.make_first_admin('admin@rh.test', 'rh-dev-a');

  -- ── Not enrolled: no computer, no call ──
  perform set_config('request.jwt.claims', '{}', true);
  j := public.verify_login('admin@rh.test', 'Passw0rd1');
  r := r || pg_temp.chk('not enrolled is refused', j->>'reason' = 'NOT_ENROLLED', j::text);

  -- ── Computer A: the first admin claims; the claim links its own account and issues a session key ──
  perform set_config('request.jwt.claims', jsonb_build_object('sub', dev_a, 'role', 'authenticated')::text, true);
  j := public.claim_existing_account('rh-admin', 'admin@rh.test', 'Passw0rd1', 'RH Admin', null, 'admin');
  admin_token := j->>'token';
  r := r || pg_temp.chk('first admin claims', (j->>'ok')::boolean and (j#>>'{person,isAdmin}')::boolean, j::text);
  r := r || pg_temp.chk('claim issues a session key', j#>>'{sessionKey,secret}' ~ '^[0-9a-f]{64}$' and j#>>'{sessionKey,keyId}' is not null, j::text);
  r := r || pg_temp.chk('snapshot carries roleCodes, permissionVersion, isSystem',
    j->'person' ? 'roleCodes' and (j#>>'{person,permissionVersion}')::int = 1 and (j#>>'{person,isSystem}')::boolean = false, j->>'person');

  -- F2: a claim's suggestion carries every role and dotted screens.
  j := public.claim_existing_account('rh-p1', 'p1@rh.test', 'Passw0rd1', 'Person One',
    '{"roleCodes":["rh-store","rh-accounts"],"extraPermissions":["stock.dana.view"],"jobRole":"Munshi","authorityLevel":10}', 'p1');
  r := r || pg_temp.chk('F2 suggestion keeps every role and a dotted screen',
    j#>'{person,suggestedAccess,roleCodes}' = '["rh-store","rh-accounts"]'::jsonb
    and j#>'{person,suggestedAccess,extraPermissions}' = '["stock.dana.view"]'::jsonb, j->>'person');
  j := public.claim_existing_account('rh-p2', 'p2@rh.test', 'Passw0rd1', 'Person Two', null, 'p2');
  r := r || pg_temp.chk('second person claims, PENDING', j#>>'{person,status}' = 'PENDING', j::text);

  -- ── Approve, with the revision the admin saw (F5) ──
  select revision into rev from public.people where id = 'rh-p1';
  j := public.admin_set_status(admin_token, 'rh-p1', 'APPROVED', rev - 1);
  r := r || pg_temp.chk('stale revision is refused CHANGED_SINCE', j->>'reason' = 'CHANGED_SINCE', j::text);
  select permission_version into v1 from public.people where id = 'rh-p1';
  j := public.admin_set_status(admin_token, 'rh-p1', 'APPROVED', rev);
  select permission_version into v2 from public.people where id = 'rh-p1';
  r := r || pg_temp.chk('approve raises the permission version', (j->>'ok')::boolean and v2 = v1 + 1, j::text);
  select revision into rev from public.people where id = 'rh-p2';
  perform public.admin_set_status(admin_token, 'rh-p2', 'APPROVED', rev);

  -- ── One person, several roles (F3) ──
  v1 := v2;
  j := public.admin_change_access(admin_token, 'rh-p1',
    '[{"op":"addRole","code":"rh-store"},{"op":"addRole","code":"rh-accounts"},{"op":"addExtra","code":"stock.dana.view"}]');
  select permission_version into v2 from public.people where id = 'rh-p1';
  r := r || pg_temp.chk('one person holds two roles',
    j#>'{person,roleCodes}' = '["rh-accounts","rh-store"]'::jsonb and j#>>'{person,roleCode}' = 'rh-accounts', j::text);
  r := r || pg_temp.chk('one delta call raises the version once', v2 = v1 + 1, format('%s -> %s', v1, v2));
  r := r || pg_temp.chk('effective permissions are the union',
    public.person_effective_permissions('rh-p1') = array['cash-voucher-form', 'party-form', 'stock.dana.view', 'stock.upper.view', 'store-scanning'],
    public.person_effective_permissions('rh-p1')::text);
  select count(*) into n from pg_locks where locktype = 'advisory' and classid = 777 and objid = 2 and pid = pg_backend_pid() and granted;
  r := r || pg_temp.chk('access changes hold the (777,2) lock', n = 1, n::text);
  select count(*) into n from public.sync_event_log where aggregate_type = 'PERSON' and aggregate_id = 'rh-p1'
     and payload->'roleCodes' = '["rh-accounts","rh-store"]'::jsonb;
  r := r || pg_temp.chk('the PERSON log entry carries both roles', n = 1, n::text);

  j := public.admin_change_access(admin_token, 'rh-p1', '[{"op":"addRole","code":"rh-store"}]');
  r := r || pg_temp.chk('adding a held role is no change', (j->>'ok')::boolean
    and (select permission_version from public.people where id = 'rh-p1') = v2, j::text);
  j := public.admin_change_access(admin_token, 'rh-p1', '[{"op":"addRole","code":"rh-orders"},{"op":"addRole","code":"no-such-role"}]');
  r := r || pg_temp.chk('all or nothing: one bad delta, nothing applied', (j->>'ok')::boolean is not true
    and not exists (select 1 from public.person_roles where person_id = 'rh-p1' and role_code = 'rh-orders'), j::text);

  -- Removing one role recalculates from the rest.
  j := public.admin_change_access(admin_token, 'rh-p1', '[{"op":"removeRole","code":"rh-accounts"}]');
  r := r || pg_temp.chk('removing one role keeps the other',
    public.person_effective_permissions('rh-p1') = array['stock.dana.view', 'stock.upper.view', 'store-scanning'],
    public.person_effective_permissions('rh-p1')::text);

  -- ── Several people, one role: editing its screens raises every holder's version ──
  perform public.admin_change_access(admin_token, 'rh-p2', '[{"op":"addRole","code":"rh-store"}]');
  select permission_version into v1 from public.people where id = 'rh-p1';
  select permission_version into v2 from public.people where id = 'rh-p2';
  select revision into rev from public.account_roles where role_code = 'rh-store';
  j := public.admin_save_role(admin_token, 'rh-store', 'RH Store', null, 'ALWAYS_LOGGED_IN', array['store-scanning', 'stock.upper.view', 'stock'], rev);
  r := r || pg_temp.chk('role screens edited', (j->>'ok')::boolean, j::text);
  r := r || pg_temp.chk('both holders'' versions rise with the role',
    (select permission_version from public.people where id = 'rh-p1') = v1 + 1
    and (select permission_version from public.people where id = 'rh-p2') = v2 + 1, '');
  j := public.admin_save_role(admin_token, 'rh-store', 'RH Store', null, 'ALWAYS_LOGGED_IN', array['store-scanning'], rev);
  r := r || pg_temp.chk('role edit on a stale revision is refused', j->>'reason' = 'CHANGED_SINCE', j::text);
  j := public.admin_delete_role(admin_token, 'rh-store', null);
  r := r || pg_temp.chk('a held role cannot be deleted', j->>'reason' = 'ROLE_IN_USE', j::text);

  -- ── Own access, reserved codes ──
  select revision into rev from public.people where id = 'rh-admin';
  j := public.admin_set_admin(admin_token, 'rh-admin', false, rev);
  r := r || pg_temp.chk('an admin cannot remove their own admin', j->>'reason' = 'CANNOT_CHANGE_OWN_ACCESS', j::text);
  j := public.admin_change_access(admin_token, 'rh-p2', '[{"op":"addExtra","code":"system-article-colours"}]');
  r := r || pg_temp.chk('a person cannot be given a system- screen', j->>'reason' = 'SYSTEM_RESERVED', j::text);
  j := public.admin_save_role(admin_token, null, 'system x', null, 'ALWAYS_LOGGED_IN', array['stock'], null);
  r := r || pg_temp.chk('no role may be coded system-', j->>'reason' = 'SYSTEM_RESERVED', j::text);

  -- ── F1: roles from another computer ──
  j := public.admin_import_roles(admin_token,
    '[{"code":"rh-store","name":"RH Store","permissions":["store-scanning"]},{"code":"rh-orders","name":"RH Orders","permissions":["orders-enter"]},{"code":"rh-new","name":"RH New","permissions":["pictures"]}]',
    'pc3', '{}');
  r := r || pg_temp.chk('different screens stop the import, KEEP_BOTH offered',
    j->>'reason' = 'ROLES_DIFFER' and jsonb_array_length(j->'conflicts') = 1 and j#>>'{conflicts,0,keepBothCode}' = 'rh-store-pc3'
    and j#>>'{conflicts,0,keepBothName}' = 'RH Store (PC3)', j::text);
  r := r || pg_temp.chk('nothing written before every difference is decided',
    not exists (select 1 from public.account_roles where role_code in ('rh-new', 'rh-store-pc3')), '');
  j := public.admin_import_roles(admin_token,
    '[{"code":"rh-store","name":"RH Store","permissions":["store-scanning"]},{"code":"rh-orders","name":"RH Orders","permissions":["orders-enter"]},{"code":"rh-new","name":"RH New","permissions":["pictures"]}]',
    'pc3', '{"rh-store":"KEEP_BOTH"}');
  r := r || pg_temp.chk('KEEP_BOTH: kept beside, same screens map to themselves, new added',
    (j->>'ok')::boolean and j->'mapping' = '{"rh-store":"rh-store-pc3","rh-orders":"rh-orders","rh-new":"rh-new"}'::jsonb
    and (select permissions from public.account_roles where role_code = 'rh-store') = array['store-scanning', 'stock.upper.view', 'stock'], j::text);
  j := public.admin_import_roles(admin_token, '[{"code":"rh-orders","name":"RH Orders","permissions":["orders-cancel"]}]', 'pc2', '{"rh-orders":"MERGE"}');
  r := r || pg_temp.chk('MERGE gives the union',
    (j->>'ok')::boolean and (select permissions from public.account_roles where role_code = 'rh-orders') = array['orders-cancel', 'orders-enter'], j::text);

  -- ── Sign-in on computer B; F6 links ──
  perform set_config('request.jwt.claims', jsonb_build_object('sub', dev_b, 'role', 'authenticated')::text, true);
  j := public.claim_existing_account('rh-p1-b', 'p1@rh.test', 'Wrong0pass', 'Person One', null, 'p1b');
  r := r || pg_temp.chk('claim with the wrong cloud password is refused', j->>'reason' = 'EMAIL_TAKEN'
    and not exists (select 1 from public.person_local_accounts where local_user_id = 'rh-p1-b'), j::text);
  j := public.claim_existing_account('rh-p1-b', 'p1@rh.test', 'Passw0rd1', 'Person One', null, 'p1b');
  p1_token := j->>'token';
  r := r || pg_temp.chk('F6: a second computer''s account links to the person', (j->>'linked')::boolean
    and j#>>'{person,personId}' = 'rh-p1'
    and exists (select 1 from public.person_local_accounts where device_id = 'rh-dev-b' and local_user_id = 'rh-p1-b' and person_id = 'rh-p1'), j::text);
  j := public.verify_login('admin@rh.test', 'Passw0rd1');
  admin_token := j->>'token';
  r := r || pg_temp.chk('admin signs in on B with a new session key', (j->>'ok')::boolean and j#>>'{sessionKey,secret}' ~ '^[0-9a-f]{64}$', j::text);
  j := public.admin_link_local_account(admin_token, 'rh-p2', 'rh-dev-b', 'old-user-7', 'akram');
  r := r || pg_temp.chk('D5: admin maps an old account', (j->>'ok')::boolean and (j#>>'{localAccount,linked}')::boolean, j::text);
  j := public.admin_link_local_account(admin_token, 'rh-p1', 'rh-dev-b', 'old-user-7', 'akram');
  r := r || pg_temp.chk('an account linked to someone else is refused', j->>'reason' = 'LINKED_TO_ANOTHER_PERSON', j::text);
  j := public.admin_unlink_local_account(admin_token, 'rh-dev-b', 'old-user-7', 0);
  r := r || pg_temp.chk('unlink on a stale revision is refused', j->>'reason' = 'CHANGED_SINCE', j::text);
  j := public.admin_unlink_local_account(admin_token, 'rh-dev-b', 'old-user-7', 1);
  r := r || pg_temp.chk('unlink marks, never deletes', (j->>'ok')::boolean
    and exists (select 1 from public.person_local_accounts where local_user_id = 'old-user-7' and unlinked_at is not null), j::text);
  j := public.account_state();
  r := r || pg_temp.chk('account_state lists the links', jsonb_array_length(j->'localAccounts') = 5, coalesce(j->>'localAccounts', j::text));
  select count(*) into n from public.sync_event_log where aggregate_type = 'PERSON_LOCAL_ACCOUNT' and aggregate_id like 'rh-dev-%';
  r := r || pg_temp.chk('links travel as PERSON_LOCAL_ACCOUNT', n = 6, n::text);

  -- ── Signatures: the app's test vector, checked by the cloud ──
  insert into public.people (id, email, display_name, verifier, status) values
    ('person-ahmed', 'ahmed@rh.test', 'Ahmed', 'x', 'APPROVED');
  insert into public.person_session_keys (key_id, person_id, device_id, auth_user_id, secret, expires_at) values
    ('11111111-1111-4111-8111-111111111111', 'person-ahmed', 'fd435526-69ba-45f9-bfa0-c1f5933433cd', dev_a,
     decode(repeat('11', 32), 'hex'), now() + interval '7 days');
  j := public.verify_record_signature('11111111-1111-4111-8111-111111111111', '6f1c2d3e-4b5a-4c6d-8e7f-001122334455',
    'CASH_VOUCHER', 'cv-200008', 3, '{"amountPaisa":250000,"narration":"کرایہ"}', 'person-ahmed',
    'fd435526-69ba-45f9-bfa0-c1f5933433cd', 7, 'eb5d7c07014981b8c971eb0990c4df635b5d5b48257e130da13c68a1f509c01b');
  r := r || pg_temp.chk('the app''s signature vector is VALID in the cloud', j->>'result' = 'VALID' and not (j->>'keyRevoked')::boolean, j::text);
  r := r || pg_temp.chk('the body hash matches the app''s',
    encode(extensions.digest(convert_to('{"amountPaisa":250000,"narration":"کرایہ"}', 'UTF8'), 'sha256'), 'hex')
      = 'ae4839ca65e8d71431826128370b07b184881bc4daf992157bffb349b986436e', '');
  j := public.verify_record_signature('11111111-1111-4111-8111-111111111111', '6f1c2d3e-4b5a-4c6d-8e7f-001122334455',
    'CASH_VOUCHER', 'cv-200008', 3, '{"amountPaisa":260000,"narration":"کرایہ"}', 'person-ahmed',
    'fd435526-69ba-45f9-bfa0-c1f5933433cd', 7, 'eb5d7c07014981b8c971eb0990c4df635b5d5b48257e130da13c68a1f509c01b');
  r := r || pg_temp.chk('a changed amount is BAD_SIGNATURE', j->>'result' = 'BAD_SIGNATURE', j::text);
  j := public.verify_record_signature('11111111-1111-4111-8111-111111111111', '6f1c2d3e-4b5a-4c6d-8e7f-001122334455',
    'CASH_VOUCHER', 'cv-200008', 3, '{"amountPaisa":250000,"narration":"کرایہ"}', 'person-ahmed',
    'fd435526-69ba-45f9-bfa0-c1f5933433cd', 8, 'eb5d7c07014981b8c971eb0990c4df635b5d5b48257e130da13c68a1f509c01b');
  r := r || pg_temp.chk('a changed permission version is BAD_SIGNATURE', j->>'result' = 'BAD_SIGNATURE', j::text);
  j := public.verify_record_signature('11111111-1111-4111-8111-111111111111', '6f1c2d3e-4b5a-4c6d-8e7f-001122334455',
    'CASH_VOUCHER', 'cv-200008', 3, '{"amountPaisa":250000,"narration":"کرایہ"}', 'rh-p1',
    'fd435526-69ba-45f9-bfa0-c1f5933433cd', 7, 'eb5d7c07014981b8c971eb0990c4df635b5d5b48257e130da13c68a1f509c01b');
  r := r || pg_temp.chk('someone else''s key is KEY_NOT_FOR_THIS_PERSON', j->>'result' = 'KEY_NOT_FOR_THIS_PERSON', j::text);
  j := public.verify_record_signature('11111111-1111-4111-8111-111111111111', '6f1c2d3e-4b5a-4c6d-8e7f-001122334455',
    'CASH_VOUCHER', 'cv-200008', 3, '{"amountPaisa":250000,"narration":"کرایہ"}', 'person-ahmed',
    'rh-dev-b', 7, 'eb5d7c07014981b8c971eb0990c4df635b5d5b48257e130da13c68a1f509c01b');
  r := r || pg_temp.chk('another computer is KEY_NOT_FOR_THIS_DEVICE', j->>'result' = 'KEY_NOT_FOR_THIS_DEVICE', j::text);
  j := public.verify_record_signature(gen_random_uuid(), '6f1c2d3e-4b5a-4c6d-8e7f-001122334455',
    'CASH_VOUCHER', 'cv-200008', 3, '{}', 'person-ahmed', 'fd435526-69ba-45f9-bfa0-c1f5933433cd', 7, repeat('0', 64));
  r := r || pg_temp.chk('an unknown key is UNKNOWN_KEY', j->>'result' = 'UNKNOWN_KEY', j::text);
  j := public.verify_record_signature('11111111-1111-4111-8111-111111111111', E'line\nbreak',
    'CASH_VOUCHER', 'cv-200008', 3, '{}', 'person-ahmed', 'fd435526-69ba-45f9-bfa0-c1f5933433cd', 7, repeat('0', 64));
  r := r || pg_temp.chk('a field with a line break is FIELDS_INVALID', j->>'result' = 'FIELDS_INVALID', j::text);

  -- A key issued at a real sign-in signs and verifies; revoking the person marks it.
  select k.key_id, encode(k.secret, 'hex') into sk_id, secret from public.person_session_keys k
   where k.person_id = 'rh-p1' and k.device_id = 'rh-dev-b' order by k.issued_at desc limit 1;
  sig := encode(extensions.hmac(convert_to(public.record_signature_message('c-1', 'PARTY', 'p-9', null, '{"a":1}', 'rh-p1', 'rh-dev-b', 4), 'UTF8'),
                                decode(secret, 'hex'), 'sha256'), 'hex');
  j := public.verify_record_signature(sk_id, 'c-1', 'PARTY', 'p-9', null, '{"a":1}', 'rh-p1', 'rh-dev-b', 4, sig);
  r := r || pg_temp.chk('a sign-in key signs a new record (no base revision)', j->>'result' = 'VALID', j::text);

  -- ── Who may write what: every row of the table ──
  select count(distinct aggregate_type) into n from public.record_type_permissions;
  r := r || pg_temp.chk('the table covers every log type it can (34 without PICTURE)',
    n = (select count(*) from public.sync_aggregate_types t where t.aggregate_type in (select aggregate_type from public.record_type_permissions)) and n >= 34,
    n::text);
  ok := true; detail := '';
  insert into public.people (id, email, display_name, verifier, status) values ('rh-probe', 'probe@rh.test', 'Probe', 'x', 'APPROVED');
  for row in select * from public.record_type_permissions loop
    update public.people set extra_permissions = '{}' where id = 'rh-probe';
    if public.person_may_write('rh-probe', row.aggregate_type, row.action) then
      ok := false; detail := detail || format('%s/%s allowed with nothing; ', row.aggregate_type, row.action);
    end if;
    if not ('@admin' = any (row.permission_codes)) and not exists (select 1 from unnest(row.permission_codes) c where c like 'system-%') then
      update public.people set extra_permissions = row.permission_codes where id = 'rh-probe';
      if not public.person_may_write('rh-probe', row.aggregate_type, row.action) then
        ok := false; detail := detail || format('%s/%s refused with %s; ', row.aggregate_type, row.action, row.permission_codes);
      end if;
    end if;
    if public.person_may_write('rh-admin', row.aggregate_type, row.action)
       = exists (select 1 from unnest(row.permission_codes) c where c like 'system-%') then
      ok := false; detail := detail || format('%s/%s wrong for the admin; ', row.aggregate_type, row.action);
    end if;
  end loop;
  r := r || pg_temp.chk('every row: nothing refuses, its codes allow, admin passes all but system rows', ok, detail);
  r := r || pg_temp.chk('an unlisted (type, action) is refused', not public.person_may_write('rh-admin', 'CASH_VOUCHER', 'no-such-action'), '');
  r := r || pg_temp.chk('M2: Enter Orders may ask for a colour',
    public.person_may_write('rh-p2', 'ARTICLE_COLOR_REQUEST', 'create') = false, 'p2 has no orders-enter yet');
  perform public.admin_change_access(admin_token, 'rh-p2', '[{"op":"addRole","code":"rh-orders"}]');
  r := r || pg_temp.chk('M2: given Orders, the colour request is allowed', public.person_may_write('rh-p2', 'ARTICLE_COLOR_REQUEST', 'create'), '');

  -- ── The system actor ──
  j := public.admin_create_system_actor(admin_token, 'rh-dev-a');
  r := r || pg_temp.chk('system actor created for computer A', (j->>'created')::boolean and (j#>>'{person,isSystem}')::boolean
    and j#>'{person,roleCodes}' = '["system-article-colours"]'::jsonb and j#>>'{person,personId}' = 'system-rh-dev-a', j::text);
  j := public.admin_create_system_actor(admin_token, 'rh-dev-a');
  r := r || pg_temp.chk('creating it again changes nothing', (j->>'ok')::boolean and not (j->>'created')::boolean, j::text);
  j := public.verify_login('system+rh-dev-a@777.invalid', 'anything1');
  r := r || pg_temp.chk('the system actor cannot sign in', j->>'reason' = 'SYSTEM_ACCOUNT', j::text);
  j := public.claim_existing_account('rh-x', 'system+rh-dev-a@777.invalid', 'anything1', 'X', null, null);
  r := r || pg_temp.chk('its email cannot be claimed', j->>'reason' = 'EMAIL_TAKEN', j::text);
  j := public.admin_reset_password(admin_token, 'system-rh-dev-a', 'Passw0rd9');
  r := r || pg_temp.chk('its password cannot be reset', j->>'reason' = 'SYSTEM_ACCOUNT', j::text);
  j := public.admin_change_access(admin_token, 'system-rh-dev-a', '[{"op":"addRole","code":"rh-store"}]');
  r := r || pg_temp.chk('it cannot be given a human role', j->>'reason' = 'SYSTEM_ACCOUNT', j::text);
  select revision into rev from public.people where id = 'system-rh-dev-a';
  j := public.admin_set_admin(admin_token, 'system-rh-dev-a', true, rev);
  r := r || pg_temp.chk('it cannot be made an admin', j->>'reason' = 'SYSTEM_ACCOUNT', j::text);

  j := public.issue_system_actor_key();   -- computer B has no system actor
  r := r || pg_temp.chk('another computer cannot get its key', j->>'reason' = 'SYSTEM_ACTOR_NOT_FOUND', j::text);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', dev_a, 'role', 'authenticated')::text, true);
  j := public.issue_system_actor_key();
  j2 := public.issue_system_actor_key();
  r := r || pg_temp.chk('computer A gets its system key', (j->>'ok')::boolean and j#>>'{sessionKey,secret}' ~ '^[0-9a-f]{64}$'
    and j->>'personId' = 'system-rh-dev-a', j::text);
  r := r || pg_temp.chk('a new system key replaces the old',
    (select revoked_reason from public.person_session_keys where key_id = (j#>>'{sessionKey,keyId}')::uuid) = 'SYSTEM_KEY_REPLACED'
    and (select revoked_at from public.person_session_keys where key_id = (j2#>>'{sessionKey,keyId}')::uuid) is null, '');
  sig := encode(extensions.hmac(convert_to(public.record_signature_message('c-2', 'ARTICLE_SIZE', 'sz-1', 5, '{"colours":["BLACK"]}',
                'system-rh-dev-a', 'rh-dev-a', (j2->>'permissionVersion')::bigint), 'UTF8'), decode(j2#>>'{sessionKey,secret}', 'hex'), 'sha256'), 'hex');
  j := public.verify_record_signature((j2#>>'{sessionKey,keyId}')::uuid, 'c-2', 'ARTICLE_SIZE', 'sz-1', 5, '{"colours":["BLACK"]}',
         'system-rh-dev-a', 'rh-dev-a', (j2->>'permissionVersion')::bigint, sig);
  r := r || pg_temp.chk('a colour fill signed by the system actor verifies, attributed to it', j->>'result' = 'VALID', j::text);
  r := r || pg_temp.chk('the system actor may fill colour gaps and fulfil requests',
    public.person_may_write('system-rh-dev-a', 'ARTICLE_SIZE', 'fill-colour-gaps')
    and public.person_may_write('system-rh-dev-a', 'ARTICLE_COLOR_REQUEST', 'fulfil'), '');
  r := r || pg_temp.chk('and nothing else',
    not public.person_may_write('system-rh-dev-a', 'CASH_VOUCHER', 'create')
    and not public.person_may_write('system-rh-dev-a', 'ARTICLE_SIZE', 'change-colours')
    and not public.person_may_write('system-rh-dev-a', 'ARTICLE_COLOR_REQUEST', 'create'), '');
  r := r || pg_temp.chk('no human, admin included, may do the system''s jobs',
    not public.person_may_write('rh-admin', 'ARTICLE_SIZE', 'fill-colour-gaps') and not public.person_may_write('rh-p2', 'ARTICLE_COLOR_REQUEST', 'fulfil'), '');

  -- ── Revoking stops keys, and a revoked person loses every write ──
  perform set_config('request.jwt.claims', jsonb_build_object('sub', dev_b, 'role', 'authenticated')::text, true);
  select revision, permission_version into rev, v1 from public.people where id = 'rh-p1';
  j := public.admin_set_status(admin_token, 'rh-p1', 'REVOKED', rev);
  r := r || pg_temp.chk('revoking raises the version and stops every key',
    (j->>'ok')::boolean and (select permission_version from public.people where id = 'rh-p1') > v1
    and not exists (select 1 from public.person_session_keys where person_id = 'rh-p1' and revoked_at is null)
    and (select revoked_reason from public.person_session_keys where key_id = sk_id) is not null, j::text);
  r := r || pg_temp.chk('a revoked person may write nothing', not public.person_may_write('rh-p1', 'STOCK_EVENT', 'create')
    and not public.person_may_write('rh-p1', 'GATEPASS', 'create'), '');
  j := public.verify_record_signature(sk_id, 'c-1', 'PARTY', 'p-9', null, '{"a":1}', 'rh-p1', 'rh-dev-b', 4,
    encode(extensions.hmac(convert_to(public.record_signature_message('c-1', 'PARTY', 'p-9', null, '{"a":1}', 'rh-p1', 'rh-dev-b', 4), 'UTF8'), decode(secret, 'hex'), 'sha256'), 'hex'));
  r := r || pg_temp.chk('a change signed before revoking still verifies, marked keyRevoked', j->>'result' = 'VALID' and (j->>'keyRevoked')::boolean, j::text);

  -- ── Clients cannot reach the secrets or the checks ──
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', jsonb_build_object('sub', dev_a, 'role', 'authenticated')::text, true);
  j := public.verify_login('p2@rh.test', 'Passw0rd1');
  r := r || pg_temp.chk('a computer''s login may call verify_login', (j->>'ok')::boolean, j::text);
  begin perform public.verify_record_signature(sk_id, 'c', 'PARTY', 'p', null, '{}', 'rh-p1', 'rh-dev-b', 1, repeat('0', 64));
        r := r || pg_temp.chk('clients cannot call verify_record_signature', false, 'it ran');
  exception when insufficient_privilege then r := r || pg_temp.chk('clients cannot call verify_record_signature', true); end;
  begin perform 1 from public.person_session_keys limit 1;
        r := r || pg_temp.chk('clients cannot read session keys', false, 'it read');
  exception when insufficient_privilege then r := r || pg_temp.chk('clients cannot read session keys', true); end;
  begin perform public.person_may_write('rh-admin', 'PARTY', 'create');
        r := r || pg_temp.chk('clients cannot call person_may_write', false, 'it ran');
  exception when insufficient_privilege then r := r || pg_temp.chk('clients cannot call person_may_write', true); end;
  begin perform public.issue_person_token('rh-admin');
        r := r || pg_temp.chk('clients cannot mint tokens', false, 'it ran');
  exception when insufficient_privilege then r := r || pg_temp.chk('clients cannot mint tokens', true); end;
  begin perform 1 from public.record_type_permissions limit 1;
        r := r || pg_temp.chk('clients cannot read the permission table directly', false, 'it read');
  exception when insufficient_privilege then r := r || pg_temp.chk('clients cannot read the permission table directly', true); end;
  execute 'reset role';

  -- ── Leases are untouched ──
  r := r || pg_temp.chk('domain leases unchanged', (select count(*) from public.domain_leases) = leases_before, '');
  r := r || pg_temp.chk('push_leased_record and current_leases still callable by computers',
    has_function_privilege('authenticated', 'public.push_leased_record(bigint, uuid, jsonb)', 'execute')
    and has_function_privilege('authenticated', 'public.current_leases()', 'execute'), '');

  raise exception 'STAGE2_REHEARSAL passed=% failed=% %',
    (select count(*) from unnest(r) x where x like 'PASS%'), (select count(*) from unnest(r) x where x like 'FAIL%'),
    E'\n' || array_to_string(r, E'\n');
end;
$rehearsal$;
