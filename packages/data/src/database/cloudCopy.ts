// What the cloud holds of one leased record (Stage 1, docs/57 section 6.1, local 134).
//
// Beside `revision` (what this computer last queued or applied, and numbers its next revision from), each row of
// sync_record_revisions keeps what the cloud is KNOWN to hold:
//
//   cloud_revision    the cloud's revision, or null when not known (a revision of it is still waiting to be answered).
//   cloud_body_state  what is known of that revision's body:
//                       UNKNOWN     not kept: a row from before local 134, or an account record (accounts.ts).
//                       PRESENT     the whole record, in cloud_body_json.
//                       DELETED     the cloud holds the record as deleted. The only state that means deletion.
//                       INCOMPLETE  arrived from a newer release with parts this release cannot hold: cloud_body_json
//                                   holds only what this release read, so it is NOT the cloud's whole record.
//   cloud_body_json   the body, for PRESENT and INCOMPLETE only.
//
// Recording never creates a row: a row's existence means something elsewhere (numberRange.ts, stockProtection.ts), and
// it is written by the builder or the applier, never here. Recording never moves the cloud revision backwards.
//
// Nothing decides anything by these yet. Restoring a refused change from the cloud copy is Stage 3 (docs/60).

import type { LeasedRecordPayload, RecordNode } from "./masterRecords.js";

export const CLOUD_BODY_STATE = {
  UNKNOWN: "UNKNOWN",
  PRESENT: "PRESENT",
  DELETED: "DELETED",
  INCOMPLETE: "INCOMPLETE",
} as const;
export type CloudBodyState = (typeof CLOUD_BODY_STATE)[keyof typeof CLOUD_BODY_STATE];

/** What this computer knows the cloud holds of one record. Only DELETED means the record is deleted. */
export type CloudCopy =
  | { readonly state: typeof CLOUD_BODY_STATE.UNKNOWN; readonly cloudRevision: number | null }
  | { readonly state: typeof CLOUD_BODY_STATE.PRESENT; readonly cloudRevision: number; readonly body: RecordNode }
  | { readonly state: typeof CLOUD_BODY_STATE.DELETED; readonly cloudRevision: number }
  /** Not the whole record: never use it as the cloud's copy. */
  | { readonly state: typeof CLOUD_BODY_STATE.INCOMPLETE; readonly cloudRevision: number; readonly partialBody: RecordNode };

interface CloudCopyRow {
  readonly cloud_revision: number | null;
  readonly cloud_body_state: string;
  readonly cloud_body_json: string | null;
}

function parseBody(json: string | null): RecordNode | null {
  if (json === null) return null;
  try {
    const value: unknown = JSON.parse(json);
    return typeof value === "object" && value !== null && "row" in value && "children" in value ? (value as RecordNode) : null;
  } catch {
    return null;
  }
}

/**
 * What this computer knows the cloud holds of one record, or null when it has no revision row for it. A row whose
 * state and body disagree (a body missing where one is expected) reads as UNKNOWN: never as a deletion.
 */
export function readCloudCopy(db: { prepare(sql: string): { all(...params: unknown[]): unknown[] } }, type: string, recordId: string): CloudCopy | null {
  const row = db
    .prepare("SELECT cloud_revision, cloud_body_state, cloud_body_json FROM sync_record_revisions WHERE aggregate_type = ? AND record_id = ?")
    .all(type, recordId)[0] as CloudCopyRow | undefined;
  if (row === undefined) return null;
  const cloudRevision = row.cloud_revision === null ? null : Number(row.cloud_revision);
  const unknown: CloudCopy = { state: CLOUD_BODY_STATE.UNKNOWN, cloudRevision };
  if (cloudRevision === null) return unknown;
  const body = parseBody(row.cloud_body_json);
  if (row.cloud_body_state === CLOUD_BODY_STATE.DELETED && row.cloud_body_json === null) return { state: CLOUD_BODY_STATE.DELETED, cloudRevision };
  if (row.cloud_body_state === CLOUD_BODY_STATE.PRESENT && body !== null) return { state: CLOUD_BODY_STATE.PRESENT, cloudRevision, body };
  if (row.cloud_body_state === CLOUD_BODY_STATE.INCOMPLETE && body !== null) return { state: CLOUD_BODY_STATE.INCOMPLETE, cloudRevision, partialBody: body };
  return unknown;
}

/** The state a revision's body is recorded in. */
export function cloudBodyStateOf(revision: Pick<LeasedRecordPayload, "body" | "newerParts">): CloudBodyState {
  if (revision.body === null) return CLOUD_BODY_STATE.DELETED;
  return (revision.newerParts?.length ?? 0) > 0 ? CLOUD_BODY_STATE.INCOMPLETE : CLOUD_BODY_STATE.PRESENT;
}

/**
 * Records that the cloud holds this revision of a record: another computer's revision applied here, or this computer's
 * own accepted. UPDATE only: a record with no revision row keeps having none. Never backwards: an older revision leaves
 * a newer copy alone, and the same revision only fills in a copy not yet known whole (UNKNOWN or INCOMPLETE).
 * Never touches `revision`. Returns whether the copy changed.
 */
export function recordCloudCopy(
  db: { prepare(sql: string): { run(...params: Array<string | number | null>): { changes: number | bigint } } },
  type: string,
  revision: Pick<LeasedRecordPayload, "recordId" | "revision" | "body" | "newerParts">
): boolean {
  const state = cloudBodyStateOf(revision);
  const result = db
    .prepare(
      `UPDATE sync_record_revisions
          SET cloud_revision = ?, cloud_body_state = ?, cloud_body_json = ?
        WHERE aggregate_type = ? AND record_id = ?
          AND (cloud_revision IS NULL OR cloud_revision < ?
               OR (cloud_revision = ? AND cloud_body_state IN ('${CLOUD_BODY_STATE.UNKNOWN}', '${CLOUD_BODY_STATE.INCOMPLETE}')))`
    )
    .run(
      revision.revision,
      state,
      revision.body === null ? null : JSON.stringify(revision.body),
      type,
      revision.recordId,
      revision.revision,
      revision.revision
    );
  return Number(result.changes) > 0;
}
