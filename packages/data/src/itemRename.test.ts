import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqliteDatabase } from "./sqliteDatabase.js";

// Renaming a material (owner, 2 Jan 2027): its attribute answers change, and its name and identity with them; its code,
// stock and history stay. Refused once QR labels exist, for a name another material already has, and for an empty
// required answer.

function createFixture() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-item-rename-"));
  const db = new SqliteDatabase({ dbPath: path.join(tempDir, "rename.db"), schemaPath: path.resolve(process.cwd(), "src/local-schema.sql") });
  db.setNumberBlock(1, "test");
  db.createInventoryUnit({ code: "BAG", name: "Bag" });
  const unitId = (db.listInventoryUnits() as Array<{ id: string; code: string }>).find((u) => u.code === "BAG")!.id;
  const dana = db.createInventoryCategory({ name: "CHEMICAL" });
  db.addInventoryCategoryField({ categoryId: dana, fieldKey: "article", label: "ARTICLE", fieldType: "TEXT", required: true, sortOrder: 1 });
  db.addInventoryCategoryField({ categoryId: dana, fieldKey: "colour", label: "COLOUR", fieldType: "TEXT", required: true, sortOrder: 2 });
  const make = (article: string, colour: string) => db.createInventoryItem({ categoryId: dana, unitId, stockQuantity: 10, values: { article, colour } });
  const row = (id: string) => db.db.prepare("SELECT item_code, display_name, signature_hash FROM inventory_items WHERE id = ?").get(id) as { item_code: string; display_name: string; signature_hash: string };
  return { db, make, row };
}

test("a rename rebuilds the name and identity, and keeps the code and stock", () => {
  const { db, make, row } = createFixture();
  const item = make("FAST", "BALCK");
  const before = row(item.id);
  const renamed = db.renameInventoryItem({ itemId: item.id, values: { colour: " black " }, renamedBy: "aslam" });
  assert.equal(renamed.displayName, "CHEMICAL — FAST — BLACK");
  assert.equal(row(item.id).item_code, before.item_code);
  assert.notEqual(row(item.id).signature_hash, before.signature_hash);
  const stock = db.db.prepare("SELECT quantity_on_hand FROM inventory_stock_balances WHERE item_id = ?").get(item.id) as { quantity_on_hand: number };
  assert.equal(stock.quantity_on_hand, 10);
  const audit = db.db.prepare("SELECT action FROM inventory_item_audit WHERE item_id = ? AND action = 'RENAME'").get(item.id);
  assert.ok(audit);
});

test("a rename into a name another material already has is refused", () => {
  const { db, make } = createFixture();
  make("FAST", "BLACK");
  const other = make("FAST", "NAVY");
  assert.throws(() => db.renameInventoryItem({ itemId: other.id, values: { colour: "BLACK" } }), /already CHEMICAL — FAST — BLACK/);
});

test("an empty required answer, or no change at all, is refused", () => {
  const { db, make } = createFixture();
  const item = make("FAST", "BLACK");
  assert.throws(() => db.renameInventoryItem({ itemId: item.id, values: { article: "  " } }), /ARTICLE cannot be left empty/);
  assert.throws(() => db.renameInventoryItem({ itemId: item.id, values: { article: "fast" } }), /Nothing was changed/);
});

test("a material with QR labels keeps its name", () => {
  const { db, make, row } = createFixture();
  const item = make("FAST", "BLACK");
  const supplier = db.createParty({ partyName: "ABID", partyType: "SUPPLIER", city: "Lahore", mobileNumber: "0300-1111111", status: "ACTIVE" });
  db.generateRawMaterialQrBatch({ partyId: supplier, itemId: item.id, quantity: 1, packingQuantity: 5 });
  assert.throws(() => db.renameInventoryItem({ itemId: item.id, values: { colour: "NAVY" } }), /QR labels/);
  assert.equal(row(item.id).display_name, "CHEMICAL — FAST — BLACK");
});
