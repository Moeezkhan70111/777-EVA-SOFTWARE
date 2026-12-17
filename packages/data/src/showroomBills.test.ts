import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AddMachineUseCase, InMemoryEventBus } from "@erp/application";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { cartonStockEventPayloadOf, cartonStockEventWire, readCartonStockEventPayload } from "./database/cartonStock.js";

// THE SHOWROOM'S GATEPASS AND CASH BILL ON ONE COMPUTER (owner, 17 Dec 2026: "gatepass -> bill"; docs/65 phase 4
// step 4.2), against a real database: the gatepass takes the cartons out of the showroom, never below zero, once per
// Save; the bill prices the gatepass's lines at the Product List's rate less one less per pair, in paisa, and moves
// no stock; a bill cancelled leaves the gatepass to bill again; a gatepass is cancelled, its cartons back, only unbilled.

const STORE = "factory-777";
const idGen = { nextId: () => crypto.randomUUID() };

interface Fixture {
  readonly db: SqliteDatabase;
  readonly skuId: string;
}

async function withFixture(run: (fixture: Fixture) => void | Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-showroom-bill-"));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "erp.db"), schemaPath: path.resolve(process.cwd(), "src/local-schema.sql") });
  db.setNumberBlock(1, "test");
  db.ensureOperationalContext({
    factoryId: STORE, factoryCode: "F777", factoryName: "777", workstationId: "ws-1", workstationCode: "WS1", workstationName: "1",
    deviceId: "dev-1", deviceName: "1", appVersion: "1.0.0",
  });
  db.createProduct({ article: "SK6", size: "7/10", sellingPrice: 550, machineRate: 70, packingRate: 30, colors: ["RED", "BLUE"], createdBy: "owner" } as never);
  const skuId = (db.db.prepare("SELECT id FROM article_sizes WHERE article = 'SK6'").get() as { id: string }).id;
  const contractor = db.createParty({ partyName: "ASLAM", partyType: "CONTRACTOR", city: "Lahore", mobileNumber: "0300-1111111", status: "ACTIVE" });
  const packer = db.createParty({ partyName: "BABAR", partyType: "CONTRACTOR", city: "Lahore", mobileNumber: "0300-2222222", status: "ACTIVE" });
  const deps = { txManager: db, repo: db, eventPublisher: new InMemoryEventBus(), idGenerator: idGen };
  const machineId = (await new AddMachineUseCase(deps).execute({ name: "Machine 1", contractorPartyId: contractor, packingContractorPartyId: packer, actor: "admin" })).machineId ?? "";
  for (const [color, dozens] of [["RED", "10"], ["BLUE", "5"]]) {
    db.recordManualProduction({ requestId: crypto.randomUUID(), machineId, articleSizeId: skuId, color, dozens, storeLocationId: STORE, createdBy: "aslam" });
  }
  // 10 RED and 6 BLUE cartons reach the showroom.
  const sent = db.sendStockTransfer({
    requestId: crypto.randomUUID(), direction: "TO_SHOWROOM", businessDate: "2026-12-17", sentBy: "owner", storeLocationId: STORE,
    lines: [{ articleSizeId: skuId, color: "RED", cartons: 10 }, { articleSizeId: skuId, color: "BLUE", cartons: 6 }],
  }).transfer;
  db.receiveStockTransfer({ transferId: sent.id, revision: 1, receivedBy: "showroom", storeLocationId: STORE, counts: sent.lines.map((line) => ({ lineId: line.id, cartons: line.cartonsSent })) });
  try {
    await run({ db, skuId });
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const at = (db: SqliteDatabase, place: string): number =>
  Number((db.db.prepare("SELECT COALESCE(SUM(quantity_on_hand), 0) AS n FROM stock_projection_by_location WHERE location_type = ?").get(place) as { n: number }).n);

const variantOf = (fixture: Fixture, color: string): string =>
  (fixture.db.db.prepare("SELECT id FROM product_variants WHERE article = 'SK6' AND color = ?").get(color) as { id: string }).id;

const issue = (fixture: Fixture, lines: Array<[string, number]>, requestId: string = crypto.randomUUID()) =>
  fixture.db.saveShowroomGatepass({
    requestId, businessDate: "2026-12-17", createdBy: "showroom", customerName: "  Walk-in  ",
    lines: lines.map(([color, cartons]) => ({ productVariantId: variantOf(fixture, color), cartons })),
  });

/** The factory bill's shape: one line for SK6 7/10, every carton of the gatepass, at a rate less a less per pair. */
const bill = (fixture: Fixture, gatepassId: string, lessPerPairPaisa = 0, requestId: string = crypto.randomUUID(), pairRatePaisa = 55_000) => {
  const gatepass = fixture.db.getShowroomGatepass(gatepassId);
  const cartons = gatepass.lines.reduce((sum, line) => sum + line.cartons, 0);
  return fixture.db.saveShowroomBill({
    requestId, gatepassId, businessDate: "2026-12-17", createdBy: "showroom",
    lines: [{ productVariantId: gatepass.lines[0]?.productVariantId ?? "", priceType: "NORMAL", cartons, pairRatePaisa, lessPerPairPaisa }],
  });
};

test("a gatepass takes its cartons out of the showroom, and its bill prices them at the rate less the less", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    assert.equal(at(db, "SHOWROOM"), 16);
    const { gatepass } = issue(fixture, [["RED", 4], ["BLUE", 2]]);
    assert.equal(gatepass.code, "SHRMGP-0000001");
    assert.equal(gatepass.status, "OPEN");
    assert.equal(gatepass.customerName, "Walk-in");
    assert.equal(at(db, "SHOWROOM"), 10);
    const saved = bill(fixture, gatepass.id, 2_000).bill;
    assert.equal(saved.code, "SHRMBILL-00001");
    assert.equal(saved.gatepassCode, "SHRMGP-0000001");
    assert.equal(saved.customerName, "Walk-in");
    // One line for SK6 7/10, as a factory bill: 6 cartons = 36 pairs at Rs 550 less Rs 20.
    assert.deepEqual(saved.lines.map((line) => [line.article, line.size, line.cartons, line.pairRatePaisa, line.lessPerPairPaisa, line.amountPaisa, line.netPaisa]),
      [["SK6", "7/10", 6, 55_000, 2_000, 36 * 55_000, 36 * 53_000]]);
    assert.equal(saved.totalPairs, 36);
    assert.equal(saved.grossPaisa, 36 * 55_000);
    assert.equal(saved.lessPaisa, 36 * 2_000);
    assert.equal(saved.netPaisa, 36 * 53_000);
    assert.deepEqual(gatepass.lines.map((line) => [line.color, line.storeQuantityAtCreation]), [["RED", 10], ["BLUE", 6]]);
    assert.equal(at(db, "SHOWROOM"), 10, "a bill moves no stock");
    assert.equal(at(db, "WAREHOUSE"), 14, "the factory's store is untouched");
    assert.equal(db.getShowroomGatepass(gatepass.id).status, "BILLED");
    assert.equal(db.getShowroomGatepass(gatepass.id).billCode, "SHRMBILL-00001");
  });
});

