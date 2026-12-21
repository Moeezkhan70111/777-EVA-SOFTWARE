import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AddMachineUseCase, InMemoryEventBus } from "@erp/application";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { cartonStockEventPayloadOf, cartonStockEventWire, readCartonStockEventPayload } from "./database/cartonStock.js";

// THE SHOWROOM'S CASH CUSTOMER BILL ON ONE COMPUTER (owner, 17 Dec 2026; docs/65 phase 4 step 4.2), against a real
// database: saving the bill takes each colour's cartons out of the showroom, never below zero, once per Save; the bill
// is one line per article and size, its cartons the colours' sum, at a rate less each line's own less, in paisa; a
// cancelled bill puts every carton back, once.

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

type Picks = Array<[string, number]>;
const RATE = 55_000;

/** A bill for SK6 7/10 in the colours given: one line, at Rs 550 less the less given, unless lines are given. */
const sell = (fixture: Fixture, picks: Picks, less = 0, requestId: string = crypto.randomUUID(), lines?: unknown[]) =>
  fixture.db.saveShowroomBill({
    requestId, businessDate: "2026-12-17", createdBy: "showroom", customerName: "  Ali  ", billLessPerPairPaisa: less,
    items: picks.map(([color, cartons]) => ({ productVariantId: variantOf(fixture, color), cartons })),
    lines: (lines ?? [{ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: RATE, lessPerPairPaisa: less }]) as never,
  });

test("a bill takes each colour's cartons out of the showroom, and shows one line per article and size at the rate less the less", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const before = at(db, "SHOWROOM");
    const { bill, duplicate } = sell(fixture, [["RED", 4], ["BLUE", 2]], 2_000);
    assert.equal(duplicate, false);
    assert.equal(bill.code, "SHRMBILL-00001");
    assert.equal(bill.customerName, "Ali");
    assert.equal(at(db, "SHOWROOM"), before - 6);
    // One line, the colours folded in: 6 cartons = 36 pairs at Rs 550 less Rs 20.
    assert.deepEqual(bill.lines.map((line) => [line.article, line.size, line.cartons, line.pairRatePaisa, line.lessPerPairPaisa, line.amountPaisa, line.netPaisa]),
      [["SK6", "7/10", 6, RATE, 2_000, 36 * RATE, 36 * 53_000]]);
    assert.deepEqual(bill.items.map((item) => [item.color, item.cartons, item.lineId]), [["RED", 4, bill.lines[0]!.id], ["BLUE", 2, bill.lines[0]!.id]]);
    assert.deepEqual([bill.totalCartons, bill.totalPairs, bill.grossPaisa, bill.lessPaisa, bill.netPaisa, bill.billLessPerPairPaisa],
      [6, 36, 36 * RATE, 36 * 2_000, 36 * 53_000, 2_000]);
  });
});

test("a Save pressed twice saves one bill and takes the cartons once", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const requestId = crypto.randomUUID();
    const before = at(db, "SHOWROOM");
    sell(fixture, [["RED", 4]], 0, requestId);
    assert.equal(sell(fixture, [["RED", 4]], 0, requestId).duplicate, true);
    assert.equal(at(db, "SHOWROOM"), before - 4);
    assert.equal(db.listShowroomBills({}).total, 1);
  });
});

