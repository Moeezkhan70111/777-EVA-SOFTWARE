import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectedComputersCard } from "./ConnectedComputersCard";
import { copy } from "../../config/copy";
import { NotificationsProvider } from "../../state/NotificationsContext";

const text = copy.connectedComputers;
const api = { getConnectedComputers: vi.fn(), setComputerHiddenScreens: vi.fn(), moveComputerLease: vi.fn(), setComputerSite: vi.fn() };

const COMPUTERS = [
  {
    deviceId: "pc1", label: "PC1", lastSeenAt: new Date().toISOString(), thisComputer: true, domains: ["ACCOUNTS", "PARTIES"],
    signedIn: [{ username: "Owner", active: true, screens: ["dashboard", "salaries", "some-new-page"] }, { username: "Clerk", active: false }],
    hiddenScreens: [],
    outboxPending: 2,
    site: "FACTORY",
  },
  { deviceId: "pc5", label: "PC5", lastSeenAt: null, thisComputer: false, domains: [], signedIn: [], hiddenScreens: ["pictures"], outboxPending: 0, site: "FACTORY" },
];
const LEASES = [
  { domain: "ACCOUNTS", holderDeviceId: "pc1", holderLabel: "PC1" },
  { domain: "PARTIES", holderDeviceId: "pc1", holderLabel: "PC1" },
  { domain: "SALARIES", holderDeviceId: null, holderLabel: null },
];
const ANSWER = { computers: COMPUTERS, canHideScreens: true, canMoveLeases: true, leases: LEASES, canChangeSites: true };

beforeEach(() => {
  api.getConnectedComputers.mockReset();
  api.moveComputerLease.mockReset();
  (window as unknown as { desktop: { api: typeof api } }).desktop = { api };
});

