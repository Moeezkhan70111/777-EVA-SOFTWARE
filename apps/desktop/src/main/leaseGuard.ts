// THE LOCAL WRITE GATE for leased domains (docs/37 section W).
//
// Handler modules that write a leased domain register through the `ipcMain` exported here instead of
// Electron's. It is Electron's, with one difference: a channel listed in LEASED_CHANNELS runs only
// after this computer is found to hold every lease the channel needs. Every other channel is
// registered untouched.
//
// WHY HERE, AND NOT IN THE SCREENS. A hidden button is not an authorisation (CLAUDE.md R9). The
// screens will show leased domains read-only on a reader, but this is what makes a reader unable to
// write them, whatever the renderer sends. The cloud is still the authority: this only stops a write
// the cloud would refuse from being made at all.
//
// FAILS CLOSED. A leased channel called before installLeaseGate has run is refused, not let through:
// a wiring mistake must not turn into writes the cloud will reject.
//
// The decision itself is @erp/sync's leaseWriteDecision: standalone computers write as before, and a
// synced computer writes only as the current holder, caught up past the previous holder's last write.

import { ipcMain as electronIpcMain } from "electron";
import { CARTON_QR_ON_HOLD, LEASE_DOMAIN, type LeaseDomain } from "@erp/domain";
import type { SqliteDatabase } from "@erp/data";
import { isCloudSyncConfigured } from "./cloudSyncPass";
import { CARTON_QR_HOLD_CHANNELS, leasesFor } from "./leaseChannels";
import { LEASE_ERROR_NAME } from "../shared/leaseRefusal";

type Listener = Parameters<typeof electronIpcMain.handle>[1];

export interface LeaseGateDeps {
  readonly db: SqliteDatabase;
  readonly deviceId: string;
  readonly dataRoot: string;
}

let gate: LeaseGateDeps | null = null;

/** Called once at startup, before any handler can run. */
export function installLeaseGate(deps: LeaseGateDeps): void {
  gate = deps;
  deps.db.cartonQrOnHold = CARTON_QR_ON_HOLD;
}

const DOMAIN_WORDS: Readonly<Record<LeaseDomain, string>> = {
  [LEASE_DOMAIN.RAW_MATERIAL_STORE]: "the raw material store",
  [LEASE_DOMAIN.MASTER_DATA]: "master data (machines, products and colours)",
  [LEASE_DOMAIN.SALES_DISPATCH]: "sales and dispatch",
  [LEASE_DOMAIN.ACCOUNTS]: "accounts",
  [LEASE_DOMAIN.MACHINE_PROGRAMS]: "machine programs",
  [LEASE_DOMAIN.APPROVALS]: "approvals",
  [LEASE_DOMAIN.CARTON_STOCK]: "carton stock (Manual Production and gatepasses)",
  [LEASE_DOMAIN.PARTIES]: "parties",
  [LEASE_DOMAIN.ORDERS]: "customer orders",
  [LEASE_DOMAIN.SHOWROOM_STOCK]: "showroom stock (receiving and returning cartons)",
  [LEASE_DOMAIN.PICTURES]: "pictures",
  [LEASE_DOMAIN.SALARIES]: "salaries",
};

/** A leased write refused on this computer. The message is for the operator, as it stands. */
export class LeaseError extends Error {
  readonly code = "LEASE_REQUIRED";
  constructor(
    readonly domain: LeaseDomain,
    readonly reason: string,
    message: string
  ) {
    super(message);
    // The renderer recognises a refused write by this name (shared/leaseRefusal.ts).
    this.name = LEASE_ERROR_NAME;
  }
}

/** Whether this computer may write one domain now, as the screens are told it. */
export interface WriteLeaseStatus {
  readonly domain: LeaseDomain;
  readonly canWrite: boolean;
  /** Null when it may write. Otherwise NOT_READY, NO_LEASE_INFO, NOT_HELD, HELD_ELSEWHERE or CATCHING_UP. */
  readonly reason: string | null;
  readonly holderLabel: string | null;
}

