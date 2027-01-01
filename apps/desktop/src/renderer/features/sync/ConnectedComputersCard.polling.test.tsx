import React from "react";
import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { COMPUTERS_POLL_MS, ConnectedComputersCard } from "./ConnectedComputersCard";
import { ONLINE_WITHIN_MS } from "./computerPresence";
import { copy } from "../../config/copy";
import { NotificationsProvider } from "../../state/NotificationsContext";

// Owner, 22 Dec 2026: "PC3 was showing offline. I clicked Refresh and it shows online." The tab read the
// computers once, and measured that old answer against a clock that kept moving. It now re-reads every
// minute while it is open and the window is visible; Refresh still reads at once.

const text = copy.connectedComputers;
const MINUTE = 60_000;
const api = { getConnectedComputers: vi.fn(), setComputerHiddenScreens: vi.fn() };

/** PC3 as the cloud has it at the moment of asking: it reported `agoMs` before then. */
const pc3SeenAgo = (agoMs: number) => ({
  accepted: true,
  value: {
    canHideScreens: false,
    computers: [{
      deviceId: "pc3", label: "PC3", lastSeenAt: new Date(Date.now() - agoMs).toISOString(),
      thisComputer: false, domains: [], signedIn: [], hiddenScreens: [],
    }],
  },
});

let visibility: DocumentVisibilityState = "visible";
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const tile = () => screen.getByRole("button", { name: text.openComputer("PC3") });
const showTab = () => render(<NotificationsProvider><ConnectedComputersCard /></NotificationsProvider>);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T10:00:00Z"));
  visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  api.getConnectedComputers.mockReset();
  (window as unknown as { desktop: { api: typeof api } }).desktop = { api };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the Computers tab keeps itself current", () => {
  it("re-reads every minute, so a computer that keeps reporting stays online", async () => {
    // PC3 reports every 15 minutes; it is always about 15 minutes since its last report when asked.
    api.getConnectedComputers.mockImplementation(async () => pc3SeenAgo(15 * MINUTE));
    showTab();
    await flush();
    expect(tile()).toHaveTextContent(text.online);
    expect(api.getConnectedComputers).toHaveBeenCalledTimes(1);

    // Read once and left open, these 6 minutes took PC3 past the 20-minute line: "Offline".
    await wait(6 * COMPUTERS_POLL_MS);

    expect(api.getConnectedComputers).toHaveBeenCalledTimes(7);
    expect(tile()).toHaveTextContent(text.online);
    expect(screen.getByText(new RegExp(text.summary(1, 1)))).toBeInTheDocument();
  });

  it("keeps the 20-minute line: a computer that stopped reporting goes offline", async () => {
    const stoppedAt = Date.now() - 15 * MINUTE;
    api.getConnectedComputers.mockImplementation(async () => pc3SeenAgo(Date.now() - stoppedAt));
    showTab();
    await flush();
    expect(tile()).toHaveTextContent(text.online);

    await wait(ONLINE_WITHIN_MS - 15 * MINUTE + COMPUTERS_POLL_MS);

    expect(tile()).toHaveTextContent(text.offline);
  });

  it("reads nothing while the window is hidden, and starts again when it is shown", async () => {
    api.getConnectedComputers.mockImplementation(async () => pc3SeenAgo(MINUTE));
    showTab();
    await flush();
    expect(api.getConnectedComputers).toHaveBeenCalledTimes(1);

    visibility = "hidden";
    await wait(3 * COMPUTERS_POLL_MS);
    expect(api.getConnectedComputers).toHaveBeenCalledTimes(1);

    visibility = "visible";
    await wait(COMPUTERS_POLL_MS);
    expect(api.getConnectedComputers).toHaveBeenCalledTimes(2);
  });

  it("stops reading once the tab is left", async () => {
    api.getConnectedComputers.mockImplementation(async () => pc3SeenAgo(MINUTE));
    const { unmount } = showTab();
    await flush();
    unmount();
    await wait(5 * COMPUTERS_POLL_MS);
    expect(api.getConnectedComputers).toHaveBeenCalledTimes(1);
  });

  it("still reads at once on Refresh, busy while it reads, between the minute's reads", async () => {
    let answer: (value: unknown) => void = () => undefined;
    api.getConnectedComputers.mockImplementationOnce(async () => pc3SeenAgo(MINUTE));
    showTab();
    await flush();

    api.getConnectedComputers.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    const refresh = screen.getByRole("button", { name: new RegExp(text.refresh) });
    fireEvent.click(refresh);
    expect(api.getConnectedComputers).toHaveBeenCalledTimes(2);
    expect(refresh).toBeDisabled();
    expect(tile()).toBeInTheDocument();

    await act(async () => { answer(pc3SeenAgo(2 * MINUTE)); await vi.advanceTimersByTimeAsync(0); });
    expect(refresh).toBeEnabled();
  });

  it("says so when a read fails after a good one, rather than showing old presence", async () => {
    api.getConnectedComputers
      .mockImplementationOnce(async () => pc3SeenAgo(MINUTE))
      .mockImplementationOnce(async () => ({ accepted: false, reason: "offline" }))
      .mockImplementation(async () => pc3SeenAgo(MINUTE));
    showTab();
    await flush();
    expect(tile()).toBeInTheDocument();

    await wait(COMPUTERS_POLL_MS);
    expect(screen.getByText(text.failed)).toBeInTheDocument();

    await wait(COMPUTERS_POLL_MS);
    expect(tile()).toHaveTextContent(text.online);
  });
});
