import { ACCESS_STATUS, PERMISSION, QR_GENERATOR_ACCESS, STOCK_TRANSFER_ACCESS, USER_ROLE } from "@erp/domain";
import type { PermissionCode, UserRole } from "@erp/domain";
import type { AppRoute } from "../../app/routes";
import type { AuthUser, DesktopApi } from "../../types/desktopApi";

// Session model for the renderer.
//
// The token lives in React state for the lifetime of the window and is persisted ONLY by
// the main process (encrypted, see main/sessionStore.ts). Nothing here touches
// localStorage. When the desktop API does not expose a session store (older preload,
// unit tests) the app simply starts signed out.

export interface SavedProfile {
  id: string;
  username: string;
  token: string;
  role: UserRole;
  lastUsedAt?: string;
}

export interface PersistedSession {
  activeToken: string | null;
  profiles: SavedProfile[];
}

const EMPTY_SESSION: PersistedSession = { activeToken: null, profiles: [] };

const sessionStoreOf = (api: DesktopApi) => (typeof api.sessionStore?.load === "function" ? api.sessionStore : null);

export const loadPersistedSession = async (api: DesktopApi): Promise<PersistedSession> => {
  const store = sessionStoreOf(api);
  if (!store) return EMPTY_SESSION;
  try {
    return await store.load();
  } catch {
    return EMPTY_SESSION;
  }
};

export const persistActiveProfile = async (api: DesktopApi, profile: SavedProfile): Promise<PersistedSession> => {
  const store = sessionStoreOf(api);
  if (!store) return { activeToken: profile.token, profiles: [profile] };
  try {
    return await store.save({ ...profile, lastUsedAt: profile.lastUsedAt ?? new Date().toISOString() });
  } catch {
    return { activeToken: profile.token, profiles: [profile] };
  }
};

export const forgetProfile = async (api: DesktopApi, token: string): Promise<PersistedSession> => {
  const store = sessionStoreOf(api);
  if (!store) return EMPTY_SESSION;
  try {
    return await store.remove(token);
  } catch {
    return EMPTY_SESSION;
  }
};

export const clearActiveSession = async (api: DesktopApi): Promise<void> => {
  const store = sessionStoreOf(api);
  if (!store) return;
  try {
    await store.clear();
  } catch {
    // Nothing to do: the in-memory session is already gone.
  }
};

/** Default permissions for a session record that predates per-user permissions. */
const LEGACY_DEFAULT_PERMISSIONS = [
  PERMISSION.DASHBOARD,
  PERMISSION.WORKSPACE,
  "scanning",
  "inventory",
  "masters",
  "billing",
  PERMISSION.SETTINGS,
  PERMISSION.HEALTH,
  PERMISSION.LOGS,
];

export const normalizeAuthUser = (user: AuthUser): AuthUser => ({
  id: user.id,
  username: user.username,
  role: user.role ?? USER_ROLE.USER,
  accessStatus: user.accessStatus ?? "APPROVED",
  permissions: user.permissions ?? LEGACY_DEFAULT_PERMISSIONS,
  lastLoginAt: user.lastLoginAt ?? null,
  roleNotification: user.roleNotification ?? null,
  roleName: typeof user.roleName === "string" && user.roleName.trim() ? user.roleName.trim() : null,
});

/**
 * Whether two sessions say the same thing about the user. The shell re-reads the session every few
 * seconds; when nothing changed it keeps the object it has, so the whole app is not drawn again.
 */
export const sameAuthUser = (a: AuthUser, b: AuthUser): boolean =>
  JSON.stringify(normalizeAuthUser(a)) === JSON.stringify(normalizeAuthUser(b));

export const isAdmin = (user: AuthUser | null | undefined): boolean => user?.role === USER_ROLE.ADMIN;

export const hasPermission = (user: AuthUser | null | undefined, permission: string): boolean =>
  !!user && (isAdmin(user) || user.permissions.includes(permission));

