import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { STOCK_EVENT_NOTE } from "@erp/domain";
import { SqliteDatabase } from "./sqliteDatabase.js";
import { FIRST_STORE_NAME_FIXES, FIRST_STORE_NAME_FIXES_DONE_KEY, STORE_NAME_FIXES_DONE_KEY, fixStoreNamesOnce } from "./database/storeNameFixes.js";

// MISSPELT STORE NAMES PUT RIGHT (owner, 3 Dec 2026), once, on the store computer: a wrong name is renamed, and where the
// right name already exists the two are one material, the stock moved onto the one the store uses and nothing lost.

interface Fixture {
  readonly db: SqliteDatabase;
  readonly code: (name: string) => string;
  readonly material: (category: string, article: string, color: string, bags: number, active?: boolean) => string;
  readonly eva: string;
  readonly colorField: string;
}

function withStore(run: (fixture: Fixture) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-store-names-"));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "erp.db"), schemaPath: path.resolve(process.cwd(), "src/local-schema.sql") });
  db.setNumberBlock(1, "test");
  try {
    const bag = db.createInventoryUnit({ code: "BAG", name: "Bag" });
    const dana = db.createInventoryCategory({ name: "DANA" });
    const articleField = db.addInventoryCategoryField({ categoryId: dana, fieldKey: "article", label: "Article", fieldType: "DROPDOWN" });
    const colorField = db.addInventoryCategoryField({ categoryId: dana, fieldKey: "color", label: "Color", fieldType: "DROPDOWN" });
    for (const value of ["FAST", "VOTS", "SPECIAL", "FAST REDUSER"]) db.addInventoryFieldOption({ fieldId: articleField, value });
    for (const value of ["D GREY", "DARK GREY", "NEVY", "NEVY BLUE", "C GREN", "NATURAL"]) db.addInventoryFieldOption({ fieldId: colorField, value });
    const eva = db.createInventoryCategory({ name: "EVA", parentId: dana });
    const material = (category: string, article: string, color: string, bags: number, active = true) => {
      const id = db.createInventoryItem({ categoryId: category, values: { article, color }, unitId: bag, stockQuantity: bags, createdBy: "test" }).id;
      if (!active) db.setInventoryItemStatus({ itemId: id, status: "INACTIVE" });
      return id;
    };
    const code = (name: string) => (db.db.prepare("SELECT item_code FROM inventory_items WHERE display_name = ?").get(name) as { item_code: string }).item_code;
    run({ db, code, material, eva, colorField });
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const holdStore = (db: SqliteDatabase) => {
  const now = new Date().toISOString();
  db.db.prepare("INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at) VALUES ('device.id', 'dev-pc2', ?)").run(now);
  db.db.prepare(
    `INSERT OR REPLACE INTO sync_domain_leases (domain, holder_device_id, holder_label, epoch, barrier_seq, granted_at, project_key, fetched_at)
     VALUES ('RAW_MATERIAL_STORE', 'dev-pc2', 'PC2', 1, 0, ?, 'p', ?)`
  ).run(now, now);
};

const itemOf = (db: SqliteDatabase, id: string) =>
  db.db
    .prepare("SELECT i.display_name, i.status, COALESCE(b.quantity_on_hand, 0) AS bags FROM inventory_items i LEFT JOIN inventory_stock_balances b ON b.item_id = i.id WHERE i.id = ?")
    .get(id) as { display_name: string; status: string; bags: number };
const plainItemOf = (db: SqliteDatabase, id: string) => ({ ...itemOf(db, id) });

const optionsOf = (db: SqliteDatabase, fieldId: string) =>
  (db.db.prepare("SELECT option_value, is_active FROM inventory_category_field_options WHERE field_id = ? ORDER BY option_value").all(fieldId) as Array<{ option_value: string; is_active: number }>)
    .map((row) => `${row.option_value}${row.is_active ? "" : " (hidden)"}`);

test("renames the wrong names, merges D GREY into DARK GREY, keeps NAVY and NAVY BLUE apart, and moves every bag", () => {
  withStore(({ db, material, eva, colorField }) => {
    const fastDGrey = material(eva, "FAST", "D GREY", 42, false);
    const fastDarkGrey = material(eva, "FAST", "DARK GREY", 33);
    const votsDGrey = material(eva, "VOTS", "D GREY", 8, false);
    const specialNevy = material(eva, "SPECIAL", "NEVY", 1, false);
    const specialNevyBlue = material(eva, "SPECIAL", "NEVY BLUE", 44);
    const reducer = material(eva, "FAST REDUSER", "NATURAL", 7);
    const green = material(eva, "SPECIAL", "C GREN", 3);
    holdStore(db);

    const outcome = fixStoreNamesOnce(db, new Date().toISOString());
    assert.ok(outcome);
    assert.deepEqual(plainItemOf(db, fastDarkGrey), { display_name: "DANA — EVA — FAST — DARK GREY", status: "ACTIVE", bags: 75 }, "42 + 33");
    assert.deepEqual(plainItemOf(db, fastDGrey), { display_name: "DANA — EVA — FAST — D GREY", status: "INACTIVE", bags: 0 }, "kept, empty, with its history");
    assert.deepEqual(plainItemOf(db, votsDGrey), { display_name: "DANA — EVA — VOTS — DARK GREY", status: "INACTIVE", bags: 8 }, "no twin: renamed only");
    assert.deepEqual(plainItemOf(db, specialNevyBlue), { display_name: "DANA — EVA — SPECIAL — NAVY BLUE", status: "ACTIVE", bags: 44 }, "navy blue is its own colour");
    assert.deepEqual(plainItemOf(db, specialNevy), { display_name: "DANA — EVA — SPECIAL — NAVY", status: "INACTIVE", bags: 1 });
    assert.equal(itemOf(db, reducer).display_name, "DANA — EVA — FAST REDUCER — NATURAL");
    assert.equal(itemOf(db, green).display_name, "DANA — EVA — SPECIAL — C GREEN");
    const urdu = db.db.prepare("SELECT text_value_urdu FROM inventory_item_values WHERE item_id = ? AND text_value = 'C GREEN'").get(green) as { text_value_urdu: string };
    assert.equal(urdu.text_value_urdu, "سی گرین");
    assert.equal(outcome.merged.length, 1);
    assert.deepEqual(outcome.skipped, []);

    assert.deepEqual(optionsOf(db, colorField), ["C GREEN", "D GREY (hidden)", "DARK GREY", "NATURAL", "NAVY", "NAVY BLUE"],
      "a wrong name stays, hidden, only while a switched-off material still carries it");
  });
});

test("the merge is two ADJUST movements noted MERGED, queued to travel with the changed dropdown", () => {
  withStore(({ db, material, eva, code }) => {
    const from = material(eva, "FAST", "D GREY", 42, false);
    const into = material(eva, "FAST", "DARK GREY", 33);
    holdStore(db);
    db.db.prepare("DELETE FROM sync_dirty_records").run();
    fixStoreNamesOnce(db, new Date().toISOString());

    const moves = db.db.prepare("SELECT item_id, event_type, quantity, note FROM inventory_stock_events WHERE note LIKE ? ORDER BY quantity").all(`${STOCK_EVENT_NOTE.MERGED}%`) as Array<{ item_id: string; event_type: string; quantity: number; note: string }>;
    assert.deepEqual(moves.map((m) => [m.item_id, m.event_type, m.quantity]), [[from, "ADJUST", -42], [into, "ADJUST", 42]]);
    assert.match(moves[0]!.note, new RegExp(`${code("DANA — EVA — FAST — D GREY")} into ${code("DANA — EVA — FAST — DARK GREY")}`));
    const marked = (type: string) => (db.db.prepare("SELECT COUNT(*) AS n FROM sync_dirty_records WHERE aggregate_type = ? AND lease_epoch = 1").get(type) as { n: number }).n;
    assert.equal(marked("STOCK_EVENT"), 2);
    assert.equal(marked("INVENTORY_ITEM"), 0, "neither material changed: the stock travels as the two movements");
    assert.equal(marked("INVENTORY_CATEGORY"), 1, "the dropdown now offers DARK GREY and hides D GREY");
  });
});

test("only once, only on the store computer, and a merge across different units is refused, not mixed", () => {
  withStore(({ db, material, eva }) => {
    const kg = db.createInventoryUnit({ code: "KG", name: "Kilogram" });
    const from = material(eva, "VOTS", "D GREY", 5);
    db.createInventoryItem({ categoryId: eva, values: { article: "VOTS", color: "DARK GREY" }, unitId: kg, stockQuantity: 20, createdBy: "test" });
    assert.equal(fixStoreNamesOnce(db, new Date().toISOString()), null, "not the store computer: waits");
    assert.equal(itemOf(db, from).display_name, "DANA — EVA — VOTS — D GREY");

    holdStore(db);
    const outcome = fixStoreNamesOnce(db, new Date().toISOString());
    assert.equal(outcome?.skipped.length, 1);
    assert.deepEqual(plainItemOf(db, from), { display_name: "DANA — EVA — VOTS — D GREY", status: "ACTIVE", bags: 5 });
    assert.ok(db.db.prepare("SELECT 1 FROM app_settings WHERE setting_key = ?").get(STORE_NAME_FIXES_DONE_KEY));
    assert.equal(fixStoreNamesOnce(db, new Date().toISOString()), null, "only once");
  });
});

// v0.6.21/v0.6.22 made NEVY BLUE into NAVY (and merged NEVY into it). Should PC2 run one of them first, the corrected run
// must end exactly where a fresh one does.
test("after the first list ran, NEVY BLUE is NAVY BLUE again and the NEVY bag merged into it goes back", () => {
  const build = (fixture: Fixture) => ({
    dGrey: fixture.material(fixture.eva, "FAST", "D GREY", 42, false),
    darkGrey: fixture.material(fixture.eva, "FAST", "DARK GREY", 33),
    nevy: fixture.material(fixture.eva, "SPECIAL", "NEVY", 1, false),
    nevyBlue: fixture.material(fixture.eva, "SPECIAL", "NEVY BLUE", 44),
    fastNevy: fixture.material(fixture.eva, "FAST", "NEVY", 31),
  });
  const snapshot = (db: SqliteDatabase, ids: Record<string, string>) => Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, plainItemOf(db, id)]));
  let fresh: unknown;
  withStore((fixture) => {
    const ids = build(fixture);
    holdStore(fixture.db);
    fixStoreNamesOnce(fixture.db, new Date().toISOString());
    fresh = { items: snapshot(fixture.db, ids), options: optionsOf(fixture.db, fixture.colorField) };
  });
  withStore((fixture) => {
    const ids = build(fixture);
    holdStore(fixture.db);
    fixStoreNamesOnce(fixture.db, new Date().toISOString(), FIRST_STORE_NAME_FIXES, FIRST_STORE_NAME_FIXES_DONE_KEY);
    assert.equal(plainItemOf(fixture.db, ids.nevyBlue).display_name, "DANA — EVA — SPECIAL — NAVY", "what v0.6.21 did");
    assert.equal(plainItemOf(fixture.db, ids.nevyBlue).bags, 45);
    const outcome = fixStoreNamesOnce(fixture.db, new Date().toISOString());
    assert.equal(outcome?.undone.length, 2, "renamed back, and the bag moved back");
    assert.deepEqual({ items: snapshot(fixture.db, ids), options: optionsOf(fixture.db, fixture.colorField) }, fresh);
    const back = fixture.db.db.prepare("SELECT COUNT(*) AS n FROM inventory_stock_events WHERE note LIKE ?").get("%NEVY BLUE is NAVY BLUE%") as { n: number };
    assert.equal(Number(back.n), 2, "the bag goes back by the opposite pair of movements");
  });
});
