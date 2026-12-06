// Cloud accounts on this computer: the switch to them, and signing in under them (docs/41).
//
// THE SWITCH (sections 7 and 12) IS AN ADMIN'S, AT THIS COMPUTER, NEVER AUTOMATIC (owner,
// 2026-11-01): applying a migration must never be what signs a store out. An admin signed in here
// presses the button and confirms. Their account is signed in to the cloud -- or moves up, if it is
// this computer's own and not there yet -- and must come back an approved admin, so an admin exists
// before anyone is locked out. Then the whole account state is loaded through the same writes the
// log uses, the sessions of accounts only this computer knows end, and the computer switches, in
// one transaction. Anything short of that changes nothing.
//
// SIGNING IN (section 4), under cloud accounts:
//   reachable      the cloud decides, every time. A "no" is final: the cache is never tried after it.
//                  A "yes" refreshes this computer's check of the password and its copy of the person.
//   unreachable    this computer's own check, only if it was made at the person's current credential
//                  version and confirmed online within OFFLINE_DAYS, for someone not revoked.
//   first time     nothing here can check the password, by design: it needs the internet.
//
// PERSON TOKENS prove to the cloud that a person, not just this computer, is asking (020). They live
// in memory, per session, and never on disk: a restart means signing in again for admin work.

import type { AccessLoss, AccountRolePayload, RoleHolder, SqliteDatabase, StructuredLogger, PersonPayload } from "@erp/data";
import type { AccountFunctionCaller, AccountStateAnswer, SignInAnswer } from "@erp/sync";
import { copyRolesBeforeSwitch, suggestionFrom } from "./cloudAdmin";

/** How long a check confirmed online may sign someone in without the cloud (owner, 2026-10-23). */
export const OFFLINE_DAYS = 7;

/**
 * WHETHER THIS BUILD MAY SWITCH A COMPUTER AT ALL (owner, 2026-11-01): the switch signs everyone else
 * out, so a build that cannot approve people under cloud accounts must refuse it -- in the main
 * process, not only on the screen. True since the admin screen works under cloud accounts
 * (cloudAdmin.ts: approving, roles, screens, revoking, resets, permission requests). Set it back to
 * false in any build where that stops being so.
 *
 * FALSE IN THIS BUILD (Carton Stock Cloud, Phase 1; owner, 9 Nov 2026). Production's cloud has no Cloud
 * Accounts migrations (020-025 are on TEST only), so every computer stays on LOCAL accounts. The switch
 * is refused in the main process before anything reaches the cloud (ipc/session.ts), and the screen
 * shows that it is not available. Local sign-in is untouched.
 */
export const CLOUD_ACCOUNTS_SWITCH_READY: boolean = false;