/** Route → permission required to open it (undefined = open to any signed-in user). */
export const routePermission: Partial<Record<AppRoute, PermissionCode>> = {
  dashboard: PERMISSION.DASHBOARD,
  workspace: PERMISSION.WORKSPACE,

  "live-production": PERMISSION.LIVE_PRODUCTION,
  "daily-production": PERMISSION.DAILY_PRODUCTION,
  "scan-production": PERMISSION.DAILY_PRODUCTION,
  // Recording production, scanned or typed, is Live Production (main/ipc/productionDay.ts checks the same).
  "manual-production": PERMISSION.LIVE_PRODUCTION,

  "live-dispatch": PERMISSION.LIVE_DISPATCH,
  "gatepass-store-scan": PERMISSION.STORE_SCANNING,
  "gatepass-dispatch-scan": PERMISSION.LIVE_DISPATCH,
  "daily-dispatch": PERMISSION.DAILY_DISPATCH,
  // A day's dispatch by its gatepasses (30 Nov 2026): Daily Dispatch's own family, not every gatepass user's.
  "gatepass-dispatch": PERMISSION.DAILY_DISPATCH,
  "dispatch-history": PERMISSION.DISPATCH_HISTORY,

  "live-return": PERMISSION.LIVE_RETURN,
  "return-history": PERMISSION.RETURN_HISTORY,

  // The Store page (0.3.9): Receiving and Issuing on one page, in place of Store Station, Store In
  // and Store Out — the store's one permission, as they had. Its tabs keep their own (StorePage).
  "store-receiving": PERMISSION.STORE_SCANNING,
  "store-issuing": PERMISSION.STORE_SCANNING,
  "store-returning": PERMISSION.STORE_SCANNING,
  "store-returning-out": PERMISSION.STORE_SCANNING,

  // The Munshi's station. Only the station screen itself is the Munshi's permission; the
  // stock section keeps the Stock permission its page has always required.
  "munshi-home": PERMISSION.MUNSHI,
  "munshi-stock": PERMISSION.STOCK,
  "store-scanning": PERMISSION.STORE_SCANNING,
  "store-move-out": PERMISSION.STORE_SCANNING,

  // Gatepass: one permission for viewing, creating and printing the document. Cancelling
  // is checked separately (gatepass-cancel) by the main process and the detail page.
  gatepass: PERMISSION.GATEPASS,
  "gatepass-list": PERMISSION.GATEPASS,

  // Customer orders (docs/52). Cancelling is checked separately (orders-cancel) by the main process and the page.
  "orders-entry": PERMISSION.ORDERS_ENTER,
  "pending-orders": PERMISSION.ORDERS_VIEW,

  stock: PERMISSION.STOCK,
  // Independent of Stock and of each other: a profile may hold either, both or neither.
  "upper-stock": PERMISSION.STOCK_UPPER_VIEW,
  "dana-stock": PERMISSION.STOCK_DANA_VIEW,
  "empty-carton": PERMISSION.STOCK_EMPTY_CARTON_VIEW,
  // The Raw Material workspace itself is gated by routeAnyPermission below, because it holds
  // what used to be three separately-permissioned pages. These two are deep links onto one of
  // its tabs, and keep exactly the permission their page had.
  "raw-material-qr-generator": PERMISSION.RAW_MATERIAL_QR_GENERATOR,
  // Programming a machine commits store stock to it, so it is its own permission rather than
  // something everyone who can read stock may do.
  "machine-program": PERMISSION.MACHINE_PROGRAM,
  history: PERMISSION.HISTORY,
  "stock-history": PERMISSION.HISTORY,
  "production-history": PERMISSION.PRODUCTION_HISTORY,

  "party-list": PERMISSION.PARTY_LIST,
  "party-form": PERMISSION.PARTY_FORM,

  "product-list": PERMISSION.PRODUCT_LIST,
  "product-form": PERMISSION.PRODUCT_FORM,
  // Editing the dropdown values is editing Product Master, so it shares that permission.
  "product-lists": PERMISSION.PRODUCT_FORM,
  // qr-generator and b-carton-generator are in routeAnyPermission below: store operators may
  // open them too (QR_GENERATOR_ACCESS).
  "qr-management": PERMISSION.QR_MANAGEMENT,
  // Tracing a code's path is a read over the same registry + event log QR Management
  // audits, so it shares that permission.
  "qr-journey": PERMISSION.QR_MANAGEMENT,
  "discount-policy": PERMISSION.DISCOUNT_POLICY,

  "customer-ledger": PERMISSION.CUSTOMER_LEDGER,
  // The parcha reads the same ledger, so whoever may open the Customer Ledger may open it.
  "party-parcha": PERMISSION.CUSTOMER_LEDGER,
  "customer-balance": PERMISSION.CUSTOMER_BALANCE,

  "sale-voucher-form": PERMISSION.SALE_VOUCHER_FORM,
  "sale-voucher-list": PERMISSION.SALE_VOUCHER_LIST,

  "purchase-voucher-form": PERMISSION.PURCHASE_VOUCHER_FORM,
  "purchase-voucher-list": PERMISSION.PURCHASE_VOUCHER_LIST,
  "pending-supplier-bills": PERMISSION.PURCHASE_VOUCHER_LIST,
  "supplier-bill": PERMISSION.PURCHASE_VOUCHER_FORM,
  "supplier-ledger": PERMISSION.SUPPLIER_LEDGER,
  "supplier-balance": PERMISSION.SUPPLIER_BALANCE,
  "contractor-ledger": PERMISSION.CONTRACTOR_LEDGER,
  // Claims (docs/55): seen by anyone given Claims. Posting is for administrators only.
  "party-claims": PERMISSION.PARTY_CLAIMS,
  // Employees and their salaries (27 Nov 2026): anyone given Salaries. Adding is written where the accounts are.
  salaries: PERMISSION.SALARIES,

  "cash-voucher-form": PERMISSION.CASH_VOUCHER_FORM,
  // A claim is the voucher book's (28 Nov 2026): whoever may write a cash voucher may write a claim.
  "claim-voucher": PERMISSION.CASH_VOUCHER_FORM,
  // Every claim (9 Dec 2026): whoever may see the cash voucher list.
  "claim-voucher-list": PERMISSION.CASH_VOUCHER_LIST,
  pictures: PERMISSION.PICTURES,
  "cash-voucher-list": PERMISSION.CASH_VOUCHER_LIST,

  settings: PERMISSION.SETTINGS,
  health: PERMISSION.HEALTH,
  logs: PERMISSION.LOGS,
  "stock-adjustment": PERMISSION.CARTON_STOCK_ADMIN,
  // The showroom's cash bill (docs/65 phase 4): the main process also checks it is the showroom's computer.
  "showroom-bill": PERMISSION.SHOWROOM,
  "showroom-bill-list": PERMISSION.SHOWROOM,
};

