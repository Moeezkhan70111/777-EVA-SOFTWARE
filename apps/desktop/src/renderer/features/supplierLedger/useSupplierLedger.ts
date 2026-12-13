import { useCallback, useEffect, useState } from "react";
import { DATA_KIND } from "../../../shared/dataChange";
import { useDataChanged } from "../../hooks/useDataChanged";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import type { Party } from "../../types/desktopApi";
import type { SupplierLedgerEntry } from "./SupplierLedgerTable";

// The Supplier Ledger's two reads, as the Customer Ledger's: the suppliers to choose from, and the chosen one's ledger
// for the period. Both read again when bills, cash or parties change here or arrive from another computer. While a
// ledger is read again the one on screen stays (the page dims it), so nothing jumps.

const MONEY_CHANGES = [DATA_KIND.BILLING, DATA_KIND.CASH];
const PARTY_CHANGES = [DATA_KIND.PARTIES];
const SUPPLIER = "SUPPLIER";
const PARTY_PAGE = 1000;

export interface SupplierLedgerData {
  partyName: string;
  /** Everything before the period. Positive: we owe the supplier. */
  openingBalance: number;
  /** The balance at the period's end, worked out by the main process. Positive: we owe the supplier. */
  closingBalance: number;
  entries: SupplierLedgerEntry[];
}

type State =
  | { status: "idle" }
  | { status: "loading"; previous: SupplierLedgerData | null }
  | { status: "error" }
  | { status: "ready"; partyId: string; data: SupplierLedgerData };

export function useLedgerSuppliers() {
  const api = useDesktopApi();
  const [suppliers, setSuppliers] = useState<Party[]>([]);
  const [failed, setFailed] = useState(false);
  const [reads, setReads] = useState(0);
  const reload = useCallback(() => setReads((count) => count + 1), []);
  useDataChanged(PARTY_CHANGES, reload);
  useEffect(() => {
    let current = true;
    api.listParties({ pageSize: PARTY_PAGE })
      .then((result) => { if (current) { setSuppliers(result.rows.filter((party) => party.partyType === SUPPLIER)); setFailed(false); } })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [api, reads]);
  return { suppliers, failed, reload };
}

export function useSupplierLedger(partyId: string, fromDate: string, toDate: string) {
  const api = useDesktopApi();
  const [state, setState] = useState<State>({ status: "idle" });
  const [reads, setReads] = useState(0);
  const reload = useCallback(() => setReads((count) => count + 1), []);
  useDataChanged(MONEY_CHANGES, reload);
  useDataChanged(PARTY_CHANGES, reload);

  useEffect(() => {
    if (!partyId) { setState({ status: "idle" }); return; }
    let current = true;
    setState((before) => ({ status: "loading", previous: before.status === "ready" && before.partyId === partyId ? before.data : null }));
    api.getSupplierLedger(partyId, { fromDate, toDate })
      .then((result) => {
        if (!current) return;
        if (!result || !Array.isArray(result.entries)) { setState({ status: "error" }); return; }
        const data = { partyName: result.partyName, openingBalance: result.openingBalance, closingBalance: result.closingBalance, entries: result.entries as SupplierLedgerEntry[] };
        setState({ status: "ready", partyId, data });
      })
      .catch(() => { if (current) setState({ status: "error" }); });
    return () => { current = false; };
  }, [api, partyId, fromDate, toDate, reads]);

  const data = state.status === "ready" ? state.data : state.status === "loading" ? state.previous : null;
  return { state, data, reload };
}