/** What a person is told. One place, for translation later (R21). */
export const ACCOUNT_MESSAGES = {
  WRONG_CREDENTIALS: "Wrong email or password.",
  LOCKED: (minutes: number) => `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
  ACCESS_REVOKED: "Your access has been removed. Ask an administrator.",
  ACCESS_REJECTED: "Your request for access was declined. Ask an administrator.",
  NOT_ENROLLED: "This computer is not enrolled in the company's cloud. Ask the owner to enrol it.",
  EMAIL_TAKEN: "An account with this email already exists. Sign in instead.",
  EMAIL_INVALID: "Enter a valid email address.",
  PASSWORD_RULE: "Password must be at least 8 characters and include a letter and a number.",
  PASSWORD_TOO_LONG: "Password is too long: use at most 72 characters.",
  NAME_INVALID: "Enter your name, up to 80 characters.",
  ID_TAKEN: "This account has already been moved to the cloud. Sign in with its email.",
  FIRST_TIME_OFFLINE: "This computer needs an internet connection the first time you sign in here.",
  OFFLINE_TOO_LONG: `You have not signed in online on this computer for ${OFFLINE_DAYS} days. Connect to the internet to sign in.`,
  SIGN_UP_OFFLINE: "Creating an account needs an internet connection.",
  CLAIM_OFFLINE: "Moving your account to the cloud needs an internet connection.",
  DEVICE_REFUSED: "The cloud refused this computer's sign-in. Ask the owner to check its enrolment.",
  UNREADABLE: "The cloud's answer could not be read. Try again.",
  CATCHING_UP: "This computer is still catching up with the cloud. Try again in a moment.",
  NEEDS_EMAIL: "Add your email to move this account to the cloud. You will use it to sign in from now on.",
  OTHER: (code: string) => `The cloud refused this (${code}).`,
  ALREADY_CLOUD: "This computer already uses cloud accounts.",
  SWITCH_OFFLINE: "Switching to cloud accounts needs an internet connection.",
  CLOUD_HAS_NO_ACCOUNTS: "The cloud does not have accounts yet. Apply cloud migrations 020 to 024 first.",
  // The email as typed into the switch, so the line runs as it stands: a placeholder was pasted
  // into the SQL editor literally in the rehearsal (2 Nov).
  NOT_FIRST_ADMIN: (deviceId: string, email: string) =>
    `Your account is in the cloud, but it is not an approved administrator. Nothing was changed. In the SQL editor run: select public.make_first_admin('${email.replace(/'/g, "''")}', '${deviceId}'); then press the button again.`,
  ROLES_DIFFER: (names: string) =>
    `Nothing was changed: these roles on this computer have different screens from the cloud's role of the same code or name: ${names}. Nobody was signed out. Make them match on this computer or in the cloud, then press the button again.`,
  ROLES_NOT_COPIED: (reason: string) =>
    `Nothing was changed: this computer's roles could not be copied to the cloud (${reason}). Nobody was signed out. Try again in a moment.`,
  STATE_WAITING: (reason: string) => `Nothing was changed: the cloud's accounts could not all be loaded here (${reason}). Try again in a moment.`,
  STATE_DECLINED: "the cloud declined to send them",
  // Only a record the state itself left out reaches these: each names what to do, and pressing again works.
  SWITCH_ROLE_STILL_HELD: (people: string, role: string) =>
    `Nothing was changed: ${people} still has the role "${role}", which the cloud has removed. Give them another role in Members on this computer, then press the button again.`,
  SWITCH_NAME_STILL_HELD: (name: string) =>
    `Nothing was changed: another role on this computer is still called "${name}", and the cloud needs that name. Rename it in Roles on this computer, then press the button again.`,
  SWITCH_RECORD_MISSING:
    "Nothing was changed: a role or person the cloud's accounts refer to was not sent with them. Nobody was signed out. Press the button again; if this comes back, ask the owner to check the accounts in the cloud.",
  SWITCH_NOT_READY:
    "This version cannot switch to cloud accounts yet: approving people from this computer is not finished, so anyone signed out could not get back in. Nothing was changed.",
} as const;

export type AccountOutcome =
  | { readonly kind: "SIGNED_IN"; readonly userId: string; readonly sessionToken: string }
  | { readonly kind: "NEEDS_EMAIL"; readonly message: string }
  | { readonly kind: "REFUSED"; readonly message: string };

/** Whether this computer's accounts are the cloud's (accounts.mode). One question, asked by every handler. */
export async function usesCloudAccounts(db: SqliteDatabase): Promise<boolean> {
  const data = await import("@erp/data");
  return data.readAccountsMode(db.db) === data.ACCOUNTS_MODE.CLOUD;
}

// ─── Person tokens (memory only) ────────────────────────────────────────────

const personTokens = new Map<string, { token: string; expiresAt: string }>();

/** The person token behind a session, while it is live. Null after a restart, expiry or offline sign-in. */
export function personTokenFor(sessionToken: string, now = Date.now()): string | null {
  const held = personTokens.get(sessionToken);
  if (held === undefined || new Date(held.expiresAt).getTime() <= now) return null;
  return held.token;
}

