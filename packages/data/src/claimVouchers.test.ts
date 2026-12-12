import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { CLAIM_STEP, ClaimVoucherRefused, type ClaimStep } from "./database/claimVouchers.js";

// A customer's claim voucher (owner, 28 Nov 2026): "article1 rate is 550 less is 30 and 2 pairs are claim: (550 − 30) × 2".
// Money only, customers only. It is a cash voucher of kind CLAIM (local 127), so the customer's balance and ledger count
// it as they count a receipt, and the cash voucher screens never show it.

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-claim-voucher-"));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "claims.db"), schemaPath: path.resolve(process.cwd(), "src/local-schema.sql") });
  db.setNumberBlock(1, "test");
  const customer = db.createParty({ partyName: "MUMTAZ CHAPPAL KARACHI", partyType: "CUSTOMER", city: "Karachi", status: "ACTIVE" });
  const supplier = db.createParty({ partyName: "SOME SUPPLIER", partyType: "SUPPLIER", city: "Lahore", status: "ACTIVE" });
  db.createProduct({ article: "SK6", color: "BLACK", size: "7/10", sellingPrice: 550, status: "ACTIVE" });
  db.createProduct({ article: "SK6", color: "BLACK", size: "1/3", sellingPrice: 420, status: "ACTIVE" });
  db.createPartyArticleDiscount({ partyId: customer, article: "SK6", discountPerPair: 30 });
  const sizeId = (size: string) => (db.listClaimArticleSizes().find((s) => s.article === "SK6" && s.size === size) as { id: string }).id;
  return { db, customer, supplier, sizeId, cleanup: () => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const requestId = () => crypto.randomUUID();

test("a new line starts at the size's selling price and the customer's less on it", () => {
  const f = fixture();
  try {
    assert.deepEqual(f.db.getClaimPrices(f.customer, f.sizeId("7/10")), { ratePaisa: 55_000, lessPaisa: 3_000 });
    assert.deepEqual(f.db.getClaimPrices(f.supplier, f.sizeId("7/10")), { ratePaisa: 55_000, lessPaisa: 0 });
  } finally { f.cleanup(); }
});

test("a claim is (rate − less) × pairs, credited to the customer like a receipt, and kept out of the cash vouchers", () => {
  const f = fixture();
  try {
    const before = f.db.getCurrentPartyBalance(f.customer);
    const saved = f.db.createClaimVoucher({
      requestId: requestId(), partyId: f.customer, voucherDate: "2026-11-28", remarks: "torn straps",
      items: [{ articleSizeId: f.sizeId("7/10"), pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 }, { articleSizeId: f.sizeId("1/3"), pairs: 1, ratePaisa: 42_000, lessPaisa: 3_000 }],
    });
    assert.equal(saved.outcome, "CREATED");
    const claim = f.db.getClaimVoucher(saved.id);
    assert.equal(claim?.totalPaisa, 104_000 + 39_000);
    assert.deepEqual(claim?.items.map((item) => [item.article, item.size, item.pairs, item.amountPaisa]), [["SK6", "7/10", 2, 104_000], ["SK6", "1/3", 1, 39_000]]);
    // Rs 1,430 off what the customer owes.
    assert.equal(f.db.getCurrentPartyBalance(f.customer), before - 1_430);
    const ledger = f.db.getCustomerLedgerWithCash(f.customer);
    assert.equal(ledger.closingBalance, before - 1_430);
    assert.match(JSON.stringify(ledger.entries), /Claim: SK6 7\/10 × 2, SK6 1\/3 × 1/);
    // Not a cash voucher: not in the list, not found by number there, and not editable as one.
    assert.equal(f.db.listCashVouchers().rows.length, 0);
    assert.equal(f.db.getCashVoucherByNumber(saved.voucherNumber), null);
    assert.throws(() => f.db.updateCashVoucher(saved.id, { receiptAmount: 1 }), /claim voucher/);
    assert.equal(f.db.getClaimVoucherByNumber(saved.voucherNumber)?.id, saved.id);
  } finally { f.cleanup(); }
});

test("claims take the next number in the voucher book, a repeated Save is the same claim, and a cancelled claim leaves the balance", () => {
  const f = fixture();
  try {
    const cash = f.db.createCashVoucher({ requestId: requestId(), partyId: f.customer, voucherDate: "2026-11-28", description: "", receiptAmount: 100 });
    const input = { requestId: requestId(), partyId: f.customer, voucherDate: "2026-11-28", remarks: "", items: [{ articleSizeId: f.sizeId("7/10"), pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 }] };
    const first = f.db.createClaimVoucher(input);
    assert.equal(Number(cash.voucherNumber), 1);
    assert.equal(first.voucherNumber, 2, "the next number in the book the cash vouchers use");
    assert.equal(f.db.createClaimVoucher(input).outcome, "ALREADY_SAVED");
    assert.equal(f.db.createClaimVoucher({ ...input, requestId: requestId() }).voucherNumber, 3);
    assert.equal(f.db.getNextCashVoucherNumber(), 4, "and a cash voucher after them takes the next");
    const balance = f.db.getCurrentPartyBalance(f.customer);
    f.db.deleteCashVoucher(first.id);
    assert.equal(f.db.getCurrentPartyBalance(f.customer), balance + 1_040);
    assert.equal(f.db.getClaimVoucher(first.id), null);
  } finally { f.cleanup(); }
});

test("a claim is refused, in words, for a supplier, with no lines, or with a bad line, and nothing is saved", () => {
  const f = fixture();
  try {
    const item = { articleSizeId: f.sizeId("7/10"), pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 };
    const base = { partyId: f.customer, voucherDate: "2026-11-28", remarks: "" };
    assert.throws(() => f.db.createClaimVoucher({ ...base, requestId: requestId(), partyId: f.supplier, items: [item] }), /not a customer/);
    assert.throws(() => f.db.createClaimVoucher({ ...base, requestId: requestId(), items: [] }), /at least one line/);
    assert.throws(() => f.db.createClaimVoucher({ ...base, requestId: requestId(), items: [{ ...item, pairs: 0 }] }), ClaimVoucherRefused);
    assert.throws(() => f.db.createClaimVoucher({ ...base, requestId: requestId(), items: [{ ...item, lessPaisa: 55_000 }] }), /smaller than the pair rate/);
    assert.throws(() => f.db.createClaimVoucher({ ...base, requestId: requestId(), items: [{ ...item, articleSizeId: "nope" }] }), /choose the article and size/);
    assert.equal(Number((f.db.db.prepare("SELECT COUNT(*) AS n FROM cash_vouchers").get() as { n: number }).n), 0);
  } finally { f.cleanup(); }
});

// Owner, 3 Dec 2026: "it is not necessary that claim is always of pairs. sometimes it just requires a manual description".
test("a claim can be a description and an amount, beside article lines, on the ledger in its own words", () => {
  const f = fixture();
  try {
    const before = f.db.getCurrentPartyBalance(f.customer);
    const input = {
      requestId: requestId(), partyId: f.customer, voucherDate: "2026-12-03", remarks: "",
      items: [{ description: "  Freight on returned cartons ", amountPaisa: 250_000 }, { articleSizeId: f.sizeId("7/10"), pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 }],
    };
    const saved = f.db.createClaimVoucher(input);
    const claim = f.db.getClaimVoucher(saved.id);
    assert.equal(claim?.totalPaisa, 250_000 + 104_000);
    assert.deepEqual(claim?.items.map((item) => [item.description, item.article, item.articleSizeId, item.pairs, item.ratePaisa, item.lessPaisa, item.amountPaisa]), [
      ["Freight on returned cartons", "", null, 1, 250_000, 0, 250_000],
      ["", "SK6", f.sizeId("7/10"), 2, 55_000, 3_000, 104_000],
    ]);
    assert.equal(f.db.getCurrentPartyBalance(f.customer), before - 3_540);
    assert.match(JSON.stringify(f.db.getCustomerLedgerWithCash(f.customer).entries), /Claim: Freight on returned cartons, SK6 7\/10 × 2/);
    // The same press again is the same claim; other words are a different claim.
    assert.equal(f.db.createClaimVoucher(input).outcome, "ALREADY_SAVED");
    assert.throws(() => f.db.createClaimVoucher({ ...input, items: [{ description: "Something else", amountPaisa: 250_000 }] }), /different details/);
    // A description-only claim is a claim too.
    const alone = f.db.createClaimVoucher({ ...input, requestId: requestId(), items: [{ description: "Short packing", amountPaisa: 100 }] });
    assert.equal(f.db.getClaimVoucher(alone.id)?.totalPaisa, 100);
  } finally { f.cleanup(); }
});

test("a described line is refused, in words, without words or an amount, and nothing is saved", () => {
  const f = fixture();
  try {
    const base = { partyId: f.customer, voucherDate: "2026-12-03", remarks: "" };
    assert.throws(() => f.db.createClaimVoucher({ ...base, requestId: requestId(), items: [{ description: "   ", amountPaisa: 100 }] }), /Line 1: Write what is being claimed/);
    assert.throws(() => f.db.createClaimVoucher({ ...base, requestId: requestId(), items: [{ description: "Freight", amountPaisa: 0 }] }), /above 0/);
    assert.throws(() => f.db.createClaimVoucher({ ...base, requestId: requestId(), items: [{ description: "Freight", amountPaisa: Number.NaN }] }), /above 0/);
    assert.equal(Number((f.db.db.prepare("SELECT COUNT(*) AS n FROM cash_vouchers").get() as { n: number }).n), 0);
  } finally { f.cleanup(); }
});

// ─── 9 Dec 2026 (owner): "put edit button in claim voucher. also make it so that multiple parties claim can be entered
// in single voucher". Each line names its customer (local 137); each customer's part is on their own ledger. ───

const secondCustomer = (f: ReturnType<typeof fixture>) =>
  f.db.createParty({ partyName: "ALI SHOES LAHORE", partyType: "CUSTOMER", city: "Lahore", status: "ACTIVE" });

test("one claim voucher can hold several customers' claims, each on their own ledger", () => {
  const f = fixture();
  try {
    const other = secondCustomer(f);
    const [mumtazBefore, aliBefore] = [f.db.getCurrentPartyBalance(f.customer), f.db.getCurrentPartyBalance(other)];
    const saved = f.db.createClaimVoucher({
      requestId: requestId(), voucherDate: "2026-12-09", remarks: "two customers",
      items: [
        { partyId: f.customer, articleSizeId: f.sizeId("7/10"), pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 },
        { partyId: other, description: "freight", amountPaisa: 25_000 },
        { partyId: f.customer, articleSizeId: f.sizeId("1/3"), pairs: 1, ratePaisa: 42_000, lessPaisa: 3_000 },
      ],
    });
    const claim = f.db.getClaimVoucher(saved.id);
    assert.equal(claim?.totalPaisa, 104_000 + 25_000 + 39_000);
    assert.deepEqual(claim?.customers.map((c) => [c.partyName, c.amountPaisa]), [["MUMTAZ CHAPPAL KARACHI", 143_000], ["ALI SHOES LAHORE", 25_000]]);
    assert.deepEqual(claim?.items.map((item) => item.partyName), ["MUMTAZ CHAPPAL KARACHI", "ALI SHOES LAHORE", "MUMTAZ CHAPPAL KARACHI"]);
    assert.equal(claim?.partyId, f.customer, "the header names the first customer");
    assert.equal(f.db.getCurrentPartyBalance(f.customer), mumtazBefore - 1_430);
    assert.equal(f.db.getCurrentPartyBalance(other), aliBefore - 250);
    assert.match(JSON.stringify(f.db.getCustomerLedgerWithCash(other).entries), /Claim: freight/);
    assert.doesNotMatch(JSON.stringify(f.db.getCustomerLedgerWithCash(other).entries), /SK6/, "a customer's ledger shows only their own lines");
  } finally { f.cleanup(); }
});

test("a line's customer must be a customer, and a line with none takes the voucher's", () => {
  const f = fixture();
  try {
    assert.throws(() => f.db.createClaimVoucher({
      requestId: requestId(), voucherDate: "2026-12-09", remarks: "",
      items: [{ partyId: f.customer, description: "a", amountPaisa: 100 }, { partyId: f.supplier, description: "b", amountPaisa: 100 }],
    }), (error: unknown) => error instanceof ClaimVoucherRefused && /Line 2: SOME SUPPLIER is not a customer/.test(error.message));
    assert.throws(() => f.db.createClaimVoucher({ requestId: requestId(), voucherDate: "2026-12-09", remarks: "", items: [{ description: "a", amountPaisa: 100 }] }),
      (error: unknown) => error instanceof ClaimVoucherRefused && /Line 1: choose the customer/.test(error.message));
    const saved = f.db.createClaimVoucher({ requestId: requestId(), partyId: f.customer, voucherDate: "2026-12-09", remarks: "", items: [{ description: "a", amountPaisa: 100 }] });
    assert.equal(f.db.getClaimVoucher(saved.id)?.items[0]?.partyId, f.customer);
  } finally { f.cleanup(); }
});

test("editing a claim keeps its number, replaces its lines, and moves every customer's balance with it", () => {
  const f = fixture();
  try {
    const other = secondCustomer(f);
    const [mumtazBefore, aliBefore] = [f.db.getCurrentPartyBalance(f.customer), f.db.getCurrentPartyBalance(other)];
    const saved = f.db.createClaimVoucher({
      requestId: requestId(), partyId: f.customer, voucherDate: "2026-12-09", remarks: "first",
      items: [{ articleSizeId: f.sizeId("7/10"), pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 }],
    });
    f.db.db.prepare("DELETE FROM sync_dirty_records").run();
    const edited = f.db.updateClaimVoucher({
      id: saved.id, voucherDate: "2026-12-10", remarks: "corrected",
      items: [{ partyId: other, articleSizeId: f.sizeId("1/3"), pairs: 3, ratePaisa: 42_000, lessPaisa: 0 }, { partyId: f.customer, description: "short pack", amountPaisa: 5_000 }],
    });
    assert.equal(edited.voucherNumber, saved.voucherNumber);
    const claim = f.db.getClaimVoucher(saved.id);
    assert.equal(claim?.voucherDate, "2026-12-10");
    assert.equal(claim?.remarks, "corrected");
    assert.equal(claim?.partyId, other, "the header follows the first line's customer");
    assert.equal(claim?.items.length, 2);
    assert.equal(f.db.getCurrentPartyBalance(f.customer), mumtazBefore - 50);
    assert.equal(f.db.getCurrentPartyBalance(other), aliBefore - 1_260);
    assert.equal((f.db.db.prepare("SELECT COUNT(1) AS c FROM cash_voucher_lines WHERE voucher_id = ?").get(saved.id) as { c: number }).c, 2);
    // The edit travels: the whole CASH_VOUCHER record is marked to be sent again.
    assert.ok(f.db.db.prepare("SELECT 1 FROM sync_dirty_records WHERE aggregate_type = 'CASH_VOUCHER' AND record_id = ?").get(saved.id));
  } finally { f.cleanup(); }
});

test("an edit is refused, in words, for a cancelled claim, a cash voucher or a bad line, and nothing changes", () => {
  const f = fixture();
  try {
    const items = [{ articleSizeId: f.sizeId("7/10"), pairs: 2, ratePaisa: 55_000, lessPaisa: 3_000 }];
    const saved = f.db.createClaimVoucher({ requestId: requestId(), partyId: f.customer, voucherDate: "2026-12-09", remarks: "", items });
    const balance = f.db.getCurrentPartyBalance(f.customer);
    assert.throws(() => f.db.updateClaimVoucher({ id: saved.id, partyId: f.customer, voucherDate: "2026-12-09", remarks: "", items: [{ ...items[0]!, pairs: 0 }] }), ClaimVoucherRefused);
    assert.equal(f.db.getCurrentPartyBalance(f.customer), balance, "a refused edit leaves the claim as it was");
    assert.equal(f.db.getClaimVoucher(saved.id)?.items[0]?.pairs, 2);
    const cash = f.db.createCashVoucher({ requestId: requestId(), partyId: f.customer, voucherDate: "2026-12-09", description: "", receiptAmount: 100 });
    assert.throws(() => f.db.updateClaimVoucher({ id: String(cash.id), partyId: f.customer, voucherDate: "2026-12-09", remarks: "", items }), /no such claim/);
    f.db.deleteCashVoucher(saved.id);
    assert.throws(() => f.db.updateClaimVoucher({ id: saved.id, partyId: f.customer, voucherDate: "2026-12-09", remarks: "", items }), /was cancelled/);
  } finally { f.cleanup(); }
});

test("the Claim Vouchers list shows every live claim, newest first, searched by number, customer, article or remarks", () => {
  const f = fixture();
  try {
    const other = secondCustomer(f);
    const make = (partyId: string, remarks: string, amountPaisa: number) =>
      f.db.createClaimVoucher({ requestId: requestId(), partyId, voucherDate: "2026-12-09", remarks, items: [{ description: "x", amountPaisa }] });
    const first = make(f.customer, "torn", 10_000);
    const second = f.db.createClaimVoucher({
      requestId: requestId(), voucherDate: "2026-12-09", remarks: "",
      items: [{ partyId: other, articleSizeId: f.sizeId("7/10"), pairs: 1, ratePaisa: 55_000, lessPaisa: 0 }, { partyId: f.customer, description: "y", amountPaisa: 5_000 }],
    });
    const cancelled = make(f.customer, "gone", 1_000);
    f.db.deleteCashVoucher(cancelled.id);
    f.db.createCashVoucher({ requestId: requestId(), partyId: f.customer, voucherDate: "2026-12-09", description: "", receiptAmount: 100 });

    const all = f.db.listClaimVouchers();
    assert.deepEqual(all.rows.map((row) => row.voucherNumber), [second.voucherNumber, first.voucherNumber], "no cash voucher, no cancelled claim");
    assert.equal(all.total, 2);
    assert.equal(all.totalPaisa, 10_000 + 60_000);
    assert.deepEqual(all.rows[0]?.customers, ["ALI SHOES LAHORE", "MUMTAZ CHAPPAL KARACHI"]);
    assert.equal(all.rows[0]?.lineCount, 2);
    assert.deepEqual(f.db.listClaimVouchers({ search: "ali shoes" }).rows.map((row) => row.id), [second.id]);
    assert.deepEqual(f.db.listClaimVouchers({ search: "SK6" }).rows.map((row) => row.id), [second.id]);
    assert.deepEqual(f.db.listClaimVouchers({ search: "torn" }).rows.map((row) => row.id), [first.id]);
    assert.deepEqual(f.db.listClaimVouchers({ search: String(first.voucherNumber) }).rows.map((row) => row.id), [first.id]);
    const paged = f.db.listClaimVouchers({ page: 2, pageSize: 1 });
    assert.deepEqual(paged.rows.map((row) => row.id), [first.id]);
    assert.equal(paged.total, 2);
  } finally { f.cleanup(); }
});

test("a claim line written before local 137 names no customer, and reads as the voucher's", () => {
  const f = fixture();
  try {
    const saved = f.db.createClaimVoucher({ requestId: requestId(), partyId: f.customer, voucherDate: "2026-12-09", remarks: "", items: [{ description: "old", amountPaisa: 1_000 }] });
    f.db.db.prepare("UPDATE cash_voucher_claim_items SET party_id = NULL WHERE voucher_id = ?").run(saved.id);
    const claim = f.db.getClaimVoucher(saved.id);
    assert.equal(claim?.items[0]?.partyId, f.customer);
    assert.equal(claim?.items[0]?.partyName, "MUMTAZ CHAPPAL KARACHI");
  } finally { f.cleanup(); }
});

test("Previous / Next step from claim to claim, past cash vouchers and cancelled claims", () => {
  const f = fixture();
  try {
    const make = () => f.db.createClaimVoucher({ requestId: requestId(), partyId: f.customer, voucherDate: "2026-12-09", remarks: "", items: [{ description: "x", amountPaisa: 1_000 }] });
    const first = make();
    f.db.createCashVoucher({ requestId: requestId(), partyId: f.customer, voucherDate: "2026-12-09", description: "", receiptAmount: 100 });
    const cancelled = make();
    f.db.deleteCashVoucher(cancelled.id);
    const last = make();
    const beside = (from: number | null, direction: ClaimStep) => f.db.getClaimVoucherBeside(from, direction)?.id ?? null;

    assert.equal(beside(last.voucherNumber, CLAIM_STEP.PREVIOUS), first.id, "past the cancelled claim and the cash voucher");
    assert.equal(beside(first.voucherNumber, CLAIM_STEP.NEXT), last.id);
    assert.equal(beside(first.voucherNumber, CLAIM_STEP.PREVIOUS), null, "nothing before the first claim");
    assert.equal(beside(last.voucherNumber, CLAIM_STEP.NEXT), null, "nothing after the newest");
    assert.equal(beside(null, CLAIM_STEP.PREVIOUS), last.id, "from a new claim, Previous is the newest");
    assert.equal(beside(null, CLAIM_STEP.NEXT), null);
  } finally { f.cleanup(); }
});
