import type { AppRoute } from "./routes";

/**
 * Central switchboard for the app shell.
 *
 * A route named in RETIRED_ROUTES is no longer offered: it leaves the sidebar and Home, its
 * keyboard shortcut does nothing, and opening it any other way shows the hidden-section notice.
 * Only the screens go. Their data, tables and IPC handlers stay, and so does the code other
 * screens share (the scanner used by the Gatepass desks, the machine programs behind the Store page).
 */

/** Screens the owner retired (13 Dec 2026, v0.6.29). Their code is deleted in a later release. */
export const RETIRED_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>([
  // Business Overview and Workspace
  "dashboard",
  "workspace",
  // The whole Scanning section
  "live-production",
  "live-dispatch",
  "live-return",
  // Carton Move In / Move Out
  "store-scanning",
  "store-move-out",
  // Raw Material Input / Output (receiving stays on the Store page)
  "raw-material-input",
  "raw-material-output",
  // Munshi Station
  "munshi-home",
  "munshi-stock",
  // Machine Program and the carton QR Generator
  "machine-program",
  "qr-generator",
  "b-carton-generator",
  // Current Stock and the scan-based reports
  "stock",
  "scan-production",
  "daily-dispatch",
  "production-history",
  "dispatch-history",
  "return-history",
  // Purchase Bill and Purchase Bills: bills are now made from the store's deliveries on Pending Supplier Bills
  "purchase-voucher-form",
  "purchase-voucher-list",
]);

export function isRouteActive(route: AppRoute): boolean {
  return !RETIRED_ROUTES.has(route);
}

/** Whether the full Navbar chrome should render. False = blank shell. */
export const NAV_ACTIVE = true;
