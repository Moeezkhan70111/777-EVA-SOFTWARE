# 65 — Showroom: one company, two sites

Owner's decisions, 17 Dec 2026. This note is the source of truth for the showroom work; each phase
below is built, tested on the TEST cloud, and released on its own.

## What the showroom is

The showroom is the factory's **child site**, not a customer and not a separate program.

- One company, one cloud project, one installer. Every computer belongs to a **site**: `FACTORY` or
  `SHOWROOM`.
- A computer's site is set **from the controller computer** (PC1 today; the owner can name another)
  on Profile → Computers. The cloud refuses the change from any other computer, and a computer can
  never change its own site.
- A computer with no site set is a **factory** computer. Every existing computer and every existing
  record is therefore factory, without anything being rewritten.

Why not a party: sending stock to a "showroom customer" would be a sale. Factory sales and customer
ledgers would fill with sales that never happened, and showroom stock would have nowhere to live.

## Decisions

| Topic | Decision |
|---|---|
| Buyers at the showroom | Mainly **cash customers** (walk-in): optional name and phone, discount typed on the bill, paid on the spot, no ledger. |
| Parties at the showroom | Only parties the owner marks **Showroom allowed**. Both sites may sell to them. They keep **one ledger**; each bill line carries a **Factory** or **Showroom** badge. Their discount rules are the factory's (the rules already travel with the party record). |
| Showroom sees ledgers? | **No**, until the boss decides. The showroom bills allowed parties but sees no customer ledger. |
| Showroom cash book | **None**, until the boss decides. |
| Rates | The **Product List** rates, the same as the factory. No showroom price list. |
| Units | **Cartons and dozens**, as the factory. No single pairs. |
| Scanning | **None** for now. Transfers, gatepasses and bills are entered by hand. |
| Sending stock | A **Stock Transfer**: factory sends → *in transit* → showroom receives (short or extra marked at receiving) → showroom stock. Returns go the same way back. A movement only: **no money, no ledger**. |
| Worth at showroom | For the owner on factory computers: showroom stock now × Product List rate. Nothing is owed. |
| Visibility | The showroom never receives factory-only records (enforced by the cloud). Factory computers see everything: per site and combined. |
| Showroom computers | One now, 3–4 or more later. |

## What each site sees

| | Factory computers | Showroom computers |
|---|---|---|
| Products, articles, colours, rates | Edit (as now) | Read only |
| Carton stock | All / Factory / Showroom | Showroom only |
| Gatepass, bills | Both, per site | Showroom's own |
| Customer ledgers | One per party, Factory / Showroom badge per line | None (for now) |
| Cash vouchers | Factory's | None (for now) |
| Production, store, raw material, salaries, orders | Yes | No |

## Phases

| # | Phase | Result |
|---|---|---|
| 1 | **Sites foundation** | Cloud 063: sites, each computer's site, the controller sets it. Site badge on Profile → Computers. Nothing else changes. |
| 2 | Stock by site | Carton stock and stock pages: All / Factory / Showroom. Records gain a site; no site = FACTORY. |
| 3 | Stock Transfer | Send → in transit → receive, returns; worth at showroom. |
| 4 | Showroom mode | A showroom computer opens with its screens only (Gatepass, Bill, Stock, Receive Transfer); its own number prefix (S-); showroom leases separate from factory leases. |
| 5 | Allowed parties + cash customers | Showroom tick on parties; cash bill; site badge on ledger lines. |
| 6 | Cloud privacy | The cloud refuses factory-only records to showroom computers; proved on TEST with a fake showroom computer. |
| 7 | Go-live | Badge the showroom PC, count its opening stock, trial week. |

Several showroom computers: the first one holds every showroom lease. When a second one comes, each
writes its own bills with its own number series and stock is counted from all of them; the design of
phases 2–4 keeps that open, it is built when needed.

## Phase 1 in detail

**Cloud migration 063** (`063_sites.up.sql`, needs 006 and 062):

- `factory_sites`: the sites of each factory, seeded `FACTORY` and `SHOWROOM` for every factory.
- `device_sites`: one row per computer whose site was set; no row means `FACTORY`. Readable by the
  factory's enrolled computers.
