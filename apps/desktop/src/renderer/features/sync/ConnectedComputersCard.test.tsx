import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectedComputersCard } from "./ConnectedComputersCard";
import { copy } from "../../config/copy";

const api = { getConnectedComputers: vi.fn() };

beforeEach(() => {
  api.getConnectedComputers.mockReset();
  (window as unknown as { desktop: { api: typeof api } }).desktop = { api };
});

describe("connected computers on the Profile page", () => {
  it("lists every computer with what it may change, and says when one only reads", async () => {
    api.getConnectedComputers.mockResolvedValue({
      accepted: true,
      value: [
        { deviceId: "pc1", label: "PC1", lastSeenAt: new Date().toISOString(), thisComputer: true, domains: ["ACCOUNTS", "PARTIES"] },
        { deviceId: "pc5", label: "PC5", lastSeenAt: null, thisComputer: false, domains: [] },
      ],
    });
    render(<ConnectedComputersCard />);
    const rights = await screen.findByRole("list", { name: copy.connectedComputers.rightsLabel("PC1") });
    expect(within(rights).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["✓ Accounts", "✓ Parties"]);
    expect(screen.getByText(copy.connectedComputers.thisComputer)).toBeInTheDocument();
    expect(screen.getByText(copy.connectedComputers.readOnly)).toBeInTheDocument();
    expect(screen.getByText(copy.connectedComputers.neverSeen)).toBeInTheDocument();
  });

  it("says why it could not read them, and tries again on Retry", async () => {
    api.getConnectedComputers
      .mockResolvedValueOnce({ accepted: false, reason: "This computer has not reached the cloud yet. Sync once, then look again." })
      .mockResolvedValueOnce({ accepted: true, value: [] });
    render(<ConnectedComputersCard />);
    expect(await screen.findByText(/Sync once/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(copy.connectedComputers.empty)).toBeInTheDocument();
  });
});