/**
 * Routes that open for a user holding ANY of several permissions.
 *
 * Only the Raw Material workspace needs this: it gathered up three pages that were gated
 * separately (stock, label generation, settings), and refusing entry unless the user held all
 * three — or picking one of them — would have taken access away from people who had it. The
 * workspace then shows only the tabs the user's own permissions cover.
 */
export const routeAnyPermission: Partial<Record<AppRoute, PermissionCode[]>> = {
  "raw-material": [PERMISSION.STOCK, PERMISSION.RAW_MATERIAL_QR_GENERATOR, PERMISSION.SETTINGS, PERMISSION.RAW_MATERIAL_SETUP],
  // Raw material setup: the whole of Settings, or just this part of it.
  "raw-material-setup": [PERMISSION.SETTINGS, PERMISSION.RAW_MATERIAL_SETUP],
  // The colour list is setup too, by the same people; the main process checks the same pair on every write.
  "color-translation": [PERMISSION.SETTINGS, PERMISSION.RAW_MATERIAL_SETUP],
  // The raw material scanners belong to the store station, so a store operator always has
  // them; the page's own permission offers them to someone who is not a store operator.
  "raw-material-input": [PERMISSION.STORE_SCANNING, PERMISSION.RAW_MATERIAL_INPUT],
  "raw-material-output": [PERMISSION.STORE_SCANNING, PERMISSION.RAW_MATERIAL_OUTPUT],
  // Carton QRs: QR Generator, or any store operator (0.3.6). The main process enforces the same
  // list on every generate and print call. B carton labels are carton labels, so they share it.
  "qr-generator": [...QR_GENERATOR_ACCESS],
  "b-carton-generator": [...QR_GENERATOR_ACCESS],
  // An administrator, or a person given Showroom (docs/65 phase 4): they see the showroom's cartons only and write only
  // the showroom's steps. The main process enforces both (getCartonStockMatrix, stockTransfers.ts).
  "carton-stock": [...STOCK_TRANSFER_ACCESS],
  "stock-transfer": [...STOCK_TRANSFER_ACCESS],
};

/**
 * Whether this user may open a route. The one check behind the route guard in App, the Home
 * tiles and the sidebar, so a card is shown exactly when its page would open.
 *
 * This decides what the interface offers. Every operation is still authorised again by the
 * main process (main/authorize.ts) — hiding a card is not a security boundary.
 */
export const canOpenRoute = (user: AuthUser | null | undefined, route: AppRoute): boolean => {
  if (!user) return false;
  const required = routePermission[route];
  if (required && !hasPermission(user, required)) return false;
  const anyOf = routeAnyPermission[route];
  if (anyOf && !anyOf.some((permission) => hasPermission(user, permission))) return false;
  return true;
};

/**
 * Every role starts on Home: the tile dashboard of the pages assigned to it. Escape returns
 * there too, and a route the user may not open falls back to it.
 */
export const HOME_ROUTE: AppRoute = "home";

/**
 * Where a user starts after signing in, and where Escape takes them.
 *
 * A store operator (anyone approved, but not an administrator, who holds Store Scanning) starts on
 * the Store page in Receiving (0.3.9); its switch shows Issuing's state at a glance. Everyone else
 * starts on their Dashboard.
 *
 * APPROVED FIRST. A person still waiting can already hold Store Scanning -- an admin who saves a
 * role on a pending member gives them its permissions -- and the waiting screen covers the Store
 * page, whose header is where a store operator signs out. Counted as one, they had no way to sign
 * out at all, and the saved session brought them back after a restart (rehearsal, 2 Nov).
 */
export const STORE_LANDING_ROUTE: AppRoute = "store-receiving";

export const landingRoute = (user: AuthUser | null | undefined): AppRoute =>
  user && user.accessStatus === ACCESS_STATUS.APPROVED && !isAdmin(user) && hasPermission(user, PERMISSION.STORE_SCANNING)
    ? STORE_LANDING_ROUTE
    : HOME_ROUTE;

/**
 * A store operator: anyone but an administrator who holds Store Scanning -- the built-in Store
 * Operator role, or any role given that permission. They start on the Store page and work there
 * without the navbar (0.4.1); the floating profile menu still signs them out or switches account.
 */
export const isStoreOperator = (user: AuthUser | null | undefined): boolean => landingRoute(user) === STORE_LANDING_ROUTE;
