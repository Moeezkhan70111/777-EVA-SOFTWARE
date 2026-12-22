import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser, DesktopApi } from "../../types/desktopApi";
import { useAuthSession } from "./useAuthSession";

// 22 Dec 2026, "the ERP has become slow and jittery": the 3-second session refresh replaced the
// session with a new object on every tick, and the whole app was drawn again each time. It still
// asks every 3 seconds; it only hands out a new session when the answer is different.

const user: AuthUser = {
  id: "u1",
  username: "store",
  role: "USER",
  accessStatus: "APPROVED",
  permissions: ["stock"],
  lastLoginAt: null,
  roleNotification: null,
  roleName: null,
};

const apiAnswering = (getSession: () => AuthUser | null) => {
  const api = {
    getAccountsStatus: vi.fn(async () => ({ mode: "LOCAL" })),
    hasAnyAdmin: vi.fn(async () => ({ hasAdmin: true })),
    sessionStore: {
      load: vi.fn(async () => ({ activeToken: "token-1", profiles: [] })),
      save: vi.fn(async () => ({ activeToken: "token-1", profiles: [] })),
      remove: vi.fn(async () => ({ activeToken: null, profiles: [] })),
      clear: vi.fn(async () => undefined),
    },
    getSession: vi.fn(async () => getSession()),
  };
  return api;
};

const signIn = async (api: ReturnType<typeof apiAnswering>) => {
  const hook = renderHook(() =>
    useAuthSession({ api: api as unknown as DesktopApi, push: vi.fn(), route: "home", setRoute: vi.fn() })
  );
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  return hook;
};

describe("useAuthSession refresh", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("still asks every 3 seconds, and keeps the same session when nothing changed", async () => {
    const api = apiAnswering(() => ({ ...user }));
    const { result } = await signIn(api);
    const first = result.current.session;
    expect(first?.username).toBe("store");
    const asked = api.getSession.mock.calls.length;

    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });

    expect(api.getSession.mock.calls.length - asked).toBe(3);
    expect(result.current.session).toBe(first);
  });

  it("hands out the new session the moment the role or permissions change", async () => {
    let answer: AuthUser = { ...user };
    const api = apiAnswering(() => ({ ...answer }));
    const { result } = await signIn(api);
    const first = result.current.session;

    answer = { ...user, permissions: ["stock", "billing"] };
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });

    expect(result.current.session).not.toBe(first);
    expect(result.current.session?.permissions).toEqual(["stock", "billing"]);
  });

  it("signs out when the session is no longer valid", async () => {
    let valid = true;
    const api = apiAnswering(() => (valid ? { ...user } : null));
    const { result } = await signIn(api);

    valid = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });

    expect(result.current.session).toBeNull();
    expect(result.current.sessionToken).toBeNull();
  });
});
