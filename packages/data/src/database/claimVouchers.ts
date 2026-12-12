// A CUSTOMER'S CLAIM VOUCHER (owner, 28 Nov 2026: "make claim voucher. make it in the style of cash voucher ... i select
// article how many pairs and it calculates the claim", (rate − less) × pairs). Local 127.
//
// A claim is a cash voucher of kind CLAIM, so it is on each customer's ledger exactly as a receipt is: one party line
// per customer holds their part of the claim in receipt_amount_paisa, and every balance (balance list, ledger, credit
// limit, opening figures) already counts it. Its own lines (cash_voucher_claim_items) say what was claimed: the article
// in one size, the pairs, the pair rate and the less per pair at the time, and the amount -- or, from 3 Dec 2026 (local
// 133), what was claimed in words and the amount, for a claim that is not of pairs. Money only: nothing comes back into
// stock. Customers only. Numbered in the cash voucher book (voucher_number is unique across both). Written where the
// accounts are (PC1, ACCOUNTS lease); it travels inside the CASH_VOUCHER record.
//
// 9 Dec 2026 (owner): "put edit button in claim voucher. also make it so that multiple parties claim can be entered in
// single voucher". Each claim line names its customer (local 137); the voucher's header names the first. An edit keeps
// the number and replaces the lines, as a cash voucher's edit does. A cancelled claim is not edited.
//
// These methods are merged onto SqliteDatabase (see sqliteDatabase.ts, "Feature modules").

import {
  CASH_VOUCHER_KIND, CLAIM_MODE_OF_TRANSFER, claimDescriptionProblem, claimLineAmountPaisa, claimLineProblem, claimTotalPaisa, describedClaimLine, isBusinessDate,
  type ClaimLine,
} from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import { allocateNumberInRange } from "./numberRange.js";
import { RequestConflictError, fingerprintText, isRequestId, requestFingerprint } from "./requestFingerprint.js";
import { refuseTestFinancialDocument } from "./stockProtection.js";

type Row = Record<string, unknown>;

/** Refused in words: the voucher screen shows the reason as it is. */
export class ClaimVoucherRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaimVoucherRefused";
  }
}

/** An article in one size and its pairs. `partyId`: the line's customer; the voucher's customer when left out. */
export interface ClaimArticleInput extends ClaimLine {
  readonly articleSizeId: string;
  readonly partyId?: string;
}

/** What was claimed, in words, and the amount (owner, 3 Dec 2026: a claim is not always pairs). */
export interface ClaimDescriptionInput {
  readonly description: string;
  readonly amountPaisa: number;
  readonly partyId?: string;
}

export type ClaimItemInput = ClaimArticleInput | ClaimDescriptionInput;

const isDescribed = (item: ClaimItemInput): item is ClaimDescriptionInput => "description" in item;

export interface ClaimVoucherInput {
  /** The screen's key for one press of Save: pressed twice or retried, it is still one claim. */
  readonly requestId: string;
  /** The customer of every line that does not name its own. */
  readonly partyId?: string;
  readonly voucherDate: string;
  readonly remarks: string;
  readonly items: readonly ClaimItemInput[];
}

/** An edit of a saved claim: the same number, new lines. */
export interface ClaimVoucherEdit {
  readonly id: string;
  readonly partyId?: string;
  readonly voucherDate: string;
  readonly remarks: string;
  readonly items: readonly ClaimItemInput[];
}

export interface ClaimVoucherSaved {
  readonly id: string;
  readonly voucherNumber: number;
  readonly outcome: "CREATED" | "ALREADY_SAVED";
}

export interface ClaimItem extends ClaimLine {
  readonly partyId: string;
  readonly partyName: string;
  readonly articleSizeId: string | null;
  readonly article: string;
  readonly size: string;
  /** What was claimed, in words, on a line that names no article; "" on an article line. */
  readonly description: string;
  readonly amountPaisa: number;
}

/** One customer's part of a claim: what goes on their ledger. */
export interface ClaimCustomerShare {
  readonly partyId: string;
  readonly partyName: string;
  readonly amountPaisa: number;
}

export interface ClaimVoucher {
  readonly id: string;
  readonly voucherNumber: number;
  /** The first customer on the voucher. */
  readonly partyId: string;
  readonly partyName: string;
  /** Every customer on the voucher, in the order they first appear, with their part. */
  readonly customers: readonly ClaimCustomerShare[];
  readonly voucherDate: string;
  readonly remarks: string;
  readonly status: string;
  readonly totalPaisa: number;
  readonly items: readonly ClaimItem[];
}

