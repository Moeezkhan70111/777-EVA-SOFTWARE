// A CUSTOMER'S CLAIM VOUCHER (owner, 28 Nov 2026: "make claim voucher. make it in the style of cash voucher ... i select
// article how many pairs and it calculates the claim", (rate − less) × pairs). Local 127.
//
// A claim is a cash voucher of kind CLAIM, so it is on the customer's ledger exactly as a receipt is: one party line
// holds the claim in receipt_amount_paisa, and every balance (balance list, ledger, credit limit, opening figures)
// already counts it. Its own lines (cash_voucher_claim_items) say what was claimed: the article in one size, the pairs,
// the pair rate and the less per pair at the time, and the amount -- or, from 3 Dec 2026 (local 133), what was claimed
// in words and the amount, for a claim that is not of pairs. Money only: nothing comes back into stock. Customers
// only. Numbered in the cash voucher book (voucher_number is unique across both). Written where the accounts are (PC1, ACCOUNTS lease); it
// travels inside the CASH_VOUCHER record. A claim is not edited: it is cancelled (deleteCashVoucher) and made again.
//
// These methods are merged onto SqliteDatabase (see sqliteDatabase.ts, "Feature modules").

import {
  CASH_VOUCHER_KIND, CLAIM_MODE_OF_TRANSFER, claimDescriptionProblem, claimLineAmountPaisa, claimLineProblem, claimTotalPaisa, describedClaimLine, isBusinessDate,
  type ClaimLine,
} from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import { allocateNumberInRange } from "./numberRange.js";
import { RequestConflictError, fingerprintText, isRequestId, requestFingerprint } from "./requestFingerprint.js";

type Row = Record<string, unknown>;

/** Refused in words: the voucher screen shows the reason as it is. */
export class ClaimVoucherRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClaimVoucherRefused";
  }
}

/** An article in one size and its pairs. */
export interface ClaimArticleInput extends ClaimLine {
  readonly articleSizeId: string;
}

/** What was claimed, in words, and the amount (owner, 3 Dec 2026: a claim is not always pairs). */
export interface ClaimDescriptionInput {
  readonly description: string;
  readonly amountPaisa: number;
}

export type ClaimItemInput = ClaimArticleInput | ClaimDescriptionInput;

const isDescribed = (item: ClaimItemInput): item is ClaimDescriptionInput => "description" in item;

export interface ClaimVoucherInput {
  /** The screen's key for one press of Save: pressed twice or retried, it is still one claim. */
  readonly requestId: string;
  readonly partyId: string;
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
  readonly articleSizeId: string | null;
  readonly article: string;
  readonly size: string;
  /** What was claimed, in words, on a line that names no article; "" on an article line. */
  readonly description: string;
  readonly amountPaisa: number;
}