test("the showroom never sells more than it holds, nor a colour twice, nor an unpriced size: nothing is written", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const before = at(db, "SHOWROOM");
    assert.throws(() => sell(fixture, [["RED", 4], ["BLUE", 7]]), /does not hold enough SK6 7\/10 BLUE/);
    assert.throws(() => sell(fixture, [["RED", 2], ["RED", 2]]), /twice/);
    assert.throws(() => sell(fixture, [["RED", 2]], 0, undefined, []), /no price/);
    assert.throws(() => sell(fixture, [["RED", 2]], 0, undefined, [{ article: "SK9", size: "1/3", priceType: "NORMAL", pairRatePaisa: RATE, lessPerPairPaisa: 0 }]), /no colour picked/);
    assert.throws(() => sell(fixture, [["RED", 2]], 0, undefined, [{ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: 0, lessPerPairPaisa: 0 }]), /rate/);
    assert.throws(() => sell(fixture, [["RED", 2]], 100, undefined, [{ article: "SK6", size: "7/10", priceType: "B_TYPE", pairRatePaisa: RATE, lessPerPairPaisa: 100 }]), /no less/);
    assert.throws(() => sell(fixture, [["RED", 2]], 60_000, undefined, [{ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: RATE, lessPerPairPaisa: 60_000 }]), /more than the rate/);
    assert.throws(() => sell(fixture, []), /at least one/);
    assert.throws(() => fixture.db.saveShowroomBill({ requestId: crypto.randomUUID(), businessDate: "2026-12-17", createdBy: "showroom", customerName: "   ",
      billLessPerPairPaisa: 0, items: [], lines: [] }), /customer's name/);
    assert.equal(at(db, "SHOWROOM"), before);
    assert.equal(db.listShowroomBills({}).total, 0);
  });
});

test("each line keeps its own less, whatever the bill's less was", async () => {
  await withFixture((fixture) => {
    const { bill } = sell(fixture, [["RED", 2], ["BLUE", 2]], 2_000, undefined, [
      { article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: RATE, lessPerPairPaisa: 3_500 },
    ]);
    assert.equal(bill.billLessPerPairPaisa, 2_000);
    assert.equal(bill.lines[0]!.lessPerPairPaisa, 3_500);
    // The less per pair a bill shows is what its lines carry, not the figure typed for the whole bill.
    assert.deepEqual([bill.lessPerPairLowPaisa, bill.lessPerPairHighPaisa], [3_500, 3_500]);
    assert.equal(bill.netPaisa, 24 * (RATE - 3_500));
  });
});

test("an edit reprices a saved bill, its less and who it is for, and never moves a carton; a cancelled bill is not edited", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const { bill } = sell(fixture, [["RED", 4], ["BLUE", 2]], 0);
    const held = at(db, "SHOWROOM");
    const line = (over: Record<string, unknown> = {}) => ({ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: RATE, lessPerPairPaisa: 2_000, ...over });
    const edited = db.editShowroomBill({ billId: bill.id, billLessPerPairPaisa: 2_000, customerName: "Bilal", bookNo: "7", lines: [line()], editedBy: "showroom" });
    assert.deepEqual([edited.billLessPerPairPaisa, edited.lessPaisa, edited.netPaisa, edited.customerName, edited.bookNo, edited.editCount, edited.editedBy],
      [2_000, 36 * 2_000, 36 * 53_000, "Bilal", "7", 1, "showroom"]);
    assert.equal(edited.lines[0]!.lessPerPairPaisa, 2_000);
    assert.deepEqual(edited.items.map((item) => [item.color, item.cartons]), [["RED", 4], ["BLUE", 2]]);
    assert.equal(at(db, "SHOWROOM"), held);
    assert.throws(() => db.editShowroomBill({ billId: bill.id, billLessPerPairPaisa: 0, customerName: "", lines: [line()], editedBy: "showroom" }), /customer's name/);
    assert.throws(() => db.editShowroomBill({ billId: bill.id, billLessPerPairPaisa: 0, customerName: "Bilal", lines: [], editedBy: "showroom" }), /no price/);
    assert.throws(() => db.editShowroomBill({ billId: bill.id, billLessPerPairPaisa: 0, customerName: "Bilal", lines: [line(), line({ size: "4/6" })], editedBy: "showroom" }), /no colour picked/);
    assert.throws(() => db.editShowroomBill({ billId: bill.id, billLessPerPairPaisa: 0, customerName: "Bilal", lines: [line({ lessPerPairPaisa: RATE + 1 })], editedBy: "showroom" }), /less|B-TYPE|more than|rate/i);
    assert.throws(() => db.editShowroomBill({ billId: bill.id, billLessPerPairPaisa: 0, customerName: "Bilal", lines: [line({ priceType: "B_TYPE" })], editedBy: "showroom" }), /less|B-TYPE|more than|rate/i);
    assert.equal(db.getShowroomBill(bill.id).editCount, 1);
    db.cancelShowroomBill({ billId: bill.id, reason: "wrong", cancelledBy: "showroom" });
    assert.throws(() => db.editShowroomBill({ billId: bill.id, billLessPerPairPaisa: 0, customerName: "Bilal", lines: [line()], editedBy: "showroom" }), /cancelled/);
  });
});

