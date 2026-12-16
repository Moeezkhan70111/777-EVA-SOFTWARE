import { describe, expect, it } from "vitest";
import { computerPresence, ONLINE_WITHIN_MS } from "./computerPresence";

describe("computer presence", () => {
  const now = Date.parse("2026-12-16T10:00:00.000Z");
  it("is online within the keepalive window, offline after it, and never without a report", () => {
    expect(computerPresence(new Date(now - ONLINE_WITHIN_MS).toISOString(), now)).toBe("ONLINE");
    expect(computerPresence(new Date(now - ONLINE_WITHIN_MS - 1).toISOString(), now)).toBe("OFFLINE");
    expect(computerPresence(null, now)).toBe("NEVER");
    expect(computerPresence("not a date", now)).toBe("NEVER");
  });
});
