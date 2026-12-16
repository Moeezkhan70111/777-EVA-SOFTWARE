import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProfilePage } from "./ProfilePage";
import { SessionProvider } from "./SessionContext";
import { NotificationsProvider } from "../../state/NotificationsContext";
import { copy } from "../../config/copy";
import type { Member } from "../users/types";

const api = {
  getAccountsStatus: vi.fn().mockResolvedValue({ mode: "CLOUD", cloudConfigured: true, deviceId: "dev-pc1", switchReady: true }),
  getRoleCopyOffer: vi.fn().mockResolvedValue({ accepted: true, count: 0 }),
  getConnectedComputers: vi.fn().mockResolvedValue({ accepted: true, value: { computers: [], canHideScreens: false } }),
};

const member = (over: Partial<Member>): Member => ({
  id: "u-1", username: "Ali", role: "USER", jobRole: "", authorityLevel: 10, accessStatus: "APPROVED",
  permissions: [], lastLoginAt: null, ...over,
});

const ROLE = { code: "store", name: "Store", description: null, permissions: ["stock"], memberCount: 0, loginPolicy: "DAILY_LOGIN" as const };

const renderPage = (admin: boolean, onDeleteRole = vi.fn().mockResolvedValue(undefined)) => {
  const handlers = admin
    ? {
        members: [member({}), member({ id: "u-2", username: "Babar", accessStatus: "PENDING" })],
        onPermissions: vi.fn(),
        onRevoke: vi.fn(),
        onRestore: vi.fn(),
      }
    : {};
  render(
    <NotificationsProvider>
      <SessionProvider token="t" user={{ id: "u-0", username: "Owner", role: admin ? "ADMIN" : "USER", accessStatus: "APPROVED", permissions: [], lastLoginAt: null }}>
        <ProfilePage
          username="Owner"
          onLogout={vi.fn()}
          onChangePassword={vi.fn()}
          roleOptions={[]}
          roles={[ROLE]}
          onReview={vi.fn()}
          onSaveAccess={vi.fn()}
          onCreateRole={vi.fn()}
          onUpdateRole={vi.fn()}
          onDeleteRole={onDeleteRole}
          {...handlers}
        />
      </SessionProvider>
    </NotificationsProvider>,
  );
  return onDeleteRole;
};

beforeEach(() => {
  (window as unknown as { desktop: { api: typeof api } }).desktop = { api };
});

describe("the Profile page", () => {
  it("shows anyone who they are and the two actions, and no tabs", () => {
    renderPage(false);
    expect(screen.getByRole("heading", { name: "Owner" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: copy.profilePage.changePassword })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: copy.profilePage.logout })).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("gives an administrator People first, waiting requests at the top, then Roles and Computers", async () => {
    renderPage(true);
    expect(screen.getByRole("tab", { name: /People/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(`⏳ ${copy.profilePage.peopleWaiting(1)}`)).toBeInTheDocument();
    const rows = screen.getAllByRole("button", { name: /Ali|Babar/ });
    expect(rows[0]).toHaveTextContent("Babar");

    await userEvent.click(screen.getByRole("tab", { name: /Computers/ }));
    expect(await screen.findByText(copy.connectedComputers.empty)).toBeInTheDocument();
  });

  it("asks before deleting a role, in the app's own dialog", async () => {
    const onDeleteRole = renderPage(true);
    await userEvent.click(screen.getByRole("tab", { name: /Roles/ }));
    await userEvent.click(screen.getByRole("button", { name: copy.profilePage.deleteRole("Store") }));
    expect(onDeleteRole).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: copy.profilePage.deleteConfirm }));
    expect(onDeleteRole).toHaveBeenCalledWith("store");
  });
});
