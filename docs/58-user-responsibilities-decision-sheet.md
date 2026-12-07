# 58 — Decision sheet: responsibilities belong to people (companion to docs/57)

**Status: FOR OWNER APPROVAL, 4 Dec 2026. Design only.** No production SQL, deployment, commit or release is
authorised by this sheet. Everything below was read from the repository (`release/0.6.1` worktree); no cloud project
was queried.

**Separate workstreams.** This architecture work is **not** part of release 0.6.25. 0.6.25 carries only the claim
voucher description lines (local 133), already built and waiting for "release 0.6.25". Nothing in this sheet goes into
that release, and nothing from that release depends on this sheet (§8 explains how the two are kept apart in git and in
migration numbers).

Contents: §1 owner decisions D1–D8 · §2 technical decisions U1–U12 · §3 the 99-computer limit · §4 permission
mapping for all 34 record types · §5 TEST recovery plan · §6 production data risks · §7 stages to authorise ·
§8 keeping 0.6.25 apart.

---

## 1. Owner decisions (D1–D8)

Each has a recommendation. "Blocks" means building can go on, but the named stage cannot start until it is decided.

**Decided by the owner, 5 Dec 2026 (the Stage 2 gate, §7):** D5 admin maps old accounts to people before the switch;
D7 admin reviews flagged writes and conflicts from a daily Dashboard list; D8 "keep both" is offered first;
M1–M5 as recommended: M1, M3, M4, M5 keep today's rule, and M2 changes so anyone with Enter Orders (`ORDERS_ENTER`)
may ask for a colour. Still open: D1, D2, D3, D4, D6 (they gate stages 5 and 6, not Stage 2).

### D1 — A computer offline more than 7 days cannot sign anyone in
| Choice | Consequence |
|---|---|
| **7 days (recommended, as decided 2026-10-23)** | A store PC off the internet for over a week cannot be used until it connects once. A stolen or retired laptop stops accepting old passwords within a week. Revocation reaches an offline PC within 7 days at worst. |
| Longer (e.g. 30 days) | Fewer lock-outs during long outages. A removed employee can keep working on an offline PC for up to 30 days (their writes are flagged, D6). More offline writes to review. |
| Shorter (e.g. 1 day) | Faster revocation. The store stops on any outage longer than a day: unsafe for an offline-first ERP. |

### D2 — Changing a document already sent needs the internet
| Choice | Consequence |
|---|---|
| **Online save (recommended)** | No bill, voucher or gatepass can ever be changed in two places at once. Creating documents stays offline; only corrections to sent ones wait for the internet. |
| Allow offline edits, conflicts later | Two different versions of a money document can exist until sync; one becomes a conflict to redo, after it may already be printed and handed over. Not recommended for money and stock. |

### D3 — FIFO move-out allocation becomes a computed result — **blocks** the CARTON_STOCK and SALES_DISPATCH flips
| Choice | Consequence |
|---|---|
| **Computed on every computer (recommended)** | Two computers can never use the same gatepass line twice: the allocation is recalculated from the same history everywhere. Needs a short design (U2); `GATEPASS_ORDER_ALLOCATION` stops being a stored write. |
| Keep it stored, online only | Moving cartons out needs the internet on every computer. Simpler to build, but stops dispatch on an outage. |
| Keep it stored, offline | Two offline computers can allocate the same line: rejected, this is the double-use leases prevent today. |

### D4 — Stock going below zero offline
| Choice | Consequence |
|---|---|
| **Allow and report (recommended; as gatepasses and adjustments since local 108)** | Work never stops; two people issuing the last bag offline both succeed, the balance shows negative and is visible on the report. |
| Online-only issuing for named items | Those items can never go negative, and cannot be issued during an outage. Needs the list of items (U8). |

### D5 — One cloud account per real person — **blocks** the account switch (stage 5)
| Choice | Consequence |
|---|---|
| **Admin maps old accounts to people before the switch (recommended)** | Before stage 5 the owner gives a list: each real person, and their old usernames on PC1, PC2, PC3. Their old history then shows under one name on every PC. A wrong mapping shows someone else's history under a person; the link can be undone (no data changes). |
| Each person claims their own accounts | Needs both their cloud and old local password on each PC. Accounts nobody claims stay unlinked (history kept, not joined). |
| No mapping | History stays under old accounts that can no longer sign in. Nothing lost, but reports by person are split. |

