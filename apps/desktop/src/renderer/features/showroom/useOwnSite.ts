import { useCallback, useEffect, useState } from "react";
import { SITE, siteOf, type Site } from "@erp/domain";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useDataChanged } from "../../hooks/useDataChanged";
import { DATA_KIND } from "../../../shared/dataChange";

// This computer's site (docs/65 phase 4), as the main process keeps it from each pass. Read at sign-in, and again when
// a pass brings a new one (it is told the way hidden screens are). The factory until read: what every computer was
// before sites, and a showroom computer's figures are never at risk from it, since the main process checks the site
// again on every write.

export function useOwnSite(userId: string | undefined): Site {
  const api = useDesktopApi();
  const [site, setSite] = useState<Site>(SITE.FACTORY);

  const load = useCallback(async () => {
    if (userId === undefined || typeof api.getOwnSite !== "function") return;
    try {
      setSite(siteOf(await api.getOwnSite()));
    } catch {
      // The last site read stands.
    }
  }, [api, userId]);

  useEffect(() => {
    void load();
  }, [load]);
  useDataChanged([DATA_KIND.SCREENS], () => void load());
  return site;
}
