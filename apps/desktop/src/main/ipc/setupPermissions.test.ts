// @vitest-environment node
import type { IpcMainInvokeEvent } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCESS_STATUS, PERMISSION, USER_ROLE } from "@erp/domain";
import { Authorizer, type SessionUser } from "../authorize";
import { IPC } from "../../shared/ipcChannels";
import { registerRawMaterialsHandlers } from "./rawMaterials";
import type { IpcContext } from "./context";

// U11 (docs/58, Stage 1): two writes that asked for no permission now ask what their neighbours ask, with the real
// Authorizer. A work section is catalogue setup (Settings or Raw Material Setup); one material's pack is a Stock job,
// like applying a pack to a whole sub-category. Which lease each channel needs is unchanged (leaseChannels.ts and its
// test): here the lease gate is passed straight through.

const handlers = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>();

vi.mock("../leaseGuard", () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown) => {
      handlers.set(channel, handler);
    },
  },
}));

const event = { sender: { id: 1 } } as unknown as IpcMainInvokeEvent;
const createWorkSection = vi.fn(() => ({ id: "s-1", name: "CUTTING" }));
const setRawMaterialMovementConfig = vi.fn();
let signedIn: SessionUser | null = null;

const signIn = (permissions: string[], role: SessionUser["role"] = USER_ROLE.USER) => {
  signedIn = { id: "u-1", username: "aslam", role, accessStatus: ACCESS_STATUS.APPROVED, permissions };
};

type Answer = { accepted: boolean; code?: string };
const addSection = () => handlers.get(IPC.createWorkSection)?.(event, "CUTTING") as Answer;
const setPack = () => handlers.get(IPC.setRawMaterialMovementConfig)?.(event, "item-1", { packingQuantity: 25, packName: "BAG" }) as Answer;

beforeEach(() => {
  handlers.clear();
  createWorkSection.mockClear();
  setRawMaterialMovementConfig.mockClear();
  signedIn = null;
  const authorizer = new Authorizer(() => signedIn);
  authorizer.bind(event, "token-1");
  registerRawMaterialsHandlers({ db: { createWorkSection, setRawMaterialMovementConfig }, authorizer, useCases: {} } as unknown as IpcContext);
});

describe("creating a work section", () => {
  it("is open to Settings or Raw Material Setup, and to an administrator", () => {
    for (const permissions of [[PERMISSION.SETTINGS], [PERMISSION.RAW_MATERIAL_SETUP]]) {
      signIn(permissions);
      expect(addSection()).toMatchObject({ accepted: true });
    }
    signIn([], USER_ROLE.ADMIN);
    expect(addSection()).toMatchObject({ accepted: true });
    expect(createWorkSection).toHaveBeenCalledTimes(3);
  });

  it("is refused to anyone else, and to nobody signed in, before anything is written", () => {
    signIn([PERMISSION.STOCK, PERMISSION.STORE_SCANNING]);
    expect(addSection()).toMatchObject({ accepted: false, code: "PERMISSION_DENIED" });
    signedIn = null;
    expect(addSection()).toMatchObject({ accepted: false, code: "SESSION_REQUIRED" });
    expect(createWorkSection).not.toHaveBeenCalled();
  });
});

describe("setting one material's pack", () => {
  it("is open to Stock and to an administrator", () => {
    signIn([PERMISSION.STOCK]);
    expect(setPack()).toMatchObject({ accepted: true });
    signIn([], USER_ROLE.ADMIN);
    expect(setPack()).toMatchObject({ accepted: true });
    expect(setRawMaterialMovementConfig).toHaveBeenCalledWith("item-1", { packingQuantity: 25, packingUnitId: null, packName: "BAG" });
  });

  it("is refused without Stock, before anything is written", () => {
    signIn([PERMISSION.RAW_MATERIAL_SETUP, PERMISSION.STORE_SCANNING]);
    expect(setPack()).toMatchObject({ accepted: false, code: "PERMISSION_DENIED" });
    expect(setRawMaterialMovementConfig).not.toHaveBeenCalled();
  });

  it("still reports a data-layer refusal as before", () => {
    signIn([PERMISSION.STOCK]);
    setRawMaterialMovementConfig.mockImplementationOnce(() => {
      throw new Error("That material does not exist.");
    });
    expect(setPack()).toEqual({ accepted: false, reason: "That material does not exist." });
  });
});
