import { useEffect } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { visibleRoutes } from "../navigation/navCatalogue";
import type { AppRoute } from "../../app/routes";
import type { AuthUser } from "../../types/desktopApi";

// Tells this computer which pages the account on screen can open here, so its sync report can say so
// and the Computers tab on PC1 can show it. The same list the sidebar and Home draw (visibleNavSections),
// sent again only when it changes. A report that fails is not retried: the next change sends it.

export function useReportVisibleScreens(user: AuthUser | null, hidden: ReadonlySet<AppRoute>): void {
  const api = useDesktopApi();
  const routes = user === null ? "" : visibleRoutes(user, hidden).join(",");
  useEffect(() => {
    if (routes === "" || typeof api.reportVisibleScreens !== "function") return;
    void api.reportVisibleScreens(routes.split(",")).catch(() => undefined);
  }, [api, routes]);
}