/** One claim in the Claim Vouchers list. */
export interface ClaimVoucherListRow {
  readonly id: string;
  readonly voucherNumber: number;
  readonly voucherDate: string;
  readonly remarks: string;
  readonly customers: readonly string[];
  readonly lineCount: number;
  readonly totalPaisa: number;
}

export interface ClaimVoucherList {
  readonly rows: readonly ClaimVoucherListRow[];
  /** Every claim the search matches, not only this page, and what they add up to. */
  readonly total: number;
  readonly totalPaisa: number;
  readonly page: number;
  readonly pageSize: number;
}

/** An article in one size, as a claim line chooses it. */
export interface ClaimArticleSize {
  readonly id: string;
  readonly article: string;
  readonly size: string;
  readonly groupName: string | null;
  readonly sellingPricePaisa: number | null;
}

/** The figures a new line starts with: the size's selling price and this customer's less on it. */
export interface ClaimPrices {
  readonly ratePaisa: number | null;
  readonly lessPaisa: number;
}

/** Which way Previous / Next walks the claims. */
export const CLAIM_STEP = { PREVIOUS: "previous", NEXT: "next" } as const;
export type ClaimStep = (typeof CLAIM_STEP)[keyof typeof CLAIM_STEP];

const toPaisaInt =(rupees: number): number => Math.round(rupees * 100);
const LIST_PAGE_SIZE = 25;
const LIST_MAX_PAGE_SIZE = 100;
/** Separates the customers' names inside one SQL value (a character no name holds). */
const NAME_SEPARATOR = "\u001f";

/** Each line's customer, read once per customer: a customer, or the reason the line cannot be claimed. */
function customerReader(database: SqliteDatabase): (partyId: string, index: number) => { id: string; name: string } {
  const read = database.db.prepare("SELECT id, party_name, party_type FROM parties WHERE id = ? AND deleted_at IS NULL");
  const known = new Map<string, { id: string; name: string }>();
  return (partyId, index) => {
    const cached = known.get(partyId);
    if (cached) return cached;
    const row = partyId ? (read.get(partyId) as Row | undefined) : undefined;
    if (!row) throw new ClaimVoucherRefused(`Line ${index + 1}: choose the customer.`);
    if (String(row.party_type ?? "") !== "CUSTOMER") throw new ClaimVoucherRefused(`Line ${index + 1}: ${String(row.party_name)} is not a customer. A claim is for a customer.`);
    const customer = { id: String(row.id), name: String(row.party_name) };
    known.set(partyId, customer);
    return customer;
  };
}

/** A described line, checked by the one rule (claimDescriptionProblem), held as one "pair" at its amount. */
function describedItem(item: ClaimDescriptionInput, index: number): Omit<ClaimItem, "partyId" | "partyName"> {
  const description = String(item.description ?? "").trim();
  const problem = claimDescriptionProblem(description, item.amountPaisa);
  if (problem) throw new ClaimVoucherRefused(`Line ${index + 1}: ${problem}`);
  const line = describedClaimLine(item.amountPaisa);
  return { articleSizeId: null, article: "", size: "", description, ...line, amountPaisa: claimLineAmountPaisa(line) };
}

/** Each line checked by the one rule: its customer, an article line's size read from Product Master, a described line as written. */
function checkedItems(database: SqliteDatabase, items: readonly ClaimItemInput[], defaultPartyId: string): ClaimItem[] {
  if (items.length === 0) throw new ClaimVoucherRefused("Add at least one line.");
  const customerOf = customerReader(database);
  const read = database.db.prepare("SELECT id, article, size FROM article_sizes WHERE id = ? AND deleted_at IS NULL");
  return items.map((item, index) => {
    const customer = customerOf(String(item.partyId || defaultPartyId || ""), index);
    const party = { partyId: customer.id, partyName: customer.name };
    if (isDescribed(item)) return { ...party, ...describedItem(item, index) };
    const size = read.get(String(item.articleSizeId ?? "")) as Row | undefined;
    if (!size) throw new ClaimVoucherRefused(`Line ${index + 1}: choose the article and size.`);
    const problem = claimLineProblem(item);
    if (problem) throw new ClaimVoucherRefused(`Line ${index + 1} (${String(size.article)} ${String(size.size)}): ${problem}`);
    return {
      ...party, articleSizeId: String(size.id), article: String(size.article), size: String(size.size), description: "",
      pairs: item.pairs, ratePaisa: item.ratePaisa, lessPaisa: item.lessPaisa, amountPaisa: claimLineAmountPaisa(item),
    };
  });
}

