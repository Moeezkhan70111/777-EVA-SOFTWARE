// The cloud account functions, as this PC calls them (cloud migrations 020 and 021, docs/41; 047-053, Stage 2).
//
// The names live here and nowhere else (R4). The transport makes the call as this enrolled device
// (SupabaseSyncTransport.callAccountFunction); this file says what each answer means, and reads it
// before anything relies on it (R25): an answer that is not shaped as promised is UNREADABLE, never
// half-used.
//
// WHY THE KIND OF FAILURE IS KEPT. The sign-in rules turn on it (docs/41 section 4). A refusal from
// the cloud is final. Only a cloud that could not be asked lets a PC try its own cached check.

import {
  readAccountRolePayload,
  readPermissionRequestPayload,
  readPersonLocalAccountPayload,
  readPersonPayload,
  type AccessSuggestion,
  type AccountRolePayload,
  type PermissionRequestPayload,
  type PersonLocalAccountPayload,
  type PersonPayload,
} from "@erp/data";
import { readPersonSessionKey, type PersonSessionKey } from "./recordSignature.js";
import { asRow } from "./sqlPort.js";

export const ACCOUNT_FUNCTION = {
  SIGN_UP: "sign_up",
  CLAIM_EXISTING_ACCOUNT: "claim_existing_account",
  VERIFY_LOGIN: "verify_login",
  CHANGE_PASSWORD: "change_password",
  ACCOUNT_STATE: "account_state",
  REQUEST_PERMISSION: "request_permission",
  ADMIN_SET_ACCESS: "admin_set_access",
  ADMIN_RESET_PASSWORD: "admin_reset_password",
  ADMIN_SAVE_ROLE: "admin_save_role",
  ADMIN_DELETE_ROLE: "admin_delete_role",
  ADMIN_IMPORT_ROLES: "admin_import_roles",
  ADMIN_REVIEW_PERMISSION_REQUEST: "admin_review_permission_request",
  // Stage 2 (cloud 048, 052, 053).
  ADMIN_CHANGE_ACCESS: "admin_change_access",
  ADMIN_SET_STATUS: "admin_set_status",
  ADMIN_SET_ADMIN: "admin_set_admin",
  ADMIN_LINK_LOCAL_ACCOUNT: "admin_link_local_account",
  ADMIN_UNLINK_LOCAL_ACCOUNT: "admin_unlink_local_account",
  ADMIN_CREATE_SYSTEM_ACTOR: "admin_create_system_actor",
  ISSUE_SYSTEM_ACTOR_KEY: "issue_system_actor_key",
} as const;

export type AccountFunctionName = (typeof ACCOUNT_FUNCTION)[keyof typeof ACCOUNT_FUNCTION];

/** What one call came to (see SupabaseSyncTransport.callAccountFunction for each kind). */
export type AccountCall =
  | { readonly kind: "ANSWERED"; readonly answer: Record<string, unknown> }
  | { readonly kind: "NOT_SUPPORTED" }
  | { readonly kind: "REFUSED"; readonly message: string }
  | { readonly kind: "UNREACHABLE"; readonly message: string }
  | { readonly kind: "UNREADABLE" };

/** The one thing this file needs from a transport. */
export interface AccountFunctionCaller {
  callAccountFunction(name: AccountFunctionName, args: Record<string, unknown>): Promise<AccountCall>;
}

/** A call that did not produce a usable answer, as the callers above need to tell them apart. */
export type AccountCallFailure =
  | { readonly kind: "NOT_SUPPORTED" }
  | { readonly kind: "REFUSED"; readonly message: string }
  | { readonly kind: "UNREACHABLE"; readonly message: string }
  | { readonly kind: "UNREADABLE" };

/** The function ran and said no, with its code: WRONG_CREDENTIALS, LOCKED, EMAIL_TAKEN, ... */
export interface AccountDeclined {
  readonly kind: "DECLINED";
  readonly reason: string;
  /** LOCKED only: how long until the person may try again. */
  readonly retryAfterSeconds?: number;
}

/** A person signed in (or signed up, or moved up) online, with the token that proves it here. */
export interface PersonSignedIn {
  readonly kind: "SIGNED_IN";
  readonly person: PersonPayload;
  readonly token: string;
  readonly expiresAt: string;
  /**
   * The person session key issued with the sign-in (cloud 051), for signing the changes this person queues here.
   * Null from a cloud before 051. Nothing signs with it yet (Stage 3).
   */
  readonly sessionKey: PersonSessionKey | null;
  /** True when this sign-in linked this computer's old account to the person (cloud 052). */
  readonly linked: boolean;
}

