import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthUser, DesktopApi } from "../../types/desktopApi";
import { useAdminData } from "./useAdminData";

// 22 Dec 2026, "the ERP has become slow and jittery": the admin poll restarted, firing all five
// reads, every time the session was re-read (every 3 seconds), and saved every answer as a new
// list. It still polls every 5 seconds; it no longer restarts on a session that says the same
// thing, and an answer that is the same as the one shown keeps the list on screen.

const admin: AuthUser = {
  id: "a1",
  username: "owner",
  role: "ADMIN",
  accessStatus: "APPROVED",
  permissions: [],
  lastLoginAt: null,
  roleNotification: null,
  roleName: null,
};

const makeApi = () => ({
  listRoles: vi.fn(async () => ({ accepted: true, roles: [] })),
  listMembers: vi.fn(async () => ({ accepted: true, members: [{ id: "m1", username: "store" }] })),
  getAccessRequests: vi.fn(async () => ({ accepted: true, requests: [] })),
  getPermissionRequests: vi.fn(async () => ({ accepted: true, requests: [] })),
  getUserNotifications: vi.fn(async () => ({ accepted: true, notifications: [] })),
});

// Stable, as the shell's push is (NotificationsContext useCallback).
const push = vi.fn();
const setAuthError = vi.fn();

const render = (api: ReturnType<typeof makeApi>, session: AuthUser) =>
  renderHook(
    ({ current }: { current: AuthUser }) =>
      useAdminData({ api: api as unknown as DesktopApi, push, session: current, sessionToken: "token-1", setAuthError }),
    { initialProps: { current: session } }
  );

describe("useAdminData poll", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("is not restarted by a re-read session that says the same thing", async () => {
    const api = makeApi();
    const { rerender } = render(api, admin);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(api.listMembers).toHaveBeenCalledTimes(1);

    rerender({ current: { ...admin } });
    rerender({ current: { ...admin } });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(api.listMembers).toHaveBeenCalledTimes(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(api.listMembers).toHaveBeenCalledTimes(2);
  });

  it("keeps the same list when the answer did not change", async () => {
    const api = makeApi();
    const { result } = render(api, admin);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const members = result.current.members;
    expect(members).toHaveLength(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(result.current.members).toBe(members);

    api.listMembers.mockResolvedValue({ accepted: true, members: [{ id: "m1", username: "store" }, { id: "m2", username: "pc3" }] });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(result.current.members).toHaveLength(2);
  });
});
