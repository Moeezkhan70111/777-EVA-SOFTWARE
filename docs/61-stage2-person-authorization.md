# 61 — Stage 2: person authorization foundation

Stage 2 of docs/57 and docs/58, built on v0.6.26 (fd0c79f). It lays the foundation only. In v0.6.26,
`CLOUD_ACCOUNTS_SWITCH_READY` is false, so no live computer calls any of this. Computer leases stay the only
thing that authorizes a sync write.

## What is built

| Item | Where |
| --- | --- |
| F1: roles come up from every computer, KEEP_BOTH offered first (D8) | cloud 049; `adminImportRoles`; desktop `copyRolesBeforeSwitch` sends every role at each switch, `rolesToCopyUp` offers the roles the cloud has not seen |
| F2: the suggestion carries every role held and every old screen | `suggestionFrom` (desktop `cloudAdmin.ts`) |
| F3: several roles per person; removing one recalculates from the rest | cloud 047; local 135; `personWaitsFor` |
| F4: every access change runs under one lock, (777,2) taken before (777,1) | cloud 048 |
| F5: access changes are sent as deltas | cloud 048; `adminChangeAccess` |
| F6: an admin links each person's old local accounts (D5) | cloud 052; local 135 `person_local_accounts` |
| Permission version | cloud 047 `people.permission_version`; local 135 `app_users.permission_version` |
| Permission table for 34 record types (+ PICTURE once 045 is applied) | domain `recordPermissions.ts`; cloud 050 |
| Signed writes, with a key for each person and computer | cloud 051; sync `recordSignature.ts` (HMAC-SHA256). **Replaced in Stage 3b by Ed25519 (docs/63, O6)**: nothing signs with 051 keys, and its secrets stop being issued. |
| System actor for PC1's colour work (U10, M2) | cloud 053 |

M1, M3, M4 and M5 keep today's rules. For M2, the permission table records that Enter Orders users may request a
colour and that the system actor fulfils the request. `requestArticleColor` is unchanged.

## Not built, on purpose

- **Stage 3:** push signing, actor stamping on queued changes, and the cloud refusing an unsigned or unauthorized
  write. Today no write is signed or checked against a person.
- **D1, D2, D3, D4, D6:** still undecided at Stage 2. (D6 was decided 7 Dec 2026: docs/63.) **D7** (the admin's daily Dashboard list) belongs to a later stage.
- **UI:** there is no access screen yet for several roles, for role-import conflicts, or for linking old accounts.
  The switch flow refuses with ROLES_DIFFER and shows the names involved.
- **Session-key storage on the computer (DPAPI):** not built. The key is read and validated, never stored. (Stage 3
  stores an Ed25519 private key instead, wrapped with the person's password and DPAPI: docs/63 §4.1.)
- **Choosing which computer runs the automatic jobs:** stays as it is today. Nothing writes as the system actor yet.
- **Source names for role imports:** `roleImportSource` (`ws<4 hex>`, or `pc` as a fallback) is provisional.

## Local SQLite 135

The up migration rebuilds `user_role_assignments` with the key `(user_id, role_code)` and keeps every row. It adds
`app_users.permission_version` (default 1) and the table `person_local_accounts`. Local screens still give a person
one role: `assignUserRole` replaces the role, and readers take the first role by code.

The down migration keeps the first role of each person by code and drops the link table.

## Cloud 047–053

Apply 020–025 first, then 047 to 053 in order. Roll back in reverse: 053 down to 047.

None of the down migrations deletes a person. 053 down revokes system actors and marks their role deleted.

`rehearse_stage2_on_test.sql` runs 75 checks inside one block. It ends by raising
`STAGE2_REHEARSAL passed=… failed=…`, so everything it changed rolls back.

TEST does not have 045, so 050 skips the PICTURE rows there.

## System actor rules

- Its id is `system-<device_id>`. Its email is `system+<device_id>@777.invalid`.
- It holds only the role `system-article-colours`, whose rows are ARTICLE_SIZE fill-colour-gaps and
  ARTICLE_COLOR_REQUEST fulfil.
- No one can sign in as it: `verify_login` refuses SYSTEM_ACCOUNT, `person_from_token` never returns it, and
  claim/sign-up treat its email as already taken.
- An admin cannot reset its password or give its role to a person.
- Only its own computer can get its key (`issue_system_actor_key`, valid 30 days). A new key replaces the old one.
