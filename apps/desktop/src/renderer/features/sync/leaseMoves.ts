import type { LeaseDomain } from "@erp/domain";
import type { DesktopApi } from "../../types/desktopApi";

// Moving write rights (leases) to one computer, from PC1 (cloud 068). One domain at a time, in order, so each
// refusal is said for its own right and a refusal never stops the others. The cloud makes every check; this only
// collects the answers.

export interface LeaseMoveRefusal {
  readonly domain: LeaseDomain;
  readonly reason: string;
  /** The holder has not proved it sent everything: the administrator may move it anyway. */
  readonly canForce: boolean;
}

export async function moveLeases(
  api: Pick<DesktopApi, "moveComputerLease">,
  deviceId: string,
  domains: readonly LeaseDomain[],
  force: boolean,
  failed: string
): Promise<LeaseMoveRefusal[]> {
  const refusals: LeaseMoveRefusal[] = [];
  for (const domain of domains) {
    try {
      const reply = await api.moveComputerLease({ domain, deviceId, force });
      if (!reply.accepted) refusals.push({ domain, reason: reply.reason ?? failed, canForce: reply.canForce === true });
    } catch (cause) {
      refusals.push({ domain, reason: cause instanceof Error && cause.message ? cause.message : failed, canForce: false });
    }
  }
  return refusals;
}