export function forgetPersonToken(sessionToken: string): void {
  personTokens.delete(sessionToken);
}

// ─── The switch (an admin, at this computer) ────────────────────────────────

/** Who pressed the button: the local session they pressed it from, and the cloud account they gave. */
export interface SwitchRequest {
  readonly sessionToken: string;
  readonly localUserId: string;
  readonly localUsername: string;
  readonly email: string;
  readonly password: string;
  /** The admin has been told who would lose which screens, and said to go on. */
  readonly acceptLosses?: boolean;
}

export type SwitchOutcome =
  | {
      readonly kind: "SWITCHED";
      readonly userId: string;
      readonly sessionToken: string;
      readonly people: number;
      /** This computer's own people whose role the cloud had deleted: they need one when approved. */
      readonly clearedRoles: readonly RoleHolder[];
    }
  /** Nothing changed: these people would lose screens, and the admin standing here must say so first. */
  | { readonly kind: "WOULD_LOSE_ACCESS"; readonly losses: readonly AccessLoss[] }
  | { readonly kind: "REFUSED"; readonly message: string };

export async function switchThisComputerToCloud(
  deps: AccountDeps & {
    readonly logger: StructuredLogger;
    readonly deviceId: string;
    /** CLOUD_ACCOUNTS_SWITCH_READY in the application; a test of the switch itself passes true. */
    readonly switchReady: boolean;
  },
  request: SwitchRequest,
  now = new Date()
): Promise<SwitchOutcome> {
  if (!deps.switchReady) return { kind: "REFUSED", message: ACCOUNT_MESSAGES.SWITCH_NOT_READY };
  const data = await import("@erp/data");
  if (data.readAccountsMode(deps.db.db) === data.ACCOUNTS_MODE.CLOUD) return { kind: "REFUSED", message: ACCOUNT_MESSAGES.ALREADY_CLOUD };
  if (deps.caller === null) return { kind: "REFUSED", message: ACCOUNT_MESSAGES.SWITCH_OFFLINE };

  const admin = await signInSwitchingAdmin(deps.db, deps.caller, request);
  if (admin.kind === "NOT_SUPPORTED") return { kind: "REFUSED", message: ACCOUNT_MESSAGES.CLOUD_HAS_NO_ACCOUNTS };
  if (admin.kind === "UNREACHABLE") return { kind: "REFUSED", message: ACCOUNT_MESSAGES.SWITCH_OFFLINE };
  if (admin.kind !== "SIGNED_IN") return { kind: "REFUSED", message: messageFor(admin) };
  if (admin.person.status !== "APPROVED" || !admin.person.isAdmin) {
    return { kind: "REFUSED", message: ACCOUNT_MESSAGES.NOT_FIRST_ADMIN(deps.deviceId, request.email.trim()) };
  }

  const state = await cloudStateWithRoles(deps.db, deps.caller, admin.token);
  if (typeof state === "string") return { kind: "REFUSED", message: state };
  if (request.acceptLosses !== true) {
    const losses = accessLostBySwitching(deps.db, data, state);
    if (losses.length > 0) return { kind: "WOULD_LOSE_ACCESS", losses };
  }
  const loaded = loadStateAndSwitch(deps.db, data, state);
  if (loaded.waiting !== null) return { kind: "REFUSED", message: explainWait(deps.db, data, loaded.waiting) };

  const person = admin.person;
  deps.db.writeLocalCredential(person.personId, deps.db.hashPassword(request.password), person.credentialVersion, now.toISOString());
  // The admin's own session carries on when it was their account that moved up. A local admin who
  // switched with a different cloud account is given that account's session: theirs just ended.
  const sessionToken = person.personId === request.localUserId ? request.sessionToken : deps.db.createUserSession(person.personId);
  personTokens.set(sessionToken, { token: admin.token, expiresAt: admin.expiresAt });
  deps.logger.log({
    module: "auth", severity: "INFO", operation: "cloud-accounts", deviceId: deps.deviceId,
    message: `This computer now uses cloud accounts, switched by ${person.email}: ${state.people.length} people, ${state.roles.length} roles. Everyone else here was signed out.`,
  });
  return { kind: "SWITCHED", userId: person.personId, sessionToken, people: state.people.length, clearedRoles: loaded.cleared };
}

