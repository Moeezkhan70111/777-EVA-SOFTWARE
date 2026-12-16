// @vitest-environment node
import { describe, expect, it } from "vitest";
import { rememberScreens, screensShown, signedInAccounts } from "./signedInAccounts";

const profile = (username: string, token: string) => ({ id: `u-${username}`, username, token, role: "USER" as const });

describe("who is signed in on this computer", () => {
  it("lists live sessions only, once each, the one on screen first", () => {
    const live = new Map([["t-ali", "Ali"], ["t-owner", "Owner"], ["t-owner-old", "Owner"]]);
    const accounts = signedInAccounts(
      { activeToken: "t-owner", profiles: [profile("Ali", "t-ali"), profile("Gone", "t-expired"), profile("Owner", "t-owner"), profile("Owner", "t-owner-old")] },
      (token) => live.get(token) ?? null,
    );
    expect(accounts).toEqual([{ username: "Owner", active: true }, { username: "Ali", active: false }]);
  });

  it("carries the screens the window showed each account, and keeps nothing from a bad list", () => {
    expect(rememberScreens("Owner", ["dashboard", "salaries", "dashboard"])).toBe(true);
    expect(rememberScreens("Ali", ["dashboard", "<script>"])).toBe(false);
    expect(rememberScreens("Ali", "dashboard")).toBe(false);
    expect(screensShown("owner")).toEqual(["dashboard", "salaries"]);
    expect(screensShown("Ali")).toBeUndefined();
    const accounts = signedInAccounts(
      { activeToken: "t-owner", profiles: [profile("Owner", "t-owner"), profile("Ali", "t-ali")] },
      (token) => (token === "t-owner" ? "Owner" : "Ali"),
      screensShown,
    );
    expect(accounts).toEqual([{ username: "Owner", active: true, screens: ["dashboard", "salaries"] }, { username: "Ali", active: false }]);
  });
});
