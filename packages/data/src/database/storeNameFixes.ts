import { STOCK_EVENT_NOTE } from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import { holdsLease } from "./hrColours.js";
import { normalizeInventoryText } from "./shared.js";

// MISSPELT STORE NAMES PUT RIGHT (owner, 3 Dec 2026): "NEVY is NAVY, C GREN is C GREEN سی گرین, SEND GREY is Sand Grey,
// D GREY and DARK GREY are same colors, DARK TEL is DARK TEAL, LIGHT COFFE is LIGHT COFFEE, REDUSER is REDUCER", and
// "D GREY AND DARK GREY ARE SAME COLOR, MERGE THEM" (NEVY BLUE too is NAVY).
//
// ONCE, on the computer that keeps the store's materials (the RAW_MATERIAL_STORE lease, PC2), with capture on, so every
// changed material, category and stock movement travels to the cloud and the other computers like any change made by
// hand. Elsewhere it does nothing and waits: the new names arrive from PC2.
//
//   * A material holding a wrong name is renamed: its value, its display name and its identity signature.
//   * Where the right name already exists as another material (D GREY beside DARK GREY), the two are ONE material:
//     the misspelt one's stock moves onto the other by a pair of ADJUST movements noted MERGED (nothing is converted,
//     a bag stays a bag), and the misspelt one is switched off, keeping its old name and its whole history. Active
//     materials are renamed first, so stock always lands on the material the store works with.
//   * A merge is skipped, and said why, when the two count stock in different units or the misspelt one has labels.
//   * Each dropdown offers the right name, and the wrong one only while a switched-off material still carries it.
//
// Old vouchers and notes keep the words they were written with: that is what was typed then.

export interface StoreNameFix {
  readonly from: string;
  readonly to: string;
  /** The right name's Urdu, written on each renamed material, when the owner gave it. */
  readonly urdu?: string;
}

export const STORE_NAME_FIXES: readonly StoreNameFix[] = [
  { from: "NEVY", to: "NAVY" },
  { from: "NEVY BLUE", to: "NAVY" },
  { from: "C GREN", to: "C GREEN", urdu: "سی گرین" },
  { from: "SEND GREY", to: "SAND GREY" },
  { from: "D GREY", to: "DARK GREY" },
  { from: "DGREY", to: "DARK GREY" },
  { from: "DARK TEL", to: "DARK TEAL" },
  { from: "LIGHT COFFE", to: "LIGHT COFFEE" },
  { from: "FAST REDUSER", to: "FAST REDUCER" },
];

export const STORE_NAME_FIXES_DONE_KEY = "data.store_name_fixes_2026_12_03";
export const STORE_NAME_FIXES_ERROR_KEY = "data.store_name_fixes_error";
const BY = "Store name fixes (owner, 3 Dec 2026)";

export interface StoreNameFixOutcome {
  readonly renamed: string[];
  readonly merged: string[];
  readonly skipped: string[];
  readonly options: number;
}

interface ItemRow {
  readonly id: string;
  readonly item_code: string;
  readonly category_id: string;
  readonly status: string;
  readonly display_name: string;
}

interface Twin {
  readonly id: string;
  readonly item_code: string;
  readonly status: string;
}

const fixOf = (value: unknown): StoreNameFix | undefined => {
  const text = normalizeInventoryText(value);
  return STORE_NAME_FIXES.find((fix) => fix.from === text);
};

const wrongNames = STORE_NAME_FIXES.map((fix) => fix.from);
const placeholders = wrongNames.map(() => "?").join(", ");

/** Every material (not removed) holding a wrong name, the ones in use first. */
const misnamedItems = (database: SqliteDatabase): ItemRow[] =>
  database.db
    .prepare(
      `SELECT DISTINCT i.id, i.item_code, i.category_id, i.status, i.display_name
         FROM inventory_items i JOIN inventory_item_values v ON v.item_id = i.id
        WHERE i.removed_at IS NULL AND upper(trim(v.text_value)) IN (${placeholders})
        ORDER BY CASE i.status WHEN 'ACTIVE' THEN 0 ELSE 1 END, i.item_code`
    )
    .all(...wrongNames) as unknown as ItemRow[];