/** The decision for each of `domains`, in order. Not ready yet reads as refused, never as allowed. */
export async function writeLeaseStatuses(domains: readonly LeaseDomain[]): Promise<WriteLeaseStatus[]> {
  const deps = gate;
  if (deps === null) return domains.map((domain) => ({ domain, canWrite: false, reason: "NOT_READY", holderLabel: null }));
  const sync = await import("@erp/sync");
  const syncConfigured = isCloudSyncConfigured({ deviceId: deps.deviceId, dataRoot: deps.dataRoot });
  return domains.map((domain) => {
    const decision = sync.leaseWriteDecision(deps.db.db, { domain, deviceId: deps.deviceId, syncConfigured });
    return decision.allowed
      ? { domain, canWrite: true, reason: null, holderLabel: null }
      : { domain, canWrite: false, reason: decision.reason, holderLabel: decision.holderLabel };
  });
}

/**
 * The domains this computer HOLDS now: it syncs, the cloud names it the holder, and it has caught up.
 *
 * Not the same as "may write". A computer without sync may write every domain and holds none. A
 * screen whose figures are only right where a domain's records are kept asks this instead: party
 * ledgers and balances show only on the Accounts holder, where the vouchers are.
 */
export async function heldLeaseDomains(domains: readonly LeaseDomain[]): Promise<LeaseDomain[]> {
  const deps = gate;
  if (deps === null || !isCloudSyncConfigured({ deviceId: deps.deviceId, dataRoot: deps.dataRoot })) return [];
  const sync = await import("@erp/sync");
  return domains.filter((domain) => {
    const decision = sync.leaseWriteDecision(deps.db.db, { domain, deviceId: deps.deviceId, syncConfigured: true });
    // An epoch is only given for a lease actually held; a project without leases allows with none.
    return decision.allowed && decision.epoch !== null;
  });
}

/** Throws a LeaseError unless this computer may write every one of `domains` now. */
export async function requireLeases(domains: readonly LeaseDomain[]): Promise<void> {
  for (const status of await writeLeaseStatuses(domains)) {
    if (status.canWrite) continue;
    throw new LeaseError(status.domain, status.reason ?? "NOT_READY", refusalMessage(status.domain, status.reason, status.holderLabel));
  }
}

function refusalMessage(domain: LeaseDomain, reason: string | null, holderLabel: string | null): string {
  const what = DOMAIN_WORDS[domain];
  switch (reason) {
    case "NOT_READY":
      return "This computer is still starting. Try again in a moment.";
    case "HELD_ELSEWHERE":
      return `${capitalise(what)} is written on ${holderLabel ?? "another computer"} only. It is read-only here.`;
    case "NOT_HELD":
      return `No computer may write ${what} right now, so it is read-only here. The owner grants it to one computer.`;
    case "CATCHING_UP":
      return `This computer writes ${what}, but is still catching up with the work done before it took over. Run Sync Now, then try again.`;
    default:
      return `This computer has not yet learned from the cloud who writes ${what}. Run Sync Now once while online, then try again.`;
  }
}

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What an operator is told. One place, for translation later (R21). */
export const CARTON_QR_HOLD_MESSAGE =
  "Carton QR scanning is on hold: carton stock is recorded through Manual Production for now. Nothing was changed.";

/** A QR action refused while carton QR is on hold. Named as a lease refusal, so every screen says it. */
class CartonQrOnHold extends Error {
  readonly code = "CARTON_QR_ON_HOLD";
  constructor() {
    super(CARTON_QR_HOLD_MESSAGE);
    this.name = LEASE_ERROR_NAME;
  }
}

/** Electron's ipcMain.handle, with the QR hold and the lease gate in front of the channels they cover. */
export const ipcMain = {
  handle(channel: string, listener: Listener): void {
    if (CARTON_QR_ON_HOLD && CARTON_QR_HOLD_CHANNELS.has(channel)) {
      electronIpcMain.handle(channel, () => {
        throw new CartonQrOnHold();
      });
      return;
    }
    const domains = leasesFor(channel);
    if (domains.length === 0) {
      electronIpcMain.handle(channel, listener);
      return;
    }
    electronIpcMain.handle(channel, async (event, ...args: unknown[]) => {
      await requireLeases(domains);
      return listener(event, ...args);
    });
  },
};
