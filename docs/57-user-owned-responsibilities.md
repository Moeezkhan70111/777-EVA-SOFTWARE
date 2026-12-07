# 57 — Responsibilities belong to people, not computers

**Status: FINAL IMPLEMENTATION SPECIFICATION — design only (consolidated 4 Dec 2026).**
**Nothing here is built. Production is untouched: no production SQL was run for this version, no code was changed,
nothing was released.** Building starts only after the owner settles the open decisions in §17.

Owner, 3 Dec 2026: *"All business responsibilities must belong to users, not computers. A user's responsibilities
and permissions must remain exactly the same regardless of which computer they use. Computers are simply terminals."*

This replaces the **single writer per domain, per computer** model of `docs/37 §W` (leases). It builds on the cloud
accounts of `docs/41` (local 100, cloud 020–025: built, on TEST only, switched off). Leases are **retired** (§14), never
moved from one computer to another.

**Amended 7 Dec 2026 by docs/63 (D6 offline authorisation, owner decisions O1–O6 and T1–T5).** Where this document
and docs/63 differ on signatures, keys, permission versions on queued changes, offline timing or online-only money,
**docs/63 governs**:
- signatures are **Ed25519** (not HMAC);
- the PC never stamps the permission version it is judged by;
- offline writes by a person whose access was removed are accepted only when a cloud checkpoint proves they existed
  before the removal, otherwise kept for an administrator (§10, §13, §17 below are marked).

How to read it: §1–§3 are the starting point and the shape; §4–§12 are the rules, each one final; §13 is the full data
model; §14–§16 are how it is switched on and tested; §17 is what is still open; §18–§19 are the checks that this
version is complete and consistent.

---

## 1. Starting point (read from the code, 3–4 Dec 2026)

