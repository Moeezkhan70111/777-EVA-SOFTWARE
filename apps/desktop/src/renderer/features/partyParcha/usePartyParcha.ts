import { useMemo } from "react";
import { importedSums, ledgerTotals, periodSum } from "../customerLedger/ledgerFigures";
import { useCustomerLedger } from "../customerLedger/useCustomerLedger";
import { useLedgerArchive } from "../ledgerArchive/useLedgerArchive";
import { partySummary, type PartySummary } from "./partySummary";

// The Party Parcha's one read: the customer's ledger for the period and the imported ledger's rows in it, the same two
// reads the Customer Ledger makes (no second way of reading a balance), summed by partySummary. It is ready only when
// both are, so the summary never adds up a ledger without its imported rows. Both read again when bills, cash or
// parties change on any computer.

export type ParchaState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "ready"; partyName: string; summary: PartySummary };

export function usePartyParcha(partyId: string, fromDate: string, toDate: string): ParchaState {
  const ledger = useCustomerLedger(partyId, fromDate, toDate);
  const archive = useLedgerArchive(partyId, fromDate, toDate);
  const data = ledger.state.status === "ready" ? ledger.state.data : null;
  const archived = archive.state.status === "ready" ? archive.view.entries : null;

  const summary = useMemo(() => {
    if (!data || !archived) return null;
    const previous = periodSum(data.closingBalance, ledgerTotals(data.entries), importedSums(archived)).broughtForward;
    return partySummary(data.entries, archived, previous, data.closingBalance);
  }, [data, archived]);

  if (!partyId) return { status: "idle" };
  if (ledger.state.status === "error") return { status: "error", retry: ledger.reload };
  if (archive.state.status === "error") return { status: "error", retry: archive.reload };
  if (!data || !summary) return { status: "loading" };
  return { status: "ready", partyName: data.partyName, summary };
}
