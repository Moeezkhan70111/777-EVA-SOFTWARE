// Store scan reversals (owner, 15 Dec 2026, local 139), against a real database and the real scan use cases.
//
// A scanned Move In receipt or Move Out session of any date can have packets taken off it, or be deleted whole. Each
// scan taken back is undone by a new opposite event: the packet's status and stock go back, the old day's report stays
// as it was, and today's report counts the taking back as a minus.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { InMemoryEventBus, IssueRawMaterialScanUseCase, ReceiveRawMaterialScanUseCase } from "@erp/application";
import { RAW_MATERIAL_QR_STATUS, STORE_DIRECTION, SUPPLIER_BILL_SOURCE } from "@erp/domain";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { UuidGenerator } from "./idGenerator.js";

const CONTEXT = { factoryId: "factory-1", workstationId: "workstation-1", deviceId: "device-1" };
const WHO = { actor: "store", ...CONTEXT };

function createFixture() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-scan-reversal-"));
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
  const item = db.createInventoryItem({ categoryId, values: { size: "7/10" }, unitId }).id;
  db.setRawMaterialMovementConfig(item, { packingQuantity: 2, packingUnitId: unitId });
  const labels = (count: number) => db.generateRawMaterialQrBatch({ partyId: supplier, itemId: item, quantity: count, packingQuantity: 2 }).qrCodes.map((q) => q.id);

  const session = db.startRawMaterialReceivingSession({ partyId: supplier, deviceId: "device-1", startedBy: "aslam" });
  const issueSession = db.startOrResumeRawMaterialIssueSession({ deviceId: "device-1", startedBy: "aslam" });
  const scanIn = async (qrId: string) => assert.equal((await receive.execute({ rawScan: qrId, partyId: supplier, sessionId: session.id, context: CONTEXT, actor: "store" })).accepted, true);
  const scanOut = async (qrId: string) => assert.equal((await issue.execute({ rawScan: qrId, sessionId: issueSession.id, issuedToPartyId: outContractor, context: CONTEXT, actor: "store" })).accepted, true);
  const raw = db.db;
  const stock = () => Number((raw.prepare("SELECT quantity_on_hand AS q FROM inventory_stock_balances WHERE item_id = ?").get(item) as { q: number } | undefined)?.q ?? 0);
  const status = (qrId: string) => (raw.prepare("SELECT current_status AS s FROM raw_material_qrs WHERE id = ?").get(qrId) as { s: string }).s;
  const receiptScans = () => db.getRawMaterialReceivingSessionSummary(session.id)!.scans;
  const today = db.localYmd(new Date());
  return { db, raw, supplier, item, session, issueSession, labels, scanIn, scanOut, stock, status, receiptScans, today, cleanup: () => { db.close(); fs.rmSync(tempDir, { recursive: true, force: true }); } };
}

const refusal = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
};

test("a packet taken off a receipt goes back to unreceived, out of stock, off the receipt and off the delivery's bill", async () => {
  const f = createFixture();
  try {
    const [first, second] = f.labels(2);
    await f.scanIn(first!);
    await f.scanIn(second!);
    assert.equal(f.stock(), 4);
    const firstScan = f.receiptScans().find((scan) => scan.qrId === first)!;

    const result = f.db.reverseStoreScans({ direction: STORE_DIRECTION.IN, sessionId: f.session.id, eventIds: [firstScan.eventId], ...WHO });
    assert.deepEqual(result, { reversed: 1, remaining: 1 });
    assert.equal(f.status(first!), RAW_MATERIAL_QR_STATUS.GENERATED);
    assert.equal(f.stock(), 2);
    assert.deepEqual(f.receiptScans().map((scan) => scan.qrId), [second]);
    assert.equal(f.db.getRawMaterialReceivingSessionSummary(f.session.id)!.totalPackets, 1);
    const lines = f.raw.prepare("SELECT qr_id FROM raw_material_receipt_lines WHERE session_id = ?").all(f.session.id) as Array<{ qr_id: string }>;
    assert.deepEqual(lines.map((line) => line.qr_id), [second]);

    // Same day: two scans in, one taken back, so the day nets one packet and 2 DOZ.
    const report = f.db.getStoreDailyReport(f.today, STORE_DIRECTION.IN)!;
    assert.equal(report.summary.packets, 1);
    assert.equal(report.summary.byMaterial[0]?.quantity, 2);
    assert.equal(f.db.getStoreDailyReport(f.today, STORE_DIRECTION.OUT)!.summary.packets, 0, "taking back is not a move out");

    assert.match(refusal(() => f.db.reverseStoreScans({ direction: STORE_DIRECTION.IN, sessionId: f.session.id, eventIds: [firstScan.eventId], ...WHO })), /no longer on this session/);
    await f.scanIn(first!);
    assert.equal(f.status(first!), RAW_MATERIAL_QR_STATUS.IN_STORE, "it can be received again");
  } finally {
    f.cleanup();
  }
});