interface HeldValue {
  readonly id: string;
  readonly field_key: string;
  readonly text_value: string | null;
  readonly number_value: number | null;
  readonly text_value_urdu: string | null;
}

/** The material's values with the right names in, and the value rows that change. */
function correctedValues(database: SqliteDatabase, itemId: string) {
  const held = database.db
    .prepare(
      `SELECT v.id, f.field_key, v.text_value, v.number_value, v.text_value_urdu
         FROM inventory_item_values v JOIN inventory_category_fields f ON f.id = v.field_id WHERE v.item_id = ?`
    )
    .all(itemId) as unknown as HeldValue[];
  const values: Record<string, unknown> = {};
  const changes: Array<{ id: string; to: string; urdu: string | null }> = [];
  for (const row of held) {
    const fix = fixOf(row.text_value);
    values[row.field_key] = fix ? fix.to : (row.text_value ?? row.number_value);
    if (fix) changes.push({ id: row.id, to: fix.to, urdu: fix.urdu ?? row.text_value_urdu });
  }
  return { values, changes };
}

function renameItem(database: SqliteDatabase, item: ItemRow, fixed: ReturnType<typeof correctedValues>, signature: string, now: string): string {
  const fields = database.effectiveCategoryFields(item.category_id);
  const displayName = database.buildInventoryDisplayName(database.categoryPathName(item.category_id), fields, fixed.values);
  for (const change of fixed.changes) {
    database.db.prepare("UPDATE inventory_item_values SET text_value = ?, text_value_urdu = ? WHERE id = ?").run(change.to, change.urdu, change.id);
  }
  database.db
    .prepare("UPDATE inventory_items SET display_name = ?, signature_hash = ?, updated_by = ?, updated_at = ? WHERE id = ?")
    .run(displayName, signature, BY, now, item.id);
  database.writeInventoryAudit(item.id, "ITEM", item.id, "RENAME", { displayName: item.display_name }, { displayName, reason: BY }, BY);
  return `${item.item_code}: ${item.display_name} → ${displayName}`;
}

const balanceOf = (database: SqliteDatabase, itemId: string) =>
  database.db.prepare("SELECT quantity_on_hand, unit_id FROM inventory_stock_balances WHERE item_id = ?").get(itemId) as
    | { quantity_on_hand: number; unit_id: string }
    | undefined;

/** Why the two cannot be made one, or null when they can. */
function mergeBlocker(database: SqliteDatabase, item: ItemRow, twin: Twin): string | null {
  const mine = balanceOf(database, item.id);
  const theirs = balanceOf(database, twin.id);
  if (mine && theirs && mine.quantity_on_hand !== 0 && mine.unit_id !== theirs.unit_id) {
    return `${item.item_code} and ${twin.item_code} count stock in different units`;
  }
  const labels = database.db.prepare("SELECT COUNT(*) AS n FROM raw_material_qrs WHERE item_id = ?").get(item.id) as { n: number };
  return Number(labels.n) > 0 ? `${item.item_code} has printed labels` : null;
}

/** The misspelt material's stock onto its twin, the misspelt one switched off. Returns what it did, or why not. */
function mergeItem(database: SqliteDatabase, item: ItemRow, twin: Twin): { merged?: string; skipped?: string } {
  const blocker = mergeBlocker(database, item, twin);
  if (blocker !== null) return { skipped: `${item.display_name}: not merged, ${blocker}` };
  const balance = balanceOf(database, item.id);
  const quantity = balance?.quantity_on_hand ?? 0;
  if (quantity !== 0 && balance) {
    const note = (from: string, to: string) => `${STOCK_EVENT_NOTE.MERGED} — ${from} into ${to} — ${BY}`;
    const move = { eventType: "ADJUST" as const, unitId: balance.unit_id, createdBy: BY, includeInactive: true };
    database.applyInventoryStockChange({ ...move, itemId: item.id, quantity: -quantity, note: note(item.item_code, twin.item_code) });
    database.applyInventoryStockChange({ ...move, itemId: twin.id, quantity, note: note(item.item_code, twin.item_code) });
  }
  if (item.status === "ACTIVE") database.setInventoryItemStatus({ itemId: item.id, status: "INACTIVE", updatedBy: BY });
  if (item.status === "ACTIVE" && twin.status !== "ACTIVE") database.setInventoryItemStatus({ itemId: twin.id, status: "ACTIVE", updatedBy: BY });
  database.writeInventoryAudit(item.id, "ITEM", item.id, "MERGE", { itemCode: item.item_code, quantity }, { into: twin.item_code, reason: BY }, BY);
  return { merged: `${item.item_code} ${item.display_name} → ${twin.item_code} (${quantity})` };
}

