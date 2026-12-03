import { STOCK_EVENT_NOTE } from "@erp/domain";
import type { SqliteDatabase } from "../sqliteDatabase.js";
import { holdsLease } from "./hrColours.js";
import { normalizeInventoryText } from "./shared.js";

// MISSPELT STORE NAMES PUT RIGHT (owner, 3 Dec 2026): "NEVY is NAVY, C GREN is C GREEN سی گرین, SEND GREY is Sand Grey,
// D GREY and DARK GREY are same colors, DARK TEL is DARK TEAL, LIGHT COFFE is LIGHT COFFEE, REDUSER is REDUCER",
// "D GREY AND DARK GREY ARE SAME COLOR, MERGE THEM", and then "navy and navy blue are different colors": NEVY BLUE is
// NAVY BLUE, never NAVY.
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
// v0.6.21 and v0.6.22 made NEVY BLUE into NAVY. Should one of them have run here first, this run puts that right before
// anything else (undoNevyBlueAsNavy): those materials become NAVY BLUE again, and any NEVY stock merged into them goes
// back, by the opposite ADJUST movements, so NEVY becomes a NAVY of its own.
//
// Old vouchers and notes keep the words they were written with: that is what was typed then.

export interface StoreNameFix {
  readonly from: string;
  readonly to: string;
  /** The right name's Urdu, written on each renamed material, when the owner gave it. */
  readonly urdu?: string;
}

/** Shared by both lists: everything but the blues. */
const COMMON_FIXES: readonly StoreNameFix[] = [
  { from: "NEVY", to: "NAVY" },
  { from: "C GREN", to: "C GREEN", urdu: "سی گرین" },
  { from: "SEND GREY", to: "SAND GREY" },
  { from: "D GREY", to: "DARK GREY" },
  { from: "DGREY", to: "DARK GREY" },
  { from: "DARK TEL", to: "DARK TEAL" },
  { from: "LIGHT COFFE", to: "LIGHT COFFEE" },
  { from: "FAST REDUSER", to: "FAST REDUCER" },
];

export const STORE_NAME_FIXES: readonly StoreNameFix[] = [...COMMON_FIXES, { from: "NEVY BLUE", to: "NAVY BLUE" }];

/** The list v0.6.21 and v0.6.22 carried (NEVY BLUE as NAVY). Kept so the correction, and its test, know what they ran. */
export const FIRST_STORE_NAME_FIXES: readonly StoreNameFix[] = [...COMMON_FIXES, { from: "NEVY BLUE", to: "NAVY" }];

/** Written by v0.6.21/v0.6.22 when their run was done. */
export const FIRST_STORE_NAME_FIXES_DONE_KEY = "data.store_name_fixes_2026_12_03";
export const STORE_NAME_FIXES_DONE_KEY = "data.store_name_fixes_2026_12_03_navy_blue";
export const STORE_NAME_FIXES_ERROR_KEY = "data.store_name_fixes_error";
const BY = "Store name fixes (owner, 3 Dec 2026)";
const UNDO_BY = "NEVY BLUE is NAVY BLUE (owner, 3 Dec 2026)";