export type SignInAnswer = PersonSignedIn | AccountDeclined | AccountCallFailure;

export interface AccountState {
  readonly kind: "STATE";
  readonly roles: readonly AccountRolePayload[];
  readonly people: readonly PersonPayload[];
  readonly requests: readonly PermissionRequestPayload[];
  /** Old local accounts linked to people (cloud 052). Empty from a cloud before 052. */
  readonly localAccounts: readonly PersonLocalAccountPayload[];
}

export type AccountStateAnswer = AccountState | AccountDeclined | AccountCallFailure;

// ─── Calls ──────────────────────────────────────────────────────────────────

export async function verifyLogin(caller: AccountFunctionCaller, email: string, password: string): Promise<SignInAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.VERIFY_LOGIN, { p_email: email, p_password: password });
  return readSignIn(call);
}

export async function signUp(caller: AccountFunctionCaller, email: string, password: string, displayName: string): Promise<SignInAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.SIGN_UP, { p_email: email, p_password: password, p_display_name: displayName });
  return readSignIn(call);
}

/**
 * Moves an account this PC already holds up to the cloud, keeping its id (docs/41 section 6), with
 * the access it had here as the admin's starting point (cloud 023). A suggestion, never access.
 */
export async function claimExistingAccount(
  caller: AccountFunctionCaller,
  localId: string,
  email: string,
  password: string,
  displayName: string,
  suggested: AccessSuggestion | null = null,
  localUsername: string | null = null
): Promise<SignInAnswer> {
  // The local username goes only to a cloud that takes it (052): an older one has no such argument.
  const args: Record<string, unknown> = { p_local_id: localId, p_email: email, p_password: password, p_display_name: displayName, p_suggested: suggested };
  if (localUsername !== null) args.p_local_username = localUsername;
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.CLAIM_EXISTING_ACCOUNT, args);
  return readSignIn(call);
}

/** Everything about accounts, once, for a PC switching to cloud accounts (cloud 021). */
export async function fetchAccountState(caller: AccountFunctionCaller): Promise<AccountStateAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ACCOUNT_STATE, {});
  if (call.kind !== "ANSWERED") return call;
  const declined = readDeclined(call.answer);
  if (declined !== null) return declined;
  if (call.answer.ok !== true) return { kind: "UNREADABLE" };
  const roles = readAll(call.answer.roles, readAccountRolePayload);
  const people = readAll(call.answer.people, readPersonPayload);
  const requests = readAll(call.answer.requests, readPermissionRequestPayload);
  const localAccounts = call.answer.localAccounts === undefined ? [] : readAll(call.answer.localAccounts, readPersonLocalAccountPayload);
  if (roles === null || people === null || requests === null || localAccounts === null) return { kind: "UNREADABLE" };
  return { kind: "STATE", roles, people, requests, localAccounts };
}

// ─── Admin work, and a person's own changes (each needs a person token) ─────
//
// Every answer carries the snapshot the cloud just wrote, so the caller can write it here at once
// rather than wait for the log to bring the same revision (which then arrives as a duplicate).

export type PersonAnswer = { readonly kind: "PERSON"; readonly person: PersonPayload } | AccountDeclined | AccountCallFailure;
export type RoleAnswer = { readonly kind: "ROLE"; readonly role: AccountRolePayload } | AccountDeclined | AccountCallFailure;
export type RequestAnswer = { readonly kind: "REQUEST"; readonly request: PermissionRequestPayload } | AccountDeclined | AccountCallFailure;
/** One role whose copy on this computer differs from the cloud's (cloud 049): the admin decides KEEP_BOTH or MERGE. */
export interface RoleImportConflict {
  readonly code: string;
  readonly kind: "SCREENS_DIFFER" | "NAME_TAKEN";
  readonly name: string;
  readonly keepBothCode: string;
  readonly keepBothName: string;
}
export type RoleImportDecision = "KEEP_BOTH" | "MERGE";
export type ImportAnswer =
  | { readonly kind: "IMPORTED"; readonly count: number; readonly merged: number; readonly mapping: Readonly<Record<string, string>> }
  | { readonly kind: "ROLES_DIFFER"; readonly conflicts: readonly RoleImportConflict[] }
  | AccountDeclined
  | AccountCallFailure;
export type LocalAccountAnswer = { readonly kind: "LINK"; readonly link: PersonLocalAccountPayload } | AccountDeclined | AccountCallFailure;
export type SystemActorAnswer = { readonly kind: "SYSTEM_ACTOR"; readonly person: PersonPayload; readonly created: boolean } | AccountDeclined | AccountCallFailure;
export type SystemKeyAnswer =
  | { readonly kind: "SYSTEM_KEY"; readonly personId: string; readonly permissionVersion: number; readonly sessionKey: PersonSessionKey }
  | AccountDeclined
  | AccountCallFailure;

