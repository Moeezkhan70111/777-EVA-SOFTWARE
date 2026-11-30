import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqliteDatabase } from "./sqliteDatabase.js";

// One day's dispatch by gatepass (owner, 30 Nov 2026): that day's gatepasses that went (not cancelled, not deleted),
// each with its party, cartons and bill, and the day's cartons by article, size and colour.

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-gatepass-dispatch-"));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "d.db"), schemaPath: path.resolve(process.cwd(), "src/local-schema.sql") });
  db.setNumberBlock(1, "test");
  const mama = db.createParty({ partyName: "MAMA CHAPPAL", partyType: "CUSTOMER", city: "Karachi", status: "ACTIVE" });
  const ali = db.createParty({ partyName: "ALI TRADERS", partyType: "CUSTOMER", city: "Lahore", status: "ACTIVE" });
  db.createProduct({ article: "SK6", color: "BLACK", size: "7/10", sellingPrice: 530, status: "ACTIVE" });
  db.createProduct({ article: "SK6", color: "NAVY", size: "7/10", sellingPrice: 530, status: "ACTIVE" });
  const variant = (color: string) => (db.db.prepare("SELECT id FROM product_variants WHERE article = 'SK6' AND color = ?").get(color) as { id: string }).id;
  const now = "2026-11-30T08:00:00.000Z";
  const gatepass = (id: string, number: number, partyId: string, date: string, status = "CREATED", deleted: string | null = null) =>
    db.db.prepare("INSERT INTO gatepasses (id, gatepass_number, party_id, gatepass_date, status, total_quantity, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)")
      .run(id, number, partyId, date, status, now, now, deleted);
  const line = (gatepassId: string, no: number, color: string, cartons: number) =>
    db.db.prepare("INSERT INTO gatepass_lines (id, gatepass_id, line_no, product_variant_id, article_snapshot, color_snapshot, size_snapshot, quantity, created_at) VALUES (?, ?, ?, ?, 'SK6', ?, '7/10', ?, ?)")
      .run(`${gatepassId}-${no}`, gatepassId, no, variant(color), color, cartons, now);
  gatepass("g1", 1, mama, "2026-11-30"); line("g1", 1, "BLACK", 20); line("g1", 2, "NAVY", 4);
  gatepass("g2", 2, ali, "2026-11-30", "BILLED"); line("g2", 1, "BLACK", 6);
  gatepass("g3", 3, ali, "2026-11-30", "CANCELLED"); line("g3", 1, "BLACK", 100);
  gatepass("g4", 4, ali, "2026-11-30", "CREATED", now); line("g4", 1, "BLACK", 100);
  gatepass("g5", 5, mama, "2026-11-29"); line("g5", 1, "BLACK", 100);
  db.db.prepare("INSERT INTO sale_vouchers (id, voucher_number, party_id, voucher_date, book_no, status, gatepass_id, created_at, updated_at) VALUES ('sv1', '200004', ?, '2026-11-30', 'B1', 'FINALIZED', 'g2', ?, ?)").run(ali, now, now);
  return { db, cleanup: () => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test("a day's dispatch is its gatepasses that went, each with party, cartons and bill", () => {
  const f = fixture();
  try {
    const day = f.db.getGatepassDispatchDay("2026-11-30");
    assert.deepEqual(day.gatepasses.map((g) => [g.gatepassNumber, g.partyName, g.city, g.cartons, g.billNumber]), [
      [1, "MAMA CHAPPAL", "Karachi", 24, null],
      [2, "ALI TRADERS", "Lahore", 6, "200004"],
    ]);
    assert.deepEqual(day.gatepasses[0]?.articles, ["SK6"]);
  } finally { f.cleanup(); }
});

test("the day's cartons by article, size and colour add up from the gatepasses that went only", () => {
  const f = fixture();
  try {
    assert.deepEqual(f.db.getGatepassDispatchDay("2026-11-30").lines, [
      { article: "SK6", size: "7/10", color: "BLACK", cartons: 26 },
      { article: "SK6", size: "7/10", color: "NAVY", cartons: 4 },
    ]);
    assert.deepEqual(f.db.getGatepassDispatchDay("2026-12-01"), { date: "2026-12-01", gatepasses: [], lines: [] });
    assert.deepEqual(f.db.getGatepassDispatchDay("not a date").gatepasses, []);
  } finally { f.cleanup(); }
});
