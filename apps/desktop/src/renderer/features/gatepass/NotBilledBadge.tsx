import React, { useCallback, useEffect, useState } from "react";
import { GATEPASS_STATUS } from "@erp/domain";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { useDataChanged } from "../../hooks/useDataChanged";
import { DATA_KIND } from "../../../shared/dataChange";

// How many gatepasses still have no bill (status CREATED), as a pill on the Gatepass screen
// (owner, 28 Dec 2026: a gatepass made and never billed must not be forgotten). Pressing it opens
// Gatepass List on its Pending Billing tab. Nothing shows while the count is 0 or unknown.

const BILL_CHANGES = [DATA_KIND.BILLING];

export const NotBilledBadge: React.FC<{ token: string; onOpen: () => void }> = ({ token, onOpen }) => {
  const api = useDesktopApi();
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    try {
      const counts = await api.countGatepassesByStage({ token });
      setCount(counts[GATEPASS_STATUS.CREATED] ?? 0);
    } catch {
      setCount(0);
    }
  }, [api, token]);

  useEffect(() => {
    void load();
  }, [load]);
  useDataChanged(BILL_CHANGES, () => void load());

  if (count <= 0) return null;
  return (
    <button type="button" className="btn gp-not-billed" onClick={onOpen} title={copy.gatepass.notBilledTitle} data-testid="gatepass-not-billed">
      <span aria-hidden="true">⚠</span> {copy.gatepass.notBilled(count)}
    </button>
  );
};