/** One material: renamed, or merged into the material that already has the right name. */
function fixItem(database: SqliteDatabase, item: ItemRow, now: string): { renamed?: string; merged?: string; skipped?: string } {
  const fixed = correctedValues(database, item.id);
  const fields = database.effectiveCategoryFields(item.category_id);
  const signature = database.inventorySignature(item.category_id, fields, fixed.values).hash;
  const twin = database.db
    .prepare("SELECT id, item_code, status FROM inventory_items WHERE category_id = ? AND signature_hash = ? AND id <> ? AND removed_at IS NULL LIMIT 1")
    .get(item.category_id, signature, item.id) as Twin | undefined;
  return twin ? mergeItem(database, item, twin) : { renamed: renameItem(database, item, fixed, signature, now) };
}

interface OptionRow {
  readonly id: string;
  readonly field_id: string;
  readonly option_value: string;
  readonly sort_order: number;
  readonly is_active: number;
}

/** Each dropdown offers the right name; the wrong one stays (hidden) only while a material still carries it. */
function fixOptions(database: SqliteDatabase): number {
  const { db } = database;
  const options = db
    .prepare(`SELECT id, field_id, option_value, sort_order, is_active FROM inventory_category_field_options WHERE upper(trim(option_value)) IN (${placeholders})`)
    .all(...wrongNames) as unknown as OptionRow[];
  for (const option of options) {
    const fix = fixOf(option.option_value);
    if (!fix) continue;
    const right = db.prepare("SELECT id FROM inventory_category_field_options WHERE field_id = ? AND option_value = ?").get(option.field_id, fix.to) as { id: string } | undefined;
    if (right) db.prepare("UPDATE inventory_category_field_options SET is_active = 1 WHERE id = ? AND ? = 1").run(right.id, option.is_active);
    else db.prepare("INSERT INTO inventory_category_field_options (id, field_id, option_value, display_label, sort_order) VALUES (?, ?, ?, ?, ?)").run(crypto.randomUUID(), option.field_id, fix.to, fix.to, option.sort_order);
    const stillUsed = db
      .prepare("SELECT 1 AS here FROM inventory_item_values v JOIN inventory_items i ON i.id = v.item_id WHERE v.field_id = ? AND v.text_value = ? AND i.removed_at IS NULL LIMIT 1")
      .get(option.field_id, option.option_value);
    if (stillUsed) db.prepare("UPDATE inventory_category_field_options SET is_active = 0 WHERE id = ?").run(option.id);
    else db.prepare("DELETE FROM inventory_category_field_options WHERE id = ?").run(option.id);
    database.writeInventoryAudit(null, "CATEGORY_FIELD_OPTION", option.id, "RENAME", { optionValue: option.option_value }, { optionValue: fix.to, reason: BY }, BY);
  }
  return options.length;
}

/** Puts every wrong name right, once, on the store computer. Returns what it did, or null when not run here. */
export function fixStoreNamesOnce(database: SqliteDatabase, now: string): StoreNameFixOutcome | null {
  const { db } = database;
  if (db.prepare("SELECT 1 AS here FROM app_settings WHERE setting_key = ?").get(STORE_NAME_FIXES_DONE_KEY) !== undefined) return null;
  if (!holdsLease(db, "RAW_MATERIAL_STORE")) return null;
  const outcome: StoreNameFixOutcome = { renamed: [], merged: [], skipped: [], options: 0 };
  db.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    for (const item of misnamedItems(database)) {
      const done = fixItem(database, item, now);
      if (done.renamed) outcome.renamed.push(done.renamed);
      if (done.merged) outcome.merged.push(done.merged);
      if (done.skipped) outcome.skipped.push(done.skipped);
    }
    const result = { ...outcome, options: fixOptions(database) };
    db.prepare("INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)").run(STORE_NAME_FIXES_DONE_KEY, JSON.stringify(result), now);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
