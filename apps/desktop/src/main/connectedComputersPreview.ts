// Sample computers for looking at the Profile page's Computers tab on a development copy, which
// never talks to the cloud. Shown only when the app is started with ERP_PREVIEW_COMPUTERS=1 AND is
// not an installed copy (syncWaiting.ts checks both). Never stored, never synced.

import { LEASE_DOMAIN, type LeaseDomain } from "@erp/domain";
import type { ConnectedComputer } from "./connectedComputers";

const ACCOUNTS_SCREENS = ["dashboard", "customer-ledger", "party-parcha", "customer-balance", "cash-voucher-form", "cash-voucher-list",
  "sale-voucher-list", "claim-voucher", "claim-voucher-list", "supplier-ledger", "pending-supplier-bills", "salaries", "pictures"];
const ADMIN_SCREENS = ["dashboard", "manual-production", "daily-production", "carton-stock", "stock-adjustment", "gatepass", "gatepass-list",
  "orders-entry", "pending-orders", "party-list", "product-list", "customer-ledger", "cash-voucher-form", "salaries", "pictures", "settings", "health"];
const STORE_SCREENS = ["store-receiving", "store-scanning", "store-move-out", "raw-material-input", "raw-material-output", "raw-material"];

const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();

export const PREVIEW_COMPUTERS_ENV = "ERP_PREVIEW_COMPUTERS";

/** What the preview has hidden, by device id: kept in memory, gone when the app closes. */
const previewHidden = new Map<string, string[]>([["preview-pc2", ["pictures", "settings"]]]);

/** Each preview computer's site, by device id; factory when absent. In memory as the hidden pages. */
const previewSites = new Map<string, string>([["preview-pc5", "SHOWROOM"]]);

export function setPreviewSite(deviceId: string, siteId: string): void {
  previewSites.set(deviceId, siteId);
}

export function setPreviewHiddenScreens(deviceId: string, screens: string[]): void {
  previewHidden.set(deviceId, screens);
}

/** The preview's hidden pages for this computer itself, so hiding here shows at once. */
export function previewOwnHiddenScreens(ownDeviceId: string): string[] {
  return previewHidden.get(ownDeviceId) ?? [];
}

/** Leases moved in the preview, by domain: kept in memory, gone when the app closes. */
const previewMoved = new Map<LeaseDomain, string>();

export function previewMoveLease(domain: LeaseDomain, deviceId: string): void {
  previewMoved.set(domain, deviceId);
}

/** Changes still to send, as a sample: PC4 has two, so moving a right off it is refused until forced (in the real cloud). */
const PREVIEW_PENDING: Readonly<Record<string, number | null>> = { "preview-pc4": 2, "preview-pc5": null };

export function previewComputers(ownDeviceId: string): ConnectedComputer[] {
  return previewList(ownDeviceId).map((computer) => ({
    ...computer,
    domains: Object.values(LEASE_DOMAIN).filter((domain) => holderOf(ownDeviceId, domain) === computer.deviceId),
    hiddenScreens: previewHidden.get(computer.deviceId) ?? [],
    outboxPending: computer.deviceId in PREVIEW_PENDING ? PREVIEW_PENDING[computer.deviceId] ?? null : 0,
    site: previewSites.get(computer.deviceId) ?? "FACTORY",
  }));
}

/** Every lease and its holder in the preview, for the move dialog. */
export function previewLeases(ownDeviceId: string): Array<{ domain: LeaseDomain; holderDeviceId: string | null; holderLabel: string | null }> {
  const list = previewList(ownDeviceId);
  return Object.values(LEASE_DOMAIN).map((domain) => {
    const holder = holderOf(ownDeviceId, domain);
    return { domain, holderDeviceId: holder, holderLabel: list.find((computer) => computer.deviceId === holder)?.label ?? null };
  });
}

/** Who holds a domain in the preview: where it was moved, or else the sample computer that starts with it. */
function holderOf(ownDeviceId: string, domain: LeaseDomain): string | null {
  return previewMoved.get(domain) ?? previewList(ownDeviceId).find((computer) => computer.domains.includes(domain))?.deviceId ?? null;
}

function previewList(ownDeviceId: string): Array<Omit<ConnectedComputer, "hiddenScreens" | "outboxPending" | "site">> {
  return [
    { deviceId: ownDeviceId, label: "PC1 (preview)", lastSeenAt: minutesAgo(1), thisComputer: true, domains: ["ACCOUNTS", "PARTIES", "APPROVALS"],
      signedIn: [{ username: "Moeezkhan123", active: true, screens: ADMIN_SCREENS }, { username: "Accountant", active: false, screens: ACCOUNTS_SCREENS }] },
    { deviceId: "preview-pc2", label: "PC2 — Store (preview)", lastSeenAt: minutesAgo(3), thisComputer: false, domains: ["RAW_MATERIAL_STORE"],
      signedIn: [
        { username: "Store Munshi", active: true, screens: STORE_SCREENS },
        { username: "Store Helper", active: false, screens: ["store-scanning", "store-move-out"] },
        { username: "Babar", active: false },
      ] },
    { deviceId: "preview-pc3", label: "PC3 — Boss (preview)", lastSeenAt: minutesAgo(42), thisComputer: false, domains: ["ORDERS"], signedIn: [] },
    {
      deviceId: "preview-pc4",
      label: "PC4 (preview)",
      lastSeenAt: minutesAgo(6),
      thisComputer: false,
      domains: ["MASTER_DATA", "SALES_DISPATCH", "MACHINE_PROGRAMS", "CARTON_STOCK"],
      signedIn: [{ username: "Production Manager", active: true, screens: ["dashboard", "manual-production", "daily-production", "machine-program", "gatepass", "upper-stock", "dana-stock", "contractor-ledger"] }],
    },
    { deviceId: "preview-pc5", label: "Showroom (preview)", lastSeenAt: null, thisComputer: false, domains: [], signedIn: null },
  ];
}
