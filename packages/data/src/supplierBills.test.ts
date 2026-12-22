// Pending Supplier Bills (owner, 13 Dec 2026, local 138), against a real database and the real receiving use case.
//
// A delivery the store received becomes a bill whose materials and quantities are the delivery's own: Accounts types
// only prices. A packet coming home from a section is received again, but it was already bought, so it is never billed.

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { InMemoryEventBus, IssueRawMaterialScanUseCase, ReceiveRawMaterialScanUseCase } from "@erp/application";
import { SUPPLIER_BILL_SOURCE, SUPPLIER_BILL_WAIT } from "@erp/domain";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { UuidGenerator } from "./idGenerator.js";

const CONTEXT = { factoryId: "factory-1", workstationId: "workstation-1", deviceId: "device-1" };
const SESSION = SUPPLIER_BILL_SOURCE.RECEIVING_SESSION;

function createFixture() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-supplier-bills-"));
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

  const unitId = db.createInventoryUnit({ code: "DOZ", name: "Dozen", unitFamily: "COUNT" }) as unknown as string;
  const supplier = db.createParty({ partyName: "SHEHZAD RUBBER", partyType: "SUPPLIER", city: "Lahore", mobileNumber: "0300-1111111", status: "ACTIVE" });
  // Move Out goes to contractors only (owner, 22 Dec 2026): what leaves the store here goes to this one.
  const outContractor = db.createParty({ partyName: "STORE OUT CONTRACTOR", partyType: "CONTRACTOR", city: "Lahore", mobileNumber: "0300-5555555", status: "ACTIVE" });
  const categoryId = db.createInventoryCategory({ name: "RUBBER UPPER" });
  db.addInventoryCategoryField({ categoryId, fieldKey: "size", label: "Size", fieldType: "TEXT", required: true, sortOrder: 1 });
  const material = (size: string, packedDozens: number) => {
    const item = db.createInventoryItem({ categoryId, values: { size }, unitId });
    db.setRawMaterialMovementConfig(item.id, { packingQuantity: packedDozens, packingUnitId: unitId });
    return item.id;
  };
  const labels = (itemId: string, count: number, holds: number) =>
    db.generateRawMaterialQrBatch({ partyId: supplier, itemId, quantity: count, packingQuantity: holds }).qrCodes.map((q) => q.id);

  const session = db.startRawMaterialReceivingSession({ partyId: supplier, deviceId: "device-1", startedBy: "aslam" });
  const issueSession = db.startOrResumeRawMaterialIssueSession({ deviceId: "device-1", startedBy: "aslam" });
  const scanIn = (qrId: string) => receive.execute({ rawScan: qrId, partyId: supplier, sessionId: session.id, context: CONTEXT, actor: "store" });
  const scanOut = (qrId: string) => issue.execute({ rawScan: qrId, sessionId: issueSession.id, issuedToPartyId: outContractor, context: CONTEXT, actor: "store" });
  const raw = db.db;
  return { db, raw, supplier, session, material, labels, scanIn, scanOut, cleanup: () => { db.close(); fs.rmSync(tempDir, { recursive: true, force: true }); } };
}

test("a first receipt is a line of its delivery; a packet coming home is not", async () => {
  const f = createFixture();
  try {
    const item = f.material("7/10", 2);
    const [first, second] = f.labels(item, 2, 2);
    assert.equal((await f.scanIn(first!)).accepted, true);
    assert.equal((await f.scanIn(second!)).accepted, true);
    assert.equal((await f.scanOut(first!)).accepted, true);
    assert.equal((await f.scanIn(first!)).accepted, true, "the packet came home");
    const lines = f.raw.prepare("SELECT qr_id, quantity, unit_code FROM raw_material_receipt_lines WHERE session_id = ? ORDER BY qr_id").all(f.session.id);
    assert.equal(lines.length, 2, "two packets bought, the return not counted again");
    const source = f.db.supplierBillSource(SESSION, f.session.id);
    assert.deepEqual(source?.lines.map((line) => [line.quantity, line.unitCode]), [[4, "DOZ"]]);
  } finally {
    f.cleanup();
  }
});

