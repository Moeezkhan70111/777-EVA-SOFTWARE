import { describe, expect, it } from "vitest";
import { popoverPlaceFor } from "./usePopover";

const view = { width: 1600, height: 880 };
const panel = { width: 340, height: 390 };

describe("where a popover panel sits", () => {
  it("goes under its button when there is room", () => {
    expect(popoverPlaceFor({ left: 100, top: 100, bottom: 140 }, panel, view)).toEqual({ left: 100, top: 146 });
  });

  it("goes above its button when there is no room below", () => {
    expect(popoverPlaceFor({ left: 100, top: 800, bottom: 840 }, panel, view)).toEqual({ left: 100, top: 404 });
  });

  it("is never cut off at the top when there is room for it neither above nor below (the salary date, 24 Dec 2026)", () => {
    const place = popoverPlaceFor({ left: 1020, top: 500, bottom: 552 }, panel, { width: 1600, height: 760 });
    expect(place.top).toBeGreaterThanOrEqual(8);
    expect(place.top + panel.height).toBeLessThanOrEqual(752);
  });

  it("stays inside the window's right edge", () => {
    expect(popoverPlaceFor({ left: 1500, top: 100, bottom: 140 }, panel, view).left).toBe(1600 - 340 - 8);
  });
});