export interface StoreNameFixOutcome {
  readonly renamed: string[];
  readonly merged: string[];
  readonly skipped: string[];
  readonly options: number;
  readonly undone: string[];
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

const fixOf = (fixes: readonly StoreNameFix[], value: unknown): StoreNameFix | undefined => {
  const text = normalizeInventoryText(value);
  return fixes.find((fix) => fix.from === text);
};

const wrongNamesOf = (fixes: readonly StoreNameFix[]) => {
  const names = fixes.map((fix) => fix.from);
  return { names, placeholders: names.map(() => "?").join(", ") };
};

/** Every material (not removed) holding a wrong name, the ones in use first. */
const misnamedItems = (database: SqliteDatabase, fixes: readonly StoreNameFix[]): ItemRow[] => {
  const wrong = wrongNamesOf(fixes);
  return database.db
    .prepare(
      `SELECT DISTINCT i.id, i.item_code, i.category_id, i.status, i.display_name
         FROM inventory_items i JOIN inventory_item_values v ON v.item_id = i.id
        WHERE i.removed_at IS NULL AND upper(trim(v.text_value)) IN (${wrong.placeholders})
        ORDER BY CASE i.status WHEN 'ACTIVE' THEN 0 ELSE 1 END, i.item_code`
    )
    .all(...wrong.names) as unknown as ItemRow[];
};

interface HeldValue {
  readonly id: string;
  readonly field_key: string;
  readonly text_value: string | null;
  readonly number_value: number | null;
  readonly text_value_urdu: string | null;
}

const heldValues = (database: SqliteDatabase, itemId: string): HeldValue[] =>
  database.db
    .prepare(
      `SELECT v.id, f.field_key, v.text_value, v.number_value, v.text_value_urdu
         FROM inventory_item_values v JOIN inventory_category_fields f ON f.id = v.field_id WHERE v.item_id = ?`
    )
    .all(itemId) as unknown as HeldValue[];

/** The material's values with the right names in, and the value rows that change. */
function correctedValues(database: SqliteDatabase, fixes: readonly StoreNameFix[], itemId: string) {
  const values: Record<string, unknown> = {};
  const changes: Array<{ id: string; to: string; urdu: string | null }> = [];
  for (const row of heldValues(database, itemId)) {
    const fix = fixOf(fixes, row.text_value);
    values[row.field_key] = fix ? fix.to : (row.text_value ?? row.number_value);
    if (fix) changes.push({ id: row.id, to: fix.to, urdu: fix.urdu ?? row.text_value_urdu });
  }
  return { values, changes };
}

const signatureOf = (database: SqliteDatabase, item: ItemRow, values: Record<string, unknown>): string =>
  database.inventorySignature(item.category_id, database.effectiveCategoryFields(item.category_id), values).hash;

/** The material's display name and signature rebuilt from the values it holds now. */
function restamp(database: SqliteDatabase, item: ItemRow, now: string, by: string): string {
  const values: Record<string, unknown> = {};
  for (const row of heldValues(database, item.id)) values[row.field_key] = row.text_value ?? row.number_value;
  const fields = database.effectiveCategoryFields(item.category_id);
  const displayName = database.buildInventoryDisplayName(database.categoryPathName(item.category_id), fields, values);
  database.db
    .prepare("UPDATE inventory_items SET display_name = ?, signature_hash = ?, updated_by = ?, updated_at = ? WHERE id = ?")
    .run(displayName, signatureOf(database, item, values), by, now, item.id);
  database.writeInventoryAudit(item.id, "ITEM", item.id, "RENAME", { displayName: item.display_name }, { displayName, reason: by }, by);
  return displayName;
}

function renameItem(database: SqliteDatabase, item: ItemRow, changes: ReturnType<typeof correctedValues>["changes"], now: string): string {
  for (const change of changes) {
    database.db.prepare("UPDATE inventory_item_values SET text_value = ?, text_value_urdu = ? WHERE id = ?").run(change.to, change.urdu, change.id);
  }
  return `${item.item_code}: ${item.display_name} → ${restamp(database, item, now, BY)}`;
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

/** Moves stock between two materials by a pair of ADJUST movements noted MERGED, nothing converted. */
function moveStock(database: SqliteDatabase, from: { id: string; code: string }, to: { id: string; code: string }, quantity: number, unitId: string, by: string): void {
  const note = `${STOCK_EVENT_NOTE.MERGED} — ${from.code} into ${to.code} — ${by}`;
  const move = { eventType: "ADJUST" as const, unitId, createdBy: by, includeInactive: true, note };
  database.applyInventoryStockChange({ ...move, itemId: from.id, quantity: -quantity });
  database.applyInventoryStockChange({ ...move, itemId: to.id, quantity });
}

/** The misspelt material's stock onto its twin, the misspelt one switched off. Returns what it did, or why not. */
function mergeItem(database: SqliteDatabase, item: ItemRow, twin: Twin): { merged?: string; skipped?: string } {
  const blocker = mergeBlocker(database, item, twin);
  if (blocker !== null) return { skipped: `${item.display_name}: not merged, ${blocker}` };
  const balance = balanceOf(database, item.id);
  const quantity = balance?.quantity_on_hand ?? 0;
  if (quantity !== 0 && balance) moveStock(database, { id: item.id, code: item.item_code }, { id: twin.id, code: twin.item_code }, quantity, balance.unit_id, BY);
  if (item.status === "ACTIVE") database.setInventoryItemStatus({ itemId: item.id, status: "INACTIVE", updatedBy: BY });
  if (item.status === "ACTIVE" && twin.status !== "ACTIVE") database.setInventoryItemStatus({ itemId: twin.id, status: "ACTIVE", updatedBy: BY });
  database.writeInventoryAudit(item.id, "ITEM", item.id, "MERGE", { itemCode: item.item_code, quantity }, { into: twin.item_code, reason: BY }, BY);
  return { merged: `${item.item_code} ${item.display_name} → ${twin.item_code} (${quantity})` };
}

/** One material: renamed, merged into the material that already has the right name, or left (already merged before). */
function fixItem(database: SqliteDatabase, fixes: readonly StoreNameFix[], item: ItemRow, now: string): { renamed?: string; merged?: string; skipped?: string } {
  const fixed = correctedValues(database, fixes, item.id);
  const signature = signatureOf(database, item, fixed.values);
  const twin = database.db
    .prepare("SELECT id, item_code, status FROM inventory_items WHERE category_id = ? AND signature_hash = ? AND id <> ? AND removed_at IS NULL LIMIT 1")
    .get(item.category_id, signature, item.id) as Twin | undefined;
  if (!twin) return { renamed: renameItem(database, item, fixed.changes, now) };
  // Switched off and empty beside its twin: an earlier run already made the two one.
  if (item.status !== "ACTIVE" && (balanceOf(database, item.id)?.quantity_on_hand ?? 0) === 0) return {};
  return mergeItem(database, item, twin);
}

interface OptionRow {
  readonly id: string;
  readonly field_id: string;
  readonly option_value: string;
  readonly sort_order: number;
  readonly is_active: number;
}

/** The right name offered by a field's dropdown, put back in use if it was hidden. */
function offerOption(database: SqliteDatabase, fieldId: string, value: string, sortOrder: number, active: boolean): void {
  const { db } = database;
  const right = db.prepare("SELECT id FROM inventory_category_field_options WHERE field_id = ? AND option_value = ?").get(fieldId, value) as { id: string } | undefined;
  if (right && active) db.prepare("UPDATE inventory_category_field_options SET is_active = 1 WHERE id = ? AND is_active = 0").run(right.id);
  if (!right) db.prepare("INSERT INTO inventory_category_field_options (id, field_id, option_value, display_label, sort_order) VALUES (?, ?, ?, ?, ?)").run(crypto.randomUUID(), fieldId, value, value, sortOrder);
}

/** Each dropdown offers the right name; the wrong one stays (hidden) only while a material still carries it. */
function fixOptions(database: SqliteDatabase, fixes: readonly StoreNameFix[]): number {
  const { db } = database;
  const wrong = wrongNamesOf(fixes);
  const options = db
    .prepare(`SELECT id, field_id, option_value, sort_order, is_active FROM inventory_category_field_options WHERE upper(trim(option_value)) IN (${wrong.placeholders})`)
    .all(...wrong.names) as unknown as OptionRow[];
  for (const option of options) {
    const fix = fixOf(fixes, option.option_value);
    if (!fix) continue;
    offerOption(database, option.field_id, fix.to, option.sort_order, option.is_active === 1);
    const stillUsed = db
      .prepare("SELECT 1 AS here FROM inventory_item_values v JOIN inventory_items i ON i.id = v.item_id WHERE v.field_id = ? AND v.text_value = ? AND i.removed_at IS NULL LIMIT 1")
      .get(option.field_id, option.option_value);
    if (stillUsed) db.prepare("UPDATE inventory_category_field_options SET is_active = 0 WHERE id = ? AND is_active = 1").run(option.id);
    else db.prepare("DELETE FROM inventory_category_field_options WHERE id = ?").run(option.id);
    database.writeInventoryAudit(null, "CATEGORY_FIELD_OPTION", option.id, "RENAME", { optionValue: option.option_value }, { optionValue: fix.to, reason: BY }, BY);
  }
  return options.length;
}

interface AuditRow {
  readonly item_id: string;
  readonly old_value_json: string | null;
  readonly new_value_json: string | null;
}

const auditOf = (database: SqliteDatabase, action: string): AuditRow[] =>
  database.db
    .prepare("SELECT item_id, old_value_json, new_value_json FROM inventory_item_audit WHERE action = ? AND changed_by = ? AND item_id IS NOT NULL ORDER BY created_at")
    .all(action, BY) as unknown as AuditRow[];

const jsonText = (json: string | null, key: string): string => {
  const parsed: unknown = json ? JSON.parse(json) : null;
  const value = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>)[key] : undefined;
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
};

const itemRow = (database: SqliteDatabase, id: string): ItemRow | undefined =>
  database.db.prepare("SELECT id, item_code, category_id, status, display_name FROM inventory_items WHERE id = ?").get(id) as ItemRow | undefined;

/** v0.6.21/v0.6.22 ran here first: what it made NAVY out of NEVY BLUE is NAVY BLUE again, and NEVY stock merged into it goes back. */
function undoNevyBlueAsNavy(database: SqliteDatabase, now: string): string[] {
  const undone: string[] = [];
  const blues = auditOf(database, "RENAME").filter((row) => /(^| — )NEVY BLUE( — |$)/.test(jsonText(row.old_value_json, "displayName")));
  const blueCodes = new Map<string, ItemRow>();
  for (const row of blues) {
    const item = itemRow(database, row.item_id);
    if (!item) continue;
    for (const value of heldValues(database, item.id).filter((held) => held.text_value === "NAVY")) {
      database.db.prepare("UPDATE inventory_item_values SET text_value = 'NAVY BLUE' WHERE id = ?").run(value.id);
      const field = database.db.prepare("SELECT field_id FROM inventory_item_values WHERE id = ?").get(value.id) as { field_id: string };
      offerOption(database, field.field_id, "NAVY BLUE", 0, true);
    }
    undone.push(`${item.item_code}: ${item.display_name} → ${restamp(database, item, now, UNDO_BY)}`);
    blueCodes.set(item.item_code, item);
  }
  for (const merge of auditOf(database, "MERGE")) {
    const into = blueCodes.get(jsonText(merge.new_value_json, "into"));
    const source = itemRow(database, merge.item_id);
    const quantity = Number(jsonText(merge.old_value_json, "quantity") || 0);
    if (!into || !source || quantity === 0) continue;
    const unitId = balanceOf(database, into.id)?.unit_id;
    if (!unitId) continue;
    moveStock(database, { id: into.id, code: into.item_code }, { id: source.id, code: source.item_code }, quantity, unitId, UNDO_BY);
    undone.push(`${quantity} back from ${into.item_code} to ${source.item_code}`);
  }
  return undone;
}

/** Puts every wrong name right, once, on the store computer. Returns what it did, or null when not run here. */
export function fixStoreNamesOnce(database: SqliteDatabase, now: string, fixes: readonly StoreNameFix[] = STORE_NAME_FIXES, doneKey = STORE_NAME_FIXES_DONE_KEY): StoreNameFixOutcome | null {
  const { db } = database;
  const ran = (key: string) => db.prepare("SELECT 1 AS here FROM app_settings WHERE setting_key = ?").get(key) !== undefined;
  if (ran(doneKey)) return null;
  if (!holdsLease(db, "RAW_MATERIAL_STORE")) return null;
  const outcome = { renamed: [] as string[], merged: [] as string[], skipped: [] as string[], undone: [] as string[] };
  db.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    if (fixes === STORE_NAME_FIXES && ran(FIRST_STORE_NAME_FIXES_DONE_KEY)) outcome.undone.push(...undoNevyBlueAsNavy(database, now));
    for (const item of misnamedItems(database, fixes)) {
      const done = fixItem(database, fixes, item, now);
      if (done.renamed) outcome.renamed.push(done.renamed);
      if (done.merged) outcome.merged.push(done.merged);
      if (done.skipped) outcome.skipped.push(done.skipped);
    }
    const result = { ...outcome, options: fixOptions(database, fixes) };
    db.prepare("INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)").run(doneKey, JSON.stringify(result), now);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
