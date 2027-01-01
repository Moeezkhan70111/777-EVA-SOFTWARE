/** Every screen of the application, once. The type below is derived from it, so a stored route can
 * be checked against the real list at runtime (resumeRoute.ts). */
export const APP_ROUTES = [
  // Every role's front door: tile cards for the pages assigned to it (features/navigation).
  "home",
  // The KPI overview. A page like any other, behind the "dashboard" permission.
  "dashboard",
  "stock",
  // One kind of raw material each, behind a permission of its own (stock.upper.view, stock.dana.view).
  "upper-stock",
  "dana-stock",
  // The empty cartons in the store (owner, 1 Jan 2027), behind stock.carton.empty.view.
  "empty-carton",
  // Carton adjustments and reconciliation: administrators only.
  "carton-stock",
  // Opening Stock and Stock Adjustment documents for carton stock (docs/46): administrators only.
  "stock-adjustment",
  // Cartons between the factory and the showroom (docs/65 phase 3): carton stock rights, like Stock Adjustment.
  "stock-transfer",
  // The showroom's cash bill for walk-in customers (docs/65 phase 4 step 4.2): people given Showroom.
  "showroom-bill",
  "showroom-bill-list",
  // The Raw Material workspace. One destination with four tabs; the two routes after it are
  // deep links onto a tab, kept so the permissions that used to gate a page still gate it.
  "raw-material",
  "raw-material-setup",
  "raw-material-qr-generator",
  "raw-material-input",
  "raw-material-output",
  // Machine Program: the carton QRs the QR Generator has made, per item (B-Carton Labels is its second tab).
  "machine-program",
  "history",
  "stock-history",
  "production-history",
  "live-production",
  // What was saved on the Manual Production page, one day at a time, by machine (docs/48).
  "daily-production",
  // The scan-based day report Daily Production used to be (production_events): kept, under its own name.
  "scan-production",
  // Manual Production: a page of its own since 14 Nov 2026 (it was a QR Generator tab).
  "manual-production",
  "daily-dispatch",
  // One day's dispatch, as its gatepasses (30 Nov 2026).
  "gatepass-dispatch",
  "live-dispatch",
  "dispatch-history",
  "live-return",
  "return-history",
  "store-receiving",
  "store-issuing",
  "store-returning",
  "store-returning-out",
  // The Munshi's station: tile cards instead of the navbar. Its cards open the Gatepass
  // screens that already exist; munshi-stock is the raw material Stock section with the
  // Munshi's own way back.
  "munshi-home",
  "munshi-stock",
  "store-scanning",
  "store-move-out",
  "gatepass",
  "gatepass-list",
  "gatepass-store-scan",
  "gatepass-dispatch-scan",
  // Customer orders (docs/52): entering them, and what is still owed by party.
  "orders-entry",
  "pending-orders",
  "party-list",
  "party-form",
  "customer-ledger",
  // One customer's bills and how their balance is made, for a period (owner, 15 Dec 2026).
  "party-parcha",
  "customer-balance",
  "product-list",
  "product-form",
  "product-lists",
  "qr-generator",
  "b-carton-generator",
  "qr-management",
  "qr-journey",
  "discount-policy",
  // The shared English-to-Urdu colour list (docs/45).
  "color-translation",
  "sale-voucher-list",
  "sale-voucher-form",
  "purchase-voucher-list",
  "purchase-voucher-form",
  // Pending Supplier Bills (13 Dec 2026): the store's deliveries, billed by adding prices.
  "pending-supplier-bills",
  "supplier-bill",
  "supplier-ledger",
  "supplier-balance",
  "contractor-ledger",
  // Claims (docs/55): the store's requests, priced and posted by Accounts.
  "party-claims",
  // Employees and their monthly salaries (27 Nov 2026).
  "salaries",
  "cash-voucher-list",
  "cash-voucher-form",
  // A customer's claim: (rate − less) × pairs, credited to the customer (28 Nov 2026).
  "claim-voucher",
  // Every claim, searched (9 Dec 2026).
  "claim-voucher-list",
  // Rate lists and posters, on every computer (29 Nov 2026).
  "pictures",
  "profile",
  "change-password",
  "settings",
  "health",
  "logs",
  "workspace",
  // kept but hidden — not in nav
  "products",
  "inventory",
  "production",
  "reports",
  "dispatch",
] as const;

export type AppRoute = (typeof APP_ROUTES)[number];

/** True when `value` names a screen of this application. */
export const isAppRoute = (value: unknown): value is AppRoute =>
  typeof value === "string" && (APP_ROUTES as readonly string[]).includes(value);

export const shortcutRouteMap: Record<string, AppRoute> = {
  F1: "home",
  F2: "live-production",
  F3: "stock",
  F4: "production-history",
  F5: "daily-production",
  F6: "live-dispatch",
  F7: "live-return",
  F8: "settings",
  F9: "store-scanning",
};