/** One change to a person's access, sent alone so two admins changing different things both succeed (cloud 048). */
export type AccessChange =
  | { readonly op: "addRole" | "removeRole" | "addExtra" | "removeExtra"; readonly code: string }
  | { readonly op: "setJobRole"; readonly value: string }
  | { readonly op: "setAuthorityLevel"; readonly value: number };

/** Everything an admin decides about one person, sent whole: the cloud judges the whole (cloud 020). */
export interface AccessDecision {
  readonly status: "PENDING" | "APPROVED" | "REJECTED" | "REVOKED";
  readonly isAdmin: boolean;
  readonly roleCode: string | null;
  readonly extraPermissions: readonly string[];
  readonly jobRole: string;
  readonly authorityLevel: number;
}

export interface RoleDefinition {
  readonly code: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly loginPolicy: "ALWAYS_LOGGED_IN" | "DAILY_LOGIN";
  readonly permissions: readonly string[];
}

export async function adminSetAccess(caller: AccountFunctionCaller, token: string, personId: string, decision: AccessDecision): Promise<PersonAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_SET_ACCESS, {
    p_token: token, p_person_id: personId, p_status: decision.status, p_is_admin: decision.isAdmin, p_role_code: decision.roleCode,
    p_extra_permissions: decision.extraPermissions, p_job_role: decision.jobRole, p_authority_level: decision.authorityLevel,
  });
  return readOne(call, "person", readPersonPayload, (person) => ({ kind: "PERSON", person }));
}

export async function adminResetPassword(caller: AccountFunctionCaller, token: string, personId: string, newPassword: string): Promise<PersonAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_RESET_PASSWORD, { p_token: token, p_person_id: personId, p_new_password: newPassword });
  return readOne(call, "person", readPersonPayload, (person) => ({ kind: "PERSON", person }));
}

export async function changeOwnPassword(caller: AccountFunctionCaller, token: string, current: string, next: string): Promise<PersonAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.CHANGE_PASSWORD, { p_token: token, p_current: current, p_new: next });
  return readOne(call, "person", readPersonPayload, (person) => ({ kind: "PERSON", person }));
}

export async function adminSaveRole(caller: AccountFunctionCaller, token: string, role: RoleDefinition): Promise<RoleAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_SAVE_ROLE, {
    p_token: token, p_role_code: role.code, p_name: role.name, p_description: role.description,
    p_login_policy: role.loginPolicy, p_permissions: role.permissions,
  });
  return readOne(call, "role", readAccountRolePayload, (saved) => ({ kind: "ROLE", role: saved }));
}

export async function adminDeleteRole(caller: AccountFunctionCaller, token: string, roleCode: string): Promise<RoleAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_DELETE_ROLE, { p_token: token, p_role_code: roleCode });
  return readOne(call, "role", readAccountRolePayload, (removed) => ({ kind: "ROLE", role: removed }));
}

/**
 * Merges a computer's roles into the cloud's (cloud 049, F1): never overwriting. A role that differs stops the import
 * with ROLES_DIFFER and every difference; nothing is written until each has a decision.
 * source: a short name for this computer ([a-z0-9], 1-12), used for a role kept beside the cloud's.
 */
export async function adminImportRoles(
  caller: AccountFunctionCaller,
  token: string,
  roles: readonly RoleDefinition[],
  source: string,
  decisions: Readonly<Record<string, RoleImportDecision>> = {}
): Promise<ImportAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_IMPORT_ROLES, {
    p_token: token,
    p_roles: roles.map((role) => ({ code: role.code, name: role.name, description: role.description, loginPolicy: role.loginPolicy, permissions: role.permissions })),
    p_source: source,
    p_decisions: decisions,
  });
  if (call.kind !== "ANSWERED") return call;
  if (call.answer.ok === false && call.answer.reason === "ROLES_DIFFER") {
    const conflicts = readAll(call.answer.conflicts, readConflict);
    return conflicts === null ? { kind: "UNREADABLE" } : { kind: "ROLES_DIFFER", conflicts };
  }
  const declined = readDeclined(call.answer);
  if (declined !== null) return declined;
  const { imported, merged } = call.answer;
  const mapping = readMapping(call.answer.mapping);
  if (call.answer.ok !== true || !isCount(imported) || !isCount(merged) || mapping === null) return { kind: "UNREADABLE" };
  return { kind: "IMPORTED", count: imported, merged, mapping };
}

