/** A sale's number on the Customer Ledger (owner, 21 Dec 2026): FAC-5 from the factory, SHR-7 from the showroom.
 *  Short, the same shape, and the site in its prefix, so the two series never read alike. */
export const LEDGER_SALE_PREFIX = { FACTORY: "FAC", SHOWROOM: "SHR" } as const;
export const formatLedgerSaleNumber = (site: keyof typeof LEDGER_SALE_PREFIX, number: number | string): string => `${LEDGER_SALE_PREFIX[site]}-${number}`;
