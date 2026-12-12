import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationsProvider } from "../../state/NotificationsContext";
import { SessionProvider } from "../auth/SessionContext";
import type { AuthUser } from "../../types/desktopApi";
import { SalariesGate } from "./SalariesGate";
import { hiddenSalariesRoutes } from "./salariesAccess";

// THE SALARIES LOCK (owner, 8 Dec 2026): hidden on all but PC1 and PC3; PC1 asks for the Salaries password. The main
// process decides; these check the screen says so in words (R18).

const user = (role: "USER" | "ADMIN"): AuthUser => ({
  id: "u1", username: "synthetic", role, accessStatus: "APPROVED", permissions: ["salaries"], lastLoginAt: null,
});

let api: Record<string, ReturnType<typeof vi.fn>>;

beforeEach(() => {
  api = {
    getSalariesAccess: vi.fn(),
    unlockSalaries: vi.fn(),
    lockSalaries: vi.fn().mockResolvedValue({ accepted: true }),
    setSalariesPassword: vi.fn(),
    getWriteLeases: vi.fn().mockResolvedValue([]),
    listEmployees: vi.fn().mockResolvedValue({ accepted: true, employees: [] }),
  };
  Object.defineProperty(window, "desktop", { value: { versions: { node: "22", chrome: "128", electron: "43" }, api }, configurable: true });
});

const show = (role: "USER" | "ADMIN" = "USER") =>
  render(<NotificationsProvider><SessionProvider user={user(role)} token="t"><SalariesGate /></SessionProvider></NotificationsProvider>);

describe("Salaries lock", () => {
  it("hides the Salaries card unless this computer is known to show it", () => {
    expect(hiddenSalariesRoutes(null).has("salaries")).toBe(true);
    expect(hiddenSalariesRoutes({ access: "HIDDEN", passwordSet: false, unlocked: false }).has("salaries")).toBe(true);
    expect(hiddenSalariesRoutes({ access: "PASSWORD", passwordSet: true, unlocked: false }).has("salaries")).toBe(false);
    expect(hiddenSalariesRoutes({ access: "OPEN", passwordSet: false, unlocked: true }).has("salaries")).toBe(false);
  });

  it("says Salaries are not available on a hidden computer, and never reads employees there", async () => {
    api.getSalariesAccess!.mockResolvedValue({ accepted: true, access: "HIDDEN", passwordSet: false, unlocked: false });
    show();
    expect(await screen.findByText("Salaries are not available on this computer")).toBeInTheDocument();
    expect(api.listEmployees).not.toHaveBeenCalled();
  });

  it("opens straight away on PC3", async () => {
    api.getSalariesAccess!.mockResolvedValue({ accepted: true, access: "OPEN", passwordSet: false, unlocked: true });
    show();
    expect(await screen.findByText("No employees yet")).toBeInTheDocument();
  });

  it("asks for the password on PC1, says when it is wrong, and opens when it is right", async () => {
    api.getSalariesAccess!.mockResolvedValue({ accepted: true, access: "PASSWORD", passwordSet: true, unlocked: false });
    api.unlockSalaries!.mockResolvedValueOnce({ accepted: false, reason: "That password is not right." })
      .mockResolvedValueOnce({ accepted: true, access: "PASSWORD", passwordSet: true, unlocked: true });
    show();
    expect(await screen.findByText("🔒 Salaries are locked")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change password" })).toBeNull();
    expect(api.listEmployees).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/^Salaries password/), { target: { value: "wrong" } });
    await userEvent.click(screen.getByRole("button", { name: "Open Salaries" }));
    expect(await screen.findByText(/That password is not right/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Salaries password/), { target: { value: "secret1" } });
    await userEvent.click(screen.getByRole("button", { name: "Open Salaries" }));
    expect(api.unlockSalaries).toHaveBeenLastCalledWith("secret1");
    expect(await screen.findByText("No employees yet")).toBeInTheDocument();
  });

  it("lets an administrator set the first password, typed twice", async () => {
    api.getSalariesAccess!.mockResolvedValue({ accepted: true, access: "PASSWORD", passwordSet: false, unlocked: false });
    api.setSalariesPassword!.mockResolvedValue({ accepted: true, access: "PASSWORD", passwordSet: true, unlocked: false });
    show("ADMIN");
    expect(await screen.findByText("Set the Salaries password")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^New password/), { target: { value: "secret1" } });
    fireEvent.change(screen.getByLabelText(/^Type it again/), { target: { value: "secret2" } });
    await userEvent.click(screen.getByRole("button", { name: "Save password" }));
    expect(screen.getByText(/not the same/)).toBeInTheDocument();
    expect(api.setSalariesPassword).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/^Type it again/), { target: { value: "secret1" } });
    await userEvent.click(screen.getByRole("button", { name: "Save password" }));
    expect(api.setSalariesPassword).toHaveBeenCalledWith({ current: "", next: "secret1" });
    expect(await screen.findByText("🔒 Salaries are locked")).toBeInTheDocument();
  });

  it("tells anyone else that an administrator sets the first password, and locks again on leaving", async () => {
    api.getSalariesAccess!.mockResolvedValue({ accepted: true, access: "PASSWORD", passwordSet: false, unlocked: false });
    const view = show();
    expect(await screen.findByText("No Salaries password yet")).toBeInTheDocument();
    view.unmount();
    await waitFor(() => expect(api.lockSalaries).toHaveBeenCalled());
  });
});