test("the list finds bills by number, customer or phone and by date, and sums only the saved ones", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const first = sell(fixture, [["RED", 2]], 0).bill;
    const second = sell(fixture, [["BLUE", 2]], 2_000).bill;
    db.cancelShowroomBill({ billId: first.id, reason: "wrong", cancelledBy: "showroom" });
    const all = db.listShowroomBills({});
    assert.deepEqual(all.bills.map((bill) => bill.billNumber), [2, 1]);
    assert.deepEqual(all.bills.map((bill) => [bill.lessPerPairLowPaisa, bill.lessPerPairHighPaisa]), [[2_000, 2_000], [0, 0]]);
    assert.deepEqual(all.totals, { bills: 1, pairs: 12, grossPaisa: second.grossPaisa, lessPaisa: second.lessPaisa, netPaisa: second.netPaisa, receivedPaisa: 0, pendingPaisa: 0, duePaisa: second.netPaisa, onAccountPaisa: 0 });
    assert.deepEqual(db.listShowroomBills({ search: "SHRMBILL-00002" }).bills.map((bill) => bill.billNumber), [2]);
    assert.deepEqual(db.listShowroomBills({ search: "ali" }).total, 2);
    assert.equal(db.listShowroomBills({ search: "nobody" }).total, 0);
    assert.equal(db.listShowroomBills({ from: "2026-12-18" }).total, 0);
    assert.equal(db.listShowroomBills({ from: "2026-12-17", to: "2026-12-17" }).total, 2);
    // Each day on a page is summed over the whole list, even past the page: a page of one still sums both bills' day.
    assert.deepEqual(db.listShowroomBills({ pageSize: 1 }).days, [{ date: "2026-12-17", bills: 1, pairs: 12, grossPaisa: second.grossPaisa, lessPaisa: second.lessPaisa, netPaisa: second.netPaisa, receivedPaisa: 0, pendingPaisa: 0, duePaisa: second.netPaisa, onAccountPaisa: 0 }]);
  });
});

test("a cancelled bill puts every carton back, once, and stays with its reason", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const before = at(db, "SHOWROOM");
    const { bill } = sell(fixture, [["RED", 4], ["BLUE", 2]]);
    assert.throws(() => db.cancelShowroomBill({ billId: bill.id, reason: " ", cancelledBy: "showroom" }), /reason/);
    const cancelled = db.cancelShowroomBill({ billId: bill.id, reason: "customer left", cancelledBy: "showroom" });
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.cancelReason, "customer left");
    assert.equal(at(db, "SHOWROOM"), before);
    assert.throws(() => db.cancelShowroomBill({ billId: bill.id, reason: "again", cancelledBy: "showroom" }), /already cancelled/);
    assert.equal(at(db, "SHOWROOM"), before);
    assert.equal(db.getShowroomBillByNumber(1)?.code, "SHRMBILL-00001");
    assert.equal(db.getShowroomBillByNumber(2), null);
  });
});

