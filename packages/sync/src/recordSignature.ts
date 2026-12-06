// SIGNED WRITES: which person made a queued change (docs/57 §10.1, docs/58 U1, Stage 2).
//
// The computer's cloud login is shared by everyone who uses that computer, so it cannot say which PERSON made a change
// pushed hours later. At an online sign-in the cloud issues a PERSON SESSION KEY for that person on that computer
// (cloud 051, verify_login). Every change the person queues is signed with it; the cloud verifies the signature with the
// key it issued (verify_record_signature) and so knows who made it.
//
// HMAC-SHA256, the same in both places: here with node:crypto, there with pgcrypto's hmac(). The message is built
// exactly the same way in both, from text fields joined by newlines, so neither side has to agree on how JSON is laid
// out: the body is covered by the SHA-256 of the body text as it is sent, never re-serialised.
//
// NOTHING SIGNS A PUSH YET. Pushes still go through push_leased_record, which takes no signature; push_record, which
// does, is Stage 3. This module and the cloud's verifier are built and tested against each other now (Stage 2).
//
// HONEST LIMIT (docs/57 §10.1): someone in control of a computer's Windows account can sign as anyone who signed in
// there in the last 7 days. The signature proves "made through this computer by this person's session", not more.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** The format's name, first in every message: a later format can never be mistaken for this one. */
export const SIGNATURE_FORMAT = "777-record-signature-v1";

/** What a signature covers. */
export interface SignedChange {
  /** The change id (Stage 1, a UUID per queued revision). */
  readonly changeId: string;
  readonly aggregateType: string;
  readonly recordId: string;
  /** The cloud revision the change was made on; null when unknown (Stage 1), 0 for a new record. */
  readonly baseRevision: number | null;
  /** The body exactly as it is sent, as text. */
  readonly bodyText: string;
  readonly personId: string;
  /** The computer (device_accounts.device_id). */
  readonly deviceId: string;
  /** people.permission_version when the change was made (cloud 047). */
  readonly permissionVersion: number;
}

/** A person session key: its id, and the secret the cloud issued with it (64 hex characters, 32 bytes). */
export interface PersonSessionKey {
  readonly keyId: string;
  readonly secretHex: string;
}

const FIELD = /^[^\n\r]{1,200}$/;
const SECRET_HEX = /^[0-9a-f]{64}$/;

/** Why a change cannot be signed, or null when it can. A field holding a line break could forge another field. */
export function signatureProblem(change: SignedChange): string | null {
  for (const [name, value] of [
    ["changeId", change.changeId], ["aggregateType", change.aggregateType], ["recordId", change.recordId],
    ["personId", change.personId], ["deviceId", change.deviceId],
  ] as const) {
    if (!FIELD.test(value)) return `${name} must be one line of 1 to 200 characters`;
  }
  if (change.baseRevision !== null && !(Number.isInteger(change.baseRevision) && change.baseRevision >= 0)) return "baseRevision must be a whole number from 0, or null";
  if (!(Number.isInteger(change.permissionVersion) && change.permissionVersion >= 1)) return "permissionVersion must be a whole number from 1";
  return null;
}

export const bodySha256 = (bodyText: string): string => createHash("sha256").update(bodyText, "utf8").digest("hex");

/** The text that is signed. verify_record_signature (cloud 051) builds the same text from the same fields. */
export function signatureMessage(change: SignedChange): string {
  const problem = signatureProblem(change);
  if (problem !== null) throw new Error(`This change cannot be signed: ${problem}.`);
  return [
    SIGNATURE_FORMAT,
    change.changeId,
    change.aggregateType,
    change.recordId,
    change.baseRevision === null ? "" : String(change.baseRevision),
    bodySha256(change.bodyText),
    change.personId,
    change.deviceId,
    String(change.permissionVersion),
  ].join("\n");
}

/** The signature, as lower-case hex. */
export function signChange(key: PersonSessionKey, change: SignedChange): string {
  if (!SECRET_HEX.test(key.secretHex)) throw new Error("This session key is not a 32-byte hex secret.");
  return createHmac("sha256", Buffer.from(key.secretHex, "hex")).update(signatureMessage(change), "utf8").digest("hex");
}

/** The same check the cloud makes, for tests and for reading back what this computer queued. */
export function signatureMatches(key: PersonSessionKey, change: SignedChange, signatureHex: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(signatureHex)) return false;
  const expected = Buffer.from(signChange(key, change), "hex");
  return timingSafeEqual(expected, Buffer.from(signatureHex, "hex"));
}

/** A key as the cloud returns it, read strictly (R25); null when it is not one. */
export function readPersonSessionKey(value: unknown): PersonSessionKey | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const keyId = record.keyId;
  const secretHex = record.secret;
  if (typeof keyId !== "string" || !/^[0-9a-f-]{36}$/.test(keyId)) return null;
  if (typeof secretHex !== "string" || !SECRET_HEX.test(secretHex)) return null;
  return { keyId, secretHex };
}