test("a Save pressed twice saves one gatepass and one bill, and takes the cartons once", async () => {
  await withFixture((fixture) => {
    const id = crypto.randomUUID();
    const { gatepass } = issue(fixture, [["RED", 4]], id);
    assert.equal(issue(fixture, [["RED", 4]], id).duplicate, true);
    assert.equal(at(fixture.db, "SHOWROOM"), 12);
    const billId = crypto.randomUUID();
    bill(fixture, gatepass.id, 0, billId);
    assert.equal(bill(fixture, gatepass.id, 0, billId).duplicate, true);
    assert.equal(fixture.db.listShowroomGatepasses({}).total, 1);
    assert.equal(fixture.db.listShowroomBills({}).total, 1);
  });
});

test("the showroom never gives out more than it holds, nor one colour twice; a gatepass is billed once: nothing is written", async () => {
  await withFixture((fixture) => {
    assert.throws(() => issue(fixture, [["RED", 11]]), /does not hold enough/);
    assert.throws(() => issue(fixture, [["RED", 1], ["RED", 1]]), /twice/);
    assert.throws(() => issue(fixture, []), /at least one line/);
    assert.equal(at(fixture.db, "SHOWROOM"), 16);
    assert.equal(fixture.db.listShowroomGatepasses({}).total, 0);
    const { gatepass } = issue(fixture, [["RED", 1]]);
    assert.throws(() => bill(fixture, gatepass.id, 55_001), /more than/);
    bill(fixture, gatepass.id);
    assert.throws(() => bill(fixture, gatepass.id), /already billed/);
    assert.equal(fixture.db.listShowroomBills({}).total, 1);
  });
});

