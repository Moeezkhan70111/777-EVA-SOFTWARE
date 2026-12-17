import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AddMachineUseCase, InMemoryEventBus } from "@erp/application";
import { SqliteDatabase } from "./sqliteDatabase.js";
import type { StockTransfer } from "./database/stockTransfers.js";
import { cartonStockEventPayloadOf, cartonStockEventWire, readCartonStockEventPayload } from "./database/cartonStock.js";

// STOCK TRANSFER ON ONE COMPUTER (docs/65 phase 3, owner's rules 17 Dec 2026), against a real database:
// every carton is somewhere at every moment, a short waits in transit until it is settled, an extra is
// accepted and flagged, and a sent transfer may be edited or cancelled until it is received.

const STORE = "factory-777";
const idGen = { nextId: () => crypto.randomUUID() };

interface Fixture {
  readonly db: SqliteDatabase;
  readonly skuId: string;
}

async function withFixture(run: (fixture: Fixture) => void | Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-stock-transfer-"));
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
  // 20 RED cartons and 10 BLUE in the factory's store.
  for (const [color, dozens] of [["RED", "10"], ["BLUE", "5"]]) {
    db.recordManualProduction({ requestId: crypto.randomUUID(), machineId, articleSizeId: skuId, color, dozens, storeLocationId: STORE, createdBy: "aslam" });
  }
  try {
    await run({ db, skuId });
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** Cartons of every product at one place. */
const at = (db: SqliteDatabase, place: string): number =>
  Number((db.db.prepare("SELECT COALESCE(SUM(quantity_on_hand), 0) AS n FROM stock_projection_by_location WHERE location_type = ?").get(place) as { n: number }).n);
const everywhere = (db: SqliteDatabase) => ({ factory: at(db, "WAREHOUSE"), transit: at(db, "TRANSIT"), showroom: at(db, "SHOWROOM") });
const allPlaces = (db: SqliteDatabase): number =>
  Number((db.db.prepare("SELECT COALESCE(SUM(quantity_on_hand), 0) AS n FROM stock_projection_by_variant").get() as { n: number }).n);

const send = (fixture: Fixture, lines: Array<[string, number]>, direction = "TO_SHOWROOM"): StockTransfer =>
  fixture.db.sendStockTransfer({
    requestId: crypto.randomUUID(), direction, businessDate: "2026-12-17", sentBy: "owner", storeLocationId: STORE,
    lines: lines.map(([color, cartons]) => ({ articleSizeId: fixture.skuId, color, cartons })),
  }).transfer;

const receive = (fixture: Fixture, transfer: StockTransfer, cartons: number[]): StockTransfer =>
  fixture.db.receiveStockTransfer({
    transferId: transfer.id, revision: transfer.revision, receivedBy: "showroom", storeLocationId: STORE,
    counts: transfer.lines.map((line, index) => ({ lineId: line.id, cartons: cartons[index] ?? 0 })),
  });

test("sending moves cartons from the factory into transit, and the total of all places stays", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    assert.deepEqual(everywhere(db), { factory: 30, transit: 0, showroom: 0 });
    const transfer = send(fixture, [["RED", 12], ["BLUE", 4]]);
    assert.equal(transfer.code, "ST-000001");
    assert.equal(transfer.status, "SENT");
    assert.equal(transfer.cartonsSent, 16);
    assert.deepEqual(everywhere(db), { factory: 14, transit: 16, showroom: 0 });
    assert.equal(allPlaces(db), 30);
  });
});

test("receiving everything puts it in the showroom, and nothing is left in transit", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const received = receive(fixture, send(fixture, [["RED", 12]]), [12]);
    assert.equal(received.status, "RECEIVED");
    assert.deepEqual(everywhere(db), { factory: 18, transit: 0, showroom: 12 });
    assert.equal(received.shortOpen, 0);
    assert.equal(db.cartonStockMatrix({ view: "SHOWROOM" }).totalCartons, 12);
    assert.equal(db.cartonStockMatrix({ view: "FACTORY" }).totalCartons, 18);
  });
});