test("the database refuses a showroom sale anywhere but the showroom, or naming no bill", async () => {
  await withFixture((fixture) => {
    const variant = variantOf(fixture, "RED");
    const insert = (location: string, billId: string | null) => () => fixture.db.db
      .prepare(`INSERT INTO carton_stock_events (id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_at, showroom_bill_id, showroom_bill_item_id)
                VALUES (?, ?, 'SHOWROOM_SALE', 1, -1, ?, ?, '2026-12-17T00:00:00Z', ?, ?)`)
      .run(crypto.randomUUID(), variant, location, location, billId, billId);
    assert.throws(insert("WAREHOUSE", "b-1"), /CHECK/);
    assert.throws(insert("SHOWROOM", null), /CHECK/);
  });
});

test("a bill and its movements travel under the showroom's lease, and each movement reads back from the wire", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const { bill } = sell(fixture, [["RED", 2]]);
    db.cancelShowroomBill({ billId: bill.id, reason: "wrong colour", cancelledBy: "showroom" });
    const rows = db.db.prepare("SELECT * FROM carton_stock_events WHERE showroom_bill_id = ?").all(bill.id) as Array<Record<string, unknown>>;
    assert.deepEqual(rows.map((row) => row.event_type).sort(), ["SHOWROOM_SALE", "SHOWROOM_SALE_CANCEL"]);
    for (const row of rows) {
      const payload = cartonStockEventPayloadOf(row);
      assert.ok(payload, `${String(row.event_type)} reads`);
      assert.deepEqual(payload.showroomSale, { billId: bill.id, itemId: bill.items[0]!.id });
      assert.deepEqual(readCartonStockEventPayload(cartonStockEventWire(payload)), payload, "the wire reads back the same");
    }
    const marks = db.db
      .prepare("SELECT DISTINCT d.aggregate_type AS type FROM sync_dirty_records d JOIN carton_stock_events e ON e.id = d.record_id WHERE e.showroom_bill_id = ?")
      .all(bill.id) as Array<{ type: string }>;
    assert.deepEqual(marks.map((row) => row.type), ["SHOWROOM_STOCK_EVENT"]);
    const kind = (id: string) => (db.db.prepare("SELECT aggregate_type AS type FROM sync_dirty_records WHERE record_id = ?").all(id) as Array<{ type: string }>).map((row) => row.type);
    assert.deepEqual(kind(bill.id), ["SHOWROOM_BILL"]);
  });
});

test("a showroom sale movement elsewhere than the showroom, or naming a transfer, never reads from the wire", async () => {
  await withFixture((fixture) => {
    const { bill } = sell(fixture, [["RED", 2]]);
    const row = fixture.db.db.prepare("SELECT * FROM carton_stock_events WHERE showroom_bill_id = ?").get(bill.id) as Record<string, unknown>;
    const wire = cartonStockEventWire(cartonStockEventPayloadOf(row)!);
    assert.equal(readCartonStockEventPayload({ ...wire, locationType: "WAREHOUSE" }), null);
    assert.equal(readCartonStockEventPayload({ ...wire, showroomBillItemId: null }), null);
    assert.equal(readCartonStockEventPayload({ ...wire, transferId: "t-1" }), null);
  });
});

test("the showroom's worth is what it holds at the Product List's rate, an article and size without one counted apart", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    db.db.prepare("UPDATE article_sizes SET selling_price_paisa = 55000 WHERE id = ?").run(fixture.skuId);
    assert.deepEqual(db.showroomWorth(), { worthPaisa: 16 * 6 * 55_000, cartons: 16, unpricedCartons: 0 });
    sell(fixture, [["RED", 4]]);
    assert.deepEqual(db.showroomWorth(), { worthPaisa: 12 * 6 * 55_000, cartons: 12, unpricedCartons: 0 });
    db.db.prepare("UPDATE article_sizes SET selling_price_paisa = NULL WHERE id = ?").run(fixture.skuId);
    assert.deepEqual(db.showroomWorth(), { worthPaisa: 0, cartons: 12, unpricedCartons: 12 });
  });
});

