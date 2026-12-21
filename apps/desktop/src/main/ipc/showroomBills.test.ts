// @vitest-environment node
import type { IpcMainInvokeEvent } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Authorizer, type SessionUser } from "../authorize";
import { IPC } from "../../shared/ipcChannels";
import { registerShowroomBillHandlers, SHOWROOM_BILL_MESSAGES } from "./showroomBills";

// The showroom's cash customer bill at the process boundary (docs/65 phase 4 step 4.2): saved and cancelled only by a
// person given Showroom, on the showroom's own computer; who did it is read here, never from the screen. The lease is the
// guarded ipcMain's (leaseChannels.test.ts); what they do to stock is proved in @erp/data showroomBills.test.ts.

const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();
const leasesAsked: string[][] = [];
vi.mock("../leaseGuard", () => ({
  requireLeases: async (domains: string[]) => { leasesAsked.push(domains); },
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
  saveShowroomBill: vi.fn(() => ({ bill: { code: "SHRMBILL-00001" } })),
  editShowroomBill: vi.fn(() => ({ code: "SHRMBILL-00001" })),
  cancelShowroomBill: vi.fn(() => ({ code: "SHRMBILL-00001" })),
  listShowroomBills: vi.fn(() => ({ rows: [], total: 0 })),
  getShowroomBill: vi.fn(() => ({ code: "SHRMBILL-00001" })),
  showroomWorth: vi.fn(() => ({ worthPaisa: 1_980_000, cartons: 6, unpricedCartons: 0 })),
  receiveShowroomPayment: vi.fn(() => ({ bill: { code: "SHRMBILL-00001" }, duplicate: false })),
  reverseShowroomPayment: vi.fn(() => ({ code: "SHRMBILL-00001" })),
  reopenShowroomDay: vi.fn(() => ({ date: "2026-12-17" })),
  confirmShowroomPayment: vi.fn(() => ({ code: "SHRMBILL-00001" })),
  closeShowroomDay: vi.fn(() => ({ businessDate: "2026-12-17" })),
  getShowroomDay: vi.fn(() => ({ date: "2026-12-17" })),
};

beforeEach(() => {
  handlers.clear();
  leasesAsked.length = 0;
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
const BILL_LINE = { article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: 55_000, lessPerPairPaisa: 2000 };
const ITEM = { productVariantId: "v-1", cartons: 4 };
const save = () => invoke(IPC.saveShowroomBill, {
  requestId: "r-1", businessDate: "2026-12-17", customerName: "Ali", customerPhone: "", bookNo: "7", remarks: "",
  billLessPerPairPaisa: 2000, items: [ITEM], lines: [BILL_LINE], createdBy: "someone-else",
});

describe("Showroom bill at the process boundary", () => {
  it("saves a cash bill on the showroom's computer, as the signed-in person", async () => {
    expect(await save()).toEqual({ accepted: true, bill: { code: "SHRMBILL-00001" } });
    expect(db.saveShowroomBill).toHaveBeenCalledWith(expect.objectContaining({
      createdBy: "showroom", workstationId: "ws-sr", businessDate: "2026-12-17", customerName: "Ali", bookNo: "7",
      billLessPerPairPaisa: 2000, items: [ITEM], lines: [BILL_LINE],
    }));
  });

  it("never saves or cancels on a factory computer", async () => {
    site = "FACTORY";
    expect(await save()).toEqual({ accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM });
    expect(await invoke(IPC.cancelShowroomBill, { billId: "b-1", reason: "wrong" }))
      .toEqual({ accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM });
    expect(db.saveShowroomBill).not.toHaveBeenCalled();
    expect(db.cancelShowroomBill).not.toHaveBeenCalled();
  });

  it("refuses a person without Showroom, even to read", async () => {
    signedIn = CLERK;
    expect((await save()).accepted).toBe(false);
    expect((await invoke(IPC.listShowroomBills, {})).accepted).toBe(false);
    expect(db.saveShowroomBill).not.toHaveBeenCalled();
    expect(db.listShowroomBills).not.toHaveBeenCalled();
  });

  it("lets an administrator through, and cancels with the signed-in person's name", async () => {
    signedIn = ADMIN;
    expect(await invoke(IPC.cancelShowroomBill, { billId: "b-1", reason: "wrong article" })).toMatchObject({ accepted: true });
    expect(db.cancelShowroomBill).toHaveBeenCalledWith({ billId: "b-1", reason: "wrong article", cancelledBy: "owner" });
  });

  it("edits a saved bill's prices on the showroom's computer only, with the signed-in person's name", async () => {
    const edit = { billId: "b-1", billLessPerPairPaisa: 2_000, customerName: "Ali", customerPhone: "", bookNo: "", remarks: "",
      lines: [{ article: "SK6", size: "7/10", priceType: "NORMAL", pairRatePaisa: 55_000, lessPerPairPaisa: 2_000 }] };
    expect(await invoke(IPC.editShowroomBill, edit)).toMatchObject({ accepted: true });
    expect(db.editShowroomBill).toHaveBeenCalledWith({ ...edit, editedBy: SHOWROOM_CLERK.username });
    site = "FACTORY";
    expect(await invoke(IPC.editShowroomBill, edit)).toEqual({ accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM });
    expect(db.editShowroomBill).toHaveBeenCalledTimes(1);
  });

  it("takes, confirms and closes money on the showroom's computer only, as the signed-in person", async () => {
    const payments = [{ method: "CASH", amountPaisa: 5_000, details: {} }, { method: "CHEQUE", amountPaisa: 1_000, details: { chequeNumber: "77", chequeDate: "2026-12-20" } }];
    const sent = [payments[0], { ...payments[1], details: { ...payments[1]!.details, notADetail: "x", bankAccountTitle: 5 } }];
    expect(await invoke(IPC.receiveShowroomPayment, { requestId: "r-9", billId: "b-1", payments: sent, receivedBy: "someone-else" })).toEqual({ accepted: true, bill: { code: "SHRMBILL-00001" } });
    expect(db.receiveShowroomPayment).toHaveBeenCalledWith({ requestId: "r-9", billId: "b-1", payments, receivedBy: "showroom" });
    expect(await invoke(IPC.reverseShowroomPayment, { paymentId: "p-1", reason: "typo" })).toMatchObject({ accepted: true });
    expect(db.reverseShowroomPayment).toHaveBeenCalledWith({ paymentId: "p-1", reason: "typo", reversedBy: "showroom" });
    expect(await invoke(IPC.confirmShowroomPayment, { paymentId: "p-1" })).toMatchObject({ accepted: true });
    expect(db.confirmShowroomPayment).toHaveBeenCalledWith({ paymentId: "p-1", confirmedBy: "showroom", site: "SHOWROOM" });
    expect(leasesAsked).toEqual([["SHOWROOM_STOCK"]]);
    expect(await invoke(IPC.closeShowroomDay, { businessDate: "2026-12-17", openingCashPaisa: 50, countedCashPaisa: 100, note: "ok" })).toMatchObject({ accepted: true, closing: { businessDate: "2026-12-17" } });
    expect(db.closeShowroomDay).toHaveBeenCalledWith({ businessDate: "2026-12-17", openingCashPaisa: 50, countedCashPaisa: 100, note: "ok", closedBy: "showroom" });
    expect((await invoke(IPC.reopenShowroomDay, { businessDate: "2026-12-17", reason: "late" })).accepted).toBe(false);
    expect(db.reopenShowroomDay).not.toHaveBeenCalled();
    expect(await invoke(IPC.getShowroomDay, "2026-12-17")).toEqual({ accepted: true, day: { date: "2026-12-17" } });
    site = "FACTORY";
    expect(await invoke(IPC.closeShowroomDay, { businessDate: "2026-12-17", countedCashPaisa: 100 })).toEqual({ accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM });
    expect(db.closeShowroomDay).toHaveBeenCalledTimes(1);
  });

  it("on PC1 an administrator confirms online money under the accounts lease, and nobody else does; an administrator reopens a day", async () => {
    site = "FACTORY";
    expect((await invoke(IPC.confirmShowroomPayment, { paymentId: "p-1" })).accepted).toBe(false);
    signedIn = ADMIN;
    expect(await invoke(IPC.confirmShowroomPayment, { paymentId: "p-1" })).toMatchObject({ accepted: true });
    expect(db.confirmShowroomPayment).toHaveBeenCalledWith({ paymentId: "p-1", confirmedBy: "owner", site: "FACTORY" });
    expect(leasesAsked).toEqual([["ACCOUNTS"]]);
    expect(await invoke(IPC.reopenShowroomDay, { businessDate: "2026-12-17", reason: "late" })).toEqual({ accepted: false, reason: SHOWROOM_BILL_MESSAGES.NOT_SHOWROOM });
    site = "SHOWROOM";
    expect(await invoke(IPC.reopenShowroomDay, { businessDate: "2026-12-17", reason: "late" })).toMatchObject({ accepted: true, day: { date: "2026-12-17" } });
    expect(db.reopenShowroomDay).toHaveBeenCalledWith({ businessDate: "2026-12-17", reason: "late", reopenedBy: "owner" });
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