test("deleting a receipt takes back every packet on it", async () => {
  const f = createFixture();
  try {
    for (const qr of f.labels(3)) await f.scanIn(qr);
    assert.deepEqual(f.db.reverseStoreScans({ direction: STORE_DIRECTION.IN, sessionId: f.session.id, eventIds: null, ...WHO }), { reversed: 3, remaining: 0 });
    assert.equal(f.stock(), 0);
    assert.deepEqual(f.receiptScans(), []);
    assert.deepEqual(f.db.listPendingSupplierBills(), [], "nothing left to bill");
    assert.match(refusal(() => f.db.reverseStoreScans({ direction: STORE_DIRECTION.IN, sessionId: f.session.id, eventIds: null, ...WHO })), /nothing left/);
  } finally {
    f.cleanup();
  }
});

test("an earlier day's receipt is taken back today: that day stays as it was, today counts the minus", async () => {
  const f = createFixture();
  try {
    const [qr] = f.labels(1);
    await f.scanIn(qr!);
    const yesterday = new Date(Date.now() - 2 * 86_400_000).toISOString();
    f.raw.prepare("UPDATE raw_material_qr_events SET event_ts_local = ?, event_date = ?").run(yesterday, yesterday.slice(0, 10));
    const day = f.db.localYmd(new Date(yesterday));

    f.db.reverseStoreScans({ direction: STORE_DIRECTION.IN, sessionId: f.session.id, eventIds: null, ...WHO });
    assert.equal(f.db.getStoreDailyReport(day, STORE_DIRECTION.IN)!.summary.packets, 1, "the old day is unchanged");
    const today = f.db.getStoreDailyReport(f.today, STORE_DIRECTION.IN)!;
    assert.equal(today.summary.packets, -1);
    assert.equal(today.summary.byMaterial[0]?.quantity, -2);
  } finally {
    f.cleanup();
  }
});

test("a packet that moved since, or a billed receipt, is refused and nothing is written", async () => {
  const f = createFixture();
  try {
    const [moved, kept] = f.labels(2);
    await f.scanIn(moved!);
    await f.scanIn(kept!);
    await f.scanOut(moved!);
    const before = f.stock();
    assert.match(refusal(() => f.db.reverseStoreScans({ direction: STORE_DIRECTION.IN, sessionId: f.session.id, eventIds: null, ...WHO })), /scanned again since/);
    assert.equal(f.stock(), before, "all or nothing: the other packet was not taken back either");
    assert.equal(f.status(kept!), RAW_MATERIAL_QR_STATUS.IN_STORE);

    f.db.closeRawMaterialReceivingSession(f.session.id);
    const bill = f.db.createSupplierBill({ kind: SUPPLIER_BILL_SOURCE.RECEIVING_SESSION, sourceId: f.session.id, prices: { [f.item]: 10 }, voucherDate: "2026-12-15" });
    assert.equal(bill.accepted, true);
    const keptScan = f.receiptScans().find((scan) => scan.qrId === kept)!;
    assert.match(refusal(() => f.db.reverseStoreScans({ direction: STORE_DIRECTION.IN, sessionId: f.session.id, eventIds: [keptScan.eventId], ...WHO })), /purchase bill/);
  } finally {
    f.cleanup();
  }
});

test("a packet taken off a move out is back in the store and can be moved out again", async () => {
  const f = createFixture();
  try {
    const [qr] = f.labels(1);
    await f.scanIn(qr!);
    await f.scanOut(qr!);
    assert.equal(f.stock(), 0);
    const scan = f.db.getRawMaterialIssueSessionSummary(f.issueSession.id)!.scans[0]!;

    f.db.reverseStoreScans({ direction: STORE_DIRECTION.OUT, sessionId: f.issueSession.id, eventIds: [scan.eventId], ...WHO });
    assert.equal(f.status(qr!), RAW_MATERIAL_QR_STATUS.IN_STORE);
    assert.equal(f.stock(), 2);
    assert.equal(f.db.getRawMaterialIssueSessionSummary(f.issueSession.id)!.totalPackets, 0);
    assert.equal(f.db.listRawMaterialIssueSessions({})[0]?.packets, 0);
    assert.equal(f.db.getStoreDailyReport(f.today, STORE_DIRECTION.OUT)!.summary.packets, 0, "out and taken back the same day");

    await f.scanOut(qr!);
    assert.equal(f.status(qr!), RAW_MATERIAL_QR_STATUS.ISSUED);
  } finally {
    f.cleanup();
  }
});
