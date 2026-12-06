import test from "node:test";
import assert from "node:assert/strict";
import { bodySha256, readPersonSessionKey, signatureMatches, signatureMessage, signChange, type SignedChange } from "./recordSignature.js";

// A fixed vector. The cloud's verify_record_signature (cloud 051) was run on TEST with exactly these values and
// returned VALID for EXPECTED_SIGNATURE (docs/61, Stage 2 rehearsal): the two sides build the same message.
const KEY = { keyId: "00000000-0000-4000-8000-000000000001", secretHex: "11".repeat(32) };
const CHANGE: SignedChange = {
  changeId: "6f1c2d3e-4b5a-4c6d-8e7f-001122334455",
  aggregateType: "CASH_VOUCHER",
  recordId: "cv-200008",
  baseRevision: 3,
  bodyText: '{"amountPaisa":250000,"narration":"کرایہ"}',
  personId: "person-ahmed",
  deviceId: "fd435526-69ba-45f9-bfa0-c1f5933433cd",
  permissionVersion: 7,
};
export const EXPECTED_SIGNATURE = signChange(KEY, CHANGE);

test("the message is the format name and eight fields, one per line, with the body as its SHA-256", () => {
  const lines = signatureMessage(CHANGE).split("\n");
  assert.deepEqual(lines, [
    "777-record-signature-v1", CHANGE.changeId, "CASH_VOUCHER", "cv-200008", "3", bodySha256(CHANGE.bodyText),
    "person-ahmed", CHANGE.deviceId, "7",
  ]);
  assert.equal(signatureMessage({ ...CHANGE, baseRevision: null }).split("\n")[4], "");
  assert.equal(signatureMessage({ ...CHANGE, baseRevision: 0 }).split("\n")[4], "0");
});

test("a signature verifies, and any change to what it covers breaks it", () => {
  assert.match(EXPECTED_SIGNATURE, /^[0-9a-f]{64}$/);
  assert.equal(signatureMatches(KEY, CHANGE, EXPECTED_SIGNATURE), true);
  for (const tampered of [
    { ...CHANGE, bodyText: CHANGE.bodyText.replace("250000", "260000") },
    { ...CHANGE, personId: "person-usman" },
    { ...CHANGE, deviceId: "47c0dace-fe68-42cb-989c-e94f69c62c0f" },
    { ...CHANGE, baseRevision: 4 },
    { ...CHANGE, permissionVersion: 8 },
    { ...CHANGE, recordId: "cv-200009" },
  ]) {
    assert.equal(signatureMatches(KEY, tampered, EXPECTED_SIGNATURE), false);
  }
  assert.equal(signatureMatches({ ...KEY, secretHex: "22".repeat(32) }, CHANGE, EXPECTED_SIGNATURE), false);
  assert.equal(signatureMatches(KEY, CHANGE, "not-hex"), false);
});

test("a field that could forge another field cannot be signed", () => {
  assert.throws(() => signatureMessage({ ...CHANGE, recordId: "cv-1\nperson-admin" }), /cannot be signed/);
  assert.throws(() => signatureMessage({ ...CHANGE, permissionVersion: 0 }), /permissionVersion/);
  assert.throws(() => signatureMessage({ ...CHANGE, baseRevision: -1 }), /baseRevision/);
  assert.throws(() => signChange({ ...KEY, secretHex: "zz" }, CHANGE), /32-byte/);
});

test("a key from the cloud is read strictly", () => {
  assert.deepEqual(readPersonSessionKey({ keyId: KEY.keyId, secret: KEY.secretHex }), KEY);
  assert.equal(readPersonSessionKey({ keyId: KEY.keyId, secret: "11" }), null);
  assert.equal(readPersonSessionKey({ keyId: "x", secret: KEY.secretHex }), null);
  assert.equal(readPersonSessionKey(null), null);
});
