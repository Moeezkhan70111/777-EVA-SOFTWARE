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

**Release order:** 063 on TEST (after 061 and 062, which TEST lacks), the app checked against TEST,
then 063 on production with the owner's approval, then the release.