/** Adds or removes roles and screens, or sets the job title or authority (cloud 048). One call, all or nothing. */
export async function adminChangeAccess(caller: AccountFunctionCaller, token: string, personId: string, changes: readonly AccessChange[]): Promise<PersonAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_CHANGE_ACCESS, { p_token: token, p_person_id: personId, p_changes: changes });
  return readOne(call, "person", readPersonPayload, (person) => ({ kind: "PERSON", person }));
}

/** Approve, reject or revoke, with the revision the admin saw: changed since, refused CHANGED_SINCE (cloud 048). */
export async function adminSetStatus(
  caller: AccountFunctionCaller, token: string, personId: string, status: "APPROVED" | "REJECTED" | "REVOKED", expectedRevision: number
): Promise<PersonAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_SET_STATUS, {
    p_token: token, p_person_id: personId, p_status: status, p_expected_revision: expectedRevision,
  });
  return readOne(call, "person", readPersonPayload, (person) => ({ kind: "PERSON", person }));
}

/** Make or remove an admin, with the revision the admin saw (cloud 048). */
export async function adminSetAdmin(caller: AccountFunctionCaller, token: string, personId: string, isAdmin: boolean, expectedRevision: number): Promise<PersonAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_SET_ADMIN, {
    p_token: token, p_person_id: personId, p_is_admin: isAdmin, p_expected_revision: expectedRevision,
  });
  return readOne(call, "person", readPersonPayload, (person) => ({ kind: "PERSON", person }));
}

/** Links an old account on a computer to a person (cloud 052, D5: the admin maps). */
export async function adminLinkLocalAccount(
  caller: AccountFunctionCaller, token: string, personId: string, deviceId: string, localUserId: string, localUsername: string | null
): Promise<LocalAccountAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_LINK_LOCAL_ACCOUNT, {
    p_token: token, p_person_id: personId, p_device_id: deviceId, p_local_user_id: localUserId, p_local_username: localUsername,
  });
  return readOne(call, "localAccount", readPersonLocalAccountPayload, (link) => ({ kind: "LINK", link }));
}

/** Undoes a link, with the revision the admin saw. Marked, never deleted (cloud 052). */
export async function adminUnlinkLocalAccount(
  caller: AccountFunctionCaller, token: string, deviceId: string, localUserId: string, expectedRevision: number
): Promise<LocalAccountAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_UNLINK_LOCAL_ACCOUNT, {
    p_token: token, p_device_id: deviceId, p_local_user_id: localUserId, p_expected_revision: expectedRevision,
  });
  return readOne(call, "localAccount", readPersonLocalAccountPayload, (link) => ({ kind: "LINK", link }));
}

/** Makes the automatic system actor of a computer (cloud 053). Doing it again changes nothing. */
export async function adminCreateSystemActor(caller: AccountFunctionCaller, token: string, deviceId: string): Promise<SystemActorAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_CREATE_SYSTEM_ACTOR, { p_token: token, p_device_id: deviceId });
  if (call.kind !== "ANSWERED") return call;
  const created = call.answer.created;
  if (typeof created !== "boolean" && call.answer.ok === true) return { kind: "UNREADABLE" };
  return readOne(call, "person", readPersonPayload, (person) =>
    person.isSystem ? { kind: "SYSTEM_ACTOR", person, created: created === true } : { kind: "UNREADABLE" });
}

/** This computer's own system actor key: no person signs in for it (cloud 053). */
export async function issueSystemActorKey(caller: AccountFunctionCaller): Promise<SystemKeyAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ISSUE_SYSTEM_ACTOR_KEY, {});
  if (call.kind !== "ANSWERED") return call;
  const declined = readDeclined(call.answer);
  if (declined !== null) return declined;
  const { personId, permissionVersion } = call.answer;
  const sessionKey = readPersonSessionKey(call.answer.sessionKey);
  if (call.answer.ok !== true || typeof personId !== "string" || !personId.startsWith("system-")) return { kind: "UNREADABLE" };
  if (!(typeof permissionVersion === "number" && Number.isInteger(permissionVersion) && permissionVersion >= 1) || sessionKey === null) {
    return { kind: "UNREADABLE" };
  }
  return { kind: "SYSTEM_KEY", personId, permissionVersion, sessionKey };
}

export async function requestPermission(caller: AccountFunctionCaller, token: string, permissionCode: string, reason: string | null): Promise<RequestAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.REQUEST_PERMISSION, { p_token: token, p_permission_code: permissionCode, p_reason: reason });
  return readOne(call, "request", readPermissionRequestPayload, (request) => ({ kind: "REQUEST", request }));
}

