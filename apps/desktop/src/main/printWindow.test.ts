import { beforeEach, describe, expect, it, vi } from "vitest";

// One hidden print window, kept (owner, 24 Dec 2026: "prints are taking too long"): made once, reused by every print,
// one print at a time, thrown away when broken, and never what keeps the app from quitting.

interface FakeWindow {
  destroyed: boolean;
  crashed: boolean;
  closedHandlers: Array<() => void>;
  isDestroyed: () => boolean;
  destroy: () => void;
  on: (event: string, handler: () => void) => void;
  webContents: { isCrashed: () => boolean };
}

const all: FakeWindow[] = [];
const createdHandlers: Array<(event: unknown, window: FakeWindow) => void> = [];

const fakeWindow = (): FakeWindow => {
  const window: FakeWindow = {
    destroyed: false,
    crashed: false,
    closedHandlers: [],
    isDestroyed: () => window.destroyed,
    destroy: () => { window.destroyed = true; window.closedHandlers.forEach((handler) => handler()); },
    on: (event, handler) => { if (event === "closed") window.closedHandlers.push(handler); },
    webContents: { isCrashed: () => window.crashed },
  };
  all.push(window);
  createdHandlers.forEach((handler) => handler({}, window));
  return window;
};

vi.mock("electron", () => ({
  app: { on: (event: string, handler: (event: unknown, window: FakeWindow) => void) => { if (event === "browser-window-created") createdHandlers.push(handler); } },
  BrowserWindow: { getAllWindows: () => all.filter((window) => !window.destroyed) },
}));

const { createPrintWindowPool } = await import("./printWindow");

beforeEach(() => {
  all.length = 0;
  createdHandlers.length = 0;
});

describe("the kept print window", () => {
  it("is made once and used by every print after", async () => {
    fakeWindow(); // the app's own window
    const make = vi.fn(fakeWindow);
    const pool = createPrintWindowPool(make as never);
    pool.warm();
    const first = await pool.use(async (window) => window as unknown as FakeWindow);
    const second = await pool.use(async (window) => window);
    expect(make).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });

  it("runs one print at a time", async () => {
    fakeWindow();
    const pool = createPrintWindowPool(fakeWindow as never);
    const order: string[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const a = pool.use(async () => { order.push("a starts"); await held; order.push("a ends"); });
    const b = pool.use(async () => { order.push("b starts"); });
    await Promise.resolve();
    expect(order).toEqual(["a starts"]);
    release();
    await Promise.all([a, b]);
    expect(order).toEqual(["a starts", "a ends", "b starts"]);
  });

  it("makes a fresh window after a broken one, and a failed print does not stop the next", async () => {
    fakeWindow();
    const make = vi.fn(fakeWindow);
    const pool = createPrintWindowPool(make as never);
    const first = await pool.use(async (window) => window as unknown as FakeWindow);
    await expect(pool.use(async () => { throw new Error("printer gone"); })).rejects.toThrow("printer gone");
    pool.discard();
    expect(first.destroyed).toBe(true);
    const next = await pool.use(async (window) => window);
    expect(next).not.toBe(first as never);
    (next as unknown as FakeWindow).crashed = true;
    expect(await pool.use(async (window) => window)).not.toBe(next);
  });

  it("closes itself when the app's last window closes, so the app still quits", async () => {
    const main = fakeWindow();
    const pool = createPrintWindowPool(fakeWindow as never);
    const kept = await pool.use(async (window) => window as unknown as FakeWindow);
    main.destroy();
    expect(kept.destroyed).toBe(true);
  });

  it("is not made at start-up while there is no app window yet", () => {
    const make = vi.fn(fakeWindow);
    createPrintWindowPool(make as never).warm();
    expect(make).not.toHaveBeenCalled();
  });
});