// PAYMENTS AND THE DAY CLOSED (owner, 17-18 Dec 2026): any method, split, part paid and settled later; cash over the net
// is change; online money is not paid until confirmed, at the showroom or on PC1; a wrong payment is reversed; a press
// sent twice takes the money once; cancelling gives the money back; a closed day takes no more until an administrator
// reopens it.

const NET_4_RED = 24 * RATE;
const sellPaid = (fixture: Fixture, payments: unknown[]) =>
  fixture.db.saveShowroomBill({
    requestId: crypto.randomUUID(), businessDate: "2026-12-17", createdBy: "showroom", customerName: "Ali", billLessPerPairPaisa: 0,
    items: [{ productVariantId: variantOf(fixture, "RED"), cartons: 4 }],
    lines: [{ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: RATE, lessPerPairPaisa: 0 }],
    payments: payments as never,
  }).bill;
const receive = (fixture: Fixture, billId: string, payments: unknown[], requestId: string = crypto.randomUUID()) =>
  fixture.db.receiveShowroomPayment({ requestId, billId, receivedBy: "showroom", payments: payments as never });
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

test("part online, part cash: the cash over is change; online money waits, and is paid once confirmed at the factory", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const bill = sellPaid(fixture, [{ method: "BANK", amountPaisa: 1_000_000, details: { bankAccountTitle: "HBL 777" } }, { method: "CASH", amountPaisa: 500_000 }]);
    assert.deepEqual(bill.payments.map((payment) => [payment.method, payment.amountPaisa, payment.tenderedPaisa, payment.status]),
      [["BANK", 1_000_000, null, "UNCONFIRMED"], ["CASH", NET_4_RED - 1_000_000, 500_000, "CONFIRMED"]]);
    assert.deepEqual(bill.payments.map((payment) => payment.details), [{ bankAccountTitle: "HBL 777" }, {}]);
    assert.deepEqual([bill.paidPaisa, bill.unconfirmedPaisa, bill.duePaisa, bill.paidState], [NET_4_RED - 1_000_000, 1_000_000, 0, "AWAITING"]);
    assert.equal(db.listShowroomBills({ unconfirmed: true }).total, 1);
    // Both checks on means EITHER (owner, 21 Dec 2026): this bill owes nothing but waits online, so it still shows.
    assert.equal(db.listShowroomBills({ due: true }).total, 0);
    assert.equal(db.listShowroomBills({ due: true, unconfirmed: true }).total, 1);
    assert.deepEqual(db.listShowroomBills({}).bills[0]!.paidMethods, ["BANK", "CASH"]);
    const confirmed = db.confirmShowroomPayment({ paymentId: bill.payments[0]!.id, confirmedBy: "owner", site: "FACTORY" });
    assert.deepEqual([confirmed.paidPaisa, confirmed.unconfirmedPaisa, confirmed.paidState], [NET_4_RED, 0, "PAID"]);
    assert.deepEqual([confirmed.payments[0]!.confirmedBy, confirmed.payments[0]!.confirmedSite], ["owner", "FACTORY"]);
    assert.throws(() => db.confirmShowroomPayment({ paymentId: bill.payments[0]!.id, confirmedBy: "showroom", site: "SHOWROOM" }), /not waiting/);
    // PC1's confirmation travels under the accounts lease, never as the showroom's bill.
    const kinds = (db.db.prepare("SELECT aggregate_type AS type FROM sync_dirty_records WHERE record_id = ?").all(bill.payments[0]!.id) as Array<{ type: string }>).map((row) => row.type);
    assert.deepEqual(kinds, ["OFFICE_PAYMENT_CONFIRM"]);
    assert.equal(db.listShowroomBills({ unconfirmed: true }).total, 0);
  });
});

