import { useCallback, useEffect, useRef, useState } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { SALARIES_ACCESS, type SalariesAccess } from "../../../shared/salariesAccess";
import type { AppRoute } from "../../app/routes";

// Whether Salaries show on this computer (owner, 8 Dec 2026; main/salariesAccess.ts decides): OPEN on PC3, PASSWORD on
// PC1, HIDDEN everywhere else. The reply is checked before it is used (R25); anything unreadable counts as HIDDEN, so a
// fault never shows the card where it should not be.

export interface SalariesStatus {
  readonly access: SalariesAccess;
  readonly passwordSet: boolean;
  readonly unlocked: boolean;
}

const ACCESSES: ReadonlySet<string> = new Set(Object.values(SALARIES_ACCESS));
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** The status in a reply from the main process, or null when the reply is not one. */
export function salariesStatusOf(reply: unknown): SalariesStatus | null {
  if (!isRecord(reply) || reply.accepted !== true) return null;
  const { access, passwordSet, unlocked } = reply;
  if (typeof access !== "string" || !ACCESSES.has(access) || typeof passwordSet !== "boolean" || typeof unlocked !== "boolean") return null;
  return { access: access as SalariesAccess, passwordSet, unlocked };
}

/** The refusal in a reply, or the fallback when it gives none. */
export function salariesRefusalOf(reply: unknown, fallback: string): string {
  return isRecord(reply) && typeof reply.reason === "string" && reply.reason ? reply.reason : fallback;
}

const NO_ROUTES: ReadonlySet<AppRoute> = new Set();
const SALARIES_ROUTE: ReadonlySet<AppRoute> = new Set<AppRoute>(["salaries"]);

/** The Salaries route, hidden unless this computer is known to show it. Not yet known counts as hidden. */
export const hiddenSalariesRoutes = (status: SalariesStatus | null): ReadonlySet<AppRoute> =>
  status !== null && status.access !== SALARIES_ACCESS.HIDDEN ? NO_ROUTES : SALARIES_ROUTE;

export interface SalariesAccessState {
  status: SalariesStatus | null;
  loading: boolean;
  failed: boolean;
  reload: () => void;
  /** Takes the status a later reply (unlock, set password) already carries. */
  setStatus: (status: SalariesStatus) => void;
}

/** Reads this computer's Salaries status, again whenever the signed-in user changes. */
export const useSalariesAccess = (userId: string | null | undefined): SalariesAccessState => {
  const api = useDesktopApi();
  const [status, setStatus] = useState<SalariesStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);

  const reload = useCallback(() => {
    const ticket = ++latest.current;
    if (!userId) {
      setStatus(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    // Asked inside a promise, so a fault of any kind lands in catch and reads as hidden, never as a broken screen.
    void Promise.resolve()
      .then(() => api.getSalariesAccess())
      .then((reply) => {
        if (ticket !== latest.current) return;
        const parsed = salariesStatusOf(reply);
        setStatus(parsed);
        setFailed(parsed === null);
      })
      .catch(() => { if (ticket === latest.current) { setStatus(null); setFailed(true); } })
      .finally(() => { if (ticket === latest.current) setLoading(false); });
  }, [api, userId]);

  useEffect(reload, [reload]);
  return { status, loading, failed, reload, setStatus };
};
