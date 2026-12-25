import { describe, expect, it } from "vitest";
import { EMPLOYEE_STATUS } from "@erp/domain";
import { bySalaryHighestFirst, employeeMatches, type Employee } from "./employees";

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

describe("the Salaries order", () => {
  const person = (name: string, monthlySalaryPaisa: number, status: Employee["status"] = EMPLOYEE_STATUS.ACTIVE): Employee =>
    ({ id: name, name, work: null, phone: null, monthlySalaryPaisa, joinedOn: null, salaryFrom: null, status });
  it("puts the highest salary first, equal salaries by name, the fired after the working", () => {
    const rows = [person("ALI", 2_500_000), person("ZAFAR", 9_000_000, EMPLOYEE_STATUS.LEFT), person("BILAL", 4_000_000), person("AHMED", 4_000_000)];
    expect(bySalaryHighestFirst(rows).map((row) => row.name)).toEqual(["AHMED", "BILAL", "ALI", "ZAFAR"]);
  });
});