test("a cheque keeps its bank, number and date as the cash voucher does, and waits until it clears", async () => {
  await withFixture((fixture) => {
    const bill = sellPaid(fixture, [{ method: "CHEQUE", amountPaisa: 1_000_000, details: { bankAccountTitle: " MCB ", chequeNumber: "004512", chequeDate: "2026-12-20", referenceNo: "not a cheque detail" } }]);
    assert.deepEqual([bill.payments[0]!.status, bill.payments[0]!.needsConfirm, bill.payments[0]!.details],
      ["UNCONFIRMED", true, { bankAccountTitle: "MCB", chequeNumber: "004512", chequeDate: "2026-12-20" }]);
    assert.equal(bill.paidState, "PART_PAID");
    assert.throws(() => sellPaid(fixture, [{ method: "CHEQUE", amountPaisa: 100, details: { bankAccountTitle: "MCB" } }]), /cheque number/);
  });
});

test("the rest let go settles a bill: not paid money, not in the day's cash, and receiving it later works too", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const bill = sellPaid(fixture, [{ method: "CASH", amountPaisa: 500_000 }, { method: "REST", amountPaisa: NET_4_RED - 500_000 }]);
    assert.deepEqual([bill.paidState, bill.paidPaisa, bill.letGoPaisa, bill.duePaisa, bill.paidMethods], ["PAID", 500_000, NET_4_RED - 500_000, 0, ["CASH"]]);
    assert.equal(db.listShowroomBills({}).totals.receivedPaisa, 500_000);
    const later = receive(fixture, sellPaid(fixture, [{ method: "CARD", amountPaisa: 100_000 }]).id, [{ method: "REST", amountPaisa: NET_4_RED - 100_000 }]).bill;
    assert.deepEqual([later.paidState, later.letGoPaisa, later.duePaisa], ["PAID", NET_4_RED - 100_000, 0]);
  });
});

test("unpaid, then settled later, never past its net, and a press sent twice takes the money once", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const bill = sellPaid(fixture, []);
    assert.deepEqual([bill.paidState, bill.duePaisa], ["UNPAID", NET_4_RED]);
    assert.equal(db.listShowroomBills({ due: true }).total, 1);
    assert.throws(() => receive(fixture, bill.id, [{ method: "ONLINE", amountPaisa: 100 }]), /reference number/);
    assert.throws(() => receive(fixture, bill.id, [{ method: "CARD", amountPaisa: NET_4_RED + 1 }]), /more than the bill owes/);
    const requestId = crypto.randomUUID();
    const part = receive(fixture, bill.id, [{ method: "CARD", amountPaisa: 300_000 }], requestId);
    assert.equal(part.duplicate, false);
    const again = receive(fixture, bill.id, [{ method: "CARD", amountPaisa: 300_000 }], requestId);
    assert.deepEqual([again.duplicate, again.bill.payments.length, again.bill.duePaisa], [true, 1, NET_4_RED - 300_000]);
    const full = receive(fixture, bill.id, [{ method: "CASH", amountPaisa: NET_4_RED }]).bill;
    assert.deepEqual([full.paidState, full.duePaisa, full.payments.length], ["PAID", 0, 2]);
    assert.deepEqual([db.listShowroomBills({}).totals.receivedPaisa, db.listShowroomBills({}).totals.duePaisa], [NET_4_RED, 0]);
    assert.throws(() => receive(fixture, bill.id, [{ method: "CASH", amountPaisa: 100 }]), /owes nothing more/);
    assert.throws(() => db.editShowroomBill({ billId: bill.id, billLessPerPairPaisa: 1_000, customerName: "Bilal", editedBy: "owner",
      lines: [{ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: RATE, lessPerPairPaisa: 1_000 }] }), /Reverse a payment first/);
  });
});

