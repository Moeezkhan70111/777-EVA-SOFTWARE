// RETURN MOVE OUT on the Store page (owner, 22 Dec 2026), against a real database and the real use cases.
//
//   supplier's delivery → Move In → Return Move Out to that supplier: the packet leaves the store, only the movement
//   is recorded — no Machine Program counted, no supplier bill, no ledger — and the QR Journey says "returned to".

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { InMemoryEventBus, IssueRawMaterialScanUseCase, ReceiveRawMaterialScanUseCase } from "@erp/application";
import { ISSUE_SESSION_KIND, RAW_MATERIAL_QR_STATUS } from "@erp/domain";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { UuidGenerator } from "./idGenerator.js";

const CONTEXT = { factoryId: "factory-1", workstationId: "workstation-1", deviceId: "device-1" };

function createFixture() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-rm-supplier-return-"));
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
  const otherSupplier = party("NOOR PLASTIC", "SUPPLIER");
  const contractor = party("ASLAM UPPER MAKER", "CONTRACTOR");

  const unitId = db.createInventoryUnit({ code: "DOZ", name: "Dozen", unitFamily: "COUNT" }) as unknown as string;
  const categoryId = db.createInventoryCategory({ name: "RUBBER UPPER" });
  db.addInventoryCategoryField({ categoryId, fieldKey: "article", label: "Article", fieldType: "TEXT", required: true, sortOrder: 1 });
  const item = db.createInventoryItem({ categoryId, values: { article: "SK6" }, unitId });
  db.setRawMaterialMovementConfig(item.id, { packingQuantity: 2, packingUnitId: unitId });
  const [label] = db.generateRawMaterialQrBatch({ partyId: supplier, itemId: item.id, quantity: 1, packingQuantity: 2 }).qrCodes.map((q) => q.id);

  const delivery = db.startRawMaterialReceivingSession({ partyId: supplier, deviceId: "device-1", startedBy: "aslam" });
  const issueSession = db.startOrResumeRawMaterialIssueSession({ deviceId: "device-1", startedBy: "aslam" });
  const returnSession = db.startOrResumeRawMaterialIssueSession({ deviceId: "device-1", startedBy: "aslam", kind: ISSUE_SESSION_KIND.SUPPLIER_RETURN });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- direct schema access for assertions
  const raw = (db as any).db;
  const stock = () => Number((raw.prepare("SELECT quantity_on_hand q FROM inventory_stock_balances WHERE item_id = ?").get(item.id) as { q: number } | undefined)?.q ?? 0);
  const status = () => (raw.prepare("SELECT current_status FROM raw_material_qrs WHERE id = ?").get(label) as { current_status: string }).current_status;

  const moveIn = () => receive.execute({ rawScan: label, partyId: delivery.partyId, sessionId: delivery.id, context: CONTEXT, actor: "store-op" });
  const moveOut = (to: string) => issue.execute({ rawScan: label, sessionId: issueSession.id, issuedToPartyId: to, context: CONTEXT, actor: "store-op" });
  const returnTo = (to: string) =>
    issue.execute({ rawScan: label, sessionId: returnSession.id, issuedToPartyId: to, kind: returnSession.kind, context: CONTEXT, actor: "store-op" });
  return {
    db, raw, label, supplier, otherSupplier, contractor, issueSession, returnSession, stock, status, moveIn, moveOut, returnTo,
    cleanup: () => { db.close(); fs.rmSync(tempDir, { recursive: true, force: true }); },
  };
}

test("a packet goes back to its own supplier: out of stock, said as a return, and nothing billed", async () => {
  const f = createFixture();
  try {
    await f.moveIn();
    const back = await f.returnTo(f.supplier);
    assert.equal(back.outcome, "ISSUED");
    assert.equal(back.machineProgram ?? null, null, "a return counts against no Machine Program");
    assert.equal(f.stock(), 0);
    assert.equal(f.status(), RAW_MATERIAL_QR_STATUS.ISSUED);

    const journey = f.db.getRawMaterialQrJourney(f.label)!;
    assert.equal(journey.steps.at(-1)?.note, "2 DOZ returned to SHEHZAD RUBBER TOPPING");
    const lines = Number((f.raw.prepare("SELECT COUNT(1) c FROM raw_material_receipt_lines").get() as { c: number }).c);
    assert.equal(lines, 1, "only the delivery is on the supplier's bill; the return changes nothing there");
  } finally {
    f.cleanup();
  }
});

test("a packet is returned only to the supplier it came from, and Return Move Out takes no contractor", async () => {
  const f = createFixture();
  try {
    await f.moveIn();
    const wrong = await f.returnTo(f.otherSupplier);
    assert.equal(wrong.outcome, "WRONG_SUPPLIER");
    assert.match(wrong.reason ?? "", /came from SHEHZAD RUBBER TOPPING/);
    assert.equal((await f.returnTo(f.contractor)).outcome, "NO_PARTY");
    assert.equal(f.stock(), 2, "nothing moved");
    assert.equal(f.status(), RAW_MATERIAL_QR_STATUS.IN_STORE);
  } finally {
    f.cleanup();
  }
});

test("Move Out goes to contractors only, and each kind keeps its own open session", async () => {
  const f = createFixture();
  try {
    await f.moveIn();
    assert.equal((await f.moveOut(f.supplier)).outcome, "NO_PARTY", "a supplier is reached by Return Move Out");
    assert.equal((await f.moveOut(f.contractor)).outcome, "ISSUED");
    assert.equal(f.db.getOpenRawMaterialIssueSession("device-1")?.id, f.issueSession.id);
    assert.equal(f.db.getOpenRawMaterialIssueSession("device-1", ISSUE_SESSION_KIND.SUPPLIER_RETURN)?.id, f.returnSession.id);
    assert.equal(f.returnSession.kind, ISSUE_SESSION_KIND.SUPPLIER_RETURN);
  } finally {
    f.cleanup();
  }
});