test("a bill carries exactly what its gatepass took, at a rate, and a B-TYPE line no less: nothing is written otherwise", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const { gatepass } = issue(fixture, [["RED", 4], ["BLUE", 2]]);
    const line = { productVariantId: gatepass.lines[0]!.productVariantId, priceType: "NORMAL", cartons: 6, pairRatePaisa: 55_000, lessPerPairPaisa: 0 };
    const save = (lines: unknown[]) => () => db.saveShowroomBill({ requestId: crypto.randomUUID(), gatepassId: gatepass.id, businessDate: "2026-12-17", createdBy: "showroom", lines: lines as never });
    assert.throws(save([{ ...line, cartons: 4 }]), /must carry what SHRMGP-0000001 took/);
    assert.throws(save([line, line]), /twice/);
    assert.throws(save([{ ...line, pairRatePaisa: 0 }]), /rate/);
    assert.throws(save([{ ...line, priceType: "B_TYPE", lessPerPairPaisa: 100 }]), /no less/);
    assert.throws(save([]), /no lines/);
    assert.equal(db.listShowroomBills({}).total, 0);
    assert.equal(save([{ ...line, priceType: "B_TYPE", pairRatePaisa: 40_000 }])().bill.netPaisa, 36 * 40_000);
  });
});

test("a bill cancelled leaves the cartons out and the gatepass ready to bill again", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const { gatepass } = issue(fixture, [["RED", 4], ["BLUE", 2]]);
    const first = bill(fixture, gatepass.id).bill;
    assert.throws(() => db.cancelShowroomBill({ billId: first.id, reason: " ", cancelledBy: "showroom" }), /reason/);
    const cancelled = db.cancelShowroomBill({ billId: first.id, reason: "wrong less", cancelledBy: "showroom" });
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.cancelReason, "wrong less");
    assert.equal(at(db, "SHOWROOM"), 10);
    assert.equal(db.getShowroomGatepass(gatepass.id).status, "OPEN");
    assert.equal(db.listShowroomGatepasses({ openOnly: true }).total, 1);
    assert.equal(bill(fixture, gatepass.id, 1_000).bill.code, "SHRMBILL-00002");
    assert.throws(() => db.cancelShowroomBill({ billId: first.id, reason: "again", cancelledBy: "showroom" }), /already cancelled/);
  });
});

test("a gatepass is cancelled only unbilled: every carton back, once", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const { gatepass } = issue(fixture, [["RED", 4], ["BLUE", 2]]);
    const saved = bill(fixture, gatepass.id).bill;
    assert.throws(() => db.cancelShowroomGatepass({ gatepassId: gatepass.id, reason: "returned", cancelledBy: "showroom" }), /Cancel the bill first/);
    db.cancelShowroomBill({ billId: saved.id, reason: "returned", cancelledBy: "showroom" });
    const cancelled = db.cancelShowroomGatepass({ gatepassId: gatepass.id, reason: "returned", cancelledBy: "showroom" });
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(at(db, "SHOWROOM"), 16);
    assert.throws(() => db.cancelShowroomGatepass({ gatepassId: gatepass.id, reason: "again", cancelledBy: "showroom" }), /already cancelled/);
    assert.throws(() => bill(fixture, gatepass.id), /cancelled/);
    assert.equal(at(db, "SHOWROOM"), 16);
  });
});