/** Each customer's lines, in the order the customers first appear. */
function linesByCustomer(items: readonly ClaimItem[]): Array<{ partyId: string; items: ClaimItem[] }> {
  const groups = new Map<string, ClaimItem[]>();
  for (const item of items) groups.set(item.partyId, [...(groups.get(item.partyId) ?? []), item]);
  return [...groups.entries()].map(([partyId, own]) => ({ partyId, items: own }));
}

/** What a customer's ledger line says: their articles and pairs claimed, and any claim in words as written. */
const ledgerText = (items: readonly ClaimItem[]): string =>
  `${CLAIM_MODE_OF_TRANSFER}: ${items.map((item) => item.description || `${item.article} ${item.size} × ${item.pairs}`).join(", ")}`;

/**
 * One line as the fingerprint knows it: an article line as it always was, a described line by its words and amount.
 * A line for another customer than the voucher's first also names that customer, so a one-customer claim's fingerprint
 * is the same as before local 137.
 */
const fingerprintLine = (item: ClaimItem, headerPartyId: string): Record<string, string | number | null> => {
  const line: Record<string, string | number | null> = item.description
    ? { description: fingerprintText(item.description), amount: item.amountPaisa }
    : { size: item.articleSizeId, pairs: item.pairs, rate: item.ratePaisa, less: item.lessPaisa };
  return item.partyId === headerPartyId ? line : { ...line, party: item.partyId };
};

const fingerprintOf = (input: { voucherDate: string; remarks: string; items: readonly ClaimItem[] }): string => {
  const headerPartyId = input.items[0]?.partyId ?? "";
  return requestFingerprint({
    partyId: headerPartyId,
    voucherDate: input.voucherDate,
    remarks: fingerprintText(input.remarks),
    items: input.items.map((item) => fingerprintLine(item, headerPartyId)),
  });
};

/** Each customer's ledger line and every claim line, written fresh (a new claim, or an edit after its old lines go). */
function writeClaimLines(database: SqliteDatabase, voucherId: string, items: readonly ClaimItem[], now: string): void {
  const ledgerLine = database.db.prepare(
    `INSERT INTO cash_voucher_lines (id, voucher_id, party_id, description, mode_of_transfer, bank_account_title, cheque_number, cheque_date, online_from, online_to,
       reference_no, receipt_amount_paisa, payment_amount_paisa, created_at) VALUES (?, ?, ?, ?, ?, '', '', '', '', '', '', ?, 0, ?)`
  );
  for (const group of linesByCustomer(items)) {
    ledgerLine.run(crypto.randomUUID(), voucherId, group.partyId, ledgerText(group.items), CLAIM_MODE_OF_TRANSFER, claimTotalPaisa(group.items), now);
  }
  const line = database.db.prepare(
    `INSERT INTO cash_voucher_claim_items (id, voucher_id, party_id, article_size_id, article, size, description, pairs, rate_paisa, less_paisa, amount_paisa, position, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  items.forEach((item, position) =>
    line.run(crypto.randomUUID(), voucherId, item.partyId, item.articleSizeId, item.article, item.size, item.description, item.pairs, item.ratePaisa, item.lessPaisa, item.amountPaisa, position, now));
}

function insertClaim(database: SqliteDatabase, id: string, number: number, input: ClaimVoucherInput, items: readonly ClaimItem[], fingerprint: string): void {
  const now = new Date().toISOString();
  database.db
    .prepare(
      `INSERT INTO cash_vouchers (id, voucher_number, party_id, voucher_date, mode_of_transfer, description, receipt_amount_paisa, payment_amount_paisa,
         status, voucher_kind, created_at, updated_at, request_fingerprint) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'ACTIVE', ?, ?, ?, ?)`
    )
    .run(id, number, items[0]!.partyId, input.voucherDate, CLAIM_MODE_OF_TRANSFER, input.remarks.trim(), claimTotalPaisa(items), CASH_VOUCHER_KIND.CLAIM, now, now, fingerprint);
  writeClaimLines(database, id, items, now);
}

/** The claim an edit names, or why it cannot be edited. */
function editableClaim(database: SqliteDatabase, id: string): { voucherNumber: number } {
  const row = database.db.prepare("SELECT voucher_number, voucher_kind, deleted_at FROM cash_vouchers WHERE id = ?").get(id) as Row | undefined;
  if (!row || row.voucher_kind !== CASH_VOUCHER_KIND.CLAIM) throw new ClaimVoucherRefused("There is no such claim. Nothing was changed.");
  if (row.deleted_at != null) throw new ClaimVoucherRefused(`Claim #${String(row.voucher_number)} was cancelled. A cancelled claim is not edited.`);
  return { voucherNumber: Number(row.voucher_number) };
}

