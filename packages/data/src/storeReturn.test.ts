// RETURN on the Store page (owner, 21 Dec 2026), against a real database and the real use cases.
//
//   supplier's delivery → Move In (the label is the supplier's for good) → Move Out to contractor A
//   → Return from A (stock back, supplier the same, A named) → Move Out to contractor B (any contractor)
//   → Return from B … and so on, with every step in the packet's history.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { InMemoryEventBus, IssueRawMaterialScanUseCase, ReceiveRawMaterialScanUseCase } from "@erp/application";
import { RAW_MATERIAL_QR_STATUS, RECEIVING_SESSION_KIND } from "@erp/domain";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { UuidGenerator } from "./idGenerator.js";

const CONTEXT = { factoryId: "factory-1", workstationId: "workstation-1", deviceId: "device-1" };

function createFixture() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-rm-return-"));
  const db = new SqliteDatabase({ dbPath: path.join(tempDir, "erp.db"), schemaPath: path.resolve(process.cwd(), "src/local-schema.sql") });
  db.setNumberBlock(1, "test");
  db.ensureOperationalContext({
    factoryId: "factory-1", factoryCode: "F001", factoryName: "Factory",
    workstationId: "workstation-1", workstationCode: "WS001", workstationName: "WS",
    deviceId: "device-1", deviceName: "Device", appVersion: "1.0.0",
  });
  const deps = { txManager: db, repo: db, eventPublisher: new InMemoryEventBus(), idGenerator: new UuidGenerator() };
  const receive = new ReceiveRawMaterialScanUseCase(deps);
  const issue = new IssueRawMaterialScanUseCase(deps);

  const party = (partyName: string, partyType: string) =>
    db.createParty({ partyName, partyType, city: "Lahore", mobileNumber: "0300-1111111", status: "ACTIVE" });
  const supplier = party("SHEHZAD RUBBER TOPPING", "SUPPLIER");
  const contractorA = party("ASLAM UPPER MAKER", "CONTRACTOR");
  const contractorB = party("BILAL UPPER MAKER", "CONTRACTOR");

  const unitId = db.createInventoryUnit({ code: "DOZ", name: "Dozen", unitFamily: "COUNT" }) as unknown as string;
  const categoryId = db.createInventoryCategory({ name: "RUBBER UPPER" });
  db.addInventoryCategoryField({ categoryId, fieldKey: "article", label: "Article", fieldType: "TEXT", required: true, sortOrder: 1 });
  const item = db.createInventoryItem({ categoryId, values: { article: "SK6" }, unitId });
  db.setRawMaterialMovementConfig(item.id, { packingQuantity: 2, packingUnitId: unitId });
  const [label] = db.generateRawMaterialQrBatch({ partyId: supplier, itemId: item.id, quantity: 1, packingQuantity: 2 }).qrCodes.map((q) => q.id);

  const delivery = db.startRawMaterialReceivingSession({ partyId: supplier, deviceId: "device-1", startedBy: "aslam" });
  const issueSession = db.startOrResumeRawMaterialIssueSession({ deviceId: "device-1", startedBy: "aslam" });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- direct schema access for assertions
  const raw = (db as any).db;
  const stock = () => Number((raw.prepare("SELECT quantity_on_hand q FROM inventory_stock_balances WHERE item_id = ?").get(item.id) as { q: number } | undefined)?.q ?? 0);
  const row = () => raw.prepare("SELECT party_id, current_status FROM raw_material_qrs WHERE id = ?").get(label) as { party_id: string; current_status: string };

  const moveIn = () => receive.execute({ rawScan: label, partyId: delivery.partyId, sessionId: delivery.id, context: CONTEXT, actor: "store-op" });
  const moveOut = (to: string) => issue.execute({ rawScan: label, sessionId: issueSession.id, issuedToPartyId: to, context: CONTEXT, actor: "store-op" });
  const returnFrom = (contractor: string) => {
    const session = db.startRawMaterialReceivingSession({ partyId: contractor, deviceId: "device-1", startedBy: "aslam" });
    return receive.execute({ rawScan: label, partyId: session.partyId, sessionId: session.id, kind: session.kind, context: CONTEXT, actor: "store-op" });
  };
  return {
    db, raw, label, supplier, contractorA, contractorB, delivery, stock, row, moveIn, moveOut, returnFrom,
    cleanup: () => { db.close(); fs.rmSync(tempDir, { recursive: true, force: true }); },
  };
}