### D6 — Writes by a removed person made on an offline PC before it heard of the removal
| Choice | Consequence |
|---|---|
| **Accept and flag (recommended)** | Real stock movements that physically happened are recorded; an admin sees each one marked "made after access was removed" and can cancel a document like any other. |
| Refuse | The records never reach the cloud; stock and the computer that made them disagree with every other computer until someone re-enters the movement by hand. |

### D7 — Who reviews flagged writes and conflicts, and how often (new)
| Choice | Consequence |
|---|---|
| **Admin, from a daily list on the Dashboard (recommended)** | One place; nothing ages unseen. |
| Each department's designated employee | Spreads the work; a flag about a removed employee would go to their own department. |

### D8 — A role with the same name but different screens on two PCs (new)
| Choice | Consequence |
|---|---|
| **Offer "keep both" first (recommended)** | Nobody gains a screen they did not have; the admin tidies the roles later. |
| Offer "merge" first | Fewer roles, but everyone holding either gets the union of screens: someone can gain access silently unless the admin reads the list. |

### Permission questions found while mapping (§4)
These are business rules the current code applies today. The default is to **keep today's rule**; tick to change.

| | Today | Question |
|---|---|---|
| M1 | Importing an old ledger needs **Cash Voucher** (`CASH_VOUCHER_FORM`); withdrawing one needs **Admin** | docs/57 put ledger imports under "admin only". Keep Cash Voucher for import, or make it admin only? Recommended: keep today's rule. |
| M2 | Asking for a colour (Enter Orders) needs **Admin** | The boss is admin, so it works. Should anyone with Enter Orders (`ORDERS_ENTER`) be able to ask? Recommended: allow `ORDERS_ENTER`. |
| M3 | Adding, removing and renaming an article's colour needs **Admin** | Keep admin only, or allow Product Master (`PRODUCT_FORM`)? Recommended: keep admin. |
| M4 | Creating a machine and setting its status needs **Stock**; adding a machine with contractors needs **Machine Program** | Two permissions for one record. Recommended: keep both as today. |
| M5 | Removing a material for good (with its stock history) needs only **Store Scanning** | Recommended: keep (the owner's earlier rule), but note it is the widest delete in the store. |

---

## 2. Technical decisions (U1–U12)

U1–U9 are from docs/57 §17; U10–U12 were found while mapping.

| | Decision | Recommendation and why |
|---|---|---|
| **U1** | Signature scheme | **Superseded 7 Dec 2026 (docs/63, O6): Ed25519 public-key signatures, verified in a push Edge Function (T1); the cloud holds no signing secret.** Original recommendation, kept as history: **HMAC-SHA256** with `pgcrypto`, already used by 020 for passwords. Secrets in a table no client role can read; only security-definer functions verify. Public-key signing adds an extension and protects little more, because the key lives on the same computer either way (docs/57 §10.1). Rotate a person's key at every online sign-in. |
| **U2** | FIFO projection design | A separate short doc before the CARTON_STOCK flip: ordering key = (gatepass date, gatepass number, line id); allocation recalculated from the log on every computer; today's stored `GATEPASS_ORDER_ALLOCATION` rows kept read-only as history and compared with the computed result for a week (shadow) before the flip. |
| **U3** | `record_type_permissions` contents | **Done in draft: §4 of this sheet.** Generated from the code, not invented. Ships in `@erp/domain` with a test that every leased channel maps to a row, and a second test that compares it with the cloud copy. |
| **U4** | Conflict and flag retention | Cloud rows kept for ever (append-only, small). The inbox shows open items plus the last 90 days of resolved ones. |
| **U5** | Minimum version for the version gate | The release that ships the whole build inactive (stage 3). Each computer already reports its version; the gate reads `device_accounts.last_seen_version`. |
| **U6** | Drop `people.role_code`? | **No.** Kept, never written again, so old snapshots stay readable. |
| **U7** | 99-installation ceiling | Accept for now (§3). Raising it is a small, separate change if ever needed. |
| **U8** | Online-only items (if D4 changes) | None unless the owner names items. The mechanism is per item, so it can be added later without redesign. |
| **U9** | Committing docs/57 and docs/58 | On their own commit, on their own branch, **never** in the 0.6.25 release commit (§8). Only when the owner says. |
| **U10** | **Automatic writes with no person** (new) | PC1 writes on its own: filling colour gaps at start and after each pull (`fillArticleColourGaps`, 0.6.16), and adding colours requested from PC3 (0.6.11). Under people, every write needs a person. Recommendation: a named **system actor** per computer (`system@<computer>`), holding only the permissions those jobs need (colours of an article), its writes signed with the computer's own key, shown in the audit as "automatic, on PC1". Which computer runs them becomes a **setting**, not a lease. |
| **U11** | **Two channels with no permission check** (new) | `createWorkSection` and `setRawMaterialMovementConfig` check no permission today; only the store lease stops them. When leases go, anyone signed in could call them. Fix before RAW_MATERIAL_STORE or MASTER_DATA flips: `RAW_MATERIAL_SETUP`/`SETTINGS` and `STOCK` (§4). Can be fixed in any normal release; it is not part of this architecture. |
| **U12** | **Resend tools** (new) | "Send again" (`sendMasterRecordAgain`) and the backfill (`runBackfill`) are admin only and currently write a new revision. Under people they must resend the **current cloud revision** (no new revision) or go through a base-revision check, so a stale computer cannot overwrite newer work by resending. |

---

## 3. The 99-computer limit, explained

- Every computer that ever creates documents or QR labels gets a **block** of numbers, so two computers working offline
  can never give out the same number. A block is 100,000 document numbers per document type (and 1,000,000 carton serials).
- Block 1 = 1 – 99,999, block 2 = 100,000 – 199,999, and so on; block 99 ends at 9,899,999 for documents and 98,999,999
  for serials.
- **A block is used up for ever** by the installation that held it, even after that computer is retired, because old
  printed documents and labels carry those numbers. So 99 counts **installations over the company's life**, not
  computers in use at once. A reinstalled PC with a fresh database is a new installation.
- **Why 99:** chosen by the owner on 2026-11-01 (docs/41 §10). Blocks 11–99 already print seven-digit document numbers
  and eight-digit serials; going past 99 adds another digit to serials.
- **Today:** 3 used (PC2 = 1, PC3 = 2, PC1 = 3); 96 left.
- **If ever needed:** raising it means a new `MAX_ASSIGNABLE_BLOCK`, the cloud registry's check, and testing longer
  serials on the scanners and label layout. No existing number would change. Not needed now.

---

## 4. Permission mapping for all 34 record types

Read from `apps/desktop/src/main/leaseChannels.ts` (128 write channels) and each channel's handler in
`apps/desktop/src/main/ipc/`. **Admin** means `requireAdmin` (or an administrator always passes). Where a handler
accepts either of two permissions, both are shown with "or". "Class" is docs/57 §5.

**Rule for every row:** the cloud and the app check the **same** permission; an admin always passes; the record's
class decides offline behaviour.

### Parties (today PARTIES, PC1)
| # | Record type | Class | Create | Change | Cancel / delete | Channels |
|---|---|---|---|---|---|---|
| 1 | PARTY | D | `PARTY_FORM` | `PARTY_FORM`; discount rules `DISCOUNT_POLICY` | `PARTY_FORM` | createParty, addPartiesFromList, updateParty, deleteParty, 4 × createParty…Discount |
| 2 | PARTY_GROUP | D | `PARTY_FORM` | — | — | createPartyGroup |

### Product master (today MASTER_DATA, PC1)
| # | Record type | Class | Create | Change | Cancel / delete | Channels |
|---|---|---|---|---|---|---|
| 3 | ARTICLE_SIZE | D | `PRODUCT_FORM` | `PRODUCT_FORM`; colours add/remove/rename **Admin** (M3); automatic colour gaps: system actor (U10) | `PRODUCT_FORM` | createProduct, updateProduct, disable/enableProduct, delete/renameProductListEntry, add/remove/renameArticleColor |
| 4 | ARTICLE_SERIES | D | `PRODUCT_FORM` | — | — | createArticleSeries |
| 5 | PRODUCT_GROUP | D | `PRODUCT_FORM` | — | — | createProductGroup |
| 6 | PRODUCT_SUB_GROUP | D | `PRODUCT_FORM` | `PRODUCT_FORM` | — | createProductSubGroup, setProductSubGroupHasNoUpper |
| 7 | PRODUCT_TYPE | D | `PRODUCT_FORM` | — | — | createProductType |
| 8 | MAIN_GROUP | D | `PRODUCT_FORM` | — | — | createMainGroup |
| 9 | COLOR_TRANSLATION | D | `SETTINGS` or `RAW_MATERIAL_SETUP` | same | same | create/update/deleteColorTranslation |
| 10 | MACHINE | D | `STOCK` (createMachine); `MACHINE_PROGRAM` (addMachine) (M4) | `STOCK` (status); `MACHINE_PROGRAM` (contractor) | — | createMachine, setMachineStatus, addMachine, assignMachineContractor |
| 11 | WORK_SECTION | D | **none today** → proposed `SETTINGS` or `RAW_MATERIAL_SETUP` (U11) | — | — | createWorkSection |

### Raw material store (today RAW_MATERIAL_STORE, PC2)
| # | Record type | Class | Create | Change | Cancel / delete | Channels |
|---|---|---|---|---|---|---|
| 12 | INVENTORY_UNIT | D | `SETTINGS` or `RAW_MATERIAL_SETUP` | same (conversions) | — | createInventoryUnit, createInventoryUnitConversion |
| 13 | UNIT_LADDER_PRESET | D | `STOCK` | `STOCK` | `STOCK` | save/deleteUnitLadderPreset |
| 14 | INVENTORY_CATEGORY | D | `SETTINGS` or `RAW_MATERIAL_SETUP` | same (fields, options, move) | **Admin** (removeInventoryCategory; approving a removal request) | create/update/moveInventoryCategory, add/update/removeInventoryCategoryField, add/deleteInventoryFieldOption, removeInventoryCategory, reviewRemovalRequest |
| 15 | INVENTORY_ITEM | D | `STOCK` (create, import) | `STOCK` (status, move, unit, ladder, price, correct unit, apply setup); movement config **none today** → proposed `STOCK` (U11) | `STOCK` (delete); for good `STORE_SCANNING` (M5); removal approval **Admin** | createInventoryItem, importInventoryItems, setInventoryItemStatus, moveInventoryItem, setInventoryItemUnit, setInventoryItemUnitLadder, applyUnitLadderToColours, updateInventoryItemPrice, correctInventoryItemUnit, applyRawMaterialSetupToCategory, setRawMaterialMovementConfig, deleteInventoryItem, removeInventoryItemForGood |
| 16 | STORE_HAND_VOUCHER | B / C | `STORE_SCANNING` | `STORE_SCANNING` (online save once sent) | `STORE_SCANNING` | save/edit/deleteHandVoucher |
| 17 | PARTY_CLAIM_REQUEST | B | `STORE_SCANNING` (made inside closing a program) | — | — | completeMachineProgramProduction |

### Carton stock and production (today CARTON_STOCK, PC1)
| # | Record type | Class | Create | Change | Cancel / delete | Channels |
|---|---|---|---|---|---|---|
| 18 | MANUAL_PRODUCTION_ENTRY | B / C | `LIVE_PRODUCTION` | `LIVE_PRODUCTION` (online save once sent) | `LIVE_PRODUCTION` (void) | record/save/edit/voidManualProduction |
| 19 | PRODUCTION_DAY | B, derived id (date) | `LIVE_PRODUCTION` | — | — | completeProductionDay |
| 20 | CARTON_STOCK_ADJUSTMENT | B | **Admin** | — | — | postCartonStockAdjustment, adjustCartonStock |

### Sales and dispatch (today SALES_DISPATCH, PC1; gatepasses also CARTON_STOCK)
| # | Record type | Class | Create | Change | Cancel / delete | Channels |
|---|---|---|---|---|---|---|
| 21 | GATEPASS | B / C | `GATEPASS` | `GATEPASS` + `GATEPASS_EDIT`; delivery proof `GATEPASS` | cancel `GATEPASS` + `GATEPASS_CANCEL`; delete `GATEPASS` + `GATEPASS_DELETE` | create/edit/cancel/deleteGatepass, saveGatepassDeliveryProof |
| 22 | GATEPASS_ORDER_ALLOCATION | F (computed, D3) | follows the gatepass | follows the gatepass | follows the gatepass | written inside create/editGatepass |
| 23 | SALE_VOUCHER | B / C | `SALE_VOUCHER_FORM` | `SALE_VOUCHER_FORM` (bill and its lines; online save once sent, checked with its gatepass) | `SALE_VOUCHER_FORM` | create/createManual/enterGatepassBill, updateSaleVoucher, add/update/deleteVoucherLineItem, deleteSaleVoucher |
| 24 | SALE_RETURN | B | `LIVE_RETURN` (carton QR is on hold, so not written today) | — | — | returnScan |

### Orders (today ORDERS, PC3)
| # | Record type | Class | Create | Change | Cancel / delete | Channels |
|---|---|---|---|---|---|---|
| 25 | CUSTOMER_ORDER | B / C | `ORDERS_ENTER` | `ORDERS_ENTER` (already carries a revision) | `ORDERS_CANCEL` | save/edit/cancelCustomerOrder |
| 26 | ARTICLE_COLOR_REQUEST | B | **Admin** today → proposed `ORDERS_ENTER` (M2) | fulfilled by the system actor (U10) | — | requestArticleColor |

### Accounts (today ACCOUNTS, PC1)
| # | Record type | Class | Create | Change | Cancel / delete | Channels |
|---|---|---|---|---|---|---|
| 27 | CASH_VOUCHER (cash and claim vouchers) | B / C | `CASH_VOUCHER_FORM` | `CASH_VOUCHER_FORM` (online save once sent) | `CASH_VOUCHER_FORM` | create/update/deleteCashVoucher, createClaimVoucher |
| 28 | PURCHASE_VOUCHER | B / C | `PURCHASE_VOUCHER_FORM` | same | same | create/update/deletePurchaseVoucher |
| 29 | EMPLOYEE | D | `SALARIES` | `SALARIES` (increment) | — | createEmployee, incrementEmployeeSalary |
| 30 | PARTY_OPENING_BALANCE | G | **Admin** | **Admin** (correct) | **Admin** (reverse) | post/correct/reversePartyOpeningBalance, postBulkOpeningBalances |
| 31 | LEDGER_ARCHIVE_STATEMENT | G | `CASH_VOUCHER_FORM` (M1) | — | **Admin** (withdraw) | importLedgerArchive, withdrawLedgerArchiveBatch |
| 32 | LEDGER_ARCHIVE_ENTRY_PAGE | G | as row 31 (written with the import) | — | **Admin** (withdraw) | importLedgerArchive, withdrawLedgerArchiveBatch |
| 33 | PARTY_CLAIM | E | **Admin** (post) | — | **Admin** (reverse) | postPartyClaim, reversePartyClaim |
| 34 | PARTY_CLAIM_REJECTION | E | **Admin** | — | — | rejectPartyClaimRequest |

### Not in the 34, noted so nothing is missed
- **PICTURE** (cloud 045, **not applied to production**): `PICTURES` for add/rename/remove/set article/thumbnail.
  Becomes the 35th type when 045 is applied.
- **Event pushes** (class A, not leased record types): raw material receiving, issuing, Dana, upper, hand moves and
  stock corrections need `STORE_SCANNING` (upper issue: `STORE_SCANNING` or `RAW_MATERIAL_OUTPUT`); admin stock
  correction **Admin**; raw material QR batches `RAW_MATERIAL_QR_GENERATOR`; carton stock events follow the document
  that makes them; carton QR scans are on hold.
- **MACHINE_PROGRAMS and APPROVALS** are lease domains with **no record types** in the cloud today: machine programs,
  stock correction requests and removal requests do not replicate yet. Their flip in docs/57 §14 changes nothing until
  they replicate; making them replicate is separate work, designed under these rules (derived id for programs, class E
  for approvals).
- **Admin-only technical tools:** `runBackfill`, `sendMasterRecordAgain` (U12).

---

## 5. TEST environment recovery plan

TEST is where every stage is rehearsed. Today it is behind production and cannot be reached from this session.

| # | Step | Touches production? |
|---|---|---|
| 1 | **Re-authorise** the `supabase-test` connection (`/mcp` in an interactive session). | No |
| 2 | **Read-only inventory of TEST**: applied migrations, functions, lease domains, leased record types, number blocks, device accounts. Compare with the repository's list `001–045`. Known gaps: 035, 041; to confirm: 036–045. | No |
| 3 | **Apply the missing migrations to TEST, in number order**, each followed by its own check script (docs/36 pattern). Never edit an applied migration. | No |
| 4 | **Prove TEST matches production's shape.** Production is not queried now. When the owner authorises it, a **read-only** comparison runs (function definitions and table columns, hashed), never writing. Until then the comparison is against the repository files production was built from, and the published-releases record. | Read-only, and only when authorised |
| 5 | **TEST computers.** Create the missing TEST Auth users for the rehearsal devices (the W3/W4 blocker). Enrol `C:\erp-devtest` copies as **new TEST devices**: remove each copy's production device identity, cloud credentials and sync cursors first, so a copy can never push to production. | No |
| 6 | **Data on the copies.** Use copies of PC1, PC2, PC3 made with the PC2 upgrade kit; the originals are never opened for writing. Copies hold real business data: kept on this machine only, never uploaded anywhere except TEST, deleted after the rehearsal. | No |
| 7 | **Baseline check**: run the docs/36 verify script (34/34) against TEST, then the app's sync with the three copies and two fresh installs; record the result as the starting point for stage 1. | No |
| 8 | **Reset procedure** written down: how to wipe TEST rehearsal data between runs without dropping schema. | No |

Done when: TEST has 001–045 (or production's exact set), verify is green, five TEST computers sync, and no rehearsal
computer holds a production credential.

---

## 6. Everything that could put production data at risk

Ranked by how much damage, then how likely. Each has the guard that stops it.

| # | Risk | What could happen | Guard |
|---|---|---|---|
| 1 | **A rehearsal copy pushing to production** | A copy of PC1/PC2/PC3 in `C:\erp-devtest` still holds its production identity and pushes test edits into the real cloud. | Strip identity and credentials before first start (§5 step 5); dev runs without cloud credentials, as the standing rule; a check at app start that refuses a production project id on a TEST build. |
| 2 | **Applying 020–025 to production out of order** | They were written before 026–044. A `create or replace` could replace a newer function body (for example a log trigger), silently changing how production logs. | Read every statement of 020–025 against production's current definitions (read-only, when authorised); rehearse on TEST at production's exact state first; apply additive statements only. |
| 3 | **The F7 sync change** (cloud copy + pending change) | It rewrites how every PC applies revisions. A bug could restore the wrong body or drop a pending change. | Built and run under leases first, where nothing changes in behaviour; rehearsed on copies; a record-by-record body comparison with the cloud before and after (test 18). |
| 4 | **Revision continuity at a domain flip** | If `push_record` numbers revisions differently from the last lease-era revision, every write conflicts, or two bodies share a number. | Flip one domain at a time, lowest risk first, after drain and version gate; rollback to `LEASE` keeps accepted revisions (docs/57 §14). |
| 5 | **Old app versions during the switch** | A PC on an old version keeps pushing with a lease epoch after its domain flips, or refuses writes others make. | Version gate refuses the flip while any active PC is older than the minimum (U5). |
| 6 | **Unsent changes at a flip or retirement** | PC2's queued store work under the old rule when the rule changes, or lost with a retired PC. | Drain to zero before each flip; retiring refused while anything is unsent. |
| 7 | **Local table rebuild of `user_role_assignments`** | A failed SQLite rebuild could lose role assignments on a PC. | One transaction with row-count check, refusing to commit if any row is missing; the app's pre-update backup; rehearsed on all three copies. |
| 8 | **Account switch locking people out** | After the switch a person cannot sign in, or loses a screen, during working hours. | One PC at a time, admin present, `WOULD_LOSE_ACCESS` must be accepted by the admin, the local mode stays available to switch back. |
| 9 | **Wrong person mapping (D5)** | Someone's history shown under another person's name. | Mapping list prepared and checked before the switch; links can be undone; no business data changes either way. |
| 10 | **Unguarded channels after leases go** (U11) | `createWorkSection`, `setRawMaterialMovementConfig` callable without a permission. | Add the permission checks in a normal release before RAW_MATERIAL_STORE/MASTER_DATA flip; the existing channel-classification test fails any new write without a mapping. |
| 11 | **Resend tools overwriting** (U12) | A stale PC "sends again" an old version over newer work. | Resend carries the current cloud revision or goes through the base-revision check. |
| 12 | **Automatic writes with no person** (U10) | PC1's colour jobs refused (work silently stops) or written under nobody's name. | System actor with only those permissions, named in the audit. |
| 13 | **Enrolment function holding the service role** | If its code or secret leaked, someone could do anything in the cloud. | The service role lives only in the Edge Function's server secret; the function checks an admin token, does one fixed job, logs every call; no service key on any client or in any `NEXT_PUBLIC`-style variable. |
| 14 | **Signature secrets readable** | If a client could read the HMAC secrets, it could sign as anyone. | No client grant on the table; only security-definer functions read it; checked by the same RLS checks as today. **7 Dec 2026 (docs/63): removed at the root. With Ed25519 the cloud keeps only public keys, so no one, client or cloud, can read a secret to sign with.** |
| 15 | **Number blocks** | Automatic allocation giving one block to two installations. | Cloud 018's registry keeps a block on one installation (unique); allocation inside one transaction under a lock; test 30. |
| 16 | **A mistaken production SQL command** | The production connection is configured in this workspace; one wrong command changes real data. | No production SQL until a stage authorises it; each production step is a reviewed script, run with the owner present, read-only checks first; nothing is applied from a chat prompt. |
| 17 | **Mixing workstreams** | 0.6.25's commit picks up these docs or a later architecture migration, or both claim the same local migration number. | §8. |

Nothing in this design deletes or rewrites existing business data; every risk above is about the switch, not about the
end state.

---

## 7. Stages to authorise

Each stage is authorised on its own. A stage that touches production says so.

| Stage | What | Production | Can start when |
|---|---|---|---|
| **0** | TEST recovery (§5) | No (read-only comparison only if separately authorised) | Owner approves this sheet |
| **1** | Build F7 (cloud copy + pending change, change ids) and U11 permission checks; ship in a normal release, behaviour unchanged under leases | App only | Stage 0 done |
| **2** | Build the account fixes F1–F6, multi-role, permission version, record_type_permissions (§4), signatures, system actor; rehearse on TEST | No | Stage 1 released; D5, D7, D8, M1–M5 decided |
| **3** | Build push_record, save_sent_document, conflicts inbox, permission guard in shadow, enrolment, block allocation; release **inactive** | App only | Stage 2 rehearsed |
| **4** | Apply the new cloud migrations to production (additive), check scripts | **Yes, additive** | Stage 3 installed on all PCs; owner authorises the exact scripts |
| **5** | Switch each PC to cloud accounts, map people | Accounts only | D1, D5 decided; owner present |
| **6** | Shadow week; then flip domains one at a time | One flag per domain | D2, D4, D6 decided; D3 + U2 before CARTON_STOCK and SALES_DISPATCH |
| **7** | Close the lease functions; keep tables | Yes | Every domain flipped and a full test cycle passed |

---

## 8. Keeping release 0.6.25 apart

- **0.6.25 contains only** the claim voucher description lines (local 133) and nothing from this sheet. It is released
  only on "release 0.6.25".
- **docs/57 and docs/58** sit uncommitted in the same worktree as the 0.6.25 changes. When 0.6.25 is committed, these
  two files are **left out** of that commit; they are committed separately, on their own branch, only when the owner
  says (U9).
- **Code for this architecture** is built on its own branch, started after 0.6.25 is released, never in the 0.6.25
  worktree.
- **Migration numbers:** 0.6.25 owns local 133. Architecture migrations take numbers only when their stage is built,
  after whatever releases have shipped by then, so the two workstreams never claim the same number. Cloud migrations
  for this work start after 045.
