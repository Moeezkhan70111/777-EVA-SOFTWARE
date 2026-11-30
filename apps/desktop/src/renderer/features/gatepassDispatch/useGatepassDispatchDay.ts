import { useCallback, useEffect, useRef, useState } from "react";
import { copy } from "../../config/copy";
import { useDataChanged } from "../../hooks/useDataChanged";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { DATA_KIND } from "../../../shared/dataChange";
import type { GatepassDispatchDay } from "../../types/desktopApi";

// One day's dispatch by gatepass, read for the day chosen, again when it changes, and again when a gatepass or a bill
// changes here or arrives from another computer (DATA_KIND.BILLING, CARTONS). The old day stays on screen while the
// new one loads (no layout shift).

const CHANGES = [DATA_KIND.BILLING, DATA_KIND.CARTONS];

export interface DispatchDayState {
  readonly day: GatepassDispatchDay | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
}

export const useGatepassDispatchDay = (token: string, date: string): DispatchDayState => {
  const api = useDesktopApi();
  const [day, setDay] = useState<GatepassDispatchDay | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(0);

  const reload = useCallback(() => {
    const ask = ++asked.current;
    setLoading(true);
    void api.getGatepassDispatchDay(date, { token }).then(
      (reply) => {
        if (ask !== asked.current) return;
        setLoading(false);
        if (reply.accepted) { setDay(reply.value); setError(null); } else setError(reply.reason);
      },
      () => { if (ask === asked.current) { setLoading(false); setError(copy.gatepassDispatch.failed); } }
    );
  }, [api, token, date]);

  useEffect(() => { reload(); }, [reload]);
  useDataChanged(CHANGES, () => reload());
  return { day, loading, error, reload };
};