export interface ClaimVoucher {
  readonly id: string;
  readonly voucherNumber: number;
  readonly partyId: string;
  readonly partyName: string;
  readonly voucherDate: string;
  readonly remarks: string;
  readonly status: string;
  readonly totalPaisa: number;
  readonly items: readonly ClaimItem[];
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

const toPaisaInt = (rupees: number): number => Math.round(rupees * 100);

/** The customer, or the reason there is none to claim for. */
function customerOf(database: SqliteDatabase, partyId: string): { id: string; name: string } {
  const row = database.db
    .prepare("SELECT id, party_name, party_type, status FROM parties WHERE id = ? AND deleted_at IS NULL")
    .get(partyId) as Row | undefined;
  if (!row) throw new ClaimVoucherRefused("Choose the customer.");
  if (String(row.party_type ?? "") !== "CUSTOMER") throw new ClaimVoucherRefused(`${String(row.party_name)} is not a customer. A claim is for a customer.`);
  return { id: String(row.id), name: String(row.party_name) };
}

/** A described line, checked by the one rule (claimDescriptionProblem), held as one "pair" at its amount. */
function describedItem(item: ClaimDescriptionInput, index: number): ClaimItem {
  const description = String(item.description ?? "").trim();
  const problem = claimDescriptionProblem(description, item.amountPaisa);
  if (problem) throw new ClaimVoucherRefused(`Line ${index + 1}: ${problem}`);
  const line = describedClaimLine(item.amountPaisa);
  return { articleSizeId: null, article: "", size: "", description, ...line, amountPaisa: claimLineAmountPaisa(line) };
}

/** Each line checked by the one rule: an article line's size read from Product Master, a described line as written. */
function checkedItems(database: SqliteDatabase, items: readonly ClaimItemInput[]): ClaimItem[] {
  if (items.length === 0) throw new ClaimVoucherRefused("Add at least one line.");
  const read = database.db.prepare("SELECT id, article, size FROM article_sizes WHERE id = ? AND deleted_at IS NULL");
  return items.map((item, index) => {
    if (isDescribed(item)) return describedItem(item, index);
    const size = read.get(String(item.articleSizeId ?? "")) as Row | undefined;
    if (!size) throw new ClaimVoucherRefused(`Line ${index + 1}: choose the article and size.`);
    const problem = claimLineProblem(item);
    if (problem) throw new ClaimVoucherRefused(`Line ${index + 1} (${String(size.article)} ${String(size.size)}): ${problem}`);
    return {
      articleSizeId: String(size.id), article: String(size.article), size: String(size.size), description: "",
      pairs: item.pairs, ratePaisa: item.ratePaisa, lessPaisa: item.lessPaisa, amountPaisa: claimLineAmountPaisa(item),
    };
  });
}

/** What the ledger line says: the articles and pairs claimed, and any claim in words as written. */
const ledgerText = (items: readonly ClaimItem[]): string =>
  `${CLAIM_MODE_OF_TRANSFER}: ${items.map((item) => item.description || `${item.article} ${item.size} × ${item.pairs}`).join(", ")}`;

/** One line as the fingerprint knows it: an article line as it always was, a described line by its words and amount. */
const fingerprintLine = (item: ClaimItem): Record<string, string | number | null> =>
  item.description
    ? { description: fingerprintText(item.description), amount: item.amountPaisa }
    : { size: item.articleSizeId, pairs: item.pairs, rate: item.ratePaisa, less: item.lessPaisa };

const fingerprintOf = (input: { partyId: string; voucherDate: string; remarks: string; items: readonly ClaimItem[] }): string =>
  requestFingerprint({
    partyId: input.partyId,
    voucherDate: input.voucherDate,
    remarks: fingerprintText(input.remarks),
    items: input.items.map(fingerprintLine),
  });

function insertClaim(database: SqliteDatabase, id: string, number: number, customer: { id: string }, input: ClaimVoucherInput, items: readonly ClaimItem[], fingerprint: string): void {
  const now = new Date().toISOString();
  const total = claimTotalPaisa(items);
  database.db
    .prepare(
      `INSERT INTO cash_vouchers (id, voucher_number, party_id, voucher_date, mode_of_transfer, description, receipt_amount_paisa, payment_amount_paisa,
         status, voucher_kind, created_at, updated_at, request_fingerprint) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'ACTIVE', ?, ?, ?, ?)`
    )
    .run(id, number, customer.id, input.voucherDate, CLAIM_MODE_OF_TRANSFER, input.remarks.trim(), total, CASH_VOUCHER_KIND.CLAIM, now, now, fingerprint);
  database.db
    .prepare(
      `INSERT INTO cash_voucher_lines (id, voucher_id, party_id, description, mode_of_transfer, bank_account_title, cheque_number, cheque_date, online_from, online_to,
         reference_no, receipt_amount_paisa, payment_amount_paisa, created_at) VALUES (?, ?, ?, ?, ?, '', '', '', '', '', '', ?, 0, ?)`
    )
    .run(crypto.randomUUID(), id, customer.id, ledgerText(items), CLAIM_MODE_OF_TRANSFER, total, now);
  const line = database.db.prepare(
    `INSERT INTO cash_voucher_claim_items (id, voucher_id, article_size_id, article, size, description, pairs, rate_paisa, less_paisa, amount_paisa, position, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  items.forEach((item, position) =>
    line.run(crypto.randomUUID(), id, item.articleSizeId, item.article, item.size, item.description, item.pairs, item.ratePaisa, item.lessPaisa, item.amountPaisa, position, now));
}

function readClaim(database: SqliteDatabase, where: string, value: string | number): ClaimVoucher | null {
  const row = database.db
    .prepare(
      `SELECT cv.id, cv.voucher_number, cv.party_id, p.party_name, cv.voucher_date, cv.description, cv.status, cv.receipt_amount_paisa
         FROM cash_vouchers cv JOIN parties p ON p.id = cv.party_id
        WHERE cv.voucher_kind = 'CLAIM' AND cv.deleted_at IS NULL AND ${where} LIMIT 1`
    )
    .get(value) as Row | undefined;
  if (!row) return null;
  const items = database.db
    .prepare("SELECT article_size_id, article, size, description, pairs, rate_paisa, less_paisa, amount_paisa FROM cash_voucher_claim_items WHERE voucher_id = ? ORDER BY position")
    .all(String(row.id)) as Row[];
  return {
    id: String(row.id), voucherNumber: Number(row.voucher_number), partyId: String(row.party_id), partyName: String(row.party_name),
    voucherDate: String(row.voucher_date), remarks: String(row.description ?? ""), status: String(row.status ?? "ACTIVE"),
    totalPaisa: Number(row.receipt_amount_paisa ?? 0),
    items: items.map((item) => ({
      articleSizeId: item.article_size_id == null ? null : String(item.article_size_id), article: String(item.article), size: String(item.size), description: String(item.description ?? ""),
      pairs: Number(item.pairs), ratePaisa: Number(item.rate_paisa), lessPaisa: Number(item.less_paisa), amountPaisa: Number(item.amount_paisa),
    })),
  };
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
      const customer = customerOf(this, input.partyId);
      const items = checkedItems(this, input.items);
      const fingerprint = fingerprintOf({ partyId: customer.id, voucherDate: input.voucherDate, remarks: input.remarks, items });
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
      insertClaim(this, id, number, customer, input, items, fingerprint);
      this.db.exec("COMMIT");
      return { id, voucherNumber: number, outcome: "CREATED" };
    } catch (error) {
      try { this.db.exec("ROLLBACK"); } catch { /* ignore missing transaction state */ }
      throw error;
    }
  },

  getClaimVoucher(this: SqliteDatabase, id: string): ClaimVoucher | null {
    return readClaim(this, "cv.id = ?", id);
  },

  getClaimVoucherByNumber(this: SqliteDatabase, voucherNumber: number): ClaimVoucher | null {
    return readClaim(this, "cv.voucher_number = ?", voucherNumber);
  },
};

export type ClaimVoucherMethods = typeof claimVoucherMethods;
