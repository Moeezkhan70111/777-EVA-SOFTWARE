import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SqliteDatabase } from "./sqliteDatabase.js";

// LOCAL GROUP PARTIES SHOW IN THE SHOWROOM BY DEFAULT (owner, 21 Dec 2026, local 144): a LOCAL party is allowed until
// someone switches it off, and the off stays; a party of any other group is allowed only when ticked.

function withDb(run: (db: SqliteDatabase) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "erp-showroom-local-"));
  const db = new SqliteDatabase({ dbPath: path.join(dir, "erp.db"), schemaPath: path.resolve(process.cwd(), "src/local-schema.sql") });
  db.setNumberBlock(1, "test");
  try {
    run(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const customer = (db: SqliteDatabase, partyName: string, partyGroupId: string, showroomAllowed?: boolean) =>
  db.createParty({ partyName, partyType: "CUSTOMER", city: "Lahore", status: "ACTIVE", partyGroupId, showroomAllowed });

test("a LOCAL party is allowed by default, an off stays off, another group needs the tick", () => {
  withDb((db) => {
    const local = db.createPartyGroup({ groupName: "Local" });
    const other = db.createPartyGroup({ groupName: "KARACHI" });
    const byGroup = customer(db, "AHMED", local);
    const switchedOff = customer(db, "BILAL", local, false);
    const plain = customer(db, "CHAUDHRY", other);
    const ticked = customer(db, "DANISH", other, true);

    assert.equal(db.getParty(byGroup)?.showroomAllowed, true);
    assert.equal(db.getParty(byGroup)?.showroomChoice, null);
    assert.equal(db.getParty(switchedOff)?.showroomAllowed, false);
    assert.equal(db.getParty(switchedOff)?.showroomChoice, false);
    assert.equal(db.getParty(plain)?.showroomAllowed, false);
    assert.equal(db.getParty(ticked)?.showroomAllowed, true);

    db.updateParty(byGroup, { showroomAllowed: false });
    assert.equal(db.getParty(byGroup)?.showroomAllowed, false, "switching a LOCAL party off is kept");
    const listed = new Map(db.listParties({}).rows.map((row) => [row.partyName, row.showroomAllowed]));
    assert.deepEqual([listed.get("AHMED"), listed.get("BILAL"), listed.get("CHAUDHRY"), listed.get("DANISH")], [false, false, false, true]);
    db.updateParty(plain, { partyGroupId: local });
    assert.equal(db.getParty(plain)?.showroomAllowed, true, "moving a party into LOCAL shows it, nobody chose");
  });
});
