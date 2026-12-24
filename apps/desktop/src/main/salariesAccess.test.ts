import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SALARIES_ACCESS, SALARIES_LOCK_FILE, SalariesLockedError, accessForDevice, createSalariesGate } from "./salariesAccess";

const PC1 = "fd435526-69ba-45f9-bfa0-c1f5933433cd";
const PC3 = "d223d895-8d9b-4b90-ab16-4b6d60728819";
const PC4 = "65f49dfe-9fe8-44d2-a46f-fa1d563e4b71";

// A plain stand-in for db.hashPassword / verifyPassword: the gate only needs them to agree.
const hashPassword = (password: string) => ({ hash: `h:${password}`, salt: "s" });
const verifyPassword = (password: string, hash: string) => hash === `h:${password}`;

let dataRoot: string;
let clock: number;
const gateFor = (deviceId: string) => createSalariesGate({ deviceId, dataRoot, hashPassword, verifyPassword, now: () => clock });

beforeEach(() => {
  dataRoot = mkdtempSync(join(tmpdir(), "salaries-lock-"));
  clock = Date.parse("2026-12-08T08:00:00Z");
});
afterEach(() => rmSync(dataRoot, { recursive: true, force: true }));

describe("which computers show Salaries", () => {
  it("asks for the password on every computer: PC1, PC3 (the boss) and every other (owner, 24 Dec 2026)", () => {
    for (const device of [PC1, PC3, PC4, ""]) expect(accessForDevice(device)).toBe(SALARIES_ACCESS.PASSWORD);
  });

  it("refuses every salary read until unlocked, on PC3 too, and a password set on one computer is not another's", () => {
    expect(() => gateFor(PC3).requireOpen("u1")).toThrow(SalariesLockedError);
    expect(() => gateFor(PC4).requireOpen("u1")).toThrow(SalariesLockedError);
    expect(gateFor(PC3).status("u1")).toEqual({ access: SALARIES_ACCESS.PASSWORD, passwordSet: false, unlocked: false });
  });
});

describe("PC1's Salaries password", () => {
  it("stays locked until the password is given, and only for the user who gave it", () => {
    const gate = gateFor(PC1);
    gate.setFirstPassword("secret1", "admin");
    expect(() => gate.requireOpen("u1")).toThrow(SalariesLockedError);
    gate.unlock("u1", "secret1");
    expect(() => gate.requireOpen("u1")).not.toThrow();
    expect(() => gate.requireOpen("u2")).toThrow(SalariesLockedError);
    gate.lock();
    expect(() => gate.requireOpen("u1")).toThrow(SalariesLockedError);
  });

  it("keeps only a hash in the data folder, and refuses a second first password", () => {
    const gate = gateFor(PC1);
    gate.setFirstPassword("secret1", "admin");
    const saved = readFileSync(join(dataRoot, SALARIES_LOCK_FILE), "utf8");
    expect(saved).not.toContain("\"secret1\"");
    expect(() => gate.setFirstPassword("other1", "admin")).toThrow(SalariesLockedError);
    expect(gateFor(PC1).status("u1").passwordSet).toBe(true);
  });

  it("refuses a short password and a wrong one, and waits a minute after five wrong tries", () => {
    const gate = gateFor(PC1);
    expect(() => gate.setFirstPassword("abc", "admin")).toThrow(/at least/);
    gate.setFirstPassword("secret1", "admin");
    for (let i = 0; i < 5; i += 1) expect(() => gate.unlock("u1", "wrong")).toThrow(/not right/);
    expect(() => gate.unlock("u1", "secret1")).toThrow(/Wait/);
    clock += 61_000;
    expect(() => gate.unlock("u1", "secret1")).not.toThrow();
  });

  it("changes only with the current password, and locks again after a change", () => {
    const gate = gateFor(PC1);
    gate.setFirstPassword("secret1", "admin");
    gate.unlock("u1", "secret1");
    expect(() => gate.changePassword("wrong", "secret2", "admin")).toThrow(/not right/);
    gate.changePassword("secret1", "secret2", "admin");
    expect(gate.status("u1").unlocked).toBe(false);
    expect(() => gate.unlock("u1", "secret1")).toThrow(/not right/);
    gate.unlock("u1", "secret2");
    expect(gate.status("u1").unlocked).toBe(true);
  });
});
