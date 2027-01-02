import type { AppRoute } from "../../app/routes";
import { isRouteActive } from "../../app/visibleSections";
import {
  CARTON_STOCK_ARTWORK_URL,
  EMPTY_CARTON_ARTWORK_URL,
  CREATE_GATEPASS_ARTWORK_URL,
  DAILY_PRODUCTION_ARTWORK_URL,
  DANA_STOCK_ARTWORK_URL,
  CUSTOMER_BALANCE_ARTWORK_URL,
  CASH_BILL_ARTWORK_URL,
  CASH_BILL_LIST_ARTWORK_URL,
  SALARIES_ARTWORK_URL,
  PICTURES_ARTWORK_URL,
  ENTER_ORDERS_ARTWORK_URL,
  GATEPASS_LIST_ARTWORK_URL,
  PENDING_ORDERS_ARTWORK_URL,
  MACHINE_ARTWORK_URL,
  UPPER_STOCK_ARTWORK_URL,
} from "../../config/artwork";
import { copy } from "../../config/copy";
import type { AuthUser } from "../../types/desktopApi";
import { canOpenRoute } from "../auth/session";

// The pages a role can be given, grouped the way they appear on Home and in the sidebar.
//
// This is the one list of destinations. Home draws a tile per entry and the sidebar draws a
// row per entry, both filtered through canOpenRoute — the same check the route guard in App
// uses — so a user sees a card exactly when the page behind it would open for them, and an
// administrator assigns what a role sees by assigning permissions (Profile & Roles).
//
// Screens reached only from inside another screen (a store sub-step, a scanning desk, a
// form opened for one record) are not listed; `activeFor` keeps their card highlighted.
//
// A `standalone` section is one page that stands on its own: the sidebar shows it as a single
// top-level row, like Home, instead of a heading with rows under it.
//
// A page with a `feature` card is drawn on Home as a large dashboard card (FeatureCard.tsx) —
// the design every card moves to as its artwork is made. Pages without one keep the compact
// tile until then.

export type NavSectionId = keyof typeof copy.nav.sections;

/** Colour family of a large dashboard card. Mapped to theme tokens in theme.css (R3). */
export type FeatureTheme = "blue" | "green" | "sky";

/** A Dashboard card's own colour on the sky card's layout (owner, 29 Nov 2026: the Salaries card in green). */
export type FeatureTint = "mint" | "ocean";

/** What a page needs to be drawn as a large dashboard card. */
export interface FeatureCardSpec {
  artwork: string;
  theme: FeatureTheme;
  /** The artwork already includes its own cloud and sparks, so the card does not draw them. */
  artworkHasScene?: boolean;
  /** A small icon tile in the card's corner. */
  badge?: NavIconId;
  /** The sky card in another colour: same layout, its own tokens (theme.css, .feature-card--mint). */
  tint?: FeatureTint;
  /** One of the Dashboard's own cards. Everything else opens from the sidebar (HomePage). */
  onDashboard?: boolean;
  /**
   * The page's own colour (owner, 15 Nov 2026: "every card page is looking the same"). The page opened from this card
   * is drawn in it -- title, sky, tables, totals (pageIdentity.ts). Mapped
   * to theme tokens in theme.css (R3).
   */
  pageTone?: PageTone;
}

/** Each Dashboard card page's colour, so a page is known at a glance, not by reading its heading. */
export type PageTone = "carton" | "upper" | "dana" | "daily" | "orders";

/** Decorative colour family of a section's tiles. Mapped to theme tokens in theme.css (R3). */
export type NavTone = "action" | "ok" | "warn" | "info" | "neutral";

/** Which picture a tile shows. Drawn in NavIcons.tsx. */
export type NavIconId =
  | "dashboard" | "workspace" | "scan" | "dispatch" | "return" | "store" | "voucher"
  | "stock" | "history" | "daily" | "party" | "product" | "qr" | "cash" | "ledger"
  | "balance" | "purchase" | "settings" | "health" | "logs" | "machine" | "upper" | "dana"
  | "ragzine" | "pvc" | "pasting"
  | "order" | "pending" | "salary"
  // The Dashboard cards' own badges (owner's designs, 29 Nov 2026).
  | "balanceCard" | "pendingCard" | "orderCard" | "factoryCard"
  | "picture";

