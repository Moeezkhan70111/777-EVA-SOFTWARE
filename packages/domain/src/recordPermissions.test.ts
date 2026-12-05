import test from "node:test";
import assert from "node:assert/strict";
import { PERMISSION } from "./constants.js";
import {
  ADMIN_ONLY,
  RECORD_ACTION,
  RECORD_TYPE_PERMISSIONS,
  SYSTEM_PERMISSION,
  mayWriteRecord,
  recordTypePermissionRows,
} from "./recordPermissions.js";

const person = (...codes: string[]) => ({ permissions: new Set(codes), isAdmin: false });
const admin = { permissions: new Set<string>(), isAdmin: true };
const systemActor = person(SYSTEM_PERMISSION.ARTICLE_COLOURS);

// docs/58 §4 rows 1–34, plus PICTURE (the 35th once cloud 045 is applied).
const THE_35 = [
  "PARTY", "PARTY_GROUP", "ARTICLE_SIZE", "ARTICLE_SERIES", "PRODUCT_GROUP", "PRODUCT_SUB_GROUP", "PRODUCT_TYPE", "MAIN_GROUP",
  "COLOR_TRANSLATION", "MACHINE", "WORK_SECTION", "INVENTORY_UNIT", "UNIT_LADDER_PRESET", "INVENTORY_CATEGORY", "INVENTORY_ITEM",
  "STORE_HAND_VOUCHER", "PARTY_CLAIM_REQUEST", "MANUAL_PRODUCTION_ENTRY", "PRODUCTION_DAY", "CARTON_STOCK_ADJUSTMENT", "GATEPASS",
  "GATEPASS_ORDER_ALLOCATION", "SALE_VOUCHER", "SALE_RETURN", "CUSTOMER_ORDER", "ARTICLE_COLOR_REQUEST", "CASH_VOUCHER",
  "PURCHASE_VOUCHER", "EMPLOYEE", "PARTY_OPENING_BALANCE", "LEDGER_ARCHIVE_STATEMENT", "LEDGER_ARCHIVE_ENTRY_PAGE", "PARTY_CLAIM",
  "PARTY_CLAIM_REJECTION", "PICTURE",
];

test("every one of the 34 record types, and PICTURE, has a create rule; no other type is named", () => {
  const types = new Set(RECORD_TYPE_PERMISSIONS.map((entry) => entry.aggregateType));
  assert.deepEqual([...types].sort(), [...THE_35].sort());
  for (const type of THE_35) {
    const creates = RECORD_TYPE_PERMISSIONS.some((entry) => entry.aggregateType === type && entry.action.startsWith("create") || entry.aggregateType === type && entry.action === RECORD_ACTION.ADD_MACHINE);
    assert.ok(creates, `${type} has no create rule`);
  }
});

test("each (type, action) pair appears once, and every code is a real permission, the admin marker or the system one", () => {
  const pairs = RECORD_TYPE_PERMISSIONS.map((entry) => `${entry.aggregateType}/${entry.action}`);
  assert.equal(new Set(pairs).size, pairs.length);
  const known = new Set<string>([...Object.values(PERMISSION), ADMIN_ONLY, ...Object.values(SYSTEM_PERMISSION)]);
  for (const entry of RECORD_TYPE_PERMISSIONS) {
    assert.ok(entry.anyOf.length > 0, `${entry.aggregateType}/${entry.action} has no alternative`);
    for (const codes of entry.anyOf) for (const code of codes) assert.ok(known.has(code), `${code} is not a permission`);
  }
});

test("alternatives are OR, codes inside one are AND", () => {
  assert.equal(mayWriteRecord(person("settings"), "COLOR_TRANSLATION", "create"), true);
  assert.equal(mayWriteRecord(person("raw-material-setup"), "COLOR_TRANSLATION", "create"), true);
  assert.equal(mayWriteRecord(person("gatepass"), "GATEPASS", "change"), false);
  assert.equal(mayWriteRecord(person("gatepass", "gatepass-edit"), "GATEPASS", "change"), true);
});

test("an admin passes every row except the system actor's; nobody else passes an admin-only row", () => {
  assert.equal(mayWriteRecord(admin, "CARTON_STOCK_ADJUSTMENT", "create"), true);
  assert.equal(mayWriteRecord(person(ADMIN_ONLY, "stock"), "CARTON_STOCK_ADJUSTMENT", "create"), false);
  assert.equal(mayWriteRecord(admin, "ARTICLE_SIZE", RECORD_ACTION.FILL_COLOUR_GAPS), false);
  assert.equal(mayWriteRecord(systemActor, "ARTICLE_SIZE", RECORD_ACTION.FILL_COLOUR_GAPS), true);
  assert.equal(mayWriteRecord(systemActor, "ARTICLE_COLOR_REQUEST", RECORD_ACTION.FULFIL), true);
  // The system actor holds nothing else.
  assert.equal(mayWriteRecord(systemActor, "ARTICLE_SIZE", "change"), false);
  assert.equal(mayWriteRecord(systemActor, "ARTICLE_SIZE", RECORD_ACTION.CHANGE_COLOURS), false);
});

test("the owner's decisions of 5 Dec 2026: M1–M5", () => {
  // M1: importing an old ledger needs Cash Voucher; withdrawing it, Admin.
  assert.equal(mayWriteRecord(person("cash-voucher-form"), "LEDGER_ARCHIVE_STATEMENT", "create"), true);
  assert.equal(mayWriteRecord(person("cash-voucher-form"), "LEDGER_ARCHIVE_STATEMENT", "cancel"), false);
  // M2: anyone with Enter Orders may ask for a colour.
  assert.equal(mayWriteRecord(person("orders-enter"), "ARTICLE_COLOR_REQUEST", "create"), true);
  // M3: an article's colours by hand stay Admin, even for Product Master.
  assert.equal(mayWriteRecord(person("product-form"), "ARTICLE_SIZE", RECORD_ACTION.CHANGE_COLOURS), false);
  // M4: machines keep both permissions.
  assert.equal(mayWriteRecord(person("stock"), "MACHINE", RECORD_ACTION.CREATE_MACHINE), true);
  assert.equal(mayWriteRecord(person("stock"), "MACHINE", RECORD_ACTION.ADD_MACHINE), false);
  assert.equal(mayWriteRecord(person("machine-program"), "MACHINE", RECORD_ACTION.ADD_MACHINE), true);
  // M5: removing a material for good needs only Store Scanning.
  assert.equal(mayWriteRecord(person("store-scanning"), "INVENTORY_ITEM", RECORD_ACTION.REMOVE_FOR_GOOD), true);
});

test("U11: a work section and a material's movement settings need a permission", () => {
  assert.equal(mayWriteRecord(person(), "WORK_SECTION", "create"), false);
  assert.equal(mayWriteRecord(person("raw-material-setup"), "WORK_SECTION", "create"), true);
  assert.equal(mayWriteRecord(person("stock"), "INVENTORY_ITEM", RECORD_ACTION.CHANGE_MOVEMENT_CONFIG), true);
});

test("a pair the table does not know is refused", () => {
  assert.equal(mayWriteRecord(admin, "NO_SUCH_TYPE", "create"), false);
  assert.equal(mayWriteRecord(person("party-form"), "PARTY", "explode"), false);
});

test("the flattened rows number each alternative from 1", () => {
  const rows = recordTypePermissionRows().filter((entry) => entry.aggregateType === "COLOR_TRANSLATION" && entry.action === "create");
  assert.deepEqual(rows.map((entry) => [entry.alternative, entry.codes]), [[1, ["settings"]], [2, ["raw-material-setup"]]]);
});