- `device_site_events`: every change, append-only.
- `set_device_site(epoch, holder, device_id, site_id)`: accepted only from the factory's controller
  (`screen_policy_controllers`, from 062). Refuses:
  - `NOT_CONTROLLER` — the caller is not the controller;
  - `UNKNOWN_DEVICE` — the target is not a computer of the factory;
  - `UNKNOWN_SITE` — no such site;
  - `CONTROLLER_STAYS_FACTORY` — the controller itself cannot become a showroom computer;
  - `HOLDS_FACTORY_WORK` — a computer holding any lease (PC1–PC4's work) cannot become a showroom
    computer; move its work first.
- `current_site_id()`: the caller's site (`FACTORY` when none is set). Unused in phase 1; phase 6's
  policies ask it.

**App:**

- Every pass reads the computers' sites with the hidden screens and keeps this computer's own site
  locally (sync settings, never replicated), so it holds offline.
- Profile → Computers: each computer shows a **Factory** or **Showroom** badge (words and icon, never
  colour alone). On the controller, a computer's detail has **Change site**, confirmed in a dialog.
- A project without 063 shows every computer as Factory and offers no change.
- Nothing else reads the site yet. No local migration, no record changes.

## Phase 2 in detail

**Where the showroom's cartons live.** `stock_projection_by_location` already keeps cartons per place, and
every factory figure reads only its `WAREHOUSE` rows: Current Stock, what a gatepass may take (it takes
from WAREHOUSE rows only), the reconciliation's store figure. The showroom's cartons are rows of a new type,
`SHOWROOM` (`@erp/domain` `SITE_STOCK_LOCATION_TYPE`), so they can never be counted as free for a factory
gatepass. `stock_projection_by_variant` stays the total of all places, which is the All figure.

- **Local 140** rebuilds `stock_projection_by_location` with `SHOWROOM` added to its CHECK. Rows are copied
  as they are. No row of that type exists until phase 3's Stock Transfer writes one.
- **Carton Stock** has **All / Factory / Showroom** tabs. It opens on **Factory**, the cartons a gatepass here
  can take. The total card and the PDF name the view. The Showroom tab says it is empty until Stock Transfer.
- Nothing else moves: no writer, no sync contract and no cloud change in this phase.

## Phase 3 in detail — Stock Transfer

Owner's rules (17 Dec 2026):

| Case | Rule |
|---|---|
| Showroom counts fewer than sent | Showroom stock goes up by what arrived. The rest stays **In transit** and the transfer shows **Short by N** on factory computers until the owner settles it: *received late* (to the showroom), *back to factory*, or *written off*. |
| Showroom counts more than sent | Accepted. Showroom stock goes up by what arrived and the transfer is flagged **Extra N** for the owner to check. Factory stock does not go down for the extra. |
| Change before it is received | The factory may **edit** the lines or **cancel** it. After it is received, neither. |
| Return (showroom → factory) | The same document the other way: showroom sends, factory receives. |

**Every carton is somewhere at every moment.** A transfer moves cartons through a third place, `TRANSIT`,
added to `stock_projection_by_location` beside `SHOWROOM` (local 140). Each step is ordinary carton movements on
`carton_stock_events`, the one place the figure moves (`moveCartonStock`), which travel like every other movement.

| Step | Movements (factory → showroom; a return swaps WAREHOUSE and SHOWROOM) |
|---|---|
| Send 50 | WAREHOUSE −50 · TRANSIT +50 |
| Edit to 40 | the 50 reversed (TRANSIT −50 · WAREHOUSE +50), then the 40 sent |
| Cancel | TRANSIT −50 · WAREHOUSE +50 (its own step, CANCEL, so every computer knows it was a cancel) |
| Receive 47 of 50 | TRANSIT −47 · SHOWROOM +47 (3 stay in transit, **Short by 3**) |
| Receive 52 of 50 | TRANSIT −50 · SHOWROOM +50, and SHOWROOM +2 marked extra (**Extra 2**) |
| Settle short: received late | TRANSIT −3 · SHOWROOM +3 |
| Settle short: back to factory | TRANSIT −3 · WAREHOUSE +3 |
| Settle short: written off | TRANSIT −3 |

The total of all places (`stock_projection_by_variant`) does not change on a send, an edit, a cancel or a receipt;
it changes only by an extra (up) or a write-off (down), each named on its transfer.

**The movements are the record.** What was received, by whom and when, and how a short was settled are read from
the transfer's movements (`settlementFrom`: a settle into the receiver's place is *received late*, into the sender's
*back to sender*, into no place *written off*), never kept a second time. The only thing that travels besides them is
the sender's document: its lines, its revision, and whether it was cancelled. A receipt where every line is 0 is
refused: the sender cancels instead.

**Who may write which step** (`@erp/domain writerSite`). Send, edit and cancel are the sender's; receive (and the
extra) the receiver's; settling a short is always the factory's, whichever way the transfer went. The factory writes
under the carton lease (`CARTON_STOCK`), as today; the showroom under a new lease, `SHOWROOM_STOCK`, which phase 4
gives a showroom computer. A showroom movement is queued as `SHOWROOM_STOCK_EVENT` (the capture trigger decides by
step and direction), pushed through the same `push_carton_stock_event`, and sent down as `CARTON_STOCK_EVENT`, so a
receiver has one kind of movement to apply. The document is the leased record `STOCK_TRANSFER` (factory) or
`STOCK_RETURN` (showroom).

