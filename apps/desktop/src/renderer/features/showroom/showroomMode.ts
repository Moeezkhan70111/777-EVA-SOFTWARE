import { SITE, SITE_STOCK_VIEWS, type Site, type StockView } from "@erp/domain";
import { APP_ROUTES, type AppRoute } from "../../app/routes";

// SHOWROOM MODE (docs/65 phase 4): a showroom computer opens with the showroom's screens only, for every account on it,
// administrators too, the way PC1's hidden screens do (App adds these to hiddenRoutes, which the sidebar, Home and the
// page guard already follow). Walk-ins are billed on its cash bill; allowed parties come in phase 5.
//
// Kept on a showroom computer besides the showroom's work: Home, Dashboard and Profile, to find the way and sign out;
// Settings, Health and Logs, so an administrator can still set the computer up (its number range is in Settings).

export const SHOWROOM_SCREENS: ReadonlySet<AppRoute> = new Set<AppRoute>([
  "home",
  "dashboard",
  "profile",
  "change-password",
  "carton-stock",
  "stock-transfer",
  "showroom-bill",
  "showroom-bill-list",
  // The ledgers of the parties ticked Showroom (owner, 21 Dec 2026): Customer Balance is the Dashboard card, and its
  // rows open each one's Customer Ledger. Only those parties are listed or read (main/showroomParties.ts).
  "customer-balance",
  "customer-ledger",
  "settings",
  "health",
  "logs",
]);

/**
 * The showroom's own work, which only its computer saves: a factory computer does not show it (docs/65 step 4.2). Cash
 * Bills is shown on both: a factory computer reads the showroom's bills there (owner, 17 Dec 2026).
 */
const SHOWROOM_ONLY: ReadonlySet<AppRoute> = new Set<AppRoute>(["showroom-bill"]);
const NOT_THE_SHOWROOMS: ReadonlySet<AppRoute> = new Set(APP_ROUTES.filter((route) => !SHOWROOM_SCREENS.has(route)));

/** The pages a computer of this site does not show: on a showroom computer every page but the showroom's, on a factory one the cash billing page. */
export function hiddenOnSite(site: Site): ReadonlySet<AppRoute> {
  return site === SITE.SHOWROOM ? NOT_THE_SHOWROOMS : SHOWROOM_ONLY;
}

/**
 * The Carton Stock views this person sees here: on a showroom computer, or for a person given Showroom and not an
 * administrator, the showroom's own and what is on the road; everyone else every view. The main process allows the same.
 */
export function stockViewsFor(site: Site, isAdmin: boolean): readonly StockView[] {
  return site === SITE.SHOWROOM || !isAdmin ? SITE_STOCK_VIEWS.SHOWROOM : SITE_STOCK_VIEWS.FACTORY;
}
