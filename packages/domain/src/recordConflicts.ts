// The write path's vocabulary (docs/57 §6.1, §10.2, §14; docs/62 Stage 3a). One list, read by the local table's CHECK
// (local 136), the cloud's (cloud 054) and the code; a test compares all three.

/** Why the cloud refused a change and kept it as a conflict. */
export const CONFLICT_REASON = {
  /** Someone changed the record first: the change's base revision is behind the cloud's. */
  REVISION_CONFLICT: "REVISION_CONFLICT",
  /** The person did not hold the permission, at a permission version that was current (docs/57 §10.2). */
  NOT_PERMITTED: "NOT_PERMITTED",
  /** The signature was missing, wrong, or made with a key the cloud does not know. */
  BAD_SIGNATURE: "BAD_SIGNATURE",
  /** A name that must be unique is already another record's (docs/57 §6.3). */
  NAME_TAKEN: "NAME_TAKEN",
} as const;

export type ConflictReason = (typeof CONFLICT_REASON)[keyof typeof CONFLICT_REASON];
export const CONFLICT_REASONS: readonly ConflictReason[] = Object.values(CONFLICT_REASON);

/** How its maker settled a conflict. Nothing is merged automatically. */
export const CONFLICT_RESOLUTION = {
  /** Made again on the latest revision, as a new change. */
  REDONE: "REDONE",
  /** Given up. The cloud's version stands. */
  DROPPED: "DROPPED",
} as const;

export type ConflictResolution = (typeof CONFLICT_RESOLUTION)[keyof typeof CONFLICT_RESOLUTION];
export const CONFLICT_RESOLUTIONS: readonly ConflictResolution[] = Object.values(CONFLICT_RESOLUTION);

/** Who writes a domain: its lease holder (every domain, today) or people (docs/57 §14, not before Stage 6). */
export const DOMAIN_WRITE_MODE = {
  LEASE: "LEASE",
  PERSON: "PERSON",
} as const;

export type DomainWriteMode = (typeof DOMAIN_WRITE_MODE)[keyof typeof DOMAIN_WRITE_MODE];
export const DOMAIN_WRITE_MODES: readonly DomainWriteMode[] = Object.values(DOMAIN_WRITE_MODE);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A change id as the cloud accepts it: a lower-case UUID (cloud 054's check). */
export function isChangeId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export function isConflictReason(value: unknown): value is ConflictReason {
  return typeof value === "string" && (CONFLICT_REASONS as readonly string[]).includes(value);
}

export function isConflictResolution(value: unknown): value is ConflictResolution {
  return typeof value === "string" && (CONFLICT_RESOLUTIONS as readonly string[]).includes(value);
}
