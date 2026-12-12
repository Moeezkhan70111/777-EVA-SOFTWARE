import React, { useEffect } from "react";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useSession } from "../auth/SessionContext";
import { SALARIES_ACCESS } from "../../../shared/salariesAccess";
import { SalariesLock } from "./SalariesLock";
import { SalariesPage } from "./SalariesPage";
import { useSalariesAccess } from "./salariesAccess";

// What the Salaries route shows (owner, 8 Dec 2026): the page on PC3; on PC1 the lock until the password is given; on
// any other computer a plain "not available" (the card is hidden there, so this is reached only by a stale route).
// Leaving the page locks it again, so PC1 asks every time Salaries are opened.

const text = copy.salariesLock;

export const SalariesGate: React.FC = () => {
  const api = useDesktopApi();
  const { user, isAdmin } = useSession();
  const { status, loading, failed, reload, setStatus } = useSalariesAccess(user?.id);

  useEffect(() => () => { void api.lockSalaries(); }, [api]);

  if (failed) return <div className="page doc-themed cl-page sal-page"><StateView kind="error" title={text.checkFailed} onRetry={reload} /></div>;
  if (loading || status === null) return <div className="page doc-themed cl-page sal-page"><StateView kind="loading" message={text.checking} /></div>;
  if (status.access === SALARIES_ACCESS.HIDDEN) {
    return <div className="page doc-themed cl-page sal-page"><StateView kind="empty" title={text.hiddenTitle} hint={text.hiddenHint} /></div>;
  }
  if (!status.unlocked) return <SalariesLock status={status} isAdmin={isAdmin} onStatus={setStatus} />;
  return <SalariesPage />;
};