test("a contractor's return puts the packet back in stock; it keeps its supplier and can go out to any contractor next", async () => {
  const f = createFixture();
  try {
    assert.equal((await f.moveIn()).outcome, "RECEIVED");
    assert.equal((await f.moveOut(f.contractorA)).outcome, "ISSUED");
    assert.equal(f.stock(), 0);

    const back = await f.returnFrom(f.contractorA);
    assert.equal(back.outcome, "RECEIVED");
    assert.equal(back.partyName, "SHEHZAD RUBBER TOPPING", "the label still names its supplier");
    assert.equal(f.stock(), 2);
    assert.deepEqual({ ...f.row() }, { party_id: f.supplier, current_status: RAW_MATERIAL_QR_STATUS.IN_STORE });

    // Not tied to A: the next Move Out may go to B, and B returns it.
    assert.equal((await f.moveOut(f.contractorB)).outcome, "ISSUED");
    assert.equal((await f.returnFrom(f.contractorB)).outcome, "RECEIVED");
    assert.equal(f.stock(), 2);

    const notes = f.db.getRawMaterialQrJourney(f.label)!.steps.map((step) => step.note);
    assert.deepEqual(notes.slice(1), [
      "2 DOZ received into the store",
      "2 DOZ issued to ASLAM UPPER MAKER",
      "2 DOZ returned from ASLAM UPPER MAKER",
      "2 DOZ issued to BILAL UPPER MAKER",
      "2 DOZ returned from BILAL UPPER MAKER",
    ]);
  } finally {
    f.cleanup();
  }
});

test("a packet comes back only from the contractor it went out to", async () => {
  const f = createFixture();
  try {
    await f.moveIn();
    await f.moveOut(f.contractorA);
    const wrong = await f.returnFrom(f.contractorB);
    assert.equal(wrong.outcome, "WRONG_PARTY");
    assert.match(wrong.reason ?? "", /moved out to ASLAM UPPER MAKER/);
    assert.equal(f.stock(), 0, "nothing credited");
    assert.equal(f.row().current_status, RAW_MATERIAL_QR_STATUS.ISSUED);
  } finally {
    f.cleanup();
  }
});

test("a packet never moved out cannot be returned, and one in the store is already back", async () => {
  const f = createFixture();
  try {
    assert.equal((await f.returnFrom(f.contractorA)).outcome, "NOT_ISSUED", "a label straight from the supplier");
    await f.moveIn();
    assert.equal((await f.returnFrom(f.contractorA)).outcome, "ALREADY_IN_STORE");
    assert.equal(f.stock(), 2);
  } finally {
    f.cleanup();
  }
});

test("a return is not a supplier delivery: no Pending Supplier Bill line, and Move In keeps its own open session", async () => {
  const f = createFixture();
  try {
    await f.moveIn();
    await f.moveOut(f.contractorA);
    await f.returnFrom(f.contractorA);
    const lines = Number((f.raw.prepare("SELECT COUNT(1) c FROM raw_material_receipt_lines").get() as { c: number }).c);
    assert.equal(lines, 1, "only the first Move In is a line of the supplier's delivery");

    const open = f.db.getOpenRawMaterialReceivingSession("device-1");
    assert.equal(open?.id, f.delivery.id, "opening a return did not close the supplier's delivery");
    assert.equal(open?.kind, RECEIVING_SESSION_KIND.DELIVERY);
    assert.equal(f.db.getOpenRawMaterialReceivingSession("device-1", RECEIVING_SESSION_KIND.RETURN)?.partyId, f.contractorA);
  } finally {
    f.cleanup();
  }
});

test("a customer can neither deliver nor return", () => {
  const f = createFixture();
  try {
    const customer = f.db.createParty({ partyName: "BEHRAAM SHOES", partyType: "CUSTOMER", city: "Karachi", mobileNumber: "0300-3333333", status: "ACTIVE" });
    assert.throws(() => f.db.startRawMaterialReceivingSession({ partyId: customer, deviceId: "device-1" }), /neither/);
  } finally {
    f.cleanup();
  }
});