**The cloud keeps each transfer's steps in order** (`stock_transfer_states`; the same rule as
`transferOrderProblem`). Whichever reaches the cloud first stands: a receipt of a revision since edited or cancelled is
refused (`STALE_REVISION`, `TRANSFER_CLOSED`), and so is an edit or cancel once a receipt is there
(`ALREADY_RECEIVED`). So a factory edit and a showroom receipt made offline at the same time never both count; the
refused one waits on its computer, visible, for the owner.

**Built in steps:**

1. Rules and local records: `@erp/domain` transfer rules, local tables, the movements above, tests. No sync.
2. Travel: the transfer as a leased record, the new movement types in the cloud (064, TEST first), order checks.
3. Screens: Stock Transfer (send, edit, cancel, list), Receive Transfer, settle Short / check Extra; In transit on Carton Stock.

**Release order:** 063 on TEST (after 061 and 062, which TEST lacks), the app checked against TEST,
then 063 on production with the owner's approval, then the release.

## Phase 4 in detail — showroom mode (step 4.1)

**This computer's site.** Each pass keeps the site PC1 gave this computer (`sync.site`, cloud 063). The main process reads it through `main/ownSite.ts`, and the screens read it through `getOwnSite`. A change is announced like hidden screens, so a computer made a showroom one switches within a pass. A computer never given a site is a factory one. A development copy can be started as a showroom computer with `ERP_PREVIEW_SITE=SHOWROOM`; an installed copy ignores it.

**Showroom mode.** A showroom computer shows only the showroom's screens, for every account on it (`features/showroom/showroomMode.ts`): Carton Stock, Stock Transfer, Home, Dashboard, Profile, and Settings, Health and Logs for setting it up. Cash Customer Billing comes in step 4.2.

**The Showroom permission** (`showroom`, under Inventory in the role editor) opens Carton Stock and Stock Transfer:

- **Carton Stock:** a person with Showroom but not administrator rights reads only the Showroom and In transit views. The main process enforces this (`getCartonStockMatrix`). A showroom computer shows only those two views, even to an administrator.
- **Stock Transfer steps:** each step needs three things, all checked again in the main process:
  1. **Permission:** the showroom's steps need Showroom; the factory's need an administrator (`transferStepPermission`).
  2. **Site:** the step must be written on its writer's computer (`writerSite` against `ownSite`).
  3. **Lease:** its own lease.

  So a factory computer never receives for the showroom, and a showroom computer never settles.

**Returns.** On a showroom computer, New transfer is a return to the factory (TO_FACTORY). Each box shows what the showroom holds (`getStockTransferArticle` reads the sending place's figures).

**Still to do in phase 4:**
- Grant the SHOWROOM_STOCK lease to the showroom PC. This needs cloud 064.
- Step 4.2: done, below.
- The "worth at showroom" figure: done. Carton Stock → Showroom shows an administrator on a factory computer "Worth at showroom": what the showroom holds × the Product List rate per pair. Cartons with no rate are left out and counted aloud.

## Phase 4 in detail — Cash Customer Billing (step 4.2)

Owner, 17 Dec 2026: "this is our current 100% final system design for a walk in cash customer". One screen, one step. It replaces the earlier Showroom Gatepass → Showroom Bill pair, which was never released.

- **Cash Customer Billing** (`showroom-bill`, SHRMBILL-00001). The showroom computer only; it is a card on its Dashboard. A factory computer does not show it.
- **Picking.** The desk picks articles and types dozens per colour in the factory gatepass's own colour grids, over the showroom's stock. The customer is a walk-in: name and phone, both optional. No party, no ledger.
- **The bill.** One line per article and size, the quantity the sum of its colours. Colours are never on the bill or its print. The rate comes from the Product List (NORMAL, or B-TYPE derived from it).
- **The less per pair.** It is typed once for the whole bill and every line takes it. Any line's less may then be changed on its own; typing the bill's less again gives it to every line once more. B-TYPE carries none.
- **Saving** takes every colour's cartons out of SHOWROOM at once (SHOWROOM_SALE; no QR at the showroom), never below zero. The main process works out each line's cartons from its colours and checks every rate and less. It stores the bill's less, each line's rate, less, gross and net in paisa.
- **Cancelling.** A saved bill is never edited or deleted. It is cancelled with a reason and its cartons go back (SHOWROOM_SALE_CANCEL).
- **Print**: the factory bill's print, showing lines and the total before the less. The less is never on paper.
- **Data**: local migration 142 (showroom_bills, showroom_bill_lines, showroom_bill_items) and cloud 065 (not applied anywhere yet). Bills travel as SHOWROOM_BILL under the SHOWROOM_STOCK lease.