test("a short stays in transit until the owner settles it, three ways", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const transfer = receive(fixture, send(fixture, [["RED", 10], ["BLUE", 6]]), [7, 4]);
    assert.equal(transfer.shortOpen, 5);
    assert.deepEqual(everywhere(db), { factory: 14, transit: 5, showroom: 11 });

    const [red, blue] = transfer.lines;
    const late = db.settleStockTransferLine({ transferId: transfer.id, lineId: red!.id, settlement: "RECEIVED_LATE", settledBy: "owner" });
    assert.equal(late.shortOpen, 2);
    assert.equal(late.lines[0]!.settlement, "RECEIVED_LATE", "read back from the movements");
    assert.deepEqual(everywhere(db), { factory: 14, transit: 2, showroom: 14 });
    assert.throws(() => db.settleStockTransferLine({ transferId: transfer.id, lineId: red!.id, settlement: "WRITTEN_OFF", settledBy: "owner" }), /already settled/);

    db.settleStockTransferLine({ transferId: transfer.id, lineId: blue!.id, settlement: "BACK_TO_SENDER", settledBy: "owner" });
    assert.deepEqual(everywhere(db), { factory: 16, transit: 0, showroom: 14 });
    assert.equal(allPlaces(db), 30, "settled late or back, nothing was lost");
  });
});

test("a short written off leaves stock, and only then does the total go down", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const transfer = receive(fixture, send(fixture, [["RED", 10]]), [8]);
    db.settleStockTransferLine({ transferId: transfer.id, lineId: transfer.lines[0]!.id, settlement: "WRITTEN_OFF", settledBy: "owner" });
    assert.deepEqual(everywhere(db), { factory: 20, transit: 0, showroom: 8 });
    assert.equal(allPlaces(db), 28);
  });
});

test("an extra is accepted and flagged, and the factory does not go down for it", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const transfer = receive(fixture, send(fixture, [["RED", 10]]), [12]);
    assert.equal(transfer.extra, 2);
    assert.equal(transfer.lines[0]!.extra, 2);
    assert.deepEqual(everywhere(db), { factory: 20, transit: 0, showroom: 12 });
    assert.equal(allPlaces(db), 32);
    assert.throws(() => db.settleStockTransferLine({ transferId: transfer.id, lineId: transfer.lines[0]!.id, settlement: "WRITTEN_OFF", settledBy: "owner" }), /not short/);
  });
});

test("an edit puts back the old lines and sends the new ones; the old revision is kept", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const sent = send(fixture, [["RED", 12]]);
    const edited = db.editStockTransfer({
      transferId: sent.id, revision: 1, editedBy: "owner", storeLocationId: STORE,
      lines: [{ articleSizeId: fixture.skuId, color: "RED", cartons: 5 }, { articleSizeId: fixture.skuId, color: "BLUE", cartons: 3 }],
    });
    assert.equal(edited.revision, 2);
    assert.equal(edited.cartonsSent, 8);
    assert.deepEqual(everywhere(db), { factory: 22, transit: 8, showroom: 0 });
    const kept = db.db.prepare("SELECT COUNT(1) AS n FROM stock_transfer_lines WHERE transfer_id = ? AND revision = 1").get(sent.id) as { n: number };
    assert.equal(kept.n, 1, "the first revision's line is kept, not overwritten");
    assert.throws(() => db.editStockTransfer({ transferId: sent.id, revision: 1, editedBy: "owner", storeLocationId: STORE, lines: [] }), /changed since/);
  });
});

test("a cancel puts everything back; a received transfer can be neither edited nor cancelled", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const sent = send(fixture, [["RED", 12]]);
    assert.throws(() => db.cancelStockTransfer({ transferId: sent.id, revision: 1, reason: " ", cancelledBy: "owner" }), /reason/);
    const cancelled = db.cancelStockTransfer({ transferId: sent.id, revision: 1, reason: "wrong colour", cancelledBy: "owner" });
    assert.equal(cancelled.status, "CANCELLED");
    const steps = db.db.prepare("SELECT DISTINCT transfer_step AS step FROM carton_stock_events WHERE transfer_id = ? ORDER BY step").all(sent.id) as Array<{ step: string }>;
    assert.deepEqual(steps.map((row) => row.step), ["CANCEL", "SEND"], "a cancel is its own step, so every computer knows it");
    assert.deepEqual(everywhere(db), { factory: 30, transit: 0, showroom: 0 });
    assert.throws(() => receive(fixture, cancelled, [12]), /cancelled/);

    const received = receive(fixture, send(fixture, [["BLUE", 2]]), [2]);
    assert.throws(() => db.cancelStockTransfer({ transferId: received.id, revision: 1, reason: "late", cancelledBy: "owner" }), /received/);
    assert.throws(() => db.editStockTransfer({ transferId: received.id, revision: 1, editedBy: "owner", storeLocationId: STORE, lines: [{ articleSizeId: fixture.skuId, color: "RED", cartons: 1 }] }), /received/);
  });
});