/**
 * The admin pressing the button, signed in to the cloud. An account not there yet is this
 * computer's own: it moves up when this is its password (and comes back admin if make_first_admin
 * named it at this computer, cloud 022).
 */
async function signInSwitchingAdmin(db: SqliteDatabase, caller: AccountFunctionCaller, request: SwitchRequest): Promise<SignInAnswer> {
  const sync = await import("@erp/sync");
  const online = await sync.verifyLogin(caller, request.email, request.password);
  if (online.kind !== "DECLINED" || online.reason !== "WRONG_CREDENTIALS") return online;
  if (!db.checkLocalCredential(request.localUserId, request.password)) return online;
  return sync.claimExistingAccount(caller, request.localUserId, request.email, request.password, request.localUsername, await suggestionFrom(db, request.localUserId));
}

/**
 * The cloud's accounts as the switch loads them, this computer's roles copied up first, whatever the
 * cloud already has (cloudAdmin copyRolesBeforeSwitch, F1). All before anything here changes, so a refusal -- the
 * string, said as it stands -- leaves everyone signed in and the button there to press again.
 */
async function cloudStateWithRoles(
  db: SqliteDatabase,
  caller: AccountFunctionCaller,
  adminToken: string
): Promise<Extract<AccountStateAnswer, { kind: "STATE" }> | string> {
  const sync = await import("@erp/sync");
  const state = await sync.fetchAccountState(caller);
  if (state.kind === "NOT_SUPPORTED") return ACCOUNT_MESSAGES.CLOUD_HAS_NO_ACCOUNTS;
  if (state.kind !== "STATE") return ACCOUNT_MESSAGES.STATE_WAITING(describeFailure(state));
  const roles = await copyRolesBeforeSwitch(db, caller, adminToken);
  if (roles.kind === "DIFFER") return ACCOUNT_MESSAGES.ROLES_DIFFER(roles.names);
  if (roles.kind === "REFUSED") return ACCOUNT_MESSAGES.ROLES_NOT_COPIED(roles.reason);
  if (roles.count === 0) return state;
  const after = await sync.fetchAccountState(caller);
  return after.kind === "STATE" ? after : ACCOUNT_MESSAGES.STATE_WAITING(describeFailure(after));
}

type DataModule = typeof import("@erp/data");

/**
 * Everything, then the switch, in one transaction. A record that would have to wait is a reason to
 * change nothing: a half-loaded account state is worse than none.
 *
 * Deleted roles go after the people: everyone the cloud knows has by then moved off them, whatever
 * this computer last heard, so only its own people can still hold one. Held events are released last:
 * the next pull settles each one, and any logged after this state was read is applied then.
 */
function loadStateAndSwitch(
  db: SqliteDatabase,
  data: DataModule,
  state: Extract<AccountStateAnswer, { kind: "STATE" }>
): { waiting: string | null; cleared: RoleHolder[] } {
  const cleared: RoleHolder[] = [];
  db.db.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    const waiting = applyAccountState(db, data, state, cleared);
    if (waiting !== null) {
      db.db.exec("ROLLBACK");
      return { waiting, cleared: [] };
    }
    data.endLocalOnlySessions(db.db);
    data.enterCloudAccountsMode(db.db, "cloud-accounts-switch");
    data.releaseEventsHeldForSwitch(db.db);
    db.db.exec("COMMIT");
    return { waiting: null, cleared };
  } catch (error) {
    db.db.exec("ROLLBACK");
    throw error;
  }
}

