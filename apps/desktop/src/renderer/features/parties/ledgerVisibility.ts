import { LEASE_DOMAIN } from "@erp/domain";
import type { AppRoute } from "../../app/routes";
import { useHeldLease } from "../sync/useHeldLease";

// Customer, contractor and supplier ledgers show on every computer: their bills, payments and production entries
// travel (docs/43), and purchase bills have travelled under the Accounts lease since 21 Nov 2026 (cloud 038), so the
// Supplier Ledger and Supplier Balance show everywhere too (owner, 13 Dec 2026). The balance on a party card
// or a cash voucher line (usePartyBalance) still shows only on the Accounts holder.

/** Screens shown only on the Accounts holder. None since 13 Dec 2026; kept so one can be added back in one place. */
export const LEDGER_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>([]);

const NO_ROUTES: ReadonlySet<AppRoute> = new Set<AppRoute>();

/** True only on the Accounts holder. Hidden while still asking, and when the answer cannot be read. */
export const useLedgersShown = (): boolean => useHeldLease(LEASE_DOMAIN.ACCOUNTS).held;

/** The routes not offered on this computer. */
export const hiddenLedgerRoutes = (ledgersShown: boolean): ReadonlySet<AppRoute> => (ledgersShown ? NO_ROUTES : LEDGER_ROUTES);
