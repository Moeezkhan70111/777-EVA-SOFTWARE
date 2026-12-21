import { useCallback, useEffect, useState } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { parseShowroomParties, type ShowroomPartyOption } from "./showroomBillReply";

// The parties the showroom may bill on credit (owner, 20 Dec 2026, local 143), read once when the bill opens.

export type ShowroomPartiesState =
  | { status: "loading" }
  | { status: "error"; reason: string }
  | { status: "ready"; parties: readonly ShowroomPartyOption[] };

export const useShowroomParties = () => {
  const api = useDesktopApi();
  const [state, setState] = useState<ShowroomPartiesState>({ status: "loading" });
  const load = useCallback(async () => {
    setState({ status: "loading" });
    const checked = parseShowroomParties(await api.listShowroomParties().catch((error: unknown) => ({ accepted: false, reason: String(error) })));
    setState(checked.ok ? { status: "ready", parties: checked.value } : { status: "error", reason: checked.reason });
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  return { state, retry: load };
};