/** The cloud's accounts, written here. Inside the caller's transaction. Answers with what it must wait for, or null. */
function applyAccountState(
  db: SqliteDatabase,
  data: DataModule,
  state: Extract<AccountStateAnswer, { kind: "STATE" }>,
  cleared: RoleHolder[]
): string | null {
  const applyRole = (role: AccountRolePayload) => data.applyAccountRoleRevision(db.db, role);
  const roleWaits = (role: AccountRolePayload) => data.accountRoleWaitsFor(db.db, role);
  const deleteRole = (role: AccountRolePayload) => {
    cleared.push(...data.localOnlyHolders(db.db, role.roleCode));
    return applyRole(role);
  };
  data.freeRoleNamesForState(db.db, state.roles);
  return (
    applyAll(state.roles.filter((role) => !role.deleted), roleWaits, applyRole) ??
    applyAll(state.people, (person) => data.personWaitsFor(db.db, person), (person) => data.applyPersonRevision(db.db, person)) ??
    applyAll(state.roles.filter((role) => role.deleted), roleWaits, deleteRole) ??
    applyAll(state.requests, (request) => data.permissionRequestWaitsFor(db.db, request), (request) => data.applyPermissionRequestRevision(db.db, request))
  );
}

/**
 * Who would lose which screens, worked out by the switch's own writes and then rolled back whole. A
 * role here can differ from the cloud's under the same code, and the cloud's wins: without this,
 * someone finds out on Monday that a screen they used on Friday has gone, with nothing saying why.
 * A state that would have to wait reports nothing here: the real load refuses it and says why.
 */
function accessLostBySwitching(db: SqliteDatabase, data: DataModule, state: Extract<AccountStateAnswer, { kind: "STATE" }>): AccessLoss[] {
  const before = data.accessOfEveryone(db.db);
  db.db.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    const waiting = applyAccountState(db, data, state, []);
    return waiting === null ? data.accessLost(before, data.accessOfEveryone(db.db)) : [];
  } finally {
    db.db.exec("ROLLBACK");
  }
}

/** A wait, as the person at the button reads it: what is wrong and what to do, never its code. */
function explainWait(db: SqliteDatabase, data: DataModule, reason: string): string {
  if (reason.startsWith(data.ROLE_STILL_HELD_WAIT)) {
    const roleCode = reason.slice(data.ROLE_STILL_HELD_WAIT.length);
    const holders = data.roleHolders(db.db, roleCode);
    return ACCOUNT_MESSAGES.SWITCH_ROLE_STILL_HELD(holders.map((holder) => holder.username).join(", "), holders[0]?.roleName ?? roleCode);
  }
  if (reason.startsWith(data.ROLE_NAME_WAIT)) return ACCOUNT_MESSAGES.SWITCH_NAME_STILL_HELD(reason.slice(data.ROLE_NAME_WAIT.length));
  return ACCOUNT_MESSAGES.SWITCH_RECORD_MISSING;
}

function applyAll<T>(records: readonly T[], waitsFor: (record: T) => string | null, apply: (record: T) => boolean): string | null {
  for (const record of records) {
    const waiting = waitsFor(record);
    if (waiting !== null) return waiting;
    apply(record);
  }
  return null;
}

// ─── Signing in, up, and moving an account up ───────────────────────────────

export interface AccountDeps {
  readonly db: SqliteDatabase;
  /** Null when this computer cannot reach its project at all (not configured): treated as offline. */
  readonly caller: AccountFunctionCaller | null;
}

export async function cloudSignIn(deps: AccountDeps, email: string, password: string, now = new Date()): Promise<AccountOutcome> {
  if (deps.caller === null) return offlineSignIn(deps.db, email, password, now);
  const sync = await import("@erp/sync");
  const answer = await sync.verifyLogin(deps.caller, email, password);
  if (answer.kind === "UNREACHABLE" || answer.kind === "NOT_SUPPORTED") return offlineSignIn(deps.db, email, password, now);
  return settleOnline(deps.db, answer, password, now);
}