test("an open session waits; once closed it is billed from its own lines, once", async () => {
  const f = createFixture();
  try {
    const item = f.material("4/6", 3);
    for (const qr of f.labels(item, 3, 3)) assert.equal((await f.scanIn(qr)).accepted, true);
    const pendingOpen = f.db.listPendingSupplierBills();
    assert.equal(pendingOpen.length, 1);
    assert.equal(pendingOpen[0]?.wait, SUPPLIER_BILL_WAIT.STILL_RECEIVING);
    assert.equal(pendingOpen[0]?.packets, 3);
    const refused = f.db.createSupplierBill({ kind: SESSION, sourceId: f.session.id, prices: { [item]: 100 }, voucherDate: "2026-12-13" });
    assert.equal(refused.accepted, false);

    f.db.closeRawMaterialReceivingSession(f.session.id);
    assert.equal(f.db.listPendingSupplierBills()[0]?.wait, null);
    assert.equal(f.db.createSupplierBill({ kind: SESSION, sourceId: f.session.id, prices: {}, voucherDate: "2026-12-13" }).accepted, false, "every material needs a price");

    const made = f.db.createSupplierBill({ kind: SESSION, sourceId: f.session.id, prices: { [item]: 150.5 }, voucherDate: "2026-12-13", referenceNo: "B-77" });
    assert.equal(made.accepted, true);
    if (!made.accepted) return;
    const bill = f.db.getPurchaseVoucher(made.id) as { partyId: string; totalQuantity: number; totalAmount: number; sourceKind: string; sourceId: string };
    assert.deepEqual([bill.partyId, bill.totalQuantity, bill.totalAmount, bill.sourceKind, bill.sourceId], [f.supplier, 9, 1354.5, SESSION, f.session.id]);
    assert.deepEqual(f.db.listPendingSupplierBills(), [], "billed: no longer pending");
    const again = f.db.createSupplierBill({ kind: SESSION, sourceId: f.session.id, prices: { [item]: 1 }, voucherDate: "2026-12-13" });
    assert.equal(again.accepted, false, "never billed twice");

    f.db.deletePurchaseVoucher(made.id, "owner");
    assert.equal(f.db.listPendingSupplierBills().length, 1, "a deleted bill frees its delivery");
  } finally {
    f.cleanup();
  }
});

test("repricing keeps a bill's materials and quantities", async () => {
  const f = createFixture();
  try {
    const item = f.material("8/11", 2);
    for (const qr of f.labels(item, 2, 2)) await f.scanIn(qr);
    f.db.closeRawMaterialReceivingSession(f.session.id);
    const made = f.db.createSupplierBill({ kind: SESSION, sourceId: f.session.id, prices: { [item]: 10 }, voucherDate: "2026-12-13" });
    assert.equal(made.accepted, true);
    if (!made.accepted) return;
    const before = f.db.getPurchaseVoucher(made.id) as { lineItems: Array<{ id: string; quantity: number }> };
    const lineId = before.lineItems[0]!.id;
    assert.equal(f.db.repriceSupplierBill(made.id, { prices: { [lineId]: 12 }, voucherDate: "2026-12-14" }).accepted, true);
    const after = f.db.getPurchaseVoucher(made.id) as { voucherDate: string; totalQuantity: number; totalAmount: number };
    assert.deepEqual([after.voucherDate, after.totalQuantity, after.totalAmount], ["2026-12-14", 4, 48]);
  } finally {
    f.cleanup();
  }
});

test("a receiving session is queued to travel with its lines", async () => {
  const f = createFixture();
  try {
    const item = f.material("9/12", 2);
    const [qr] = f.labels(item, 1, 2);
    await f.scanIn(qr!);
    const marked = f.raw.prepare("SELECT 1 FROM sync_dirty_records WHERE aggregate_type = 'RAW_MATERIAL_RECEIVING_SESSION' AND record_id = ?").get(f.session.id);
    assert.ok(marked, "the session is marked to send");
  } finally {
    f.cleanup();
  }
});

test("a hand voucher is billed the day it is written, and then the store cannot change or delete it", () => {
  const f = createFixture();
  try {
    const itemId = f.material("40", 1);
    const { voucher } = f.db.saveHandVoucher({ direction: "IN", requestId: crypto.randomUUID(), partyId: f.supplier, note: "Bilty 7", lines: [{ itemId, quantity: 4, unitCode: "DOZ" }], actor: "aslam" });
    const pending = f.db.listPendingSupplierBills().find((row) => row.id === voucher.id);
    assert.equal(pending?.wait, null);
    const made = f.db.createSupplierBill({ kind: SUPPLIER_BILL_SOURCE.HAND_VOUCHER, sourceId: voucher.id, prices: { [itemId]: 250 }, voucherDate: "2026-12-13" });
    assert.equal(made.accepted, true);
    const ledger = f.db.getSupplierLedger(f.supplier, { fromDate: "2026-12-01", toDate: "2026-12-31" });
    assert.equal(ledger.entries.find((entry) => entry.voucherType === "PURCHASE")?.description, "Qty 4 DOZ");
    const body = { voucherId: voucher.id, revision: voucher.revision, partyId: f.supplier, note: "Bilty 7", actor: "aslam" };
    assert.throws(() => f.db.editHandVoucher({ ...body, lines: [{ itemId, quantity: 5, unitCode: "DOZ" }] }), /is on purchase bill/);
    assert.throws(() => f.db.deleteHandVoucher({ voucherId: voucher.id, revision: voucher.revision, actor: "aslam" }), /is on purchase bill/);
    if (made.accepted) f.db.deletePurchaseVoucher(made.id);
    assert.equal(f.db.editHandVoucher({ ...body, lines: [{ itemId, quantity: 5, unitCode: "DOZ" }] }).changed, true);
  } finally {
    f.cleanup();
  }
});
