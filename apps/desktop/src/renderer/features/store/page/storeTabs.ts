import type { AppRoute } from "../../../app/routes";
import { copy } from "../../../config/copy";

// THE STORE PAGE'S MODES AND TABS (0.3.9).
//
// Each mode is a route, so a notification or a Back can open the page on one. Both render the same
// page, unkeyed, so switching mode keeps it — and both scan stations — mounted. The tabs are the
// page's own state: the sidebar has one Store entry and points at no tab.
//
// Each tab carries the permission it has always needed. The page itself needs store scanning, so a
// tab that needs nothing more is open to everyone who can see the page.

// RETURNING is Return Move In (owner, 21 Dec 2026): a contractor bringing back what was moved out to them.
// RETURNING OUT is Return Move Out (owner, 22 Dec 2026): material going back to its supplier, only the movement recorded.
export type StoreMode = "receiving" | "issuing" | "returning" | "returningOut";

export const STORE_MODE_ROUTE: Record<StoreMode, AppRoute> = {
  receiving: "store-receiving",
  issuing: "store-issuing",
  returning: "store-returning",
  returningOut: "store-returning-out",
};

export const storeModeOfRoute = (route: AppRoute): StoreMode => {
  if (route === STORE_MODE_ROUTE.issuing) return "issuing";
  if (route === STORE_MODE_ROUTE.returning) return "returning";
  if (route === STORE_MODE_ROUTE.returningOut) return "returningOut";
  return "receiving";
};

/** Any of the Store page's routes. */
export const isStoreRoute = (route: AppRoute): boolean => (Object.values(STORE_MODE_ROUTE) as AppRoute[]).includes(route);

/** What this account may open beyond the page itself. */
export interface StoreAccess {
  /** Add material, Stock and Receipts. */
  stock: boolean;
  /** Printing packet labels. */
  labels: boolean;
  /** Raw material setup. */
  settings: boolean;
  /** Removing a material directly: a store operator (the main process checks it too). */
  removeMaterial?: boolean;
}

type Needs = keyof StoreAccess | null;

// The Daily report is a tab in each mode (0.4.1), last, for everyone who can see the page.
export type ReceivingTab = "material" | "labels" | "stock" | "receipts" | "byHand" | "setup" | "journey" | "report";
export type IssuingTab = "byHand" | "issuedToday" | "stock" | "journey" | "report";
/** Both returns: scanning is on the rail, these beside it (owner, 22 Dec 2026). */
export type ReturnTab = "byHand" | "stock" | "journey";

interface TabDef<T extends string> {
  id: T;
  label: string;
  needs: Needs;
}

const t = copy.storePage.tabs;

export const RECEIVING_TABS: readonly TabDef<ReceivingTab>[] = [
  { id: "material", label: t.addMaterial, needs: "stock" },
  { id: "labels", label: t.labels, needs: "labels" },
  { id: "stock", label: t.stock, needs: "stock" },
  { id: "receipts", label: t.receipts, needs: "stock" },
  { id: "byHand", label: t.byHand, needs: null },
  { id: "setup", label: t.setup, needs: "settings" },
  { id: "journey", label: t.qrJourney, needs: null },
  { id: "report", label: t.dailyReport, needs: null },
];

export const ISSUING_TABS: readonly TabDef<IssuingTab>[] = [
  { id: "byHand", label: t.byHand, needs: null },
  { id: "issuedToday", label: t.issuedToday, needs: null },
  { id: "stock", label: t.stock, needs: "stock" },
  { id: "journey", label: t.qrJourney, needs: null },
  { id: "report", label: t.dailyReport, needs: null },
];

export const RETURN_TABS: readonly TabDef<ReturnTab>[] = [
  { id: "byHand", label: t.byHand, needs: null },
  { id: "stock", label: t.stock, needs: "stock" },
  { id: "journey", label: t.qrJourney, needs: null },
];

/** The tabs this account may open, in order. */
export const allowedTabs = <T extends string>(tabs: readonly TabDef<T>[], access: StoreAccess): TabDef<T>[] =>
  tabs.filter((tab) => tab.needs === null || access[tab.needs]);

/** The tab to show: the one chosen if it may be opened, else the first that may. Null when none may. */
export const shownTab = <T extends string>(chosen: T, allowed: readonly TabDef<T>[]): T | null =>
  allowed.some((tab) => tab.id === chosen) ? chosen : (allowed[0]?.id ?? null);
