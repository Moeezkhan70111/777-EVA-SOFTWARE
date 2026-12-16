// Who is signed in on this computer, for its sync-health report (cloud 061), so PC1's Profile page
// can show how many and which accounts are signed in on every computer.
//
// A saved profile counts while its session is still live in this computer's database: an expired
// or logged-out one does not. "active" marks the account on screen now. Names and screens only: no
// token, id or role leaves this computer.
//
// SCREENS are what the app showed each account here: the window reports them (route ids, from the
// same visibleNavSections the sidebar and Home use) whenever the account on screen or what it may
// open changes. Kept in memory: after a restart an account's screens are known again once it has
// been on screen.

import type { SignedInAccount } from "@erp/sync";
import type { StoredSessionState } from "./sessionStore";

/** One entry per live account, the one on screen first. */
export function signedInAccounts(
  state: StoredSessionState,
  liveUsername: (token: string) => string | null,
  screensOf: (username: string) => readonly string[] | undefined = () => undefined,
): SignedInAccount[] {
  const seen = new Set<string>();
  const accounts: SignedInAccount[] = [];
  for (const profile of state.profiles) {
    const username = liveUsername(profile.token);
    if (username === null || seen.has(username.toLowerCase())) continue;
    seen.add(username.toLowerCase());
    const screens = screensOf(username);
    const account = { username, active: profile.token === state.activeToken };
    accounts.push(screens === undefined ? account : { ...account, screens: [...screens] });
  }
  return accounts.sort((a, b) => Number(b.active) - Number(a.active));
}

/** A route id as the app names its screens; anything else from the window is not kept. */
const SCREEN_ID = /^[a-z0-9-]{1,60}$/;
const MOST_SCREENS = 80;
const shownScreens = new Map<string, readonly string[]>();

/** Remembers what the window showed this account. Returns false, keeping nothing, for a bad list. */
export function rememberScreens(username: string, screens: unknown): boolean {
  if (!Array.isArray(screens) || screens.length > MOST_SCREENS) return false;
  if (!screens.every((screen): screen is string => typeof screen === "string" && SCREEN_ID.test(screen))) return false;
  shownScreens.set(username.toLowerCase(), [...new Set(screens)]);
  return true;
}

/** What the window last showed this account, if it has been on screen since the app started. */
export function screensShown(username: string): readonly string[] | undefined {
  return shownScreens.get(username.toLowerCase());
}

let reader: (() => SignedInAccount[]) | null = null;

/** Set once by the session handlers, which hold the session store and the database. */
export function setSignedInReader(read: () => SignedInAccount[]): void {
  reader = read;
}

/** Who is signed in now; empty before the reader is set, or when reading fails. Never throws. */
export function readSignedInAccounts(): SignedInAccount[] {
  try {
    return reader === null ? [] : reader();
  } catch {
    return [];
  }
}