test("the factory cannot send more than it holds, and a refused transfer changes nothing", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const events = () => Number((db.db.prepare("SELECT COUNT(1) AS n FROM carton_stock_events").get() as { n: number }).n);
    const before = events();
    assert.throws(() => send(fixture, [["RED", 5], ["BLUE", 11]]), /not enough cartons of SK6 7\/10 BLUE/);
    assert.throws(() => send(fixture, [["RED", 5], ["RED", 1]]), /entered twice/);
    assert.throws(() => send(fixture, [["RED", 0]]), /above zero/);
    assert.throws(() => send(fixture, [["RED", 1]], "SIDEWAYS"), /where the cartons are going/);
    assert.equal(events(), before);
    assert.deepEqual(everywhere(db), { factory: 30, transit: 0, showroom: 0 });
    assert.equal(db.listStockTransfers().total, 0, "no number was used up");
  });
});

test("every line is counted once before receiving, zero allowed for one that did not come", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const sent = send(fixture, [["RED", 4], ["BLUE", 2]]);
    const [red] = sent.lines;
    assert.throws(() => db.receiveStockTransfer({ transferId: sent.id, revision: 1, receivedBy: "s", storeLocationId: STORE, counts: [{ lineId: red!.id, cartons: 4 }] }), /Count every line/);
    assert.throws(() => db.receiveStockTransfer({ transferId: sent.id, revision: 1, receivedBy: "s", storeLocationId: STORE, counts: [{ lineId: red!.id, cartons: 4 }, { lineId: red!.id, cartons: 4 }] }), /once/);
    assert.throws(() => receive(fixture, sent, [0, 0]), /Nothing arrived/);
    const received = receive(fixture, sent, [4, 0]);
    assert.equal(received.shortOpen, 2);
    assert.equal(received.lines[1]!.cartonsReceived, 0, "a line that did not come is counted as 0");
    assert.equal(received.receivedBy, "showroom");
    assert.deepEqual(everywhere(db), { factory: 24, transit: 2, showroom: 4 });
  });
});

test("a return goes the other way: out of the showroom, and into the factory's store when received", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    receive(fixture, send(fixture, [["RED", 10]]), [10]);
    assert.throws(() => send(fixture, [["RED", 11]], "TO_FACTORY"), /not enough/);
    const back = receive(fixture, send(fixture, [["RED", 3]], "TO_FACTORY"), [3]);
    assert.equal(back.direction, "TO_FACTORY");
    assert.deepEqual(everywhere(db), { factory: 23, transit: 0, showroom: 7 });
    assert.equal(db.listStockTransfers({ status: "RECEIVED" }).total, 2);
  });
});

// docs/65 phase 4: a return's grid shows what the showroom holds under each box, the factory's what the store holds.
test("an article's figures are read from one place: the store by default, or the showroom", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    receive(fixture, send(fixture, [["RED", 8]]), [8]);
    const held = (place?: string) =>
      Object.fromEntries(db.cartonAdjustmentArticle("SK6", place).map((choice) => [choice.color, choice.inStore]));
    assert.deepEqual(held(), { RED: 12, BLUE: 10 });
    assert.deepEqual(held("SHOWROOM"), { RED: 8, BLUE: 0 });
  });
});