export async function cloudSignUp(deps: AccountDeps, email: string, password: string, displayName: string, now = new Date()): Promise<AccountOutcome> {
  if (deps.caller === null) return { kind: "REFUSED", message: ACCOUNT_MESSAGES.SIGN_UP_OFFLINE };
  const sync = await import("@erp/sync");
  const answer = await sync.signUp(deps.caller, email, password, displayName);
  if (answer.kind === "UNREACHABLE" || answer.kind === "NOT_SUPPORTED") return { kind: "REFUSED", message: ACCOUNT_MESSAGES.SIGN_UP_OFFLINE };
  return settleOnline(deps.db, answer, password, now);
}

/**
 * An account this computer already holds, signed in by its old username (docs/41 section 6). Its
 * password is checked here first; with an email it moves up, keeping its id, and arrives PENDING.
 */
export async function cloudClaim(deps: AccountDeps, username: string, password: string, email: string | null, now = new Date()): Promise<AccountOutcome> {
  const local = deps.db.authenticateUser(username, password);
  if (local === null) return { kind: "REFUSED", message: ACCOUNT_MESSAGES.WRONG_CREDENTIALS };
  if (email === null || email.trim() === "") return { kind: "NEEDS_EMAIL", message: ACCOUNT_MESSAGES.NEEDS_EMAIL };
  if (deps.caller === null) return { kind: "REFUSED", message: ACCOUNT_MESSAGES.CLAIM_OFFLINE };
  const sync = await import("@erp/sync");
  // What the account had here travels with it, as the approving admin's starting point (cloud 023).
  const answer = await sync.claimExistingAccount(deps.caller, local.id, email.trim(), password, local.username, await suggestionFrom(deps.db, local.id));
  if (answer.kind === "UNREACHABLE" || answer.kind === "NOT_SUPPORTED") return { kind: "REFUSED", message: ACCOUNT_MESSAGES.CLAIM_OFFLINE };
  return settleOnline(deps.db, answer, password, now);
}

/** The cloud answered: a refusal is final; a person signed in is written here, cached, and given a session. */
async function settleOnline(db: SqliteDatabase, answer: SignInAnswer, password: string, now: Date): Promise<AccountOutcome> {
  if (answer.kind !== "SIGNED_IN") return { kind: "REFUSED", message: messageFor(answer) };
  const data = await import("@erp/data");
  const waiting = writePerson(db, data, answer.person);
  if (waiting !== null) return { kind: "REFUSED", message: ACCOUNT_MESSAGES.CATCHING_UP };
  db.writeLocalCredential(answer.person.personId, db.hashPassword(password), answer.person.credentialVersion, now.toISOString());
  const sessionToken = db.createUserSession(answer.person.personId);
  personTokens.set(sessionToken, { token: answer.token, expiresAt: answer.expiresAt });
  return { kind: "SIGNED_IN", userId: answer.person.personId, sessionToken };
}

/** The person as the cloud just described them, through the log's own write. Null, or why it must wait. */
function writePerson(db: SqliteDatabase, data: DataModule, person: PersonPayload): string | null {
  const waiting = data.personWaitsFor(db.db, person);
  if (waiting !== null) return waiting;
  db.db.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    data.applyPersonRevision(db.db, person);
    db.db.exec("COMMIT");
    return null;
  } catch (error) {
    db.db.exec("ROLLBACK");
    throw error;
  }
}

