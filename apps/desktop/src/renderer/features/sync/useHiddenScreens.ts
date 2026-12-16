import { useCallback, useEffect, useState } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useDataChanged } from "../../hooks/useDataChanged";
import { DATA_KIND } from "../../../shared/dataChange";
import { isAppRoute, type AppRoute } from "../../app/routes";
import { NEVER_HIDDEN_SCREENS } from "./hideableScreens";

// The pages PC1 has hidden on this computer (cloud 062), for every account here, administrators too.
// App adds them to hiddenRoutes, which the sidebar, Home and the page guard already follow. Read at
// sign-in and again whenever a pass brings a new list. Dashboard and Profile are never hidden.

const NONE: ReadonlySet<AppRoute> = new Set();

export function useHiddenScreens(userId: string | undefined): ReadonlySet<AppRoute> {
  const api = useDesktopApi();
  const [hidden, setHidden] = useState<ReadonlySet<AppRoute>>(NONE);

  const load = useCallback(async () => {
    if (userId === undefined || typeof api.getHiddenScreens !== "function") {
      setHidden(NONE);
      return;
    }
    try {
      const screens = await api.getHiddenScreens();
      setHidden(new Set(screens.filter((screen): screen is AppRoute => isAppRoute(screen) && !NEVER_HIDDEN_SCREENS.has(screen))));
    } catch {
      // The last list read stands: a failed read must not suddenly show what was hidden.
    }
  }, [api, userId]);

  useEffect(() => {
    void load();
  }, [load]);
  useDataChanged([DATA_KIND.SCREENS], () => void load());
  return hidden;
}