test("the database refuses a transfer movement that names no transfer, and a second receipt of a line", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const insert = (over: Record<string, unknown>) => {
      const row = { id: crypto.randomUUID(), event_type: "TRANSFER_IN", location_type: "SHOWROOM", transfer_id: "t", transfer_line_id: "l", transfer_step: "RECEIVE", ...over };
      db.db.prepare(
        `INSERT INTO carton_stock_events (id, product_variant_id, event_type, quantity, balance_delta, location_type, location_id, created_at, transfer_id, transfer_line_id, transfer_step, transfer_direction, transfer_revision)
         SELECT ?, id, ?, 1, 1, ?, 'SHOWROOM', '2026-12-17', ?, ?, ?, 'TO_SHOWROOM', 1 FROM product_variants LIMIT 1`
      ).run(row.id, row.event_type, row.location_type, row.transfer_id as string | null, row.transfer_line_id as string | null, row.transfer_step as string | null);
    };
    assert.throws(() => insert({ transfer_id: null }), /CHECK/);
    assert.throws(() => insert({ event_type: "MANUAL_PRODUCE" }), /CHECK/);
    insert({});
    assert.throws(() => insert({}), /UNIQUE/);
  });
});

test("a transfer's movements travel with their transfer, each marked under its one writer's lease", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    const sent = send(fixture, [["RED", 2]]);
    receive(fixture, sent, [2]);
    const rows = db.db.prepare("SELECT * FROM carton_stock_events WHERE transfer_id IS NOT NULL").all() as Array<Record<string, unknown>>;
    assert.equal(rows.length, 4);
    for (const row of rows) {
      const payload = cartonStockEventPayloadOf(row);
      assert.ok(payload, `${String(row.transfer_step)} ${String(row.location_type)} reads`);
      assert.deepEqual(readCartonStockEventPayload(cartonStockEventWire(payload)), payload, "the wire reads back the same");
      assert.equal(payload.transfer?.revision, 1);
    }
    const marks = db.db
      .prepare("SELECT d.aggregate_type AS type, e.transfer_step AS step FROM sync_dirty_records d JOIN carton_stock_events e ON e.id = d.record_id WHERE e.transfer_id IS NOT NULL ORDER BY step")
      .all() as Array<{ type: string; step: string }>;
    assert.deepEqual(
      marks.map((mark) => `${mark.step}:${mark.type}`),
      ["RECEIVE:SHOWROOM_STOCK_EVENT", "RECEIVE:SHOWROOM_STOCK_EVENT", "SEND:CARTON_STOCK_EVENT", "SEND:CARTON_STOCK_EVENT"]
    );
    const documents = db.db.prepare("SELECT aggregate_type AS type FROM sync_dirty_records WHERE record_id = ?").all(sent.id) as Array<{ type: string }>;
    assert.deepEqual(documents.map((row) => row.type), ["STOCK_TRANSFER"], "the factory's document");
  });
});

test("a return from the showroom is its own record, and a movement names its transfer or nothing", async () => {
  await withFixture((fixture) => {
    const { db } = fixture;
    receive(fixture, send(fixture, [["RED", 2]]), [2]);
    const back = send(fixture, [["RED", 1]], "TO_FACTORY");
    const documents = db.db.prepare("SELECT aggregate_type AS type FROM sync_dirty_records WHERE record_id = ?").all(back.id) as Array<{ type: string }>;
    assert.deepEqual(documents.map((row) => row.type), ["STOCK_RETURN"], "sent by the showroom, under its lease");
    const marks = db.db
      .prepare("SELECT DISTINCT d.aggregate_type AS type FROM sync_dirty_records d JOIN carton_stock_events e ON e.id = d.record_id WHERE e.transfer_id = ?")
      .all(back.id) as Array<{ type: string }>;
    assert.deepEqual(marks.map((row) => row.type), ["SHOWROOM_STOCK_EVENT"]);
    const first = db.db.prepare("SELECT * FROM carton_stock_events WHERE transfer_id IS NOT NULL LIMIT 1").get() as Record<string, unknown>;
    const wire = cartonStockEventWire(cartonStockEventPayloadOf(first)!);
    assert.equal(readCartonStockEventPayload({ ...wire, transferStep: "NOPE" }), null);
    assert.equal(readCartonStockEventPayload({ ...wire, transferRevision: 0 }), null);
    assert.equal(readCartonStockEventPayload({ ...wire, gatepassId: "g-1" }), null, "a transfer's movement names no gatepass");
    assert.equal(readCartonStockEventPayload({ ...wire, eventType: "MANUAL_PRODUCE", balanceDelta: 2, quantity: 2, manualProductionEntryId: "m" }), null,
      "any other movement names no transfer");
  });
});