const itemOf = (item: Row): ClaimItem => ({
  partyId: String(item.party_id ?? ""), partyName: String(item.party_name ?? ""),
  articleSizeId: item.article_size_id == null ? null : String(item.article_size_id), article: String(item.article), size: String(item.size), description: String(item.description ?? ""),
  pairs: Number(item.pairs), ratePaisa: Number(item.rate_paisa), lessPaisa: Number(item.less_paisa), amountPaisa: Number(item.amount_paisa),
});

function readClaim(database: SqliteDatabase, where: string, value: string | number): ClaimVoucher | null {
  const row = database.db
    .prepare(
      `SELECT cv.id, cv.voucher_number, cv.party_id, p.party_name, cv.voucher_date, cv.description, cv.status, cv.receipt_amount_paisa
         FROM cash_vouchers cv JOIN parties p ON p.id = cv.party_id
        WHERE cv.voucher_kind = 'CLAIM' AND cv.deleted_at IS NULL AND ${where} LIMIT 1`
    )
    .get(value) as Row | undefined;
  if (!row) return null;
  // A line written by a release before local 137 names no customer: it is the voucher's.
  const items = (database.db
    .prepare(
      `SELECT COALESCE(i.party_id, ?) AS party_id, p.party_name, i.article_size_id, i.article, i.size, i.description, i.pairs, i.rate_paisa, i.less_paisa, i.amount_paisa
         FROM cash_voucher_claim_items i JOIN parties p ON p.id = COALESCE(i.party_id, ?)
        WHERE i.voucher_id = ? ORDER BY i.position`
    )
    .all(String(row.party_id), String(row.party_id), String(row.id)) as Row[]).map(itemOf);
  const customers = (database.db
    .prepare(
      `SELECT l.party_id, p.party_name, l.receipt_amount_paisa FROM cash_voucher_lines l JOIN parties p ON p.id = l.party_id
        WHERE l.voucher_id = ? ORDER BY l.rowid`
    )
    .all(String(row.id)) as Row[]).map((line) => ({ partyId: String(line.party_id), partyName: String(line.party_name), amountPaisa: Number(line.receipt_amount_paisa ?? 0) }));
  return {
    id: String(row.id), voucherNumber: Number(row.voucher_number), partyId: String(row.party_id), partyName: String(row.party_name), customers,
    voucherDate: String(row.voucher_date), remarks: String(row.description ?? ""), status: String(row.status ?? "ACTIVE"),
    totalPaisa: Number(row.receipt_amount_paisa ?? 0), items,
  };
}

/** The list's search, in SQL: the claim number, any customer on it, the remarks, or an article or description claimed. */
function listFilter(search: string | undefined): { where: string; values: Array<string | number> } {
  const where = ["cv.voucher_kind = 'CLAIM'", "cv.deleted_at IS NULL"];
  const values: Array<string | number> = [];
  const text = (search ?? "").trim();
  if (text) {
    const like = `%${text}%`;
    where.push(`(CAST(cv.voucher_number AS TEXT) = ? OR cv.description LIKE ?
      OR EXISTS (SELECT 1 FROM cash_voucher_lines l JOIN parties p ON p.id = l.party_id WHERE l.voucher_id = cv.id AND p.party_name LIKE ?)
      OR EXISTS (SELECT 1 FROM cash_voucher_claim_items i WHERE i.voucher_id = cv.id AND (i.article LIKE ? OR i.description LIKE ?)))`);
    values.push(text, like, like, like, like);
  }
  return { where: where.join(" AND "), values };
}