export async function adminReviewPermissionRequest(
  caller: AccountFunctionCaller,
  token: string,
  requestId: string,
  decision: "APPROVED" | "REJECTED",
  notes: string | null
): Promise<RequestAnswer> {
  const call = await caller.callAccountFunction(ACCOUNT_FUNCTION.ADMIN_REVIEW_PERMISSION_REQUEST, {
    p_token: token, p_request_id: requestId, p_decision: decision, p_notes: notes,
  });
  return readOne(call, "request", readPermissionRequestPayload, (request) => ({ kind: "REQUEST", request }));
}

// ─── Reading answers ────────────────────────────────────────────────────────

/** {ok: true, <key>: snapshot}, read whole; a refusal as DECLINED; anything else UNREADABLE. */
function readOne<P, A>(
  call: AccountCall,
  key: string,
  read: (row: Record<string, unknown>) => P | null,
  wrap: (payload: P) => A
): A | AccountDeclined | AccountCallFailure {
  if (call.kind !== "ANSWERED") return call;
  const declined = readDeclined(call.answer);
  if (declined !== null) return declined;
  const row = asRow(call.answer[key]);
  const payload = row === null ? null : read(row);
  return call.answer.ok === true && payload !== null ? wrap(payload) : { kind: "UNREADABLE" };
}

function readSignIn(call: AccountCall): SignInAnswer {
  if (call.kind !== "ANSWERED") return call;
  const declined = readDeclined(call.answer);
  if (declined !== null) return declined;
  const personRow = asRow(call.answer.person);
  const person = personRow === null ? null : readPersonPayload(personRow);
  const { token, expiresAt } = call.answer;
  if (call.answer.ok !== true || person === null || typeof token !== "string" || token.length < 32) return { kind: "UNREADABLE" };
  if (typeof expiresAt !== "string" || Number.isNaN(new Date(expiresAt).getTime())) return { kind: "UNREADABLE" };
  // A cloud before 051 sends no key; one that sends something else sent a broken answer.
  const sessionKey = call.answer.sessionKey === undefined ? null : readPersonSessionKey(call.answer.sessionKey);
  if (call.answer.sessionKey !== undefined && sessionKey === null) return { kind: "UNREADABLE" };
  // The system actor is never a sign-in (cloud 053): an answer naming it is not believed.
  if (person.isSystem) return { kind: "UNREADABLE" };
  return { kind: "SIGNED_IN", person, token, expiresAt: new Date(expiresAt).toISOString(), sessionKey, linked: call.answer.linked === true };
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const ROLE_CODE = /^[a-z0-9-]{1,64}$/;

function readMapping(value: unknown): Record<string, string> | null {
  const row = asRow(value);
  if (row === null) return null;
  const mapping: Record<string, string> = {};
  for (const [from, to] of Object.entries(row)) {
    if (!ROLE_CODE.test(from) || typeof to !== "string" || !ROLE_CODE.test(to)) return null;
    mapping[from] = to;
  }
  return mapping;
}

function readConflict(row: Record<string, unknown>): RoleImportConflict | null {
  const { code, kind, name, keepBothCode, keepBothName } = row;
  if (typeof code !== "string" || !ROLE_CODE.test(code) || (kind !== "SCREENS_DIFFER" && kind !== "NAME_TAKEN")) return null;
  if (typeof name !== "string" || typeof keepBothCode !== "string" || !ROLE_CODE.test(keepBothCode) || typeof keepBothName !== "string") return null;
  return { code, kind, name, keepBothCode, keepBothName };
}

/** {ok: false, reason} is the function saying no. Null when the answer is not a refusal. */
function readDeclined(answer: Record<string, unknown>): AccountDeclined | null {
  if (answer.ok !== false) return null;
  if (typeof answer.reason !== "string" || !/^[A-Z_]{1,64}$/.test(answer.reason)) return null;
  const retry = answer.retryAfterSeconds;
  return typeof retry === "number" && Number.isInteger(retry) && retry > 0
    ? { kind: "DECLINED", reason: answer.reason, retryAfterSeconds: retry }
    : { kind: "DECLINED", reason: answer.reason };
}

/** Every element read, or null if any one is not what it should be: a state is used whole or not at all. */
function readAll<T>(value: unknown, read: (row: Record<string, unknown>) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const out: T[] = [];
  for (const element of value) {
    const row = asRow(element);
    const item = row === null ? null : read(row);
    if (item === null) return null;
    out.push(item);
  }
  return out;
}
