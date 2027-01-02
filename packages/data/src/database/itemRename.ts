// RENAMING A MATERIAL (owner, 2 Jan 2027: "give edit product name option in store, not the one with QR, everything else").
//
// A material's name is its category path and its attribute values ("DANA — FAST — BLACK"), and those same values are its
// identity (signature_hash, UNIQUE per category). So a rename is a change of those values, in its own category, and
// everything derived from them is rebuilt with it, exactly as a move to another category does (inventoryMoves.ts):
//
//   * refused once any QR label exists for it: a printed label carries the old name, and a scan of it must still
//     say what is on the packet;
//   * refused when another material of the category already is that combination (the same rule as creating one);
//   * every required attribute keeps an answer;
//   * a colour's hand-typed Urdu belongs to the old colour, so it is cleared when the colour changes.
//
// Its code, stock, movements and history are untouched. The change replicates as the material's next revision
// (masterCapture.ts marks the record from these very writes), under the store's lease like every material write.

import type { SqliteDatabase } from "../sqliteDatabase.js";
import { normalizeInventoryText } from "./shared.js";

export interface RenameInventoryItemInput {
  itemId: string;
  /** The new answers, by field key; a key left out keeps its answer. */
  values: Record<string, string>;
  renamedBy?: string;
}

type Held = Map<string, { valueId: string; text: string | null; number: number | null }>;

const heldValues = (db: SqliteDatabase, itemId: string): Held => {
  const rows = db.db
    .prepare("SELECT f.field_key, v.id, v.text_value, v.number_value FROM inventory_item_values v JOIN inventory_category_fields f ON f.id = v.field_id WHERE v.item_id = ?")
    .all(itemId) as Array<{ field_key: string; id: string; text_value: string | null; number_value: number | null }>;
  return new Map(rows.map((row) => [row.field_key, { valueId: row.id, text: row.text_value, number: row.number_value }]));
};

/** The answers after the rename: the held ones, overwritten by what was typed, tidied as creation tidies them. */
const mergedValues = (fields: Array<Record<string, unknown>>, held: Held, typed: Record<string, string>): Record<string, string> => {
  const merged: Record<string, string> = {};
  for (const field of fields) {
    if (String(field.field_type) === "UNIT") continue;
    const key = String(field.field_key);
    const current = held.get(key);
    const before = current ? (current.text ?? (current.number == null ? "" : String(current.number))) : "";
    merged[key] = key in typed ? normalizeInventoryText(typed[key]) : before;
  }
  return merged;
};

const refusal = (db: SqliteDatabase, input: RenameInventoryItemInput, categoryId: string, fields: Array<Record<string, unknown>>, values: Record<string, string>): string | null => {
  const labels = (db.db.prepare("SELECT COUNT(1) AS n FROM raw_material_qrs WHERE item_id = ?").get(input.itemId) as { n: number }).n;
  if (labels > 0) return "This material already has QR labels printed with its name, so its name cannot be changed.";
  const missing = fields.filter((field) => String(field.field_type) !== "UNIT" && field.is_required && !values[String(field.field_key)]);
  if (missing.length > 0) return `${missing.map((field) => String(field.label)).join(", ")} cannot be left empty.`;
  const number = fields.find((field) => String(field.field_type) === "NUMBER" && values[String(field.field_key)] && !Number.isFinite(Number(values[String(field.field_key)])));
  if (number) return `${String(number.label)} must be a number.`;
  const signature = db.inventorySignature(categoryId, fields, values);
  const twin = db.db.prepare("SELECT item_code, display_name FROM inventory_items WHERE category_id = ? AND signature_hash = ? AND id <> ? LIMIT 1")
    .get(categoryId, signature.hash, input.itemId) as { item_code: string; display_name: string } | undefined;
  return twin ? `That name is already ${twin.display_name} (${twin.item_code}).` : null;
};

/** Writes one answer: changed in place, added, or taken away when emptied. A colour's own Urdu goes with the old colour. */
const writeValue = (db: SqliteDatabase, itemId: string, field: Record<string, unknown>, held: Held, value: string): void => {
  const current = held.get(String(field.field_key));
  const isNumber = String(field.field_type) === "NUMBER";
  const text = isNumber ? null : value;
  const number = isNumber ? Number(value) : null;
  if (!value) {
    if (current) db.db.prepare("DELETE FROM inventory_item_values WHERE id = ?").run(current.valueId);
    return;
  }
  if (current) {
    db.db.prepare("UPDATE inventory_item_values SET text_value = ?, number_value = ?, text_value_urdu = NULL WHERE id = ?").run(text, number, current.valueId);
    return;
  }
  db.db.prepare("INSERT INTO inventory_item_values (id, item_id, field_id, text_value, number_value, text_value_urdu) VALUES (?, ?, ?, ?, ?, NULL)")
    .run(crypto.randomUUID(), itemId, String(field.id), text, number);
};

const sameAnswer = (held: Held, key: string, value: string): boolean => {
  const current = held.get(key);
  const before = current ? (current.text ?? (current.number == null ? "" : String(current.number))) : "";
  return before === value;
};

export const itemRenameMethods = {
  /** Renames a material by changing its attribute answers; returns its new name. See the rules above. */
  renameInventoryItem(this: SqliteDatabase, input: RenameInventoryItemInput): { itemCode: string; displayName: string } {
    const item = this.db.prepare("SELECT id, item_code, display_name, category_id, removed_at FROM inventory_items WHERE id = ?")
      .get(input.itemId) as { id: string; item_code: string; display_name: string; category_id: string; removed_at: string | null } | undefined;
    if (!item || item.removed_at) throw new Error("Raw material not found.");
    this.db.exec("BEGIN IMMEDIATE TRANSACTION");
    try {
      const fields = this.effectiveCategoryFields(item.category_id);
      const held = heldValues(this, item.id);
      const values = mergedValues(fields, held, input.values);
      const refused = refusal(this, input, item.category_id, fields, values);
      if (refused) throw new Error(refused);
      const changed = fields.filter((field) => String(field.field_type) !== "UNIT" && !sameAnswer(held, String(field.field_key), values[String(field.field_key)] ?? ""));
      if (changed.length === 0) throw new Error("Nothing was changed.");
      for (const field of changed) writeValue(this, item.id, field, held, values[String(field.field_key)] ?? "");
      const displayName = this.buildInventoryDisplayName(this.categoryPathName(item.category_id), fields, values);
      const now = new Date().toISOString();
      this.db.prepare("UPDATE inventory_items SET display_name = ?, signature_hash = ?, updated_by = ?, updated_at = ? WHERE id = ?")
        .run(displayName, this.inventorySignature(item.category_id, fields, values).hash, input.renamedBy ?? null, now, item.id);
      this.writeInventoryAudit(item.id, "ITEM", item.id, "RENAME", { displayName: item.display_name }, { displayName }, input.renamedBy);
      this.db.exec("COMMIT");
      return { itemCode: item.item_code, displayName };
    } catch (error) {
      try { this.db.exec("ROLLBACK"); } catch { /* no transaction open */ }
      throw error;
    }
  },
};

export type ItemRenameMethods = typeof itemRenameMethods;
