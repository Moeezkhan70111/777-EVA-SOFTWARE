import { LEASE_DOMAIN, PERMISSION, SITE } from "@erp/domain";
import { hasPermission } from "../auth/session";
import { useSession } from "../auth/SessionContext";
import { useWriteLease } from "../sync/useWriteLease";
import { useOwnSite } from "./useOwnSite";

/**
 * Whether this person may write the showroom's own work here (docs/65 phase 4): on the showroom's computer, given
 * Showroom, under the showroom's lease. The main process checks all three again on every write.
 */
export function useShowroomWrite(): boolean {
  const { user } = useSession();
  const site = useOwnSite(user?.id);
  const lease = useWriteLease(LEASE_DOMAIN.SHOWROOM_STOCK);
  return site === SITE.SHOWROOM && lease.canWrite && hasPermission(user, PERMISSION.SHOWROOM);
}