export interface NavItem {
  route: AppRoute;
  label: string;
  line: string;
  icon: NavIconId;
  /** Large dashboard card. Without it the page shows on Home as a compact tile. */
  feature?: FeatureCardSpec;
  /** Inner screens of this page, so its card stays highlighted while one is open. */
  activeFor?: readonly AppRoute[];
}

export interface NavSection {
  id: NavSectionId;
  label: string;
  tone: NavTone;
  /** One page shown as its own top-level sidebar row rather than under a heading. */
  standalone?: boolean;
  items: readonly NavItem[];
}

const item = (
  route: AppRoute,
  text: { label: string; line: string },
  icon: NavIconId,
  activeFor?: readonly AppRoute[]
): NavItem => ({ route, label: text.label, line: text.line, icon, activeFor });

const { items: t, sections: s } = copy.nav;

/**
 * Pages for administrators alone, by the owner's decision: no role is ever offered them. Carton Stock and Stock Transfer
 * were too until the showroom (docs/65 phase 4): a role given Showroom opens them for the showroom's cartons only.
 */
export const ADMIN_ONLY_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>(["stock-adjustment"]);

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    id: "overview",
    label: s.overview,
    tone: "action",
    items: [item("dashboard", t.dashboard, "dashboard"), item("workspace", t.workspace, "workspace")],
  },
  {
    id: "scanning",
    label: s.scanning,
    tone: "ok",
    items: [
      item("live-production", t.liveProduction, "scan"),
      item("live-dispatch", t.liveDispatch, "dispatch"),
      item("live-return", t.liveReturn, "return"),
    ],
  },
  {
    id: "store",
    label: s.store,
    tone: "action",
    items: [
      item("store-receiving", t.storeHome, "store", ["store-issuing", "store-returning", "store-returning-out"]),
      item("store-scanning", t.storeMoveIn, "scan"),
      item("store-move-out", t.storeMoveOut, "dispatch"),
      item("raw-material-input", t.rawMaterialInput, "scan"),
      item("raw-material-output", t.rawMaterialOutput, "dispatch"),
    ],
  },
  {
    id: "munshi",
    label: s.munshi,
    tone: "warn",
    items: [item("munshi-home", t.munshiHome, "voucher", ["munshi-stock"])],
  },
  {
    id: "machineProgram",
    label: s.machineProgram,
    tone: "info",
    standalone: true,
    items: [
      { ...item("machine-program", t.machineProgram, "machine"), feature: { artwork: MACHINE_ARTWORK_URL, theme: "blue" } },
    ],
  },
  {
    id: "gatepass",
    label: s.gatepass,
    tone: "warn",
    items: [
      {
        ...item("gatepass", t.gatepassCreate, "voucher"),
        feature: { artwork: CREATE_GATEPASS_ARTWORK_URL, theme: "green", artworkHasScene: true },
      },
      {
        ...item("gatepass-list", t.gatepassList, "history", ["gatepass-store-scan", "gatepass-dispatch-scan"]),
        feature: { artwork: GATEPASS_LIST_ARTWORK_URL, theme: "green" },
      },
      // What left on gatepasses, day by day: beside the gatepasses rather than under Inventory.
      item("gatepass-dispatch", t.gatepassDispatch, "daily"),
    ],
  },
  {
    id: "inventory",
    label: s.inventory,
    tone: "info",
    items: [
      item("stock", t.stock, "stock"),
      // First of the Dashboard's cards. Administrators only (ADMIN_ONLY_ROUTES), so only they see it.
      {
        ...item("carton-stock", t.cartonStock, "stock"),
        feature: { artwork: CARTON_STOCK_ARTWORK_URL, theme: "sky", artworkHasScene: true, badge: "stock", onDashboard: true, pageTone: "carton" },
      },
      // Typing in each machine's production, and completing the day (docs/48). Live Production, like scanning it.
      item("manual-production", t.manualProduction, "machine"),
      // Opening Stock and Stock Adjustment for carton stock (docs/46). Administrators only, like Carton Stock.
      item("stock-adjustment", t.stockAdjustment, "stock"),
      // Cartons between the factory and the showroom (docs/65 phase 3).
      item("stock-transfer", t.stockTransfer, "stock"),
      // A walk-in customer's cash bill at the showroom (docs/65 phase 4 step 4.2): a Dashboard card on its computer.
      {
        ...item("showroom-bill", t.showroomBill, "cash"),
        feature: { artwork: CASH_BILL_ARTWORK_URL, theme: "sky", tint: "mint", artworkHasScene: true, badge: "cash", onDashboard: true },
      },
      // Every cash bill made at the showroom, searched and summed (owner, 17 Dec 2026): a Dashboard card beside it.
      {
        ...item("showroom-bill-list", t.showroomBillList, "history"),
        feature: { artwork: CASH_BILL_LIST_ARTWORK_URL, theme: "sky", tint: "mint", badge: "history", onDashboard: true },
      },
      {
        ...item("upper-stock", t.upperStock, "upper"),
        feature: { artwork: UPPER_STOCK_ARTWORK_URL, theme: "sky", artworkHasScene: true, badge: "upper", onDashboard: true, pageTone: "upper" },
      },
      {
        ...item("dana-stock", t.danaStock, "dana"),
        feature: { artwork: DANA_STOCK_ARTWORK_URL, theme: "sky", artworkHasScene: true, badge: "dana", onDashboard: true, pageTone: "dana" },
      },
      // The empty cartons in the store, drawn as Dana Stock is (owner, 1 Jan 2027): a Dashboard card right after it.
      {
        ...item("empty-carton", t.emptyCarton, "stock"),
        feature: { artwork: EMPTY_CARTON_ARTWORK_URL, theme: "sky", tint: "mint", artworkHasScene: true, badge: "stock", onDashboard: true, pageTone: "carton" },
      },
      item("raw-material", t.rawMaterial, "stock", ["raw-material-qr-generator"]),
      item("history", t.stockHistory, "history", ["stock-history"]),
      // A Dashboard card (owner, 14 Nov 2026): the day's production, clearly, for anyone given Daily Production.
      {
        ...item("daily-production", t.dailyProduction, "daily"),
        feature: { artwork: DAILY_PRODUCTION_ARTWORK_URL, theme: "sky", tint: "ocean", artworkHasScene: true, badge: "factoryCard", onDashboard: true, pageTone: "daily" },
      },
      item("scan-production", t.scanProduction, "daily"),
      item("daily-dispatch", t.dailyDispatch, "daily"),
      item("production-history", t.productionHistory, "history"),
      item("dispatch-history", t.dispatchHistory, "history"),
      item("return-history", t.returnHistory, "history"),
    ],
  },
  {
    // Customer orders (docs/52), after Inventory so its Dashboard card follows the stock and production cards.
    id: "orders",
    label: s.orders,
    tone: "warn",
    items: [
      // A Dashboard card (owner, 24 Nov 2026): writing an order, beside Pending Orders and in its colours.
      {
        ...item("orders-entry", t.ordersEntry, "order"),
        feature: { artwork: ENTER_ORDERS_ARTWORK_URL, theme: "sky", tint: "ocean", artworkHasScene: true, badge: "orderCard", onDashboard: true, pageTone: "orders" },
      },
      // A Dashboard card: what each party is still owed, for anyone given Pending Orders. Its page wears amber.
      {
        ...item("pending-orders", t.pendingOrders, "pending"),
        feature: { artwork: PENDING_ORDERS_ARTWORK_URL, theme: "sky", tint: "ocean", artworkHasScene: true, badge: "pendingCard", onDashboard: true, pageTone: "orders" },
      },
    ],
  },
  {
    id: "masters",
    label: s.masters,
    tone: "neutral",
    items: [
      item("party-list", t.partyList, "party"),
      item("party-form", t.partyForm, "party"),
      item("product-list", t.productList, "product"),
      item("product-form", t.productForm, "product"),
      item("product-lists", t.productLists, "settings"),
      item("qr-generator", t.qrGenerator, "qr", ["b-carton-generator"]),
      item("qr-management", t.qrManagement, "qr"),
      item("qr-journey", t.qrJourney, "qr"),
      item("discount-policy", t.discountPolicy, "balance"),
      item("color-translation", t.colorTranslation, "settings"),
    ],
  },
  {
    // What customers are billed, pay and owe. Billing was one list of fifteen; split in two (14 Dec 2026).
    id: "sales",
    label: s.sales,
    tone: "ok",
    items: [
      item("sale-voucher-form", t.saleVoucherForm, "voucher"),
      item("sale-voucher-list", t.saleVoucherList, "history"),
      item("cash-voucher-form", t.cashVoucherForm, "cash"),
      item("cash-voucher-list", t.cashVoucherList, "history"),
      item("claim-voucher", t.claimVoucher, "voucher"),
      item("claim-voucher-list", t.claimVoucherList, "history"),
      item("customer-ledger", t.customerLedger, "ledger"),
      item("party-parcha", t.partyParcha, "ledger"),
      // A Dashboard card (owner, 25 Nov 2026): what every customer owes, at a glance. Shown, like every ledger page,
      // only where the vouchers are (hiddenRoutes) and to whoever may open it.
      {
        ...item("customer-balance", t.customerBalance, "balance"),
        feature: { artwork: CUSTOMER_BALANCE_ARTWORK_URL, theme: "sky", tint: "ocean", artworkHasScene: true, badge: "balanceCard", onDashboard: true },
      },
    ],
  },
  {
    // What the company owes: suppliers, contractors and staff.
    id: "purchases",
    label: s.purchases,
    tone: "ok",
    items: [
      item("purchase-voucher-form", t.purchaseVoucherForm, "purchase"),
      item("purchase-voucher-list", t.purchaseVoucherList, "history"),
      item("pending-supplier-bills", t.pendingSupplierBills, "purchase"),
      item("supplier-ledger", t.supplierLedger, "ledger"),
      item("supplier-balance", t.supplierBalance, "balance"),
      item("contractor-ledger", t.contractorLedger, "ledger"),
      item("party-claims", t.partyClaims, "ledger"),
      // A Dashboard card (owner, 27 Nov 2026): employees and their monthly salaries.
      {
        ...item("salaries", t.salaries, "salary"),
        feature: { artwork: SALARIES_ARTWORK_URL, theme: "sky", tint: "mint", artworkHasScene: true, badge: "salary", onDashboard: true },
      },
    ],
  },
  {
    // A Dashboard card (owner, 29 Nov 2026): rate lists and posters, searched and shown large. One page on its own.
    id: "pictures",
    label: s.pictures,
    tone: "info",
    standalone: true,
    items: [
      {
        ...item("pictures", t.pictures, "picture"),
        feature: { artwork: PICTURES_ARTWORK_URL, theme: "sky", tint: "ocean", artworkHasScene: true, badge: "picture", onDashboard: true },
      },
    ],
  },
  {
    id: "system",
    label: s.system,
    tone: "neutral",
    items: [
      item("settings", t.settings, "settings"),
      item("raw-material-setup", t.rawMaterialSetup, "settings"),
      item("health", t.health, "health"),
      item("logs", t.logs, "logs"),
    ],
  },
];