export const claimVoucherMethods = {
  /** The number the next claim will take on this computer: the next in the voucher book it shares with cash vouchers. */
  getNextClaimVoucherNumber(this: SqliteDatabase): number {
    return allocateNumberInRange(this, "cashVoucher");
  },

  /** Every live article size, for the article and size a claim line names. */
  listClaimArticleSizes(this: SqliteDatabase): ClaimArticleSize[] {
    const rows = this.db
      .prepare(
        `SELECT s.id, s.article, s.size, s.selling_price_paisa, g.group_name FROM article_sizes s LEFT JOIN product_groups g ON g.id = s.product_group_id
          WHERE s.status = 'ACTIVE' AND s.deleted_at IS NULL ORDER BY s.article, s.size`
      )
      .all() as Row[];
    return rows.map((row) => ({
      id: String(row.id), article: String(row.article), size: String(row.size), groupName: row.group_name == null ? null : String(row.group_name),
      sellingPricePaisa: row.selling_price_paisa == null ? null : Number(row.selling_price_paisa),
    }));
  },

  /** A new line's rate (the size's selling price) and this customer's less on it, by the sale bill's own rules. */
  getClaimPrices(this: SqliteDatabase, partyId: string, articleSizeId: string): ClaimPrices {
    const size = this.db
      .prepare("SELECT article, size, selling_price_paisa, product_group_id, article_series_id FROM article_sizes WHERE id = ? AND deleted_at IS NULL")
      .get(articleSizeId) as Row | undefined;
    if (!size) return { ratePaisa: null, lessPaisa: 0 };
    const ratePaisa = size.selling_price_paisa == null ? null : Number(size.selling_price_paisa);
    const less = this.resolveDiscount({
      partyId, article: String(size.article), size: String(size.size),
      productGroupId: size.product_group_id == null ? undefined : String(size.product_group_id),
      articleSeriesId: size.article_series_id == null ? undefined : String(size.article_series_id),
      applicablePrice: ratePaisa == null ? undefined : ratePaisa / 100,
    });
    return { ratePaisa, lessPaisa: toPaisaInt(less.discountPerPair) };
  },

  /** One press of Save is one claim: a repeat of the same press gets the same claim back, never a second. */
  createClaimVoucher(this: SqliteDatabase, input: ClaimVoucherInput): ClaimVoucherSaved {
    if (!isRequestId(input.requestId)) throw new ClaimVoucherRefused("This claim could not be identified. Nothing was saved. Press Save again.");
    if (!isBusinessDate(input.voucherDate)) throw new ClaimVoucherRefused("Choose the claim's date.");
    const id = input.requestId.trim();
    this.db.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      const items = checkedItems(this, input.items, input.partyId ?? "");
      const fingerprint = fingerprintOf({ voucherDate: input.voucherDate, remarks: input.remarks, items });
      const existing = this.db.prepare("SELECT voucher_number, request_fingerprint FROM cash_vouchers WHERE id = ?").get(id) as Row | undefined;
      if (existing) {
        this.db.exec("COMMIT");
        const number = Number(existing.voucher_number);
        if (existing.request_fingerprint !== fingerprint) {
          throw new RequestConflictError(`This Save was already recorded as claim #${number}, with different details. Nothing new was saved. Open #${number} to check it.`, { id, number: String(number) });
        }
        return { id, voucherNumber: number, outcome: "ALREADY_SAVED" };
      }
      const number = this.getNextClaimVoucherNumber();
      insertClaim(this, id, number, input, items, fingerprint);
      this.db.exec("COMMIT");
      return { id, voucherNumber: number, outcome: "CREATED" };
    } catch (error) {
      try { this.db.exec("ROLLBACK"); } catch { /* ignore missing transaction state */ }
      throw error;
    }
  },

  /**
   * A saved claim changed (owner, 9 Dec 2026): the same number, its date, remarks and lines as now given. Its old lines
   * go and the new ones are written in one transaction, as a cash voucher's edit does, so the ledgers move with it.
   */
  updateClaimVoucher(this: SqliteDatabase, input: ClaimVoucherEdit): { id: string; voucherNumber: number } {
    if (!isBusinessDate(input.voucherDate)) throw new ClaimVoucherRefused("Choose the claim's date.");
    const id = String(input.id ?? "").trim();
    refuseTestFinancialDocument(this.db, "cash_vouchers", id, "This claim");
    this.db.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      const { voucherNumber } = editableClaim(this, id);
      const items = checkedItems(this, input.items, input.partyId ?? "");
      const now = new Date().toISOString();
      this.db
        .prepare("UPDATE cash_vouchers SET party_id = ?, voucher_date = ?, description = ?, receipt_amount_paisa = ?, updated_at = ? WHERE id = ?")
        .run(items[0]!.partyId, input.voucherDate, input.remarks.trim(), claimTotalPaisa(items), now, id);
      this.db.prepare("DELETE FROM cash_voucher_lines WHERE voucher_id = ?").run(id);
      this.db.prepare("DELETE FROM cash_voucher_claim_items WHERE voucher_id = ?").run(id);
      writeClaimLines(this, id, items, now);
      this.db.exec("COMMIT");
      return { id, voucherNumber };
    } catch (error) {
      try { this.db.exec("ROLLBACK"); } catch { /* ignore missing transaction state */ }
      throw error;
    }
  },

  /** Every live claim, newest number first, a page at a time (R20), with what all the matching claims add up to. */
  listClaimVouchers(this: SqliteDatabase, query: { search?: string; page?: number; pageSize?: number } = {}): ClaimVoucherList {
    const pageSize = Math.min(Math.max(1, Math.trunc(query.pageSize ?? LIST_PAGE_SIZE)), LIST_MAX_PAGE_SIZE);
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const { where, values } = listFilter(query.search);
    const summary = this.db
      .prepare(`SELECT COUNT(1) AS c, COALESCE(SUM(cv.receipt_amount_paisa), 0) AS total FROM cash_vouchers cv WHERE ${where}`)
      .get(...values) as { c: number; total: number };
    const rows = this.db
      .prepare(
        `SELECT cv.id, cv.voucher_number, cv.voucher_date, cv.description, cv.receipt_amount_paisa,
                (SELECT group_concat(p.party_name, '${NAME_SEPARATOR}') FROM (SELECT party_id FROM cash_voucher_lines WHERE voucher_id = cv.id ORDER BY rowid) l
                   JOIN parties p ON p.id = l.party_id) AS customers,
                (SELECT COUNT(1) FROM cash_voucher_claim_items i WHERE i.voucher_id = cv.id) AS line_count
           FROM cash_vouchers cv WHERE ${where}
          ORDER BY cv.voucher_number DESC LIMIT ? OFFSET ?`
      )
      .all(...values, pageSize, (page - 1) * pageSize) as Row[];
    return {
      rows: rows.map((row) => ({
        id: String(row.id), voucherNumber: Number(row.voucher_number), voucherDate: String(row.voucher_date), remarks: String(row.description ?? ""),
        customers: String(row.customers ?? "").split(NAME_SEPARATOR).filter(Boolean), lineCount: Number(row.line_count ?? 0),
        totalPaisa: Number(row.receipt_amount_paisa ?? 0),
      })),
      total: Number(summary.c), totalPaisa: Number(summary.total), page, pageSize,
    };
  },

  getClaimVoucher(this: SqliteDatabase, id: string): ClaimVoucher | null {
    return readClaim(this, "cv.id = ?", id);
  },

  getClaimVoucherByNumber(this: SqliteDatabase, voucherNumber: number): ClaimVoucher | null {
    return readClaim(this, "cv.voucher_number = ?", voucherNumber);
  },

  /**
   * The live claim before or after a number (owner, 9 Dec 2026: Previous / Next on the claim). Claims share the voucher
   * book with cash vouchers, so the number one less may be a cash voucher: this skips to the nearest claim. With no
   * number (a new claim), Previous is the newest claim and Next is none. null when there is none that way.
   */
  getClaimVoucherBeside(this: SqliteDatabase, fromNumber: number | null, direction: ClaimStep): ClaimVoucher | null {
    if (fromNumber === null) return direction === CLAIM_STEP.PREVIOUS ? readClaim(this, "cv.voucher_number > ? ORDER BY cv.voucher_number DESC", 0) : null;
    return direction === CLAIM_STEP.PREVIOUS
      ? readClaim(this, "cv.voucher_number < ? ORDER BY cv.voucher_number DESC", fromNumber)
      : readClaim(this, "cv.voucher_number > ? ORDER BY cv.voucher_number ASC", fromNumber);
  },
};

export type ClaimVoucherMethods = typeof claimVoucherMethods;
