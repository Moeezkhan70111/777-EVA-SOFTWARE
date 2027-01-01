// SHOWROOM BILLS TO LEDGER PARTIES (owner, 20 Dec 2026, docs/65 phase 5, local 147).
//
// A party PC1 ticked Showroom allowed may buy at the showroom. Its bill is ON CREDIT: it takes no money at the counter
// and goes on the party's one ledger as a sale, beside the factory's sales, with a Showroom badge. The showroom refuses
// a party bill that would take the party over its balance limit, worked out exactly as the factory works it out
// (getCurrentPartyBalance, which counts these bills too). The showroom never shows the balance itself.

import { PRICE_TYPE, cartonsToDozens, fromPaisa, toPaisa, type PriceType } from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import { ShowroomBillRefused, showroomText } from "./showroomStock.js";
import { showroomAllowedSql } from "./parties.js";

/** A party's saved showroom bills, in paisa: what they add to its balance. `dateCondition` filters on b.business_date. */
export const showroomPartyBillsPaisaSql = (partyExpr: string, dateCondition = "1 = 1"): string =>
  `COALESCE((SELECT SUM(b.net_paisa) FROM showroom_bills b WHERE b.party_id = ${partyExpr} AND b.status = 'SAVED' AND ${dateCondition}), 0)`;

export interface ShowroomParty {
  readonly id: string;
  readonly partyName: string;
}

const rupees = (paisa: number): string => `Rs ${fromPaisa(paisa).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;

export const showroomPartyBillMethods = {
  /** @internal The party a showroom bill names: it must be on file, active and ticked Showroom allowed. */
  showroomParty(this: SqliteDatabase, partyId: string): ShowroomParty {
    const row = this.db
      .prepare(`SELECT id, party_name, status, ${showroomAllowedSql("parties")} AS showroom_effective FROM parties WHERE id = ? AND deleted_at IS NULL`)
      .get(showroomText(partyId)) as Record<string, unknown> | undefined;
    if (!row) throw new ShowroomBillRefused("That party is not on file. Pick it again.");
    const name = showroomText(row.party_name);
    if (Number(row.showroom_effective) !== 1) throw new ShowroomBillRefused(`${name} is not allowed at the showroom. PC1 ticks it on the party's form.`);
    if (showroomText(row.status) !== "ACTIVE") throw new ShowroomBillRefused(`${name} is not active.`);
    return { id: showroomText(row.id), partyName: name };
  },

  /** The lines of a showroom bill for the Customer Ledger: each article and size, its colours, dozens, rate, less and net. */
  showroomLedgerLines(this: SqliteDatabase, billId: string): ShowroomLedgerLine[] {
    const rows = this.db.prepare(
      `SELECT l.id, l.article, l.size, l.price_type, l.cartons, l.pair_rate_paisa, l.amount_paisa, l.net_paisa, pg.group_name,
         (SELECT GROUP_CONCAT(i.color, ', ') FROM showroom_bill_items i WHERE i.line_id = l.id) AS colors
       FROM showroom_bill_lines l
       LEFT JOIN product_variants pv ON pv.id = l.product_variant_id
       LEFT JOIN product_groups pg ON pg.id = pv.product_group_id
       WHERE l.bill_id = ? ORDER BY l.line_no`
    ).all(billId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: showroomText(row.id), article: showroomText(row.article), size: showroomText(row.size), color: showroomText(row.colors ?? ""),
      groupName: row.group_name ? showroomText(row.group_name) : null,
      priceType: row.price_type === PRICE_TYPE.B_TYPE ? PRICE_TYPE.B_TYPE : PRICE_TYPE.NORMAL, quantity: cartonsToDozens(Number(row.cartons)),
      unitPrice: fromPaisa(Number(row.pair_rate_paisa)), discount: fromPaisa(Number(row.amount_paisa) - Number(row.net_paisa)),
      totalPrice: fromPaisa(Number(row.net_paisa)),
    }));
  },

  /**
   * @internal Inside the save or edit, once the bill is written: refuses (rolling it back) when the party now stands
   * over its balance limit. No limit set: always allowed.
   */
  assertShowroomPartyWithinLimit(this: SqliteDatabase, partyId: string, billNetPaisa: number): void {
    const row = this.db.prepare("SELECT party_name, balance_limit_paisa FROM parties WHERE id = ?").get(partyId) as Record<string, unknown> | undefined;
    if (!row || row.balance_limit_paisa == null) return;
    const limitPaisa = Number(row.balance_limit_paisa);
    const balancePaisa = toPaisa(this.getCurrentPartyBalance(partyId));
    if (balancePaisa <= limitPaisa) return;
    const before = balancePaisa - billNetPaisa;
    const room = Math.max(0, limitPaisa - before);
    throw new ShowroomBillRefused(
      `${showroomText(row.party_name)} would go over its credit limit by ${rupees(balancePaisa - limitPaisa)}. ` +
      `This bill is ${rupees(billNetPaisa)}, and only ${rupees(room)} is left. Nothing was saved.`
    );
  },
};

/** One line of a showroom bill as the Customer Ledger opens it, in the factory sale's shape (rupees, dozens). */
export interface ShowroomLedgerLine {
  id: string;
  article: string;
  color: string;
  size: string;
  groupName: string | null;
  /** NORMAL or B_TYPE, as the ledger marks a B line (owner, 29 Dec 2026). */
  priceType: PriceType;
  quantity: number;
  unitPrice: number;
  discount: number;
  totalPrice: number;
}

export type ShowroomPartyBillMethods = typeof showroomPartyBillMethods;
