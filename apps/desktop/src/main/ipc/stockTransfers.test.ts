// @vitest-environment node
import type { IpcMainInvokeEvent } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Authorizer, type SessionUser } from "../authorize";
import { IPC } from "../../shared/ipcChannels";
import { registerStockTransferHandlers, STOCK_TRANSFER_MESSAGES } from "./stockTransfers";

// Stock Transfer at the process boundary (docs/65 phase 4): a step is written only on its writer's computer (a factory
// computer never receives for the showroom, a showroom computer never settles), by a person with that step's permission
// (the showroom's steps Showroom, the factory's an administrator), under its own lease. What a step does to stock is
// proved on real databases in @erp/data stockTransfers.test.ts.

const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
const requireLeases = vi.fn(async (_domains: readonly string[]) => undefined);
vi.mock("../leaseGuard", () => ({
  ipcMain: { handle: (channel: string, handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => handlers.set(channel, handler) },
  requireLeases: (domains: readonly string[]) => requireLeases(domains),
}));
let site = "FACTORY";
vi.mock("../ownSite", () => ({ ownSite: async () => site }));

const windowEvent = { sender: { id: 1 } } as unknown as IpcMainInvokeEvent;
const ADMIN: SessionUser = { id: "u-admin", username: "owner", role: "ADMIN", accessStatus: "APPROVED", permissions: [] };
const SHOWROOM_CLERK: SessionUser = { ...ADMIN, id: "u-sr", username: "showroom", role: "USER", permissions: ["showroom"] };
const CLERK: SessionUser = { ...ADMIN, id: "u-clerk", username: "babar", role: "USER", permissions: ["stock"] };

let signedIn: SessionUser | null;
const db = {
  getStockTransfer: vi.fn(),
  sendStockTransfer: vi.fn(() => ({ transfer: { code: "ST-000002" } })),
  receiveStockTransfer: vi.fn(() => ({ code: "ST-000001" })),
  settleStockTransferLine: vi.fn(() => ({ code: "ST-000001" })),
  cartonAdjustmentArticle: vi.fn(() => []),
};

beforeEach(() => {
  handlers.clear();
  site = "FACTORY";
  signedIn = ADMIN;
  requireLeases.mockClear();
  for (const write of [db.sendStockTransfer, db.receiveStockTransfer, db.settleStockTransferLine, db.cartonAdjustmentArticle]) write.mockClear();
  db.getStockTransfer.mockReset().mockReturnValue({ direction: "TO_SHOWROOM" });
  const authorizer = new Authorizer(() => signedIn);
  authorizer.bind(windowEvent, "session-token");
  registerStockTransferHandlers({
    db: db as never,
    logger: { log: () => undefined } as never,
    authorizer,
    scanContext: { factoryId: "factory-777", workstationId: "ws-pc1", deviceId: "dev-pc1" },
    deviceId: "dev-pc1",
  });
});

const invoke = async (channel: string, ...args: unknown[]) => (await handlers.get(channel)!(windowEvent, ...args)) as Record<string, unknown>;
const receive = () => invoke(IPC.receiveStockTransfer, { transferId: "st-1", revision: 1, counts: [] });
const sendReturn = () => invoke(IPC.sendStockTransfer, { requestId: "r-1", direction: "TO_FACTORY", businessDate: "2026-12-17", lines: [] });

describe("Stock Transfer at the process boundary", () => {
  it("never receives for the showroom on a factory computer, and writes nothing", async () => {
    expect(await receive()).toEqual({ accepted: false, reason: STOCK_TRANSFER_MESSAGES.OTHER_SITE("SHOWROOM") });
    expect(db.receiveStockTransfer).not.toHaveBeenCalled();
    expect(requireLeases).not.toHaveBeenCalled();
  });

  it("receives on the showroom's computer, under the showroom's lease", async () => {
    site = "SHOWROOM";
    signedIn = SHOWROOM_CLERK;
    expect(await receive()).toMatchObject({ accepted: true });
    expect(requireLeases).toHaveBeenCalledWith(["SHOWROOM_STOCK"]);
    expect(db.receiveStockTransfer).toHaveBeenCalledWith(expect.objectContaining({ receivedBy: "showroom" }));
  });

  it("never settles on the showroom's computer, nor for a person with only Showroom", async () => {
    site = "SHOWROOM";
    expect(await invoke(IPC.settleStockTransferLine, { transferId: "st-1", lineId: "l-1", settlement: "WRITTEN_OFF" }))
      .toEqual({ accepted: false, reason: STOCK_TRANSFER_MESSAGES.OTHER_SITE("FACTORY") });
    site = "FACTORY";
    signedIn = SHOWROOM_CLERK;
    expect((await invoke(IPC.settleStockTransferLine, { transferId: "st-1", lineId: "l-1", settlement: "WRITTEN_OFF" })).accepted).toBe(false);
    expect(db.settleStockTransferLine).not.toHaveBeenCalled();
  });

  it("sends a return to the factory from the showroom's computer only", async () => {
    expect((await sendReturn()).accepted).toBe(false);
    site = "SHOWROOM";
    signedIn = SHOWROOM_CLERK;
    expect((await sendReturn()).accepted).toBe(true);
    expect(requireLeases).toHaveBeenLastCalledWith(["SHOWROOM_STOCK"]);
    expect(db.sendStockTransfer).toHaveBeenCalledTimes(1);
  });

  it("opens to an administrator or a person given Showroom, and to no one else", async () => {
    signedIn = CLERK;
    expect((await invoke(IPC.listStockTransfers, {})).accepted).toBe(false);
    expect((await invoke(IPC.getStockTransferArticle, "SK6", "TO_SHOWROOM")).accepted).toBe(false);
  });

  it("reads an article's figures from the sending place: the store, or the showroom for a return", async () => {
    await invoke(IPC.getStockTransferArticle, "SK6", "TO_SHOWROOM");
    expect(db.cartonAdjustmentArticle).toHaveBeenLastCalledWith("SK6", "WAREHOUSE");
    await invoke(IPC.getStockTransferArticle, "SK6", "TO_FACTORY");
    expect(db.cartonAdjustmentArticle).toHaveBeenLastCalledWith("SK6", "SHOWROOM");
    expect((await invoke(IPC.getStockTransferArticle, "SK6", "SIDEWAYS")).accepted).toBe(false);
  });
});