test("a wrong payment is reversed with a reason: kept, no longer paid, money out that day", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const bill = sellPaid(fixture, [{ method: "CARD", amountPaisa: 500_000 }, { method: "ONLINE", amountPaisa: 100_000, details: { onlineFrom: "0300", referenceNo: "JC-1" } }]);
    assert.throws(() => db.reverseShowroomPayment({ paymentId: bill.payments[0]!.id, reason: " ", reversedBy: "showroom" }), /reason/);
    const reversed = db.reverseShowroomPayment({ paymentId: bill.payments[1]!.id, reason: "never arrived", reversedBy: "showroom" });
    assert.deepEqual([reversed.payments[1]!.status, reversed.payments[1]!.voidReason, reversed.unconfirmedPaisa, reversed.paidPaisa], ["REVERSED", "never arrived", 0, 500_000]);
    assert.equal(reversed.duePaisa, NET_4_RED - 500_000);
    assert.throws(() => db.reverseShowroomPayment({ paymentId: bill.payments[1]!.id, reason: "again", reversedBy: "showroom" }), /already/);
    assert.throws(() => db.confirmShowroomPayment({ paymentId: bill.payments[1]!.id, confirmedBy: "owner", site: "FACTORY" }), /not waiting/);
    const wallet = db.getShowroomDay(today()).methods.find((method) => method.method === "ONLINE")!;
    assert.deepEqual([wallet.receivedPaisa, wallet.refundedPaisa, wallet.netPaisa], [100_000, 100_000, 0]);
  });
});

test("the day: opening cash plus cash in less cash back; closed, it takes no money until an administrator reopens it", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    sellPaid(fixture, [{ method: "CASH", amountPaisa: NET_4_RED }]);
    const refunded = sellPaid(fixture, [{ method: "CASH", amountPaisa: 200_000 }, { method: "ONLINE", amountPaisa: 100_000, details: { onlineFrom: "0300", referenceNo: "JC-1" } }]);
    const cancelled = db.cancelShowroomBill({ billId: refunded.id, reason: "returned", cancelledBy: "owner" });
    assert.deepEqual(cancelled.payments.map((payment) => [payment.status, payment.voidReason]), [["REFUNDED", "Bill cancelled: returned"], ["REFUNDED", "Bill cancelled: returned"]]);
    assert.deepEqual([cancelled.paidPaisa, cancelled.duePaisa], [0, 0]);
    const day = db.getShowroomDay(today());
    const cash = day.methods.find((method) => method.method === "CASH")!;
    assert.deepEqual([cash.receivedPaisa, cash.refundedPaisa, day.salesCashPaisa], [NET_4_RED + 200_000, 200_000, NET_4_RED]);
    assert.equal(day.unconfirmedCount, 0, "a refunded online payment no longer waits");
    const closing = db.closeShowroomDay({ businessDate: today(), openingCashPaisa: 100_000, countedCashPaisa: NET_4_RED + 95_000, note: "short 50", closedBy: "owner" });
    assert.deepEqual([closing.expectedCashPaisa, closing.differencePaisa], [NET_4_RED + 100_000, -5_000]);
    assert.throws(() => db.closeShowroomDay({ businessDate: today(), openingCashPaisa: 0, countedCashPaisa: 0, closedBy: "owner" }), /already closed/);
    assert.throws(() => sellPaid(fixture, [{ method: "CASH", amountPaisa: 100 }]), /reopen/);
    const unpaid = sellPaid(fixture, []);
    assert.equal(unpaid.paidState, "UNPAID", "an unpaid bill may still be made after closing");
    assert.throws(() => db.reopenShowroomDay({ businessDate: today(), reason: "", reopenedBy: "owner" }), /reason/);
    const reopened = db.reopenShowroomDay({ businessDate: today(), reason: "late customer", reopenedBy: "owner" });
    assert.deepEqual([reopened.closing, reopened.reopened.length, reopened.reopened[0]!.reopenReason], [null, 1, "late customer"]);
    assert.equal(receive(fixture, unpaid.id, [{ method: "CASH", amountPaisa: NET_4_RED }]).bill.paidState, "PAID");
    const again = db.closeShowroomDay({ businessDate: today(), openingCashPaisa: 100_000, countedCashPaisa: 0, closedBy: "owner" });
    assert.equal(again.salesCashPaisa, NET_4_RED * 2);
  });
});
