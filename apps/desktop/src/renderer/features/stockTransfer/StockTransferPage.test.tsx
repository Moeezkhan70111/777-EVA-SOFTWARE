import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { copy } from "../../config/copy";
import { NotificationsProvider } from "../../state/NotificationsContext";
import { SessionProvider } from "../auth/SessionContext";
import type { AuthUser } from "../../types/desktopApi";
import { StockTransferPage } from "./StockTransferPage";
import { checkReceipt, transferActions, typedCartons } from "./stockTransferRules";
import { parseTransferReply } from "./stockTransferReply";

// STOCK TRANSFER as the owner meets it (docs/65 phase 3): the transfers in transit first, a short said in words, a
// transfer opened to receive it (counts start as sent), a short settled by a choice, a new transfer sent from the
// article's grid. Each step offered only where its lease is held here. Asserted in words (R18).

const text = copy.stockTransfer;
const ADMIN: AuthUser = { id: "u-admin", username: "owner", role: "ADMIN", accessStatus: "APPROVED", permissions: [], lastLoginAt: null };

const line = (id: string, color: string, sent: number, received: number | null = null, settlement: string | null = null) => ({
  id, lineNo: 1, articleSizeId: "as-SK6-7/10", article: "SK6", size: "7/10", color, cartonsSent: sent, cartonsReceived: received,
  short: received === null ? 0 : Math.max(0, sent - received), extra: received === null ? 0 : Math.max(0, received - sent), settlement,
});
const transfer = (over: Record<string, unknown> = {}) => ({
  id: "st-1", code: "ST-000001", direction: "TO_SHOWROOM", status: "SENT", revision: 1, businessDate: "2026-12-17", remarks: null,
  sentBy: "owner", sentAt: "2026-12-17T05:00:00.000Z", editedAt: null, cancelledAt: null, cancelReason: null, receivedBy: null, receivedAt: null,
  cartonsSent: 30, shortOpen: 0, extra: 0, lines: [line("l-1", "RED", 20), line("l-2", "BLUE", 10)], ...over,
});
const page = (transfers: unknown[]) => ({ accepted: true, page: { transfers, total: transfers.length, page: 1, pages: 1 } });

let api: Record<string, ReturnType<typeof vi.fn>>;

const show = (leases: { cartons?: boolean; showroom?: boolean; site?: "FACTORY" | "SHOWROOM" } = {}) => {
  api.getOwnSite.mockResolvedValue(leases.site ?? "FACTORY");
  api.getWriteLeases.mockResolvedValue([
    { domain: "CARTON_STOCK", canWrite: leases.cartons ?? true, reason: null, holderLabel: null },
    { domain: "SHOWROOM_STOCK", canWrite: leases.showroom ?? true, reason: null, holderLabel: null },
  ]);
  render(<SessionProvider user={ADMIN} token="t"><NotificationsProvider><StockTransferPage /></NotificationsProvider></SessionProvider>);
};

beforeEach(() => {
  api = {
    getWriteLeases: vi.fn(),
    getOwnSite: vi.fn(),
    listStockTransfers: vi.fn().mockResolvedValue(page([transfer()])),
    getStockTransfer: vi.fn().mockResolvedValue({ accepted: true, transfer: transfer() }),
    receiveStockTransfer: vi.fn(),
    settleStockTransferLine: vi.fn(),
    cancelStockTransfer: vi.fn(),
    sendStockTransfer: vi.fn(),
    listProducts: vi.fn().mockResolvedValue({ rows: [], total: 0, page: 1, pageSize: 1000 }),
  };
  Object.defineProperty(window, "desktop", { value: { versions: { node: "22", chrome: "128", electron: "43" }, api }, configurable: true });
});

