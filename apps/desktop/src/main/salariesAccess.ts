// WHERE SALARIES MAY BE SEEN (owner, 8 Dec 2026): "keep the salaries tab hidden in every PC except PC1 and PC3. Also put
// a password on PC1 salaries card (not on PC3). All other PCs should not be able to see salaries."
//
//   PC3 (the boss)   OPEN       the page opens like any other.
//   PC1              PASSWORD   the page asks for the Salaries password every time it is opened.
//   every other PC   HIDDEN     no card, and the main process refuses every salary read and write.
//
// A computer is known by its device id (device-identity.json), the same id the cloud enrols. The rule is enforced HERE,
// in the main process, before any salary handler reads the database: hiding the card is not the boundary (R9).
//
// THE PASSWORD is PC1's own, never synced: a PBKDF2 hash (the users' hashing, db.hashPassword) in salaries-lock.json in
// the data folder, outside app_settings so the Settings screen neither shows nor overwrites it. An administrator sets it
// the first time the page is opened, and may change it by giving the current one. An unlock is for the signed-in user
// only and lasts until the page is left, the user signs out or the app closes. Five wrong tries wait a minute.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { SALARIES_ACCESS, SALARIES_PASSWORD_MIN_LENGTH, type SalariesAccess } from "../shared/salariesAccess";

export { SALARIES_ACCESS, type SalariesAccess };

/** The computers that may see Salaries, by device id. Every other computer: HIDDEN. */
export const SALARIES_COMPUTERS: Readonly<Record<string, SalariesAccess>> = {
  // PC1 - writer (MOEEZKHAN), block 3.
  "fd435526-69ba-45f9-bfa0-c1f5933433cd": SALARIES_ACCESS.PASSWORD,
  // PC3 - boss (DESKTOP-SQL0), block 2.
  "d223d895-8d9b-4b90-ab16-4b6d60728819": SALARIES_ACCESS.OPEN,
};

export const SALARIES_LOCK_FILE = "salaries-lock.json";
const WRONG_TRIES_BEFORE_WAIT = 5;
const WAIT_SECONDS = 60;

/** What an operator is told. One place, for translation later (R21). */
export const SALARIES_LOCK_MESSAGES = {
  HIDDEN: "Salaries are not available on this computer.",
  LOCKED: "Enter the Salaries password to open Salaries.",
  NOT_SET: "No Salaries password is set yet. An administrator sets it the first time.",
  ALREADY_SET: "A Salaries password is already set. Change it by giving the current one.",
  WRONG: "That password is not right.",
  TOO_SHORT: `The password needs at least ${SALARIES_PASSWORD_MIN_LENGTH} characters.`,
  WAIT: (seconds: number) => `Too many wrong tries. Wait ${seconds} seconds, then try again.`,
  NOT_SAVED: "The Salaries password could not be saved. Nothing was changed.",
} as const;

export class SalariesLockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SalariesLockedError";
  }
}

interface StoredPassword { hash: string; salt: string; setAt: string; setBy: string }

export interface SalariesGateDeps {
  deviceId: string;
  dataRoot: string;
  hashPassword: (password: string) => { hash: string; salt: string };
  verifyPassword: (password: string, hash: string, salt: string) => boolean;
  now?: () => number;
}

export interface SalariesStatus { access: SalariesAccess; passwordSet: boolean; unlocked: boolean }

export function accessForDevice(deviceId: string): SalariesAccess {
  return SALARIES_COMPUTERS[deviceId] ?? SALARIES_ACCESS.HIDDEN;
}

export function createSalariesGate(deps: SalariesGateDeps) {
  const access = accessForDevice(deps.deviceId);
  const file = join(deps.dataRoot, SALARIES_LOCK_FILE);
  const now = deps.now ?? Date.now;
  let unlockedFor: string | null = null;
  let wrongTries = 0;
  let waitUntil = 0;

  const stored = (): StoredPassword | null => {
    if (!existsSync(file)) return null;
    try {
      const value: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (typeof value !== "object" || value === null) return null;
      const { hash, salt, setAt, setBy } = value as Record<string, unknown>;
      if (typeof hash !== "string" || typeof salt !== "string") return null;
      return { hash, salt, setAt: String(setAt ?? ""), setBy: String(setBy ?? "") };
    } catch {
      return null;
    }
  };

  const isUnlocked = (userId: string): boolean => unlockedFor === userId;

  /** Wrong-try counting: refuses while waiting, and starts the wait on the fifth wrong try. */
  const checkPassword = (password: string): void => {
    const saved = stored();
    if (!saved) throw new SalariesLockedError(SALARIES_LOCK_MESSAGES.NOT_SET);
    if (waitUntil > now()) throw new SalariesLockedError(SALARIES_LOCK_MESSAGES.WAIT(Math.ceil((waitUntil - now()) / 1000)));
    if (deps.verifyPassword(password, saved.hash, saved.salt)) {
      wrongTries = 0;
      return;
    }
    wrongTries += 1;
    if (wrongTries >= WRONG_TRIES_BEFORE_WAIT) {
      wrongTries = 0;
      waitUntil = now() + WAIT_SECONDS * 1000;
    }
    throw new SalariesLockedError(SALARIES_LOCK_MESSAGES.WRONG);
  };

  const writePassword = (password: string, setBy: string): void => {
    if (password.length < SALARIES_PASSWORD_MIN_LENGTH) throw new SalariesLockedError(SALARIES_LOCK_MESSAGES.TOO_SHORT);
    const { hash, salt } = deps.hashPassword(password);
    const record: StoredPassword = { hash, salt, setAt: new Date(now()).toISOString(), setBy };
    writeFileSync(file, JSON.stringify(record), { encoding: "utf8", mode: 0o600 });
  };

  return {
    access,

    status(userId: string): SalariesStatus {
      return { access, passwordSet: access === SALARIES_ACCESS.PASSWORD && stored() !== null, unlocked: access === SALARIES_ACCESS.OPEN || isUnlocked(userId) };
    },

    /** Throws unless this user may read or write salaries on this computer now. */
    requireOpen(userId: string): void {
      if (access === SALARIES_ACCESS.HIDDEN) throw new SalariesLockedError(SALARIES_LOCK_MESSAGES.HIDDEN);
      if (access === SALARIES_ACCESS.PASSWORD && !isUnlocked(userId)) throw new SalariesLockedError(SALARIES_LOCK_MESSAGES.LOCKED);
    },

    unlock(userId: string, password: string): void {
      if (access !== SALARIES_ACCESS.PASSWORD) throw new SalariesLockedError(SALARIES_LOCK_MESSAGES.HIDDEN);
      checkPassword(password);
      unlockedFor = userId;
    },

    lock(): void {
      unlockedFor = null;
    },

    /** The first password, by an administrator (the caller checks that). Refused once one is set. */
    setFirstPassword(password: string, setBy: string): void {
      if (access !== SALARIES_ACCESS.PASSWORD) throw new SalariesLockedError(SALARIES_LOCK_MESSAGES.HIDDEN);
      if (stored()) throw new SalariesLockedError(SALARIES_LOCK_MESSAGES.ALREADY_SET);
      writePassword(password, setBy);
    },

    /** A new password, by an administrator who gives the current one. */
    changePassword(current: string, next: string, setBy: string): void {
      if (access !== SALARIES_ACCESS.PASSWORD) throw new SalariesLockedError(SALARIES_LOCK_MESSAGES.HIDDEN);
      checkPassword(current);
      writePassword(next, setBy);
      unlockedFor = null;
    },
  };
}

export type SalariesGate = ReturnType<typeof createSalariesGate>;
