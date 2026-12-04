import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { ClaimVoucherRefused } from "./database/claimVouchers.js";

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