/** No cloud to ask. Only a check this computer made at the person's current version, recently. */
export function offlineSignIn(db: SqliteDatabase, email: string, password: string, now = new Date()): AccountOutcome {
  const row = db.db
    .prepare(
      `SELECT u.id, u.access_status, c.confirmed_online_at
       FROM app_users u JOIN user_credentials c ON c.user_id = u.id AND c.credential_version = u.credential_version
       WHERE u.email = ? COLLATE NOCASE`
    )
    .get(email.trim()) as { id: string; access_status: string; confirmed_online_at: string | null } | undefined;
  if (row === undefined || row.confirmed_online_at === null) return { kind: "REFUSED", message: ACCOUNT_MESSAGES.FIRST_TIME_OFFLINE };
  // The password first: a person's status is told only to someone who knows it, as in the cloud.
  if (!db.checkLocalCredential(row.id, password)) return { kind: "REFUSED", message: ACCOUNT_MESSAGES.WRONG_CREDENTIALS };
  if (row.access_status === "REVOKED") return { kind: "REFUSED", message: ACCOUNT_MESSAGES.ACCESS_REVOKED };
  if (row.access_status === "REJECTED") return { kind: "REFUSED", message: ACCOUNT_MESSAGES.ACCESS_REJECTED };
  const ageMs = now.getTime() - new Date(row.confirmed_online_at).getTime();
  if (!(ageMs >= 0 && ageMs <= OFFLINE_DAYS * 24 * 60 * 60 * 1000)) return { kind: "REFUSED", message: ACCOUNT_MESSAGES.OFFLINE_TOO_LONG };
  return { kind: "SIGNED_IN", userId: row.id, sessionToken: db.createUserSession(row.id) };
}

// ─── Messages ───────────────────────────────────────────────────────────────

function messageFor(answer: Exclude<SignInAnswer, { kind: "SIGNED_IN" }>): string {
  switch (answer.kind) {
    case "DECLINED":
      return declinedMessage(answer.reason, answer.retryAfterSeconds);
    case "REFUSED":
      return ACCOUNT_MESSAGES.DEVICE_REFUSED;
    case "UNREADABLE":
      return ACCOUNT_MESSAGES.UNREADABLE;
    default:
      return ACCOUNT_MESSAGES.FIRST_TIME_OFFLINE;
  }
}

function declinedMessage(reason: string, retryAfterSeconds?: number): string {
  if (reason === "LOCKED") return ACCOUNT_MESSAGES.LOCKED(Math.max(1, Math.ceil((retryAfterSeconds ?? 900) / 60)));
  if (reason === "PASSWORD_TOO_SHORT" || reason === "PASSWORD_NEEDS_LETTER_AND_NUMBER") return ACCOUNT_MESSAGES.PASSWORD_RULE;
  const known: Record<string, string> = {
    WRONG_CREDENTIALS: ACCOUNT_MESSAGES.WRONG_CREDENTIALS,
    ACCESS_REVOKED: ACCOUNT_MESSAGES.ACCESS_REVOKED,
    ACCESS_REJECTED: ACCOUNT_MESSAGES.ACCESS_REJECTED,
    NOT_ENROLLED: ACCOUNT_MESSAGES.NOT_ENROLLED,
    EMAIL_TAKEN: ACCOUNT_MESSAGES.EMAIL_TAKEN,
    EMAIL_INVALID: ACCOUNT_MESSAGES.EMAIL_INVALID,
    PASSWORD_TOO_LONG: ACCOUNT_MESSAGES.PASSWORD_TOO_LONG,
    NAME_INVALID: ACCOUNT_MESSAGES.NAME_INVALID,
    ID_TAKEN: ACCOUNT_MESSAGES.ID_TAKEN,
  };
  return known[reason] ?? ACCOUNT_MESSAGES.OTHER(reason);
}

function describeFailure(state: Exclude<AccountStateAnswer, { kind: "STATE" }>): string {
  if (state.kind === "DECLINED") return ACCOUNT_MESSAGES.STATE_DECLINED;
  if (state.kind === "REFUSED" || state.kind === "UNREACHABLE") return state.message;
  return state.kind === "UNREADABLE" ? "the cloud's account state could not be read" : "not supported";
}
