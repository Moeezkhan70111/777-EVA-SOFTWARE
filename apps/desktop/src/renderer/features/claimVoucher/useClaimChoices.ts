import { useCallback, useEffect, useState } from "react";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { ClaimArticleSize, Party } from "../../types/desktopApi";

// What a claim is chosen from: the customers, and every article in each size. Read once when the voucher opens.

export type ChoicesState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; customers: Party[]; sizes: ClaimArticleSize[] };

const CUSTOMER_PAGE = 2000;

export const useClaimChoices = (): { state: ChoicesState; reload: () => void } => {
  const api = useDesktopApi();
  const [state, setState] = useState<ChoicesState>({ status: "loading" });
  const [round, setRound] = useState(0);

  useEffect(() => {
    let alive = true;
    setState({ status: "loading" });
    void Promise.all([api.listParties({ pageSize: CUSTOMER_PAGE, partyType: "CUSTOMER", status: "ACTIVE" }), api.listClaimArticleSizes()])
      .then(([parties, sizes]) => {
        if (!alive) return;
        if (!sizes.accepted) { setState({ status: "error", message: sizes.reason }); return; }
        setState({ status: "ready", customers: parties.rows.filter((party) => party.partyType === "CUSTOMER"), sizes: sizes.value });
      })
      .catch(() => { if (alive) setState({ status: "error", message: copy.claimVoucher.choicesFailed }); });
    return () => { alive = false; };
  }, [api, round]);

  return { state, reload: useCallback(() => setRound((value) => value + 1), []) };
};
