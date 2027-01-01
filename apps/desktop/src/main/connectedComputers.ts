// Every computer that syncs with this factory's cloud, and the write rights (leases) each holds --
// for the Computers card on an administrator's Profile page.
//
// Two cloud answers this computer already has, joined by device id:
//   * device_sync_health (cloud 014): one row per computer that syncs, with when it last reported.
//     Read on demand through the pass's signed-in transport.
//   * current_leases (cloud 011): who holds each domain. Read from this computer's cache, which
//     every pass rewrites whole.
// A lease holder that has never reported is still listed: it holds a right, so it is connected.
// Nothing here decides anything. The cloud refuses a write from a computer without the lease.

import { LEASE_DOMAIN, SITE, type LeaseDomain } from "@erp/domain";
import type { SignedInAccount } from "@erp/sync";

export interface ComputerReport {
  readonly deviceId: string;
  readonly label: string;
  readonly reportedAt: string;
  /** Null when the cloud keeps no list (before cloud 061). */
  readonly signedIn: SignedInAccount[] | null;
  /** Changes it still had to send at that report; null or absent when not known (cloud before 068). */
  readonly outboxPending?: number | null;
}

export interface ComputerLease {
  readonly domain: LeaseDomain;
  readonly holderDeviceId: string | null;
  readonly holderLabel: string | null;
}

export interface ConnectedComputer {
  readonly deviceId: string;
  readonly label: string;
  /** When it last reported to the cloud. Null for a lease holder that never has. */
  readonly lastSeenAt: string | null;
  readonly thisComputer: boolean;
  /** The domains it may write, in LEASE_DOMAIN order. Empty: it only reads. */
  readonly domains: LeaseDomain[];
  /** Who is signed in on it, as it last reported; null when that is not known (cloud before 061). */
  readonly signedIn: SignedInAccount[] | null;
  /** The pages hidden on it from PC1; null when the cloud keeps no lists (before 062). */
  readonly hiddenScreens: string[] | null;
  /** Its site (FACTORY, SHOWROOM); null when the cloud keeps no sites (before 071). */
  readonly site: string | null;
  /** Changes it still had to send when it last reported; null when not known (cloud before 068, or an older version). */
  readonly outboxPending: number | null;
}

const DOMAIN_ORDER: readonly LeaseDomain[] = Object.values(LEASE_DOMAIN);

/** Joins the reports and the leases into one row per computer, this computer first, then by name. */
export function connectedComputers(
  reports: readonly ComputerReport[],
  leases: readonly ComputerLease[],
  ownDeviceId: string,
  /** Each computer's hidden pages by device id; null when the cloud keeps no lists (before 062). */
  hidden: ReadonlyMap<string, string[]> | null = null,
  /** Each computer's site by device id, factory when absent; null when the cloud keeps no sites (before 071). */
  sites: ReadonlyMap<string, string> | null = null,
): ConnectedComputer[] {
  type Row = { label: string; lastSeenAt: string | null; domains: Set<LeaseDomain>; signedIn: SignedInAccount[] | null; outboxPending: number | null };
  const byId = new Map<string, Row>();
  for (const report of reports) {
    byId.set(report.deviceId, {
      label: report.label, lastSeenAt: report.reportedAt, domains: new Set(), signedIn: report.signedIn, outboxPending: report.outboxPending ?? null,
    });
  }
  for (const lease of leases) {
    if (lease.holderDeviceId === null) continue;
    const known = byId.get(lease.holderDeviceId);
    if (known !== undefined) {
      known.domains.add(lease.domain);
    } else {
      const label = lease.holderLabel ?? lease.holderDeviceId;
      byId.set(lease.holderDeviceId, { label, lastSeenAt: null, domains: new Set([lease.domain]), signedIn: null, outboxPending: null });
    }
  }
  const rows = [...byId.entries()].map(([deviceId, row]) => ({
    deviceId,
    label: row.label,
    lastSeenAt: row.lastSeenAt,
    thisComputer: deviceId === ownDeviceId,
    domains: DOMAIN_ORDER.filter((domain) => row.domains.has(domain)),
    signedIn: row.signedIn,
    hiddenScreens: hidden === null ? null : hidden.get(deviceId) ?? [],
    site: sites === null ? null : sites.get(deviceId) ?? SITE.FACTORY,
    outboxPending: row.outboxPending,
  }));
  return rows.sort((a, b) => Number(b.thisComputer) - Number(a.thisComputer) || a.label.localeCompare(b.label));
}
