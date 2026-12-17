// @vitest-environment node
import type { IpcMainInvokeEvent } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Authorizer, type SessionUser } from "../authorize";
import { IPC } from "../../shared/ipcChannels";
import { registerShowroomBillHandlers, SHOWROOM_BILL_MESSAGES } from "./showroomBills";

// The showroom's gatepass and bill at the process boundary (docs/65 phase 4 step 4.2): saved and cancelled only by a
// person given Showroom, on the showroom's own computer; who did it is read here, never from the screen. The lease is the
// guarded ipcMain's (leaseChannels.test.ts); what they do to stock is proved in @erp/data showroomBills.test.ts.

const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
vi.mock("../leaseGuard", () => ({
  ipcMain: { handle: (channel: string, handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => handlers.set(channel, handler) },
}));
let site = "SHOWROOM";
vi.mock("../ownSite", () => ({ ownSite: async () => site }));

const windowEvent = { sender: { id: 1 } } as unknown as IpcMainInvokeEvent;
const ADMIN: SessionUser = { id: "u-admin", username: "owner", role: "ADMIN", accessStatus: "APPROVED", permissions: [] };
const SHOWROOM_CLERK: SessionUser = { ...ADMIN, id: "u-sr", username: "showroom", role: "USER", permissions: ["showroom"] };
const CLERK: SessionUser = { ...ADMIN, id: "u-clerk", username: "babar", role: "USER", permissions: ["stock"] };

let signedIn: SessionUser | null;
const db = {
  saveShowroomGatepass: vi.fn(() => ({ gatepass: { code: "SHRMGP-0000001" } })),
  cancelShowroomGatepass: vi.fn(() => ({ code: "SHRMGP-0000001" })),
  listShowroomGatepasses: vi.fn(() => ({ gatepasses: [], total: 0 })),
  getShowroomGatepass: vi.fn(() => ({ code: "SHRMGP-0000001" })),
  saveShowroomBill: vi.fn(() => ({ bill: { code: "SHRMBILL-00001" } })),
  cancelShowroomBill: vi.fn(() => ({ code: "SHRMBILL-00001" })),
  listShowroomBills: vi.fn(() => ({ rows: [], total: 0 })),
  getShowroomBill: vi.fn(() => ({ code: "SHRMBILL-00001" })),
  showroomWorth: vi.fn(() => ({ worthPaisa: 1_980_000, cartons: 6, unpricedCartons: 0 })),
};

beforeEach(() => {
  handlers.clear();
  site = "SHOWROOM";
  signedIn = SHOWROOM_CLERK;
  for (const call of Object.values(db)) call.mockClear();
  const authorizer = new Authorizer(() => signedIn);
  authorizer.bind(windowEvent, "session-token");
  registerShowroomBillHandlers({
    db: db as never,
    logger: { log: () => undefined } as never,
    authorizer,
    scanContext: { factoryId: "factory-777", workstationId: "ws-sr", deviceId: "dev-sr" },
    deviceId: "dev-sr",
  });
});

const invoke = async (channel: string, ...args: unknown[]) => (await handlers.get(channel)!(windowEvent, ...args)) as Record<string, unknown>;
const BILL_LINE = { productVariantId: "v-1", priceType: "NORMAL", cartons: 4, pairRatePaisa: 55_000, lessPerPairPaisa: 2000 };
const save = () => invoke(IPC.saveShowroomBill, { requestId: "r-1", gatepassId: "g-1", businessDate: "2026-12-17", bookNo: "7", lines: [BILL_LINE], createdBy: "someone-else" });
const issue = () => invoke(IPC.saveShowroomGatepass, {
  requestId: "r-2", businessDate: "2026-12-17", customerName: "", customerPhone: "",
  lines: [{ productVariantId: "v-1", quantity: 4 }], createdBy: "someone-else",
});

describe("Showroom bill at the process boundary", () => {
  it("saves a gatepass and its bill on the showroom's computer, as the signed-in person", async () => {
    expect(await issue()).toEqual({ accepted: true, gatepass: { code: "SHRMGP-0000001" } });
    expect(db.saveShowroomGatepass).toHaveBeenCalledWith(expect.objectContaining({
      createdBy: "showroom", workstationId: "ws-sr", lines: [{ productVariantId: "v-1", cartons: 4 }],
    }));
    expect(await save()).toEqual({ accepted: true, bill: { code: "SHRMBILL-00001" } });
    expect(db.saveShowroomBill).toHaveBeenCalledWith(expect.objectContaining({ createdBy: "showroom", workstationId: "ws-sr", gatepassId: "g-1", businessDate: "2026-12-17", bookNo: "7", lines: [BILL_LINE] }));
  });

  it("never saves or cancels on a factory computer", async () => {
    site = "FACTORY";
    expect(await save()).toEqual({ accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM });
    expect(await issue()).toEqual({ accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM });
    expect(await invoke(IPC.cancelShowroomGatepass, { gatepassId: "g-1", reason: "wrong" }))
      .toEqual({ accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM });
    expect(await invoke(IPC.cancelShowroomBill, { billId: "b-1", reason: "wrong" }))
      .toEqual({ accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM });
    expect(db.saveShowroomBill).not.toHaveBeenCalled();
    expect(db.saveShowroomGatepass).not.toHaveBeenCalled();
    expect(db.cancelShowroomGatepass).not.toHaveBeenCalled();
    expect(db.cancelShowroomBill).not.toHaveBeenCalled();
  });

  it("refuses a person without Showroom, even to read", async () => {
    signedIn = CLERK;
    expect((await save()).accepted).toBe(false);
    expect((await invoke(IPC.listShowroomBills, {})).accepted).toBe(false);
    expect((await invoke(IPC.listShowroomGatepasses, {})).accepted).toBe(false);
    expect(db.saveShowroomBill).not.toHaveBeenCalled();
    expect(db.listShowroomBills).not.toHaveBeenCalled();
  });

  it("lets an administrator through, and cancels with the signed-in person's name", async () => {
    signedIn = ADMIN;
    expect(await invoke(IPC.cancelShowroomBill, { billId: "b-1", reason: "wrong article" })).toMatchObject({ accepted: true });
    expect(db.cancelShowroomBill).toHaveBeenCalledWith({ billId: "b-1", reason: "wrong article", cancelledBy: "owner" });
  });

  it("turns a refusal from the data layer into a reason, and changes nothing", async () => {
    db.saveShowroomBill.mockImplementationOnce(() => { throw new Error("The showroom does not hold enough"); });
    expect((await save()).accepted).toBe(false);
  });

  it("shows the showroom's worth to an administrator on any computer, and to nobody else", async () => {
    expect((await invoke(IPC.getShowroomWorth)).accepted).toBe(false);
    signedIn = ADMIN;
    site = "FACTORY";
    expect(await invoke(IPC.getShowroomWorth)).toEqual({ accepted: true, worth: { worthPaisa: 1_980_000, cartons: 6, unpricedCartons: 0 } });
    expect(db.showroomWorth).toHaveBeenCalledTimes(1);
  });
});