test("the database refuses a showroom gatepass movement anywhere but the showroom, or naming no gatepass", async () => {
  await withFixture((fixture) => {
    const variant = (fixture.db.db.prepare("SELECT id FROM product_variants WHERE color = 'RED'").get() as { id: string }).id;
    const insert = (location: string, gatepassId: string | null) => () => fixture.db.db
      .prepare(`INSERT INTO carton_stock_events (id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_at, showroom_gatepass_id, showroom_gatepass_line_id)
                VALUES (?, ?, 'SHOWROOM_GATEPASS_ISSUE', 1, -1, ?, ?, '2026-12-17T00:00:00Z', ?, ?)`)
      .run(crypto.randomUUID(), variant, location, location, gatepassId, gatepassId);
    assert.throws(insert("WAREHOUSE", "g-1"), /CHECK/);
    assert.throws(insert("SHOWROOM", null), /CHECK/);
  });
});

test("a gatepass, its bill and its movements travel under the showroom's lease, and each movement reads back from the wire", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const { gatepass } = issue(fixture, [["RED", 2]]);
    db.cancelShowroomGatepass({ gatepassId: gatepass.id, reason: "wrong colour", cancelledBy: "showroom" });
    const second = issue(fixture, [["BLUE", 2]]).gatepass;
    const saved = bill(fixture, second.id).bill;
    const rows = db.db.prepare("SELECT * FROM carton_stock_events WHERE showroom_gatepass_id = ?").all(gatepass.id) as Array<Record<string, unknown>>;
    assert.deepEqual(rows.map((row) => row.event_type).sort(), ["SHOWROOM_GATEPASS_CANCEL", "SHOWROOM_GATEPASS_ISSUE"]);
    for (const row of rows) {
      const payload = cartonStockEventPayloadOf(row);
      assert.ok(payload, `${String(row.event_type)} reads`);
      assert.deepEqual(payload.showroomGatepass, { gatepassId: gatepass.id, lineId: gatepass.lines[0]!.id });
      assert.deepEqual(readCartonStockEventPayload(cartonStockEventWire(payload)), payload, "the wire reads back the same");
    }
    const marks = db.db
      .prepare("SELECT DISTINCT d.aggregate_type AS type FROM sync_dirty_records d JOIN carton_stock_events e ON e.id = d.record_id WHERE e.showroom_gatepass_id = ?")
      .all(gatepass.id) as Array<{ type: string }>;
    assert.deepEqual(marks.map((row) => row.type), ["SHOWROOM_STOCK_EVENT"]);
    const kind = (id: string) => (db.db.prepare("SELECT aggregate_type AS type FROM sync_dirty_records WHERE record_id = ?").all(id) as Array<{ type: string }>).map((row) => row.type);
    assert.deepEqual(kind(gatepass.id), ["SHOWROOM_GATEPASS"]);
    assert.deepEqual(kind(saved.id), ["SHOWROOM_BILL"]);
  });
});

test("a showroom gatepass movement elsewhere than the showroom, or naming a transfer, never reads from the wire", async () => {
  await withFixture((fixture) => {
    const { gatepass } = issue(fixture, [["RED", 2]]);
    const row = fixture.db.db.prepare("SELECT * FROM carton_stock_events WHERE showroom_gatepass_id = ?").get(gatepass.id) as Record<string, unknown>;
    const wire = cartonStockEventWire(cartonStockEventPayloadOf(row)!);
    assert.equal(readCartonStockEventPayload({ ...wire, locationType: "WAREHOUSE" }), null);
    assert.equal(readCartonStockEventPayload({ ...wire, showroomGatepassLineId: null }), null);
    assert.equal(readCartonStockEventPayload({ ...wire, transferId: "t-1" }), null);
  });
});

test("the showroom's worth is what it holds at the Product List's rate, an article and size without one counted apart", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    db.db.prepare("UPDATE article_sizes SET selling_price_paisa = 55000 WHERE id = ?").run(fixture.skuId);
    assert.deepEqual(db.showroomWorth(), { worthPaisa: 16 * 6 * 55_000, cartons: 16, unpricedCartons: 0 });
    issue(fixture, [["RED", 4]]);
    assert.deepEqual(db.showroomWorth(), { worthPaisa: 12 * 6 * 55_000, cartons: 12, unpricedCartons: 0 });
    db.db.prepare("UPDATE article_sizes SET selling_price_paisa = NULL WHERE id = ?").run(fixture.skuId);
    assert.deepEqual(db.showroomWorth(), { worthPaisa: 0, cartons: 12, unpricedCartons: 12 });
  });
});
