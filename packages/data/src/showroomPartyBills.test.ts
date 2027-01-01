import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AddMachineUseCase, InMemoryEventBus } from "@erp/application";
import { SqliteDatabase } from "./sqliteDatabase.js";

// SHOWROOM BILLS TO LEDGER PARTIES (owner, 20 Dec 2026, local 147), against a real database: only a party PC1 ticked
// Showroom allowed may buy; its bill is on credit, takes no money at the counter, and lands on its one ledger as a sale
// with a Showroom badge, in its balance and the balance list; over its limit nothing is saved; a cancel takes it off.

const STORE = "factory-777";
const RATE = 55_000;

interface Fixture { readonly db: SqliteDatabase; readonly partyId: string; readonly red: string }

async function withFixture(run: (fixture: Fixture) => void): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-showroom-party-"));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "erp.db"), schemaPath: path.resolve(process.cwd(), "src/local-schema.sql") });
  db.setNumberBlock(1, "test");
  db.ensureOperationalContext({
    factoryId: STORE, factoryCode: "F777", factoryName: "777", workstationId: "ws-1", workstationCode: "WS1", workstationName: "1",
    deviceId: "dev-1", deviceName: "1", appVersion: "1.0.0",
  });
  db.createProduct({ article: "SK6", size: "7/10", sellingPrice: 550, machineRate: 70, packingRate: 30, colors: ["RED"], createdBy: "owner" } as never);
  const skuId = (db.db.prepare("SELECT id FROM article_sizes WHERE article = 'SK6'").get() as { id: string }).id;
  const contractor = db.createParty({ partyName: "ASLAM", partyType: "CONTRACTOR", city: "Lahore", status: "ACTIVE" });
  const deps = { txManager: db, repo: db, eventPublisher: new InMemoryEventBus(), idGenerator: { nextId: () => crypto.randomUUID() } };
  const machineId = (await new AddMachineUseCase(deps).execute({ name: "M1", contractorPartyId: contractor, packingContractorPartyId: contractor, actor: "admin" })).machineId ?? "";
  db.recordManualProduction({ requestId: crypto.randomUUID(), machineId, articleSizeId: skuId, color: "RED", dozens: "10", storeLocationId: STORE, createdBy: "aslam" });
  const sent = db.sendStockTransfer({
    requestId: crypto.randomUUID(), direction: "TO_SHOWROOM", businessDate: "2026-12-17", sentBy: "owner", storeLocationId: STORE,
    lines: [{ articleSizeId: skuId, color: "RED", cartons: 10 }],
  }).transfer;
  db.receiveStockTransfer({ transferId: sent.id, revision: 1, receivedBy: "showroom", storeLocationId: STORE, counts: sent.lines.map((line) => ({ lineId: line.id, cartons: line.cartonsSent })) });
  const partyId = db.createParty({ partyName: "HAMZA TRADERS", partyType: "CUSTOMER", city: "Lahore", status: "ACTIVE", balanceLimit: 20_000 });
  const red = (db.db.prepare("SELECT id FROM product_variants WHERE article = 'SK6' AND color = 'RED'").get() as { id: string }).id;
  try {
    run({ db, partyId, red });
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** 4 cartons = 24 pairs of SK6 7/10 at Rs 550 less Rs 20: Rs 12,720. */
const sellTo = (fixture: Fixture, cartons = 4, extra: Record<string, unknown> = {}) =>
  fixture.db.saveShowroomBill({
    requestId: crypto.randomUUID(), businessDate: "2026-12-18", createdBy: "showroom", partyId: fixture.partyId, billLessPerPairPaisa: 2_000,
    items: [{ productVariantId: fixture.red, cartons }],
    lines: [{ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: RATE, lessPerPairPaisa: 2_000 }],
    ...extra,
  } as never).bill;

const shown = (db: SqliteDatabase): number =>
  Number((db.db.prepare("SELECT COALESCE(SUM(quantity_on_hand), 0) AS n FROM stock_projection_by_location WHERE location_type = 'SHOWROOM'").get() as { n: number }).n);

test("only a party ticked Showroom allowed may buy at the showroom, and it buys on credit", async () => {
  await withFixture((fixture) => {
    const { db, partyId } = fixture;
    assert.throws(() => sellTo(fixture), /not allowed at the showroom/);
    db.updateParty(partyId, { showroomAllowed: true });
    assert.equal(db.getParty(partyId)?.showroomAllowed, true);
    assert.deepEqual(db.listShowroomParties().map((party) => party.partyName), ["HAMZA TRADERS"]);
    assert.throws(() => sellTo(fixture, 4, { payments: [{ method: "CASH", amountPaisa: 100 }] }), /on credit/);

    const bill = sellTo(fixture);
    assert.deepEqual([bill.partyId, bill.customerName, bill.netPaisa, bill.duePaisa, bill.paidState], [partyId, "HAMZA TRADERS", 24 * 53_000, 0, "ON_ACCOUNT"]);
    assert.throws(() => db.receiveShowroomPayment({ billId: bill.id, requestId: crypto.randomUUID(), payments: [{ method: "CASH", amountPaisa: 100 }], receivedBy: "showroom" } as never), /ledger/);
    const totals = db.listShowroomBills({}).totals;
    assert.deepEqual([totals.duePaisa, totals.onAccountPaisa], [0, 24 * 53_000]);
    // Showroom Sales' tabs (owner, 21 Dec 2026): a party's bill is a credit sale, never a cash one.
    assert.deepEqual(["ALL", "CASH", "CREDIT"].map((sale) => db.listShowroomBills({ sale } as never).bills.length), [1, 0, 1]);
  });
});

test("the bill is on the party's one ledger as a Showroom sale, in its balance and the balance list; a cancel takes it off", async () => {
  await withFixture((fixture) => {
    const { db, partyId } = fixture;
    db.updateParty(partyId, { showroomAllowed: true });
    const bill = sellTo(fixture);
    const ledger = db.getCustomerLedgerWithCash(partyId);
    const line = ledger.entries.find((entry) => entry.voucherId === bill.id);
    assert.deepEqual([line?.site, line?.voucherNumber, line?.voucherType, line?.debitAmount, ledger.closingBalance], ["SHOWROOM", "SHR-1", "SALE", 12_720, 12_720]);
    assert.deepEqual(line?.lineItems?.map((item) => [item.article, item.size, item.color, item.quantity, item.unitPrice, item.discount, item.totalPrice]),
      [["SK6", "7/10", "RED", 2, 550, 480, 12_720]]);
    assert.equal(db.getCurrentPartyBalance(partyId), 12_720);
    const row = db.listCustomerBalances({ asOfDate: "2026-12-31" }).rows.find((entry) => entry.partyId === partyId);
    assert.deepEqual([row?.balance, row?.totalSales, row?.lastVoucherDate], [12_720, 12_720, "2026-12-18"]);
    // From a later date the bill is in the opening balance.
    assert.equal(db.getCustomerLedgerWithCash(partyId, { fromDate: "2026-12-19" }).openingBalance, 12_720);

    db.cancelShowroomBill({ billId: bill.id, reason: "wrong party", cancelledBy: "showroom" });
    assert.equal(db.getCurrentPartyBalance(partyId), 0);
    assert.equal(db.getCustomerLedgerWithCash(partyId).entries.length, 0);
  });
});

test("over its credit limit the showroom saves nothing: no bill, no cartons taken; an edit that goes over is refused too", async () => {
  await withFixture((fixture) => {
    const { db, partyId } = fixture;
    db.updateParty(partyId, { showroomAllowed: true });
    const before = shown(db);
    // Rs 20,000 limit: 8 cartons come to Rs 25,440.
    assert.throws(() => sellTo(fixture, 8), /over its credit limit by Rs 5,440/);
    assert.equal(shown(db), before);
    assert.equal(db.listShowroomBills({}).total, 0);

    const bill = sellTo(fixture, 6); // Rs 19,080: within.
    assert.throws(() => db.editShowroomBill({ billId: bill.id, billLessPerPairPaisa: 0, editedBy: "showroom",
      lines: [{ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: 60_000, lessPerPairPaisa: 0 }] }), /credit limit/); // Rs 21,600
    assert.equal(db.getShowroomBill(bill.id).netPaisa, 36 * 53_000);
  });
});
