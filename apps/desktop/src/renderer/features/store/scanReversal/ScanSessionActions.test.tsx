import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { NotificationsProvider } from "../../../state/NotificationsContext";
import { ScanSessionActions } from "./ScanSessionActions";

// Edit and Delete of a scanned session (local 139): the screen sends exactly the packets ticked, or every packet for
// Delete, and shows the data layer's refusal word for word. The rules themselves are storeScanReversal.test.ts's.

const SCANS = [
  { eventId: "e-1", qrId: "RMQ-1", itemDisplayName: "RUBBER UPPER — 7/10", categoryLabel: "", quantity: 2, unitCode: "DOZ", receivedAt: "2026-12-10T09:00:00.000Z", actor: "aslam" },
  { eventId: "e-2", qrId: "RMQ-2", itemDisplayName: "RUBBER UPPER — 7/10", categoryLabel: "", quantity: 2, unitCode: "DOZ", receivedAt: "2026-12-10T09:01:00.000Z", actor: "aslam" },
];

function createApi(reply: unknown) {
  const api = {
    getRawMaterialReceivingSessionSummary: vi.fn(async () => ({ session: {}, totalPackets: 2, byMaterial: [], scans: SCANS })),
    reverseStoreScans: vi.fn(async () => reply),
  };
  Object.defineProperty(window, "desktop", { value: { versions: { node: "22", chrome: "128", electron: "43" }, api }, configurable: true });
  return api;
}

const SESSION = { direction: "IN" as const, sessionId: "s-1", code: "RMI-000012", partyName: "SHEHZAD RUBBER", startedAt: "2026-12-10T08:59:00.000Z" };

const renderActions = (onChanged = vi.fn()) => {
  render(
    <NotificationsProvider>
      <ScanSessionActions session={SESSION} onChanged={onChanged} />
    </NotificationsProvider>
  );
  return onChanged;
};

const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
};

describe("ScanSessionActions", () => {
  it("Edit sends only the ticked packets, then tells the list to read again", async () => {
    const api = createApi({ accepted: true, reversed: 1, remaining: 1 });
    const onChanged = renderActions();
    await click(screen.getByRole("button", { name: "Edit RMI-000012" }));
    const tick = await screen.findByRole("checkbox", { name: "Remove RMQ-2" });
    await click(tick);
    await click(screen.getByRole("button", { name: "Remove 1 packet" }));
    await waitFor(() => expect(api.reverseStoreScans).toHaveBeenCalledWith({ direction: "IN", sessionId: "s-1", eventIds: ["e-2"] }, { token: undefined }));
    expect(onChanged).toHaveBeenCalled();
  });

  it("Edit with nothing ticked asks for a packet and sends nothing", async () => {
    const api = createApi({ accepted: true, reversed: 0, remaining: 2 });
    renderActions();
    await click(screen.getByRole("button", { name: "Edit RMI-000012" }));
    await screen.findByRole("checkbox", { name: "Remove RMQ-1" });
    await click(screen.getByRole("button", { name: "Remove 0 packets" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tick at least one packet to remove.");
    expect(api.reverseStoreScans).not.toHaveBeenCalled();
  });

  it("Delete sends every packet, and a refusal is shown as the data layer said it", async () => {
    const refusal = "RMQ-1 has been scanned again since. Undo that later scan first. Nothing was changed.";
    const api = createApi({ accepted: false, reason: refusal });
    const onChanged = renderActions();
    await click(screen.getByRole("button", { name: "Delete RMI-000012" }));
    await waitFor(() => expect(api.getRawMaterialReceivingSessionSummary).toHaveBeenCalled());
    await screen.findByText("2");
    // The row button and the dialog's own button say the same; the dialog's is the last.
    await click(screen.getAllByRole("button", { name: "Delete RMI-000012" }).at(-1)!);
    expect(await screen.findByRole("alert")).toHaveTextContent(refusal);
    expect(api.reverseStoreScans).toHaveBeenCalledWith({ direction: "IN", sessionId: "s-1", eventIds: null }, { token: undefined });
    expect(onChanged).not.toHaveBeenCalled();
  });
});
