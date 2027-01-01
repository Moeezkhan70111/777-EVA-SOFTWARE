import { describe, expect, it } from "vitest";
import { createPassTimer, PASS_BLOCKING_LOG_MS } from "./passTiming";

// The sync pass is measured before anything about it is changed (22 Dec 2026). The timer must hand
// back what each step returns and rethrow what it throws, so wrapping a step changes nothing.

const clock = () => {
  let now = 0;
  return { now: () => now, advance: (ms: number) => { now += ms; } };
};

describe("createPassTimer", () => {
  it("returns the step's own answer, and rethrows its own error", async () => {
    const timer = createPassTimer(clock().now);
    expect(timer.step("a", () => 7)).toBe(7);
    await expect(timer.stepAsync("b", async () => "x")).resolves.toBe("x");
    expect(() => timer.step("c", () => { throw new Error("refused"); })).toThrow("refused");
  });

  it("says nothing for a pass that held the main thread briefly", () => {
    const time = clock();
    const timer = createPassTimer(time.now);
    timer.step("master records", () => time.advance(PASS_BLOCKING_LOG_MS - 1));
    expect(timer.summary()).toBeNull();
  });

  it("names the steps that held the thread, longest first, apart from network waits", async () => {
    const time = clock();
    const timer = createPassTimer(time.now);
    timer.step("master records", () => time.advance(30));
    timer.step("colour gaps", () => time.advance(200));
    timer.step("master records", () => time.advance(20));
    await timer.stepAsync("read", async () => { time.advance(900); });

    expect(timer.summary()).toBe(
      "Sync pass timing: main thread held 250 ms by colour gaps 200 ms, master records 50 ms (x2); with network: read 900 ms; whole pass 1150 ms."
    );
  });
});