describe("connected computers on the Profile page", () => {
  it("shows a tile per computer with its counts, and this computer's details first", async () => {
    api.getConnectedComputers.mockResolvedValue({ accepted: true, value: ANSWER });
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    const pc1 = await screen.findByRole("button", { name: text.openComputer("PC1") });
    expect(pc1).toHaveAttribute("aria-pressed", "true");
    expect(pc1).toHaveTextContent(text.tileSignedIn(2));
    expect(pc1).toHaveTextContent(text.tileRights(2));
    expect(screen.getByRole("button", { name: text.openComputer("PC5") })).toHaveTextContent(text.tileReadsOnly);

    const detail = screen.getByRole("region", { name: text.detailLabel("PC1") });
    const rights = within(detail).getByRole("list", { name: text.rightsLabel("PC1") });
    expect(within(rights).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Accounts", "Parties"]);
    expect(within(detail).getByText(text.signedInTitle(2))).toBeInTheDocument();
    expect(within(detail).getByText(text.screensUnknown)).toBeInTheDocument();
  });

  it("opens one account's screens on request, by the sidebar's names", async () => {
    api.getConnectedComputers.mockResolvedValue({ accepted: true, value: ANSWER });
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    await userEvent.click(await screen.findByRole("button", { name: text.screensButton(3) }));
    const screens = screen.getByRole("group", { name: text.screensLabel("Owner", "PC1") });
    expect(within(screens).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      copy.nav.items.dashboard.label, copy.nav.items.salaries.label, text.unknownScreen("some-new-page"),
    ]);
    await userEvent.click(screen.getByRole("button", { name: text.hideScreens }));
    expect(screen.queryByRole("group", { name: text.screensLabel("Owner", "PC1") })).not.toBeInTheDocument();
  });

  it("shows another computer when its tile is chosen", async () => {
    api.getConnectedComputers.mockResolvedValue({ accepted: true, value: ANSWER });
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    await userEvent.click(await screen.findByRole("button", { name: text.openComputer("PC5") }));
    const detail = screen.getByRole("region", { name: text.detailLabel("PC5") });
    expect(within(detail).getByText(text.readOnly)).toBeInTheDocument();
    expect(within(detail).getByText(text.nobodySignedIn)).toBeInTheDocument();
    expect(within(detail).getByText(text.neverSeen)).toBeInTheDocument();
  });

  it("hides screens on a computer from PC1, as one list, and reads the computers again", async () => {
    api.getConnectedComputers.mockResolvedValue({ accepted: true, value: ANSWER });
    api.setComputerHiddenScreens.mockResolvedValue({ accepted: true });
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    await userEvent.click(await screen.findByRole("button", { name: text.openComputer("PC5") }));
    const hidden = screen.getByRole("list", { name: text.hiddenLabel("PC5") });
    expect(within(hidden).getAllByRole("listitem").map((item) => item.textContent)).toEqual([copy.nav.items.pictures.label]);

    await userEvent.click(screen.getByRole("button", { name: new RegExp(text.editHiddenButton) }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("checkbox", { name: text.hideScreenLabel(copy.nav.items.pictures.label) })).toBeChecked();
    expect(within(dialog).queryByRole("checkbox", { name: text.hideScreenLabel(copy.nav.items.dashboard.label) })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("checkbox", { name: text.hideScreenLabel(copy.nav.items.salaries.label) }));
    await userEvent.click(within(dialog).getByRole("button", { name: text.dialogSave }));
    expect(api.setComputerHiddenScreens).toHaveBeenCalledWith("pc5", ["pictures", "salaries"]);
    expect(api.getConnectedComputers).toHaveBeenCalledTimes(2);
  });

  it("makes a computer a showroom computer from PC1, after saying what changes, and reads the computers again", async () => {
    api.getConnectedComputers.mockResolvedValue({ accepted: true, value: ANSWER });
    api.setComputerSite.mockReset();
    api.setComputerSite.mockResolvedValueOnce({ accepted: false, reason: "This computer still holds factory work." }).mockResolvedValueOnce({ accepted: true });
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    const tile = await screen.findByRole("button", { name: text.openComputer("PC5") });
    expect(within(tile).getByText(text.site.FACTORY)).toBeInTheDocument();
    await userEvent.click(tile);
    await userEvent.click(screen.getByRole("button", { name: text.makeShowroom }));
    const dialog = screen.getByRole("dialog", { name: text.siteConfirmTitle("PC5", text.site.SHOWROOM) });
    expect(within(dialog).getByText(text.siteConfirmShowroom)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: text.makeShowroom }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This computer still holds factory work.");
    await userEvent.click(within(dialog).getByRole("button", { name: text.makeShowroom }));
    expect(api.setComputerSite).toHaveBeenLastCalledWith("pc5", "SHOWROOM");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.getConnectedComputers).toHaveBeenCalledTimes(2);
  });

  it("shows a showroom computer's site, and no site button on a computer that is not PC1", async () => {
    const showroom = COMPUTERS.map((computer) => (computer.deviceId === "pc5" ? { ...computer, site: "SHOWROOM" } : computer));
    api.getConnectedComputers.mockResolvedValue({ accepted: true, value: { computers: showroom, canHideScreens: false, canChangeSites: false } });
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    const tile = await screen.findByRole("button", { name: text.openComputer("PC5") });
    expect(within(tile).getByText(text.site.SHOWROOM)).toBeInTheDocument();
    await userEvent.click(tile);
    expect(screen.getByText(text.siteOnlyPc1)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: text.makeFactory })).not.toBeInTheDocument();
  });

  it("says sites need the cloud update while the cloud has none", async () => {
    const noSites = COMPUTERS.map((computer) => ({ ...computer, site: null }));
    api.getConnectedComputers.mockResolvedValue({ accepted: true, value: { computers: noSites, canHideScreens: true, canChangeSites: false } });
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    expect(await screen.findByText(text.siteUnknown)).toBeInTheDocument();
  });

  it("shows the list without the button on a computer that is not PC1", async () => {
    api.getConnectedComputers.mockResolvedValue({ accepted: true, value: { ...ANSWER, canHideScreens: false } });
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    await userEvent.click(await screen.findByRole("button", { name: text.openComputer("PC5") }));
    expect(screen.getByText(text.hideOnlyPc1)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: new RegExp(text.editHiddenButton) })).not.toBeInTheDocument();
  });

  it("moves write rights to a computer from PC1, and moves anyway only after the cloud said why not", async () => {
    api.getConnectedComputers.mockResolvedValue({ accepted: true, value: ANSWER });
    api.moveComputerLease.mockImplementation(({ domain, force }: { domain: string; force: boolean }) =>
      Promise.resolve(domain === "ACCOUNTS" && !force ? { accepted: false, reason: "PC1 still has 2 change(s) to send.", canForce: true } : { accepted: true })
    );
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    await userEvent.click(await screen.findByRole("button", { name: text.openComputer("PC5") }));
    await userEvent.click(screen.getByRole("button", { name: new RegExp(text.moveButton) }));
    const dialog = screen.getByRole("dialog");
    const accounts = within(dialog).getByRole("checkbox", { name: text.moveRightLabel(text.domainTitle.ACCOUNTS) });
    expect(accounts.closest("label")).toHaveTextContent(text.moveUnsent(2));
    expect(within(dialog).getByRole("checkbox", { name: text.moveRightLabel(text.domainTitle.SALARIES) }).closest("label")).toHaveTextContent(text.moveNobody);
    expect(within(dialog).queryByRole("button", { name: text.moveForce })).not.toBeInTheDocument();

    await userEvent.click(accounts);
    await userEvent.click(within(dialog).getByRole("checkbox", { name: text.moveRightLabel(text.domainTitle.SALARIES) }));
    await userEvent.click(within(dialog).getByRole("button", { name: text.moveSave }));
    expect(api.moveComputerLease.mock.calls.map(([move]) => move)).toEqual([
      { domain: "ACCOUNTS", deviceId: "pc5", force: false },
      { domain: "SALARIES", deviceId: "pc5", force: false },
    ]);
    expect(within(dialog).getByRole("alert")).toHaveTextContent("PC1 still has 2 change(s) to send.");
    expect(within(dialog).getByText(text.moveForceWarning)).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole("button", { name: text.moveForce }));
    expect(api.moveComputerLease).toHaveBeenLastCalledWith({ domain: "ACCOUNTS", deviceId: "pc5", force: true });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the rights without the move button on a computer that is not PC1", async () => {
    api.getConnectedComputers.mockResolvedValue({ accepted: true, value: { ...ANSWER, canMoveLeases: false } });
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    await screen.findByRole("button", { name: text.openComputer("PC1") });
    expect(screen.getByText(text.moveOnlyPc1)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: new RegExp(text.moveButton) })).not.toBeInTheDocument();
  });

  it("says why it could not read them, and tries again on Retry", async () => {
    api.getConnectedComputers
      .mockResolvedValueOnce({ accepted: false, reason: "This computer has not reached the cloud yet. Sync once, then look again." })
      .mockResolvedValueOnce({ accepted: true, value: { computers: [], canHideScreens: false } });
    render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);
    expect(await screen.findByText(/Sync once/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(text.empty)).toBeInTheDocument();
  });
});