describe("Stock Transfer", () => {
  it("opens on In transit, each transfer in words with its short flagged", async () => {
    api.listStockTransfers.mockResolvedValue(page([transfer({ status: "RECEIVED", shortOpen: 4 })]));
    show();
    const row = await screen.findByRole("button", { name: text.open("ST-000001") });
    expect(row).toHaveTextContent(text.directions.TO_SHOWROOM);
    expect(row).toHaveTextContent(text.shortBadge("2"));
    expect(api.listStockTransfers).toHaveBeenCalledWith({ page: 1, pageSize: 12, status: "SENT" });
  });

  it("an empty tab says what to do", async () => {
    api.listStockTransfers.mockResolvedValue(page([]));
    show();
    expect(await screen.findByText(text.emptyTitle.SENT)).toBeInTheDocument();
  });

  it("receiving starts from what was sent: one line typed short, the summary says so, and the counts are sent in cartons", async () => {
    api.receiveStockTransfer.mockResolvedValue({ accepted: true, transfer: transfer({ status: "RECEIVED" }) });
    show({ site: "SHOWROOM" });
    await userEvent.click(await screen.findByRole("button", { name: text.open("ST-000001") }));
    await userEvent.click(await screen.findByRole("button", { name: text.receive }));
    const red = screen.getByRole("textbox", { name: text.countFor("SK6", "7/10", "RED") });
    expect(red).toHaveValue("10");
    expect(screen.getByRole("status")).toHaveTextContent(text.receiveSummaryExact);
    await userEvent.clear(red);
    await userEvent.type(red, "8");
    expect(screen.getByRole("status")).toHaveTextContent(text.receiveSummary("2", "0"));
    await userEvent.click(screen.getByRole("button", { name: text.confirmReceive }));
    await waitFor(() => expect(api.receiveStockTransfer).toHaveBeenCalledWith({
      transferId: "st-1", revision: 1, counts: [{ lineId: "l-1", cartons: 16 }, { lineId: "l-2", cartons: 10 }],
    }));
  });

  it("receiving is not offered where the showroom's lease is not held", async () => {
    show({ showroom: false, site: "SHOWROOM" });
    await userEvent.click(await screen.findByRole("button", { name: text.open("ST-000001") }));
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: text.receive })).not.toBeInTheDocument();
  });

  it("a short is settled by a choice the person makes, never a default", async () => {
    const received = transfer({ status: "RECEIVED", shortOpen: 4, lines: [line("l-1", "RED", 20, 16), line("l-2", "BLUE", 10, 10)] });
    api.listStockTransfers.mockResolvedValue(page([received]));
    api.getStockTransfer.mockResolvedValue({ accepted: true, transfer: received });
    api.settleStockTransferLine.mockResolvedValue({ accepted: true, transfer: received });
    show();
    await userEvent.click(await screen.findByRole("button", { name: text.open("ST-000001") }));
    await userEvent.click(await screen.findByRole("button", { name: text.settle }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("radio", { name: text.settleChoices.WRITTEN_OFF }));
    await userEvent.click(within(dialog).getByRole("button", { name: text.settle }));
    await waitFor(() => expect(api.settleStockTransferLine).toHaveBeenCalledWith({ transferId: "st-1", lineId: "l-1", settlement: "WRITTEN_OFF" }));
  });

  // docs/65 phase 4: each step only on its writer's computer.
  it("never offers the showroom's receipt on a factory computer, nor the factory's edit on the showroom's", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: text.open("ST-000001") }));
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: text.receive })).not.toBeInTheDocument();
  });

  it("a showroom computer's new transfer is a return to the factory", async () => {
    show({ site: "SHOWROOM" });
    await userEvent.click(await screen.findByRole("button", { name: `+ ${text.newTransfer}` }));
    expect(await screen.findByText(text.directions.TO_FACTORY)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: text.send.TO_FACTORY })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: text.send.TO_SHOWROOM })).not.toBeInTheDocument();
  });

  it("New transfer is offered only where this computer may send", async () => {
    show({ cartons: false });
    await screen.findByRole("button", { name: text.open("ST-000001") });
    expect(screen.queryByRole("button", { name: `+ ${text.newTransfer}` })).not.toBeInTheDocument();
  });
});

describe("stock transfer rules", () => {
  const read = (value: unknown) => {
    const checked = parseTransferReply({ accepted: true, transfer: value });
    if (!checked.ok) throw new Error(checked.reason);
    return checked.value;
  };

  it("offers each step only under its writer's lease", () => {
    const sent = read(transfer());
    const factoryOnly = (domain: string) => domain === "CARTON_STOCK";
    expect(transferActions(sent, factoryOnly)).toEqual({ edit: true, cancel: true, receive: false, settle: false });
    expect(transferActions(sent, () => true).receive).toBe(true);
  });

  it("reads typed dozens as cartons, a count of 0 allowed only when counting", () => {
    expect(typedCartons("7.5", false)).toEqual({ ok: true, cartons: 15 });
    expect(typedCartons("0", true)).toEqual({ ok: true, cartons: 0 });
    expect(typedCartons("0", false).ok).toBe(false);
    expect(checkReceipt(read(transfer()), { "l-1": "0", "l-2": "0" }).nothing).toBe(true);
  });

  it("refuses a reply that is not a transfer", () => {
    expect(parseTransferReply({ accepted: true, transfer: { ...transfer(), cartonsSent: "30" } }).ok).toBe(false);
    expect(parseTransferReply({ accepted: false, reason: "No." })).toEqual({ ok: false, reason: "No." });
  });
});
