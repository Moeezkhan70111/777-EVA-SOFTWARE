import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CreateGatepassUseCase, InMemoryEventBus, ProcessScanUseCase, StoreEntryScanUseCase } from "@erp/application";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { UuidGenerator } from "./idGenerator.js";

// A bill made from a gatepass must keep saying what the gatepass says.
//
// The gatepass is the document the goods physically left on, so WHAT went out — articles,
// sizes, quantities — is its to state. WHAT IT IS WORTH — rate, price type, "less" — is not
// on the gatepass at all and stays the billing desk's.
//
// These tests drive the real database through the real use cases, because the rule is only
// worth anything if it holds on the write path the app actually uses.

const FACTORY = "factory-777";
const CONTEXT = { factoryId: FACTORY, workstationId: "ws-prod-01", deviceId: "desktop-main" };

type Raw = import("node:sqlite").DatabaseSync;

function createFixture() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-bill-gatepass-"));
  const db = new SqliteDatabase({
    dbPath: path.join(tempDir, "bill.db"),
    schemaPath: path.resolve(process.cwd(), "src/local-schema.sql"),
  });
  db.setNumberBlock(1, "test");
  db.ensureOperationalContext({
    factoryId: FACTORY,
    factoryCode: "777",
    factoryName: "777 Manufacturing",
    workstationId: "ws-prod-01",
    workstationCode: "PROD-01",
    workstationName: "Production Line 01",
    deviceId: "desktop-main",
    deviceName: "Desktop Main",
    appVersion: "1.0.0",
  });
  return {
    db,
    raw: (db as unknown as { db: Raw }).db,
    cleanup: () => {
      db.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

const producer = (db: SqliteDatabase) =>
  new ProcessScanUseCase({
    txManager: db, duplicateChecker: db, qrRegistry: db, productCatalog: db, qrMasterRepo: db,
    productionEventsRepo: db, stockProjectionRepo: db, outboxRepo: db,
    eventPublisher: new InMemoryEventBus(), idGenerator: new UuidGenerator(),
  });

const receiver = (db: SqliteDatabase) =>
  new StoreEntryScanUseCase({
    txManager: db, qrLookupRepo: db, gatepassRepo: db, qrRegistry: db, qrMasterRepo: db,
    storeEntryEventsRepo: db, stockProjectionRepo: db, outboxRepo: db,
    eventPublisher: new InMemoryEventBus(), idGenerator: new UuidGenerator(),
  });

const gatepassCreator = (db: SqliteDatabase) =>
  new CreateGatepassUseCase({ txManager: db, repo: db, idGenerator: new UuidGenerator(), localDate: () => "2026-09-29" });

function createParty(db: SqliteDatabase, name: string): string {
  return db.createParty({ partyName: name, partyType: "CUSTOMER", city: "Lahore", status: "ACTIVE" });
}

/** Builds In Store stock through the real scanners and returns the variant id. */
async function stockVariant(db: SqliteDatabase, raw: Raw, article: string, size: string, color: string, cartons: number): Promise<string> {
  let row = raw.prepare("SELECT id FROM article_sizes WHERE article = ? AND size = ? AND deleted_at IS NULL LIMIT 1").get(article, size) as { id: string } | undefined;
  if (!row) {
    db.createProduct({ article, size, sellingPrice: 550, status: "ACTIVE" });
    row = raw.prepare("SELECT id FROM article_sizes WHERE article = ? AND size = ? AND deleted_at IS NULL LIMIT 1").get(article, size) as { id: string };
  }
  const ids = db.generateQrBatch({ articleSizeId: row.id, color, quantity: cartons, createdBy: "admin" }).qrCodes.map((b) => b.id);
  const produce = producer(db);
  const receive = receiver(db);
  for (const id of ids) {
    await produce.execute({ rawScan: id, context: CONTEXT });
    await receive.execute({ rawScan: id, context: CONTEXT });
  }
  const variant = raw.prepare("SELECT id FROM product_variants WHERE article = ? AND color = ? AND size = ?").get(article, color, size) as { id: string };
  return variant.id;
}

const mismatchOf = (error: unknown) => (error as { mismatch?: string }).mismatch;
const liveLines = (db: SqliteDatabase, voucherId: string) => db.getSaleVoucher(voucherId)?.lineItems ?? [];

/** A party, 6 cartons (= 3 dozen) of SK6 7/10 RED on a gatepass, and a bill made from it. */
async function billedGatepass(f: ReturnType<typeof createFixture>) {
  const partyId = createParty(f.db, "ABC TRADERS");
  const variantId = await stockVariant(f.db, f.raw, "SK6", "7/10", "RED", 6);
  const gatepass = await gatepassCreator(f.db).execute({ partyId, lines: [{ productVariantId: variantId, quantity: 6 }], actor: "clerk" });
  const bill = f.db.createSaleVoucher({ partyId, voucherDate: "2026-09-29", bookNo: "B1", gatepassId: gatepass.gatepassId });
  return { partyId, variantId, gatepassId: gatepass.gatepassId!, bill };
}

test("the gatepass says what the bill must carry: cartons per colour folded into dozens per article + size", async () => {
  const f = createFixture();
  try {
    const partyId = createParty(f.db, "ABC TRADERS");
    const red = await stockVariant(f.db, f.raw, "SK6", "7/10", "RED", 4);
    const black = await stockVariant(f.db, f.raw, "SK6", "7/10", "BLACK", 2);
    const other = await stockVariant(f.db, f.raw, "SK9", "4/6", "RED", 3);

    const gatepass = await gatepassCreator(f.db).execute({
      partyId,
      lines: [
        { productVariantId: red, quantity: 4 },
        { productVariantId: black, quantity: 2 },
        { productVariantId: other, quantity: 3 },
      ],
      actor: "clerk",
    });

    const expected = f.db.gatepassBillQuantities(gatepass.gatepassId!);
    assert.equal(expected.size, 2, "colour never reaches a bill — SK6 7/10 is one line");
    assert.equal(expected.get("SK6|||7/10")!.dozens, 3, "4 + 2 cartons = 6 cartons = 3 dozen");
    assert.equal(expected.get("SK9|||4/6")!.dozens, 1.5, "an odd carton count stays exact");
  } finally {
    f.cleanup();
  }
});

test("a line at the gatepass's quantity is accepted", async () => {
  const f = createFixture();
  try {
    const { variantId, bill } = await billedGatepass(f);

    const added = f.db.addVoucherLineItem(bill.id, { productVariantId: variantId, quantity: 3, unitPrice: 550, discount: 0 });
    assert.ok(added.id);
    assert.equal(liveLines(f.db, bill.id).length, 1);
    assert.equal(liveLines(f.db, bill.id)[0].quantity, 3);
  } finally {
    f.cleanup();
  }
});

test("a different quantity is refused, and says what the gatepass sent", async () => {
  const f = createFixture();
  try {
    const { variantId, bill } = await billedGatepass(f);

    assert.throws(
      () => f.db.addVoucherLineItem(bill.id, { productVariantId: variantId, quantity: 5, unitPrice: 550, discount: 0 }),
      (error: unknown) => {
        assert.equal(mismatchOf(error), "QUANTITY_DIFFERS");
        assert.equal((error as { expectedDozens?: number }).expectedDozens, 3);
        assert.equal((error as { billedDozens?: number }).billedDozens, 5);
        assert.match((error as Error).message, /GP-000001 sent 3 dozen of SK6 7\/10/);
        assert.match((error as Error).message, /cancel GP-000001 and make the right gatepass/);
        return true;
      }
    );
    assert.equal(liveLines(f.db, bill.id).length, 0, "nothing is written when the line is refused");
  } finally {
    f.cleanup();
  }
});

test("a saved line cannot have its quantity edited afterwards", async () => {
  const f = createFixture();
  try {
    const { variantId, bill } = await billedGatepass(f);
    const line = f.db.addVoucherLineItem(bill.id, { productVariantId: variantId, quantity: 3, unitPrice: 550, discount: 0 });

    assert.throws(
      () => f.db.updateVoucherLineItem(line.id, { quantity: 2, unitPrice: 550, discount: 0 }),
      (error: unknown) => mismatchOf(error) === "QUANTITY_DIFFERS"
    );
    assert.equal(liveLines(f.db, bill.id)[0].quantity, 3, "the saved quantity is untouched");
  } finally {
    f.cleanup();
  }
});

test("the rate, the price type and the less are still the desk's to set", async () => {
  const f = createFixture();
  try {
    const { variantId, bill } = await billedGatepass(f);
    const line = f.db.addVoucherLineItem(bill.id, { productVariantId: variantId, quantity: 3, unitPrice: 550, discount: 0 });

    f.db.updateVoucherLineItem(line.id, { quantity: 3, unitPrice: 600, discount: 0 });
    assert.equal(liveLines(f.db, bill.id)[0].unitPrice, 600);

    f.db.updateVoucherLineItem(line.id, { quantity: 3, unitPrice: 600, discount: 0, priceType: "B_TYPE" });
    assert.equal(liveLines(f.db, bill.id)[0].priceType, "B_TYPE");
    assert.equal(liveLines(f.db, bill.id)[0].quantity, 3, "changing the price never changes what went out");
  } finally {
    f.cleanup();
  }
});

test("an article the gatepass never sent cannot be billed on it", async () => {
  const f = createFixture();
  try {
    const { bill } = await billedGatepass(f);
    const stranger = await stockVariant(f.db, f.raw, "SK99", "11/13", "BLACK", 2);

    assert.throws(
      () => f.db.addVoucherLineItem(bill.id, { productVariantId: stranger, quantity: 1, unitPrice: 550, discount: 0 }),
      (error: unknown) => {
        assert.equal(mismatchOf(error), "LINE_NOT_ON_GATEPASS");
        assert.match((error as Error).message, /GP-000001 does not carry SK99 11\/13/);
        return true;
      }
    );
    assert.equal(liveLines(f.db, bill.id).length, 0);
  } finally {
    f.cleanup();
  }
});

test("the same article + size cannot be billed twice — the gatepass carries it once", async () => {
  const f = createFixture();
  try {
    const { variantId, bill } = await billedGatepass(f);
    f.db.addVoucherLineItem(bill.id, { productVariantId: variantId, quantity: 3, unitPrice: 550, discount: 0 });

    assert.throws(
      () => f.db.addVoucherLineItem(bill.id, { productVariantId: variantId, quantity: 3, unitPrice: 550, discount: 0 }),
      (error: unknown) => mismatchOf(error) === "LINE_ALREADY_ON_BILL"
    );
    assert.equal(liveLines(f.db, bill.id).length, 1);
  } finally {
    f.cleanup();
  }
});

test("another colour of the same article + size is the same bill line, not a second one", async () => {
  const f = createFixture();
  try {
    const partyId = createParty(f.db, "ABC TRADERS");
    const red = await stockVariant(f.db, f.raw, "SK6", "7/10", "RED", 4);
    const black = await stockVariant(f.db, f.raw, "SK6", "7/10", "BLACK", 2);
    const gatepass = await gatepassCreator(f.db).execute({
      partyId,
      lines: [{ productVariantId: red, quantity: 4 }, { productVariantId: black, quantity: 2 }],
      actor: "clerk",
    });
    const bill = f.db.createSaleVoucher({ partyId, voucherDate: "2026-09-29", bookNo: "B1", gatepassId: gatepass.gatepassId });

    // One line, at the two colours' combined dozens.
    f.db.addVoucherLineItem(bill.id, { productVariantId: red, quantity: 3, unitPrice: 550, discount: 0 });
    assert.equal(liveLines(f.db, bill.id).length, 1);

    // The other colour is the same article + size, so it is the same line.
    assert.throws(
      () => f.db.addVoucherLineItem(bill.id, { productVariantId: black, quantity: 3, unitPrice: 550, discount: 0 }),
      (error: unknown) => mismatchOf(error) === "LINE_ALREADY_ON_BILL"
    );
  } finally {
    f.cleanup();
  }
});

test("a gatepass line cannot be taken off the bill", async () => {
  const f = createFixture();
  try {
    const { variantId, bill } = await billedGatepass(f);
    const line = f.db.addVoucherLineItem(bill.id, { productVariantId: variantId, quantity: 3, unitPrice: 550, discount: 0 });

    assert.throws(
      () => f.db.deleteVoucherLineItem(line.id),
      (error: unknown) => {
        assert.equal(mismatchOf(error), "LINE_MAY_NOT_BE_REMOVED");
        assert.match((error as Error).message, /Delete the whole bill/);
        return true;
      }
    );
    assert.equal(liveLines(f.db, bill.id).length, 1, "the line is still on the bill");
  } finally {
    f.cleanup();
  }
});

test("a bill not made from a gatepass is unaffected — there is nothing for it to disagree with", async () => {
  const f = createFixture();
  try {
    const partyId = createParty(f.db, "ABC TRADERS");
    const variantId = await stockVariant(f.db, f.raw, "SK6", "7/10", "RED", 6);
    const bill = f.db.createSaleVoucher({ partyId, voucherDate: "2026-09-29", bookNo: "B1" });

    const line = f.db.addVoucherLineItem(bill.id, { productVariantId: variantId, quantity: 7, unitPrice: 550, discount: 0 });
    f.db.updateVoucherLineItem(line.id, { quantity: 9, unitPrice: 550, discount: 0 });
    assert.equal(liveLines(f.db, bill.id)[0].quantity, 9);

    f.db.deleteVoucherLineItem(line.id);
    assert.equal(liveLines(f.db, bill.id).length, 0);
  } finally {
    f.cleanup();
  }
});

// Make B Bill (owner, 28 Dec 2026): B maal goes out with no gatepass, billed straight on its MIX product at the B price.
test("a B bill is made by hand with no gatepass: B price, no less, on the ledger, and no colour's stock is touched", async () => {
  const f = createFixture();
  try {
    const partyId = createParty(f.db, "ABC TRADERS");
    const variantId = await stockVariant(f.db, f.raw, "SK12", "7/10", "MIX", 2);
    f.db.cartonStoreLocationId = FACTORY;
    const colourFigure = () => f.db.listStoreStock().find((row) => row.productVariantId === variantId)!.storeQuantity;
    const before = colourFigure();
    const saved = f.db.createManualSaleVoucher({
      requestId: "8f0c2a4e-1b3d-4c5e-9f7a-0b1c2d3e4f50", partyId, voucherDate: "2026-12-28", bookNo: "",
      lines: [{ productVariantId: variantId, quantity: 2, unitPrice: 380, discount: 0, priceType: "B_TYPE" }],
    });
    assert.equal(saved.outcome, "CREATED");
    const [line] = liveLines(f.db, saved.id);
    assert.equal(line!.priceType, "B_TYPE");
    assert.equal(line!.unitPrice, 380);
    assert.equal(line!.discount, 0);
    // 2 dozen × 12 pairs × Rs 380.
    assert.equal(f.db.getSaleVoucher(saved.id)!.totalAmount, 9120);
    assert.equal(f.db.getSaleVoucher(saved.id)!.gatepassId ?? null, null);
    assert.equal(colourFigure(), before, "B maal is not MIX: the colour keeps its 2 cartons");
    assert.deepEqual(f.db.bStockList().rows.map((row) => [row.article, row.size, row.cartons]), [["SK12", "7/10", -4]]);
    // On the party's ledger as a sale, its line marked B (owner, 29 Dec 2026).
    const onLedger = f.db.getCustomerLedgerWithCash(partyId, {}).entries.find((entry) => entry.voucherId === saved.id);
    assert.equal(onLedger?.debitAmount, 9120);
    assert.deepEqual(onLedger?.lineItems?.map((item) => item.priceType), ["B_TYPE"]);
  } finally {
    f.cleanup();
  }
});

// B MAAL STOCK (owner, 29 Dec 2026, local 143): per article + size, no colour. A B bill takes its B maal out, may go
// below zero, and gives back what it stops billing. Add B puts it in.
const B_REQUEST = "5d0e7c3a-2b4f-4a6e-8c1d-9e0f1a2b3c4d";

/** An article + size with one colour and no stock, and this computer's store set as a running app sets it. */
function plainVariant(f: ReturnType<typeof createFixture>, article: string, size: string): { variantId: string; articleSizeId: string } {
  f.db.createProduct({ article, size, sellingPrice: 550, status: "ACTIVE" });
  f.db.addColorToArticle({ article, color: "BLACK" });
  f.db.cartonStoreLocationId = FACTORY;
  const row = f.raw.prepare("SELECT id, article_size_id FROM product_variants WHERE article = ? AND size = ?").get(article, size) as { id: string; article_size_id: string };
  return { variantId: row.id, articleSizeId: row.article_size_id };
}

const bOf = (f: ReturnType<typeof createFixture>, article: string, size: string): number =>
  f.db.bStockList().rows.find((row) => row.article === article && row.size === size)?.cartons ?? 0;

const bMovements = (f: ReturnType<typeof createFixture>, voucherId: string) =>
  f.raw.prepare("SELECT event_type, quantity, balance_delta FROM carton_stock_events WHERE sale_voucher_id = ? ORDER BY rowid").all(voucherId).map((row) => ({ ...row })) as Array<{ event_type: string; quantity: number; balance_delta: number }>;

const bBill = (f: ReturnType<typeof createFixture>, partyId: string, variantId: string, dozens: number, priceType: "B_TYPE" | "NORMAL" = "B_TYPE") =>
  f.db.createManualSaleVoucher({
    requestId: B_REQUEST, partyId, voucherDate: "2026-12-29", bookNo: "",
    lines: [{ productVariantId: variantId, quantity: dozens, unitPrice: 380, discount: 0, priceType }],
  });

test("a B bill takes its B maal out by article + size, below zero when none was added, and the movement names the bill", () => {
  const f = createFixture();
  try {
    const partyId = createParty(f.db, "ABC TRADERS");
    const { variantId } = plainVariant(f, "SK12", "7/10");
    const saved = bBill(f, partyId, variantId, 2);
    assert.equal(bOf(f, "SK12", "7/10"), -4, "2 dozen = 4 cartons, out of none");
    assert.deepEqual(bMovements(f, saved.id), [{ event_type: "B_BILL_ISSUE", quantity: 4, balance_delta: -4 }]);
    assert.equal(f.db.listStoreStock().find((row) => row.productVariantId === variantId)!.storeQuantity, 0, "no colour moved");
    bBill(f, partyId, variantId, 2);
    assert.equal(bOf(f, "SK12", "7/10"), -4, "pressing Save again moves nothing twice");
  } finally {
    f.cleanup();
  }
});

test("a B bill's B maal follows its lines: a smaller line gives back the difference, a deleted bill gives back all", () => {
  const f = createFixture();
  try {
    const partyId = createParty(f.db, "ABC TRADERS");
    const { variantId } = plainVariant(f, "SK12", "7/10");
    f.db.adjustBStock({ requestId: "b-in-1", productVariantId: variantId, dozens: 5, direction: "IN", reason: "counted", actor: "owner" });
    const saved = bBill(f, partyId, variantId, 3);
    assert.equal(bOf(f, "SK12", "7/10"), 4);
    const [line] = liveLines(f.db, saved.id);
    f.db.updateVoucherLineItem(line!.id, { quantity: 1, unitPrice: 380, discount: 0, priceType: "B_TYPE" });
    assert.equal(bOf(f, "SK12", "7/10"), 8, "1 dozen billed now: 2 cartons out");
    f.db.updateVoucherLineItem(line!.id, { quantity: 1, unitPrice: 400, discount: 0, priceType: "B_TYPE" });
    assert.equal(bMovements(f, saved.id).length, 2, "a rate change moves nothing");
    f.db.deleteSaleVoucher(saved.id);
    assert.equal(bOf(f, "SK12", "7/10"), 10, "a deleted bill bills nothing, so all is back");
    assert.deepEqual(bMovements(f, saved.id).map((m) => m.event_type), ["B_BILL_ISSUE", "B_BILL_RETURN", "B_BILL_RETURN"]);
  } finally {
    f.cleanup();
  }
});

test("only a B-TYPE line moves B maal, and B maal moves in whole cartons", () => {
  const f = createFixture();
  try {
    const partyId = createParty(f.db, "ABC TRADERS");
    const { variantId } = plainVariant(f, "SK12", "7/10");
    const saved = bBill(f, partyId, variantId, 1, "NORMAL");
    assert.deepEqual(bMovements(f, saved.id), [], "a NORMAL line is not B maal");
    assert.throws(() => f.db.addVoucherLineItem(saved.id, { productVariantId: variantId, quantity: 0.25, unitPrice: 380, discount: 0, priceType: "B_TYPE" }), /whole cartons/);
    assert.equal(liveLines(f.db, saved.id).length, 1, "the refused line was not saved");
    assert.equal(bOf(f, "SK12", "7/10"), 0);
  } finally {
    f.cleanup();
  }
});

test("Add B puts B maal in or takes it out with a reason, once per press, and the B Maal tab lists it by article + size", () => {
  const f = createFixture();
  try {
    const { variantId, articleSizeId } = plainVariant(f, "SK12", "7/10");
    f.db.adjustBStock({ requestId: "b-in-1", productVariantId: variantId, dozens: 2.5, direction: "IN", reason: "counted", actor: "owner" });
    assert.equal(f.db.adjustBStock({ requestId: "b-in-1", productVariantId: variantId, dozens: 2.5, direction: "IN", reason: "counted", actor: "owner" }).repeated, true);
    f.db.adjustBStock({ requestId: "b-out-1", productVariantId: variantId, dozens: 4, direction: "OUT", reason: "damaged", actor: "owner" });
    assert.deepEqual(f.db.bStockList(), { rows: [{ articleSizeId, article: "SK12", size: "7/10", cartons: -3 }], totalCartons: -3 });
    assert.deepEqual(f.db.bStockList({ search: "sk6" }).rows, []);
    assert.throws(() => f.db.adjustBStock({ requestId: "b-in-2", productVariantId: variantId, dozens: 1, direction: "IN", reason: " ", actor: "owner" }), /Say why/);
    assert.equal(f.db.cartonStockMatrix().articles.length, 0, "B maal is no colour's stock");
    assert.equal(f.db.cartonStockReconciliation().differences, 0, "the colour figures still match their movements");
  } finally {
    f.cleanup();
  }
});