/**
 * The sections this user has at least one page in, each holding only those pages. `hidden` drops
 * pages this computer does not offer whatever the role (the ledgers, off the Accounts holder).
 */
export const visibleNavSections = (user: AuthUser | null | undefined, hidden: ReadonlySet<AppRoute> = new Set()): NavSection[] =>
  NAV_SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((entry) => canOpenRoute(user, entry.route) && !hidden.has(entry.route) && isRouteActive(entry.route)),
  })).filter((section) => section.items.length > 0);

/** Every page this user sees on this computer, in sidebar order: what the Computers tab reports. */
export const visibleRoutes = (user: AuthUser | null | undefined, hidden: ReadonlySet<AppRoute> = new Set()): AppRoute[] =>
  visibleNavSections(user, hidden).flatMap((section) => section.items.map((entry) => entry.route));

/** A page's card and the section it sits in, by route id; null for a page this version does not know. */
export const navEntryFor = (route: string): { section: NavSection; item: NavItem } | null => {
  for (const section of NAV_SECTIONS) {
    const found = section.items.find((entry) => entry.route === route);
    if (found) return { section, item: found };
  }
  return null;
};

/** Whether a card is the one for the screen currently open. */
export const isNavItemActive = (entry: NavItem, current: AppRoute): boolean =>
  entry.route === current || (entry.activeFor?.includes(current) ?? false);
