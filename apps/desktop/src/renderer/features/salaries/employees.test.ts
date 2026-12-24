import { describe, expect, it } from "vitest";
import { employeeMatches } from "./employees";

describe("the Salaries search", () => {
  const hamid = { name: "HAMID", work: "ASSISTANT MUNSHI", phone: "0317-0011751" };
  it("finds by name, work or phone, any case, and everyone when empty", () => {
    expect(employeeMatches(hamid, "")).toBe(true);
    expect(employeeMatches(hamid, "ham")).toBe(true);
    expect(employeeMatches(hamid, "munshi")).toBe(true);
    expect(employeeMatches(hamid, "03170011")).toBe(true);
    expect(employeeMatches(hamid, "moeez")).toBe(false);
  });
});
