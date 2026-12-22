// WHICH CUSTOMERS A SHOWROOM COMPUTER MAY READ (owner, 21 Dec 2026): on a showroom computer the Customer Balance and
// Customer Ledger show only the parties ticked "Showroom" on their party (Parties → edit → Showroom, set on the PARTIES
// computer). Decided here, in the main process, so hiding a name on screen is never the only thing that stops it (R9).
// A factory computer reads every customer, as before.

import { SITE } from "@erp/domain";
import type { SqliteDatabase } from "@erp/data";
import { ownSite } from "./ownSite";

type PartyReader = SqliteDatabase;

/** True when this is a showroom computer and the party is not one the showroom may see. */
export async function showroomMayNotRead(db: PartyReader, partyId: string): Promise<boolean> {
  if ((await ownSite(db)) !== SITE.SHOWROOM) return false;
  return db.getParty(partyId)?.showroomAllowed !== true;
}

/** The rows a showroom computer may show: only its allowed parties'. Every row on a factory computer. */
export async function onlyShowroomParties<T extends { partyId: string }>(db: PartyReader, rows: readonly T[]): Promise<T[]> {
  if ((await ownSite(db)) !== SITE.SHOWROOM) return [...rows];
  return rows.filter((row) => db.getParty(row.partyId)?.showroomAllowed === true);
}