| Area | Today | Where |
|---|---|---|
| Who may write a domain | The **computer** holding its lease. 9 domains, 34 record types. | cloud `domain_leases`, `leased_record_types`, `lease_holds()`; app `main/leaseGuard.ts`, `main/leaseChannels.ts` (128 write channels) |
| Cloud check on a write | `push_leased_record` refuses `NOT_LEASE_HOLDER` unless the pushing **device** holds the domain at that lease epoch | cloud 011/013 |
| Revisions | The writer computes `local + 1` on its own computer (`buildLeasedRevisions`, `masterRecords.ts`). Safe only because one computer writes a domain. | `sync_record_revisions` |
| Same revision, different body | Cloud refuses `REVISION_CONFLICT`, but the losing computer has already recorded the revision as held and keeps its own body (`applyRevision` skips a held revision): **silent divergence** if two computers ever write one record. | `push_leased_record`, `leasedRecordContracts.ts` |
| Append-only events | Already written from several computers, deduplicated by construction | cloud 015, 026 |
| People, passwords, roles | **Per computer** (local mode). Cloud accounts built (020–025 on TEST only), `CLOUD_ACCOUNTS_SWITCH_READY = false`. **One role per person** (cloud `people.role_code`, local `user_role_assignments` primary key `user_id`). | `accountsMode.ts`, `cloudAccounts.ts` |
| Admin functions (020) | `admin_set_access` locks only the target row; the last-admin check can be raced; the app sends a person's **whole** access, so a stale admin overwrites another's change | cloud 020, `cloudAdmin.ts` `sendAccess` |
| Screen permissions | 61 codes (`PERMISSION`, `@erp/domain`), checked in the main process on every call (`Authorizer` re-reads the session) | `main/authorize.ts` |
| Who did it | Inconsistent free-text `created_by`; nothing names the person on a synced revision | local schema |
| Document numbers | One **number block per computer**; cloud registry keeps a block on one device for ever; blocks 1–99 | `numberRange.ts`, cloud 018 |
| Cloud lock keys | `pg_advisory_xact_lock(777, 1)` is the sync-log ordering lock, taken by every log trigger (003 onwards, including 020's `PERSON` / `ACCOUNT_ROLE` triggers). No other key is used. | cloud 003, 020 |

**Why leases exist** (`docs/37 §1a`): with one writer per domain, two computers never edit the same record offline, so
nothing needs merging. Deleting them without a replacement brings back two edits of one gatepass, a bill out of step
with its gatepass, a reservation used twice, two machine programs for one machine and day, duplicate run numbers.

So the job is: **replace the guarantee leases give (no silent overwrite) with one that depends on the person and the
record, never on the computer.**

---

## 2. Three identities, three jobs

| Identity | Decides | Never decides |
|---|---|---|
| **Person** (cloud `people`) | Every business responsibility; the name on every record | — |
| **Computer** (`device_accounts`, `device-identity.json`) | Technical only: enrolled installation, sync cursor, number block, diagnostics | Any business permission. A computer holds no domain. |
| **Record** (id + cloud revision) | Whether a change is based on the latest version | — |

---

## 3. Architecture

```
  Person signs in on any enrolled computer
        │  cloud verify_login → person snapshot + PERSON SESSION KEY (this person, this computer)
        ▼
  App engine (main process)
        │  permissionGuard: does THIS PERSON hold the permission for this write?    (replaces leaseGuard)
        │  write class of the record (§5): event / new document / online save / master change / decision
        ▼
  Local SQLite ── the change is signed: change id, person, computer, key, chain counter, base revision (docs/63 §4.2)
        │
        ▼  outbox (offline queue, existing mechanism)          ── or, for online-only classes, called directly ──
  Cloud push_record() / save_sent_document() / decision functions
        │  1. enrolled, active computer?                       (as today)
        │  2. change id already accepted? → return that result (idempotent retry)
        │  3. signature valid for this person + computer?  (Ed25519, registered public key; docs/63 §4.6)
        │  4. permission (docs/63 §4.7 decision table; replaces the §10.2 rule)
        │  5. base revision == current?  yes → accept, cloud assigns current + 1    no → CONFLICT, kept, never applied
        ▼
  sync_event_log (append-only) ──► every computer applies accepted revisions in log order
                                    a refused change goes to its maker's Conflicts inbox (§6)
```

---

## 4. Responsibilities and access

### 4.1 No assignment rule is enforced
*Owner, 3 Dec 2026: "Our normal business practice is to assign one user to handle one responsibility. However, this
must not be a software enforced restriction."*

- Person ↔ responsibility is **many-to-many**, no limit on either side, including **none**.
- Nothing asks "who is THE person for Accounts". No domain owner, no "responsible user" field, no check that refuses a
  second holder or a missing one.
- **Data integrity never relies on assignment.** Every rule in §5–§9 is per record.

**Business practice (owner, 4 Dec 2026):** normally one designated employee per responsibility (store, accounts, sales
and dispatch, production), with Admin supervising every department with full access. Sharing is allowed, not expected.

- **No machinery for routine sharing:** no merge tools, department queues, hand-offs or presence indicators.
- Record-level protection exists for, in order of frequency: (1) one person on two computers, (2) Admin and the
  designated employee in one department, (3) several sessions at once, (4) rarely, two holders of one responsibility.
  The same per-record rules cover all four.
- The access screen lists every responsibility with its holders and shows **"Nobody assigned"** where there are none.
  Information only; nothing is refused because of it.

### 4.2 Roles, extras, admin
1. **A responsibility is a role**: a named set of the existing permission codes (Raw Material Store, Accounts, Sales &
   Dispatch, Orders, Production, or any role an admin makes).
2. A person holds **any number of roles** (`person_roles`) plus **extra screens** (`extra_permissions`, as today).
3. **Admin** is the existing `people.is_admin` flag, not a role. An admin holds every permission. Several admins are
   allowed. The first one is made once in the SQL editor (`make_first_admin`); after that, admins make admins.
4. **Effective permissions** = union of every held role's screens + extras (or everything, for an admin).
   Recalculated in the same transaction that applies a `PERSON` or `ACCOUNT_ROLE` revision ("empty, then rebuild",
   `persistPermissions`, `docs/41 §13`); takes effect at the person's **next action** on that computer, because every
   action re-reads the session. Removing one role recalculates from the rest. (F3)
5. **Permission version.** `people.permission_version` rises whenever the person's **effective permissions** change:
   a role added or removed, extras changed, admin flag, status (approved, revoked), **and** an edit to the screens of
   any role they hold (`admin_save_role` raises it for every holder in the same transaction). It is separate from
   `people.revision`, which also rises on password changes.
6. **Writes map to permissions**, not domains: `record_type_permissions (aggregate_type, action, permission_code)`,
   for example `CASH_VOUCHER / create / CASH_VOUCHER_FORM`. The same table ships in `@erp/domain`; a test compares it
   with the cloud copy, so the app and the cloud ask one question. (Its contents: §17 U3.)

### 4.3 Changing access safely (F4, F5)
- **One lock.** `admin_set_access`, `admin_save_role`, `admin_delete_role` and `admin_import_roles` first take
  `pg_advisory_xact_lock(777, 2)`, then do every check (last admin, role exists, role in use). Lock order is always
  `(777, 2)` then `(777, 1)` (the log trigger), never the reverse, so they cannot deadlock. Two admins acting at once
  are taken one after the other: the company can never be left with no admin, a deleted role can never be assigned.
- **Changes are sent as deltas**: add role, remove role, add extra screen, remove extra screen. Deltas on different
  things commute, so two admins changing different things both succeed. Deltas never carry the whole person.
- **State changes carry the revision the admin saw** (`p_expected_revision` = `people.revision`): approve, reject,
  revoke, make or remove admin, and an edit of a role's screens (`account_roles.revision`). Changed since: refused,
  "changed by <admin> at <time>", and the screen reloads.
- **Last admin** (`LAST_ADMIN`) and **own access** (`CANNOT_CHANGE_OWN_ACCESS`) stay in the database functions. The
  screen is never the guard.
- `admin_from_token` keeps checking APPROVED + admin on every call, so a demoted admin is refused at once.

---

## 5. The write model, by record class

Each record type gets exactly one class. The class, never a computer, decides how it is written safely. All classes
use the one revision model of §6.1.

| Class | Record types | Offline? | Rule |
|---|---|---|---|
| **A. Events** (append only) | stock events, carton stock events, QR, production, raw material QR and batches | **Yes** | Insert only; id from the computer's serial block; duplicates dropped. Now also permission-checked (§10.2). |
| **B. New documents** | cash, claim and purchase vouchers, sale returns, store hand vouchers, gatepasses, bills, customer orders, manual production, stock adjustments, party claim requests | **Yes** | New UUID, number from this computer's block (§8). Pushed with base revision 0; the cloud makes it revision 1. |
| **C. Changing or cancelling a document** | edit or delete of any class B document | **Own unsent document: yes. Sent: online save** | §6.2. |
| **D. Master data** | parties, party groups, products (sizes, variants, groups, series), materials and categories, units, machines, work sections, colour translations, employees | **Yes, with conflict check** | Ids from the natural key where possible (products already: article + colour + size). Changes carry a base revision (§6.1). Taken names: §6.3. |
| **E. Decisions** | approvals, stock correction reviews, removal requests, party claim posting/rejection, permission requests, conflict resolutions | **Online** | First decision wins; the second is refused visibly (`docs/37 D3`). |
| **F. Allocations** | carton move-out reconciled to the oldest open gatepass line (FIFO), order allocations | **Yes, as a derived result** | Not stored as a write: every computer computes it the same way from the log. Own design (§17 D3). |
| **G. Admin and accounting setup** | opening balances, ledger archive imports and pages, number corrections, accounts setup | **Online, admin only** | Rare, high impact; same online save as class C. |

**Machine programs:** one per machine per day becomes a **derived id** (machine + date) for new programs; existing
programs keep their ids. Runs and lines get UUIDs and an ordering key instead of `MAX + 1`. A program already in the
cloud is changed by online save (class C).

---

## 6. Conflicts: detected, kept, never silently applied

### 6.1 One revision model for every class (F7)
- **The cloud assigns revision numbers.** A change carries its **base revision**: the cloud revision it started from
  (0 for a new record). No computer computes `local + 1` any more.
- `base == current` → accepted; the cloud writes `current + 1` with person, computer, permission version and change id.
- `base < current` → **CONFLICT**: not applied anywhere, stored in `record_conflicts` with both bodies, the person, the
  computer, the reason and the time.
- **Every change has a change id** (UUID, made when the person saves). The cloud keeps it with the accepted revision.
  A retry of an accepted change (app killed mid-push, lost reply) returns the original result instead of looking like
  a conflict. This replaces today's "same revision, same body" idempotency, which needs writer-computed numbers.
- **No computer believes its own change before the cloud accepts it.** Locally each synced record keeps two things:
  the **cloud copy** (`sync_record_revisions.cloud_revision` and its body) and, if any, **one pending change** in the
  outbox (base revision, body, person, change id).
  - The screen shows the pending change, marked "not yet sent".
  - Accepted revisions arriving from other computers update the cloud copy, never the pending change.
  - Push accepted → the pending change becomes the cloud copy at the revision the cloud returned.
  - Push refused → the local row is **restored to the cloud copy**, and the change goes to its maker's Conflicts inbox.
  - So two computers can never both "hold" one revision number with different bodies.
- **Conflicts inbox**, on any computer the maker signs in to: "Your change to party MUMTAZ CHAPPAL was not saved because
  Ahmed changed it first. Here is theirs and yours." Redo it on the latest, or drop it. An admin sees every open
  conflict. Resolving is a class E decision (online). Nothing is merged automatically.

### 6.2 Online save for sent documents (class C, class G)
Documents carry money and stock, so a change to one already in the cloud is **not queued**:
- Save calls `save_sent_document(change id, record, base revision, body, signature)` at once. The cloud locks the row,
  checks the revision, applies it and assigns `current + 1` in one transaction, and returns the new revision, which the
  computer records directly (no pending state).
- Changed since: refused **at the moment of saving**, on screen ("Admin changed this bill at 11:42. Here is the current
  one."). Nothing half-saved, nothing waiting to fail later.
- Offline: Save says the change needs the internet; the screen keeps what was typed.
- **A gatepass and its bill are one unit** (`docs/23`): the call carries the base revision of both and checks both in
  the same transaction.
- **Unsent documents:** a document not yet in the cloud is changed by **its maker only**, offline, by replacing the one
  pending change (still base 0). Anyone else on that computer sees "not yet sent — made by Ahmed" and can change it once
  it is sent. Whether a document is sent is decided at the moment of saving: if the outbox sent it meanwhile, the save
  becomes an online save with base 1.
- (4 Dec 2026: this replaced a separate edit-lock table. With one designated employee per department, two people
  opening one sent document is rare, and checking at save is as safe with fewer parts.)

### 6.3 Unique things
Names that must be unique (party name, material signature, product key, role name) are unique in the cloud. A second
record with a taken name is a conflict naming the existing record, offering "use that one". The existing
`sync_displaced_records` mechanism, which moves a stale local name aside, stays.

---

## 7. Offline: what works and what needs the internet

| Works offline | Needs the internet |
|---|---|
| Signing in on a computer you signed in to online in the last 7 days | First sign-in on a computer |
| All scanning, production, store receiving and issuing, stock adjustments | Sign-up, approving, changing roles, revoking, resetting passwords |
| Creating every document **except cash vouchers** | Changing or cancelling a **sent** document (class C) and class G setup |
| Changing your own unsent documents | Decisions (class E), including resolving a conflict |
| Creating and changing master data (conflicts caught later) | Enrolling a new computer |
| Reading every screen and printing | **Cash vouchers (every payment and receipt, claim vouchers included): create, change, cancel** (owner, 7 Dec 2026; docs/63 O3, T4) |

A computer offline more than 7 days cannot sign anyone in (owner, 2026-10-23; §17 D1). A signing key's normal life is 24 hours
(docs/63 O4). A computer offline longer keeps working up to the 7 days, and those changes are accepted and flagged
"signed late" (O2) while the person is still authorised.

---

## 8. Document numbering

- Numbers stay **per computer**, as a technical fact: one person on two offline computers would collide with
  per-person blocks; per-computer blocks cannot.
- Existing blocks unchanged (PC2 = 1, PC3 = 2, PC1 = 3; 100,000 numbers per document type per block).
- **New:** a new computer gets the next free block **automatically** at enrolment (`allocate_number_block()`, called
  by the enrolment function). A block stays with one installation for ever (018), and is never reused after retirement.
- The document records the **person** who made it; the number only makes it unique.
- Numbers are never assigned by the cloud at save time (that would stop offline creation).
- **Limit:** blocks run 1–99, so at most 99 installations ever, 3 used. §17 U7.

---

## 9. Stock and ledgers stay correct

- **Stock** = sum of append-only events (class A); the same everywhere, in any order.
- **Below zero offline:** two people issuing the last bag offline both succeed; the result is a visible negative on
  the report, as for gatepasses and adjustments since local 108. A hard stop for chosen items would make issuing them
  online-only (§17 D4).
- **Ledgers** = sums of vouchers, bills, returns, claims. Creating them cannot conflict (class B); changing a sent one
  is an online save (§6.2). Every computer converges on one balance.
- **Shown on every computer** to anyone with the permission (no longer only on the ACCOUNTS computer), with the last
  sync time and "N of your changes not yet sent" beside every balance.

---

## 10. Signatures, audit and revocation

> **Superseded 7 Dec 2026 by docs/63** for §10.1 and §10.2:
> - **Signing:** each person gets an Ed25519 key per PC, registered at online sign-in. It signs for 24 hours and
>   expires after 7 days. The cloud holds public keys only.
> - **Chain and checkpoints:** every signed change joins a per-key hash chain. Cloud-witnessed checkpoints of the chain
>   are the only timing evidence.
> - **The decision** follows docs/63 §4.7:
>   - "any issued key verifies" is replaced;
>   - the stamped-version rule below is withdrawn (the PC chooses the stamp, so it proves nothing);
>   - a revoked person's change is accepted and flagged only if witnessed before the removal, otherwise kept as
>     `UNPROVEN_TIMING` for administrators.
>
> The text below is kept as the history of the decision.

### 10.1 Who made each change
- At online sign-in, `verify_login` issues a **person session key** for this person on this computer, kept in the
  encrypted store (`sessionStore.ts`, DPAPI). Every queued change is signed with it over (change id, record, base
  revision, body hash, person, computer, permission version).
- **Why:** the computer's cloud login is shared by everyone who uses that computer; the signature is what proves which
  person made a queued change pushed hours later.
- The computer **signs** only while the person's offline sign-in is valid (7 days). The cloud **verifies** with any key
  it issued and has not deleted, so a change made on day 6 and pushed on day 9 is still accepted. A revoked person's
  keys are marked revoked, not deleted (§10.2).
- **Honest limit:** someone in control of a computer's Windows account can sign as anyone who signed in there in the
  last 7 days. The signature proves "made through this computer by this person's session", not more.
- Every revision, event and conflict carries `acted_by_person`, `computer_id`, `permission_version`, change id and time.
  The cloud log stays append-only.
- Local documents gain `created_by_person` and `updated_by_person` (ids). Old free-text columns stay; nothing old is
  re-attributed.

### 10.2 Permission check on queued writes (D6)
| At push time | Result |
|---|---|
| Person holds the permission now | Accepted |
| Person does not hold it now, change stamped with a permission version **older** than current (access removed while the computer was offline) | **Accepted and flagged** "made after access was removed", listed for an admin |
| Person does not hold it now, stamped version **equals** current | Refused (cannot happen honestly); kept in `record_conflicts` as `NOT_PERMITTED` |
| Signature invalid, or key unknown | Refused; kept as `BAD_SIGNATURE` |
| Online classes (C, E, G) | Checked against current access only; no flagging |

Flagging, not dropping, because real stock movements physically happened. A flagged document can be cancelled by an
admin like any other.

### 10.3 Revocation
Revoking or removing a role raises the permission version and reaches every online computer within seconds (the log's
doorbell, cloud 016): the computer ends that person's sessions and wipes their offline sign-in. A computer offline at
the time keeps accepting the person until it syncs (at most 7 days); their writes from that window follow §10.2.

---

## 11. Computers

- **Enrolment from the app** (`docs/37 §U.1`): an admin signs in on the new computer and presses "Enrol this
  computer". A Supabase **Edge Function**, which holds the service role on the server and never on a client, checks the
  admin's token, creates the computer's Auth user, `workstations`, `device_accounts` and the next number block, and
  returns the computer's credential once (stored with DPAPI). No dashboard step, no lease to grant.
- The new computer pulls the whole database (backfill, `docs/37 §2.2`); anyone approved can sign in.
- **Retiring** a computer (`device_accounts.is_active = false`) is refused while sync health shows unsent changes from
  it, so nothing made on it is lost. Its number block is never reused.

---

## 12. Accounts: moving the three computers to one set of people (F1, F2, F6)

- **Roles from every computer (F1).** Each computer's roles are copied up as it switches (`admin_import_roles` merges;
  never "only when the cloud is empty", never overwrites, per 025). A role code already in the cloud with the **same**
  screens is the same role. With **different** screens the switch stops and asks the admin: keep both (the second gets
  a new code and name, for example `accounts-pc3` / "Accounts (PC3)", since role names are unique, 020) or merge them
  (the union of screens). Nobody loses a screen without the admin seeing it named (`WOULD_LOSE_ACCESS` stays).
- **The suggestion carries the union (F2)**: role(s), extras, and screens kept only in the old `permissions_json`.
  The person arrives PENDING and an admin approves from it.
- **One person, several old accounts (F6).** Cloud table `person_local_accounts (person_id, device_id,
  local_user_id, local_username, linked_by, linked_at)`. The first claim creates the person (keeping that computer's id,
  as 020 does). The person's accounts on the other computers are **linked**, not refused, by either route:
  - the admin maps them during the switch (§17 D5, the main route), or
  - the person signs in with their cloud password **and** their old local password on that computer.
  The old local account then cannot sign in; its history shows under the person's name through the link. Nothing old
  is rewritten or deleted (20 local tables refer to `app_users`; none is touched).

---

## 13. Data model

All cloud changes are **new migrations after 045**, on top of 020–025 (which stay as written, so TEST and production
end with the same history). Nothing below rewrites or deletes existing data.

### Cloud
| Change | Kind |
|---|---|
| 020–025 re-checked against today's production (026–044 were applied after they were written), then applied | additive |
| `person_roles (person_id, role_code, assigned_by, assigned_at)`, primary key on the pair; filled from `people.role_code`; `people.role_code` kept, never written again; `PERSON` snapshot carries `roleCodes` | new table |
| `people.permission_version` (§4.2.5) | additive column |
| `admin_set_access` → deltas + `p_expected_revision`; `admin_save_role`, `admin_delete_role` take `(777, 2)` and expected revision; new `admin_import_roles` (merge) | changed functions |
| `person_local_accounts`; `claim_existing_account` links instead of refusing | new table, changed function |
| `record_type_permissions` | new table |
| `person_session_keys (key id, person, computer, secret, issued, revoked)`, readable only by security-definer functions; `verify_record_signature()` — **built in 051 (HMAC); replaced in Stage 3b by `person_signing_keys` (Ed25519 public keys), `person_permission_history`, `change_checkpoints` (docs/63 §8.1)** | new |
| `accepted_changes (change_id primary key, record, revision, at)` | new table (idempotency) |
| `push_record(rows)` beside `push_leased_record`: computer, change id, signature, permission, base revision; cloud assigns the revision | new function |
| `save_sent_document(...)` (§6.2) | new function |
| `record_conflicts` (both bodies, person, computer, reason, resolved by/at); resolving is a function, the row is never edited | new table, append-only |
| `domain_leases.mode` (`LEASE` / `PERSON`), read by `push_leased_record` and `push_record` (§14) | additive column |
| `allocate_number_block()`; the enrolment Edge Function | new |
| `push_stock_event`, `push_carton_stock_event`, QR pushes: + signature and permission (§10.2) — **docs/63 §4.11: optional signature parameters as new overloads, verified in shadow while domains are LEASE** | changed function bodies |
| **docs/63:** push Edge Function (Ed25519 verification), `push_record_verified`, `save_online_record` (cash vouchers online-only), `accepted_change_flags`, written drop reason | new |
| RLS: unchanged in spirit; every write only through these functions | — |

### Local (migrations after 133)
| Change | Kind |
|---|---|
| `user_role_assignments` primary key `user_id` → `(user_id, role_code)`, table rebuild keeping every row | rebuild, no loss |
| `sync_record_revisions` gains `cloud_revision`; outbox payload gains change id, base revision, person, permission version, signature — **docs/63: no permission version; key id, algorithm, counter, previous hash, link hash, signature, claimed time** | additive |
| `created_by_person`, `updated_by_person` on every synced table | additive |
| `record_conflicts` (local copy: the person's inbox) | new table |
| local copy of `person_local_accounts` for history readers | new table |
| person session key in `sessionStore.ts` (DPAPI) — **docs/63: Ed25519 private key, wrapped with the person's password, then DPAPI** | no schema |
| machine program runs/lines: ordering key beside the old numbers | additive |

### Application modules
`main/leaseGuard.ts` + `main/leaseChannels.ts` → `permissionGuard.ts` (128 channels kept, mapped to permissions through
`record_type_permissions`); `main/authorize.ts`; `main/cloudAccounts.ts`, `cloudAdmin.ts` (deltas, expected
revision, role import, linking); `ipc/session.ts`; `packages/sync` (`leasedRecordContracts.ts` `applyRevision` with
cloud copy + pending change, `accountContracts.ts`, the push client); `packages/data` (`masterRecords.ts`,
`accountsMode.ts`, `users.ts`, `accounts.ts` `persistPermissions` multi-role, `numberRange.ts`, every document module
for online save and person stamping); new Conflicts screen; access screen with role checkboxes and "Nobody assigned";
Settings loses the lease and number-range cards.

---

## 14. Retiring the leases

Leases are not deleted until the person model has run beside them and agreed with them.

1. **Prerequisite:** F7 (§6.1) is live on every computer. It is harmless under leases (one writer) and required before
   any second writer exists.
2. **Shadow.** Every computer and the cloud compute the person decision beside the lease decision on every write and
   record disagreements. Leases still decide.
3. **One domain at a time**, `domain_leases.mode` `LEASE` → `PERSON`. Order: ORDERS, RAW_MATERIAL_STORE, PARTIES and
   MASTER_DATA, MACHINE_PROGRAMS, CARTON_STOCK, SALES_DISPATCH, APPROVALS, ACCOUNTS last. Revisions continue: the last
   lease-era revision is the base for the first person-era change.
4. **Version gate:** a flip is refused while any active computer last reported a version that does not understand
   `PERSON` mode (`device_accounts.last_seen_version`; minimum version §17 U5).
5. **Drain first:** every computer's queue for that domain is empty (sync health, cloud 014).
6. **Rollback:** `PERSON` → `LEASE` puts the old holder back; revisions accepted under `PERSON` stay.
7. **When every domain is `PERSON`** and a full test cycle has passed: `grant_domain_lease` loses EXECUTE, the lease
   screens go, `domain_leases` stays as history.

---

## 15. Migration steps

| # | Step | Production touched? | Stops anyone? |
|---|---|---|---|
| 1 | Owner settles §17 | No | No |
| 2 | Bring **TEST** to production's state (it lacks 035, 041; `supabase-test` needs re-authorising); 020–025 are already there | No | No |
| 3 | Build everything in §13, all inactive behind shadow mode | No | No |
| 4 | Rehearse on TEST with **copies** of the three computers' databases (PC2 upgrade kit) and two fresh installs; run §16 | No | No |
| 5 | Release with all of it inactive; all three computers install; still local accounts, still leases | App only | No |
| 6 | Apply the cloud migrations to production at a quiet time (additive only); run their check scripts | Yes, additive | No |
| 7 | `make_first_admin`; switch each computer to cloud accounts one at a time, admin present; roles merged (F1); each person mapped to one account (F6, D5) | Accounts only | Minutes per computer while people sign in once |
| 8 | Shadow mode on for a week; read the disagreement report | No | No |
| 9 | Flip domains one at a time (§14), each after drain, version gate and a day of watching | One flag per domain | No |
| 10 | Close the lease functions; keep the tables | Yes | No |

PC2's raw material data is never moved, copied over or rewritten. From step 9 it is writable by any person with the
store responsibility, on any computer.

---

## 16. Test plan

On TEST, with copies of PC1, PC2 and PC3 in `C:\erp-devtest` and two fresh installs (NEW-A, NEW-B). People as the
business runs (owner, 4 Dec 2026): Ali (Store), Ahmed (Accounts), Usman (Sales & Dispatch), Zain (Production), Admin.
The weight is on one person on two computers and Admin in someone's department; sharing is tested once.

**Assignment (allowed, never enforced)**
- 0a. Usman gets Store as well as Sales & Dispatch; removing Store leaves Sales & Dispatch; the access report shows
  what he can still open.
- 0b. Store given to Ali and Usman at once: both work, from any computer.
- 0c. Store removed from everyone: "Store — Nobody assigned"; only Admin writes store records; nothing else breaks.
- 0d. Code search: no check that a responsibility has exactly one holder, or any.
- 0e. Admin does store, accounts, sales and production work in one session, on any computer.

**Access and admins (F1–F6)**
- 1. Ali signs in on PC1, PC2, PC3, NEW-A: same screens on each.
- 2. Admin gives Ali Accounts on PC3; on PC1 his next action has it.
- 3. A person with three roles loses one on PC1: on PC2 (online) the next action is refused for that role's screens and
  allowed for the others; on an offline computer, after it syncs.
- 4. Switch copies of PC1, PC2, PC3 in turn, each with an "Accounts" role holding different screens: the admin is asked
  each time; an old account with screens only in `permissions_json` keeps them; nobody loses a screen unnamed.
- 5. One person with accounts on all three PCs: one cloud person, three linked old accounts, their old records show
  under their name on every PC, no row deleted.
- 6. Two admins demote each other in the same second (scripted, 50 runs): never zero admins.
- 7. Two admins change different things on one person from two computers, one with a stale copy: both changes kept.
  Two admins revoke and approve the same person: the second is refused with the first named.
- 8. One admin deletes a role while another assigns it: never assigned to a deleted role.
- 9. `admin_set_access` called directly to demote the last admin: refused.
- 10. Revoke Ali online: every online computer signs him out. Offline NEW-B: he stays in until it syncs; his writes
  arrive accepted and flagged.
- 11. First sign-in offline: refused with the right message. After 7 days offline: refused.

**Records (F7 and §5–§6)**
- 12. Ali on PC2 and Ahmed on PC1 at once: work never touches.
- 13. Ali on PC1 **and** PC2, both offline, receiving material: every event arrives, stock is the sum, no duplicate
  ids, numbers from two blocks.
- 14. Ali on PC2 and Admin on PC1, both offline, receive and issue one material: every event kept, one figure everywhere.
- 15. Ali (PC2) and Admin (PC3) change one material's details: the second is a conflict in its maker's inbox, the
  loser's computer restored to the cloud copy, nothing overwritten.
- 16. Ali signed in on PC2 and, forgotten, on PC1 changes one party on both, one offline: one version everywhere, the
  other in his Conflicts list.
- 17. Once-only sharing: Ali and Usman, both holding Store, receive one material on two offline computers: every event
  kept, one figure everywhere.
- 18. Two holders change the same material and the same party offline on two computers: after sync every computer
  and the cloud hold the same body (checked record by record), the other change in its maker's inbox.
- 19. Ahmed and Admin open one sent cash voucher and both save: the second save is refused at once, naming Admin's
  change.
- 20. Admin edits a bill while Usman edits its gatepass: whichever saves second is refused; they never disagree.
- 21. Admin on Ahmed's computer opens Ahmed's unsent voucher: shown "not yet sent — made by Ahmed", read only.
- 22. Two people create party "MUMTAZ CHAPPAL" offline: one record; the second gets a conflict offering the first.
- 23. Two people open machine 2's program for today offline: one program, both sets of runs, no duplicate run numbers.
- 24. Two people issue the last bag offline: both events kept, the balance shows below zero.
- 25. Two admins decide the same approval: the first wins, the second is refused visibly.

**Sync**
- 26. A computer offline three days with 200 changes: all pushed in order; balances everywhere equal the paper totals.
- 27. Kill the app mid-push, and drop the cloud's reply: the retry returns the original acceptance (change id),
  nothing lost, nothing doubled, no false conflict.
- 28. A change made on day 6 offline and pushed on day 9: accepted (key verified, not signing).
- 29. A tampered body or a wrong key: refused, kept as `BAD_SIGNATURE`.

**Computers and numbering**
- 30. NEW-A enrols and gets the next free block automatically, NEW-B the one after; no two documents share a number
  across five computers after a day of work on each.
- 31. Retiring a computer with unsent changes is refused.

**Leases retired**
- 32. An old-version computer during the transition: the flip is refused by the version gate.
- 33. After each flip: shadow disagreements zero for that domain; rollback to `LEASE` and forward again, no lost revision.

**Ledgers, stock, audit**
- 34. Customer balances and stock on all five computers equal after sync, and equal a cloud-side recomputation.
- 35. Every record made in the test names its person and computer.

---

## 17. Open decisions

**The decision sheet is docs/58** (4 Dec 2026): consequences of D1–D8, permission questions M1–M5, U1–U12, the
permission mapping for all 34 record types (U3), the TEST recovery plan, production risks and the stages to authorise.

Nothing here blocks writing code for §13 except where marked **blocks**. Everything else has a recommended answer
that the build assumes until the owner says otherwise.

### Owner decisions
| | Question | Recommended |
|---|---|---|
| D1 | A computer offline more than 7 days cannot sign anyone in. Acceptable for the store? | Yes, as decided 2026-10-23 |
| D2 | Changing a document already sent needs the internet. Acceptable? | Yes; creating stays offline |
| D3 | FIFO move-out allocation becomes a computed result instead of a stored write. **Blocks** flipping CARTON_STOCK and SALES_DISPATCH, not the rest. | Yes; needs its own short design (U2) |
| D4 | Offline stock may go below zero and is reported, or some items need online issuing (which?) | Report, as gatepasses do today |
| D5 | Each real person becomes one cloud account; the admin maps their PC1/PC2/PC3 accounts during the switch. Who are the real people, and which old accounts are whose? **Blocks** step 7. | Admin maps, list prepared before step 7 |
| D6 | Writes by a revoked person from an offline window: accept and flag, or refuse | Accept and flag (§10.2). **Refined 7 Dec 2026 (docs/63, O1 Strict):** accept and flag only when a cloud checkpoint proves the change existed before the removal; otherwise kept as `UNPROVEN_TIMING` for an administrator to redo under their own name or drop with a reason. |
| D7 | Who reviews flagged writes and open conflicts, and how often? | Admin, daily list on the Dashboard |
| D8 | When an "Accounts" role differs between PCs (F1), should the default offered be "keep both" or "merge"? | Keep both; merge only when the admin chooses |

### Technical decisions (for whoever builds it)
| | Question | Recommended |
|---|---|---|
| U1 | Signature scheme: HMAC-SHA256 with the secret held in the cloud (pgcrypto `hmac`, table readable only by security-definer functions) or public-key signatures | ~~HMAC~~ **Decided 7 Dec 2026 (docs/63, O6): Ed25519.** The cloud holds no signing secret, so nobody at the cloud can forge a person. Verified in a push Edge Function (T1). |
| U2 | Design of the FIFO projection (D3): ordering key, tie-breaking, what happens to today's stored allocations | Separate short doc before CARTON_STOCK flips |
| U3 | Contents of `record_type_permissions` for 34 record types × create/change/cancel, derived from the 128 channels. A few record types have no obvious permission (colour translations, number corrections, ledger archive pages). **Blocks** step 3's guard. | Generate from `leaseChannels.ts` + `authorize.ts`, owner reviews the table once |
| U4 | How long resolved conflicts and flags stay visible | Kept for ever in the cloud (append-only); the inbox shows the last 90 days |
| U5 | Minimum app version for the version gate | The release that ships §13 inactive (step 5) |
| U6 | Is `people.role_code` ever dropped? | No; kept unwritten as history |
| U7 | 99-block ceiling (99 installations ever, 3 used) | Accept and document; widening needs a numbering change |
| U8 | Which items are online-only if D4 goes that way | None unless the owner names some |
| U9 | Whether docs/57 is committed now | Commit with the claim-voucher work or on its own, when the owner says |

### Preconditions outside this design
- TEST lacks cloud 035 and 041, and the `supabase-test` connection needs re-authorising, before step 2.
- 020–025 were written before 026–044 reached production; they must be re-read against production before step 6.
- Cloud 045 (pictures) is not applied to production; the new migrations are numbered after it either way.

---

## 18. Requirements traceability

| Owner requirement (date) | Where it is met | Tested by |
|---|---|---|
| Responsibilities belong to people, not computers (3 Dec) | §2, §4 | 1, 0e |
| Same permissions on any computer (3 Dec) | §4.2, §10.1 | 1, 2 |
| Computer keeps only a technical identity (3 Dec) | §2, §8, §11 | 30, 31 |
| Never transfer responsibilities between PCs; retire leases, don't delete them (3 Dec) | §14 (no step moves a lease) | 32, 33 |
| Many-to-many, never enforced, none allowed (3 Dec) | §4.1, §13 `person_roles` | 0a–0d |
| Integrity from record-level controls only (3 Dec) | §5, §6 | 13–25 |
| Offline-first (3 Dec) | §5 offline column, §7 | 13, 14, 26 |
| Never silently overwrite (3 Dec) | §6 | 15, 16, 18, 19 |
| Unique document numbers (3 Dec) | §8 | 13, 30 |
| Real person on every operation (3 Dec) | §10.1 | 35 |
| Keep working on every PC during the change (3 Dec) | §14, §15 (every step additive or per computer/domain, with rollback) | 32, 33 |
| Preserve PC2's data and existing user changes (3 Dec) | §12, §13 (no rewrite, no delete), §15 | 5, 34 |
| Unlimited computers (3 Dec) | §11 (99-installation ceiling, U7) | 30 |
| Q1 roles and extras migrate without loss (4 Dec) | §12 F1, F2 | 4 |
| Q2 removing one role recalculates (4 Dec) | §4.2.4 F3 | 3, 0a |
| Q3 several admins without races (4 Dec) | §4.3 F4, F5 | 6, 7, 8 |
| Q4 last-admin guard in the database (4 Dec) | §4.3 | 9 |
| Q5 three PCs keep user history (4 Dec) | §12 F6 | 5 |
| Q6 offline conflicts with a shared responsibility (4 Dec) | §6.1 F7 | 17, 18 |
| One designated employee + Admin over all; no sharing machinery (4 Dec) | §4.1 | 0e, 14–16, 19–21 |
| Record-level protection for one person on two PCs, Admin in a department, several sessions (4 Dec) | §6 | 13, 14, 16, 19, 20 |

### The six questions, as built today and after this design
| | As built (020–025, app) | After this design |
|---|---|---|
| Q1 | Not lossless: roles copied only from the first PC; same code, different screens → cloud wins (reported); old-list screens skipped when a role exists | F1 merge from every PC with the admin asked; F2 union |
| Q2 | Correct for one role, at the next action | Same rule with many roles (F3) |
| Q3 | Zero-admin race; lost update from whole-person sends | F4 single lock; F5 deltas + expected revision |
| Q4 | In the database, but raceable | Same guard, under the F4 lock |
| Q5 | History kept, not linked | F6 link table |
| Q6 | Today's sync would diverge silently | F7, live before any flip (§14.1) |

---

## 19. Consistency check of this version

Every place where earlier drafts disagreed with each other, and how this version settles it.

| # | Found | Settled |
|---|---|---|
| 1 | §9 said ledger changes were "locked" after edit locks were dropped | §9: online save |
| 2 | D5 pointed to "§14 step 6", `domain_leases.mode` to "§15" | Fixed: §15 step 7, §14 |
| 3 | F1–F7 lived only in an appendix, apart from the sections they change | Folded into §4.2–§4.3 (F3–F5), §12 (F1, F2, F6), §6.1 (F7) |
| 4 | F5 said both "two admins changing different things both succeed" and "any change on a stale copy is refused" | Deltas need no revision (they commute); only state changes and role-screen edits carry one (§4.3) |
| 5 | Cloud-assigned revisions (F7) broke today's idempotent retry, which relies on "same revision, same body" | Change ids and `accepted_changes` (§6.1); test 27 |
| 6 | Online save, queued push and F7 described three revision rules | One model (§6.1): cloud assigns, base revision checked; online save records the returned revision directly |
| 7 | Incoming revisions vs a pending local change were undefined | Cloud copy and pending change kept apart; refused change restores the cloud copy (§6.1) |
| 8 | D6 "accept and flag" had no rule for when a write counts as after removal; a role-screen edit did not raise any version | `permission_version` rises on every change of effective permissions, including role edits; §10.2 table |
| 9 | Signature keys "expire after 7 days" would refuse honest offline work pushed on day 8+ | Signing limited to 7 days; verification accepts any issued, undeleted key (§10.1); test 28 |
| 10 | "Own unsent draft" did not say what another person on the same computer sees | Maker only; others read-only until sent (§6.2); test 21 |
| 11 | F4 lock key could clash with the existing log lock | `(777, 1)` is the log lock; F4 uses `(777, 2)`, always taken first (§4.3) |
| 12 | F1 renaming had to respect 020's unique role names and 025's never-overwrite | New code **and** new name; merge never overwrites (§12) |
| 13 | Admin as a role or a flag was unstated | `is_admin` flag, as 020 (§4.2.3) |
| 14 | F6 relied on email claims; old local accounts may have no email | Admin mapping is the main route; self-link needs both passwords (§12) |
| 15 | "Unlimited computers" vs blocks 1–99 | Stated as a ceiling (§8, U7) |
| 16 | Retiring a computer could lose its unsent changes | Refused while it has unsent changes (§11); test 31 |
| 17 | Whether 020–025 are edited or built on | Built on: new migrations after 045 (§13) |
| 18 | F7 timing | Required before any flip; harmless under leases (§14.1) |

No requirement from 3–4 Dec is contradicted by another section of this version.
