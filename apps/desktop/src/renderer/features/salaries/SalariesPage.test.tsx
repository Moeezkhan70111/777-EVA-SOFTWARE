import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationsProvider, useNotifications } from "../../state/NotificationsContext";
import { SalariesPage } from "./SalariesPage";

// THE SALARIES PAGE (owner, 27 Nov 2026: "add a new card on dashboard named as Salaries. in this page put an add
// Employee Button ... pop up appears to add Employee set its salary"). Asserted in words (R18), synthetic people only.

const employee = (overrides: Record<string, unknown> = {}) => ({
  id: "e1", name: "SYNTHETIC ALI", work: "CUTTING", phone: "0300-0000001", monthlySalaryPaisa: 2_500_000, joinedOn: "2026-11-01", salaryFrom: "2026-11-01",
  status: "ACTIVE", createdAt: "2026-11-27T09:00:00.000Z", ...overrides,
});
const ACCOUNTS_HERE = [{ domain: "SALARIES", canWrite: true, reason: null, holderLabel: null }];
const ACCOUNTS_ELSEWHERE = [{ domain: "SALARIES", canWrite: false, reason: "HELD_ELSEWHERE", holderLabel: "PC1 - SALARIES" }];

const Notices: React.FC = () => <ul aria-label="notices">{useNotifications().notices.map((notice) => <li key={notice.id}>{notice.title}</li>)}</ul>;

let api: Record<string, ReturnType<typeof vi.fn>>;

// Today is 24 Dec 2026 in Karachi: the next salary is worked out from it. Only Date is held still.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T07:00:00.000Z"));
});
afterEach(() => vi.useRealTimers());

beforeEach(() => {
  api = {
    getWriteLeases: vi.fn().mockResolvedValue(ACCOUNTS_HERE),
    listEmployees: vi.fn().mockResolvedValue({ accepted: true, employees: [] }),
    createEmployee: vi.fn(),
  };
  Object.defineProperty(window, "desktop", { value: { versions: { node: "22", chrome: "128", electron: "43" }, api }, configurable: true });
});

const show = () => render(<NotificationsProvider><SalariesPage /><Notices /></NotificationsProvider>);
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** Picks a day of December 2026 (the calendar opens on today's month) as the salary date. */
const pickSalaryDate = (day: number) => {
  fireEvent.click(screen.getByRole("button", { name: "Salary date" }));
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`\\b${day} December 2026`) }));
};

describe("Salaries", () => {
  it("says there are no employees yet, and adds one with a salary through the pop-up", async () => {
    const added = employee({ id: "e2", name: "SYNTHETIC BABAR", work: null, phone: null, joinedOn: null, monthlySalaryPaisa: 3_000_050 });
    api.createEmployee!.mockResolvedValue({ accepted: true, employee: added });
    show();
    expect(await screen.findByText("No employees yet")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Add an employee" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText(/^Name/)).toHaveFocus();
    await userEvent.click(within(dialog).getByRole("button", { name: "Add employee" }));
    expect(within(dialog).getByText(/Type the employee's name/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Type the monthly salary/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Pick the day they take their salary/)).toBeInTheDocument();
    expect(api.createEmployee).not.toHaveBeenCalled();

    type(/^Name/, "Synthetic Babar");
    type(/^Monthly salary/, "30000.50");
    pickSalaryDate(28);
    api.listEmployees!.mockResolvedValue({ accepted: true, employees: [added] });
    await userEvent.click(within(dialog).getByRole("button", { name: "Add employee" }));
    expect(api.createEmployee).toHaveBeenCalledWith({ name: "Synthetic Babar", work: "", phone: "", monthlySalary: "30000.50", joinedOn: "", salaryFrom: "2026-12-28" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(screen.getByRole("list", { name: "notices" })).getByText("SYNTHETIC BABAR added")).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: "Employees and their monthly salaries" });
    expect(within(table).getByText("SYNTHETIC BABAR")).toBeInTheDocument();
    expect(table).toHaveTextContent("Rs 30,000.50");
  });

  it("lists employees with what they do and the month's total of those still working", async () => {
    api.listEmployees!.mockResolvedValue({
      accepted: true,
      employees: [employee(), employee({ id: "e2", name: "SYNTHETIC KAMRAN", monthlySalaryPaisa: 3_000_000 }), employee({ id: "e3", name: "SYNTHETIC OLD", status: "LEFT", monthlySalaryPaisa: 9_000_000 })],
    });
    show();
    const table = await screen.findByRole("table", { name: "Employees and their monthly salaries" });
    expect(within(table).getAllByText("CUTTING")).toHaveLength(3);
    expect(within(table).getByText("Fired")).toBeInTheDocument();
    // The fired are grouped under their own heading, after the working.
    expect(within(table).getByRole("columnheader", { name: "Fired · 1" })).toBeInTheDocument();
    const figures = screen.getByRole("region", { name: "Salaries" });
    expect(figures).toHaveTextContent("2 working");
    expect(figures).toHaveTextContent("1 fired");
    expect(figures).toHaveTextContent("Rs 55,000");
  });

  it("asks for the joining date and the salary date as two separate fields (owner, 23 Dec 2026)", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Add an employee" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Joining date" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Salary date" })).toBeInTheDocument();
    expect(within(dialog).getByText("The day they take their salary. Once it passes, it moves on a month by itself.")).toBeInTheDocument();
  });

  // Owner, 24 Dec 2026: "after 01 the salary date automatically changes to 01-jan-2027, so we can see when the
  // employee is going to take his next salary".
  it("shows when each one takes their next salary, a month on once the salary date has passed", async () => {
    api.listEmployees!.mockResolvedValue({ accepted: true, employees: [
      employee({ salaryFrom: "2026-11-15" }),
      employee({ id: "e2", name: "SYNTHETIC KAMRAN", salaryFrom: "2026-11-24" }),
      employee({ id: "e3", name: "SYNTHETIC OLD", salaryFrom: "2026-11-10", status: "LEFT" }),
    ] });
    show();
    const table = await screen.findByRole("table", { name: "Employees and their monthly salaries" });
    expect(within(table).getByRole("columnheader", { name: "Joining date" })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: "Next salary" })).toBeInTheDocument();
    const row = (name: string) => within(table).getByRole("button", { name: `Open ${name}'s card` }).closest("tr") as HTMLElement;
    expect(row("SYNTHETIC ALI")).toHaveTextContent("01 Nov 2026");
    expect(row("SYNTHETIC ALI")).toHaveTextContent("15 Jan 2027");
    expect(within(row("SYNTHETIC KAMRAN")).getByText("Today")).toBeInTheDocument();
    expect(row("SYNTHETIC OLD")).not.toHaveTextContent("2027");
  });

  it("suggests the work already given to someone when adding the next", async () => {
    api.listEmployees!.mockResolvedValue({ accepted: true, employees: [employee(), employee({ id: "e2", name: "SYNTHETIC KAMRAN", work: "PACKING" })] });
    show();
    await screen.findByText("SYNTHETIC KAMRAN");
    await userEvent.click(screen.getByRole("button", { name: "Add an employee" }));
    // The Pictures article menu (owner, 24 Dec 2026): every work in use, searched as it is typed.
    const work = screen.getByRole("combobox", { name: "Work" });
    await userEvent.click(work);
    const menu = screen.getByRole("listbox");
    expect(within(menu).getAllByRole("option").map((option) => option.textContent)).toEqual(["CUTTING", "PACKING"]);
    await userEvent.click(within(menu).getByRole("option", { name: /PACKING/ }));
    expect(work).toHaveValue("PACKING");
  });

  it("adds a new work typed into the menu, offered as its first row", async () => {
    api.listEmployees!.mockResolvedValue({ accepted: true, employees: [employee()] });
    show();
    await screen.findByText("SYNTHETIC ALI");
    await userEvent.click(screen.getByRole("button", { name: "Add an employee" }));
    const work = screen.getByRole("combobox", { name: "Work" });
    await userEvent.type(work, "Driver");
    const rows = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(rows[0]).toHaveTextContent("DriverNew work");
    await userEvent.keyboard("{Enter}");
    expect(work).toHaveValue("Driver");
    // A work already in use is picked, not offered again as new.
    await userEvent.clear(work);
    await userEvent.type(work, "cutting");
    expect(within(screen.getByRole("listbox")).queryByText("New work")).toBeNull();
    expect(screen.queryByText(/Name, monthly salary and salary date are needed/)).toBeNull();
  });

  it("shows the main process's refusal in the pop-up and keeps what was typed", async () => {
    api.createEmployee!.mockResolvedValue({ accepted: false, reason: "SYNTHETIC ALI is already an employee. Add something to tell them apart, like SYNTHETIC ALI (CUTTING)." });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Add an employee" }));
    type(/^Name/, "Synthetic Ali");
    type(/^Monthly salary/, "25000");
    pickSalaryDate(1);
    await userEvent.click(screen.getByRole("button", { name: "Add employee" }));
    expect(await screen.findByText(/already an employee/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Name/)).toHaveValue("Synthetic Ali");
  });

  it("reads everywhere, and adds only where the accounts are written", async () => {
    api.getWriteLeases!.mockResolvedValue(ACCOUNTS_ELSEWHERE);
    api.listEmployees!.mockResolvedValue({ accepted: true, employees: [employee()] });
    show();
    expect(await screen.findByText("SYNTHETIC ALI")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add an employee" })).toBeDisabled());
  });

  it("says when the employees could not be read, and Retry reads them again", async () => {
    api.listEmployees!.mockResolvedValueOnce({ accepted: false, reason: "The employees could not be loaded. Try again." }).mockResolvedValue({ accepted: true, employees: [employee()] });
    show();
    await userEvent.click(await screen.findByRole("button", { name: /retry/i }));
    expect(await screen.findByText("SYNTHETIC ALI")).toBeInTheDocument();
  });

  it("refuses a reply that is not an employee list", async () => {
    api.listEmployees!.mockResolvedValue({ accepted: true, employees: [{ id: "e1", name: "X", monthlySalaryPaisa: "lots" }] });
    show();
    expect(await screen.findByText(/The employees could not be read/)).toBeInTheDocument();
  });
});

// Owner, 27 Nov 2026: "make the employee row clickable ... opens the card of employee. with its details. also put a
// button in that card as increment. to increment the salary by percentage or a fixed value".
const detail = (overrides: Record<string, unknown> = {}) => ({
  ...employee(),
  history: [{ id: "h1", kind: "START", amount: null, fromPaisa: null, toPaisa: 2_500_000, effectiveOn: "2026-11-01", note: null, createdBy: "owner" }],
  ...overrides,
});

describe("An employee's card", () => {
  beforeEach(() => {
    api.listEmployees!.mockResolvedValue({ accepted: true, employees: [employee()] });
    api.getEmployee = vi.fn().mockResolvedValue({ accepted: true, employee: detail() });
    api.incrementEmployeeSalary = vi.fn();
  });

  it("opens from the row with the details and the salary history", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    const card = await screen.findByRole("dialog");
    expect(api.getEmployee).toHaveBeenCalledWith("e1");
    expect(within(card).getByText(/Working/)).toBeInTheDocument();
    expect(within(card).getByRole("region", { name: "Monthly salary" })).toHaveTextContent("Rs 25,000");
    expect(card.querySelector(".member-modal-actions .btn-secondary")).toHaveTextContent("Close");
    expect(within(card).getByText("0300-0000001")).toBeInTheDocument();
    expect(within(card).getByText("Next salary").nextElementSibling).toHaveTextContent("01 Jan 2027");
    const history = within(card).getByRole("region", { name: "SYNTHETIC ALI's salary history" });
    // A journey, oldest first; the last step is where the salary stands now (owner, 24 Dec 2026).
    const steps = within(history).getAllByRole("listitem");
    expect(steps).toHaveLength(1);
    expect(steps[0]).toHaveTextContent("Rs 25,000Started01 Nov 2026Now");
    expect(steps[0]).toHaveAttribute("aria-current", "step");
    expect(history).not.toHaveTextContent("by owner");
  });

  it("raises the salary by a percentage, showing the new figure before it is saved", async () => {
    const raised = detail({
      monthlySalaryPaisa: 2_750_000,
      history: [...detail().history, { id: "h2", kind: "PERCENT", amount: 1000, fromPaisa: 2_500_000, toPaisa: 2_750_000, effectiveOn: "2026-12-01", note: "Yearly", createdBy: "owner" }],
    });
    api.incrementEmployeeSalary!.mockResolvedValue({ accepted: true, employee: raised });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await userEvent.click(await screen.findByRole("button", { name: "Increment SYNTHETIC ALI's salary" }));
    fireEvent.change(screen.getByRole("textbox", { name: /^Percentage/ }), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(/^New salary from/), { target: { value: "2026-12-01" } });
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: "Yearly" } });
    const equation = screen.getByRole("status", { name: "The new salary" });
    expect(equation).toHaveTextContent("NowRs 25,000");
    expect(equation).toHaveTextContent("IncrementRs 2,500");
    expect(equation).toHaveTextContent("New salaryRs 27,500");
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Save increment" }));
    expect(api.incrementEmployeeSalary).toHaveBeenCalledWith({ employeeId: "e1", kind: "PERCENT", value: "10", effectiveOn: "2026-12-01", note: "Yearly", expectedSalaryPaisa: 2_500_000 });
    const history = await screen.findByRole("region", { name: "SYNTHETIC ALI's salary history" });
    expect(within(history).getByText("+10%")).toBeInTheDocument();
    const steps = within(history).getAllByRole("listitem");
    expect(steps.map((step) => step.getAttribute("aria-current"))).toEqual([null, "step"]);
    expect(steps[1]).toHaveTextContent("Rs 27,500+10%01 Dec 2026Now");
    expect(within(screen.getByRole("list", { name: "notices" })).getByText("SYNTHETIC ALI's salary raised")).toBeInTheDocument();
  });

  it("raises it by a fixed amount, and a slip is said under its field", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await userEvent.click(await screen.findByRole("button", { name: "Increment SYNTHETIC ALI's salary" }));
    await userEvent.click(screen.getByRole("button", { name: "Fixed amount (Rs)" }));
    expect(screen.getByRole("button", { name: "Fixed amount (Rs)" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Save increment" }));
    expect(screen.getByText(/Type the increment in rupees/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: /^Amount/ }), { target: { value: "1500" } });
    expect(screen.getByRole("status", { name: "The new salary" })).toHaveTextContent("New salaryRs 26,500");
    expect(api.incrementEmployeeSalary).not.toHaveBeenCalled();
  });

  it("Back leaves the increment and returns to the history, the card still open", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await userEvent.click(await screen.findByRole("button", { name: "Increment SYNTHETIC ALI's salary" }));
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "SYNTHETIC ALI's salary history" })).toBeInTheDocument();
  });

  it("marks a working employee as fired after asking once more (owner, 23 Dec 2026)", async () => {
    api.fireEmployee = vi.fn().mockResolvedValue({ accepted: true, employee: detail({ status: "LEFT" }) });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await userEvent.click(await screen.findByRole("button", { name: "Mark SYNTHETIC ALI as fired" }));
    const confirm = await screen.findByRole("dialog", { name: "Mark SYNTHETIC ALI as fired?" });
    expect(confirm).toHaveTextContent("Rs 25,000");
    expect(api.fireEmployee).not.toHaveBeenCalled();
    api.listEmployees!.mockResolvedValue({ accepted: true, employees: [employee({ status: "LEFT" })] });
    await userEvent.click(within(confirm).getByRole("button", { name: "Mark as fired" }));
    expect(api.fireEmployee).toHaveBeenCalledWith("e1");
    expect(await within(screen.getByRole("list", { name: "notices" })).findByText("SYNTHETIC ALI marked as fired")).toBeInTheDocument();
    // The card now says Fired, and neither Fired nor Increment is offered again.
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark SYNTHETIC ALI as fired" })).toBeNull());
    expect(screen.getByRole("button", { name: "Increment SYNTHETIC ALI's salary" })).toBeDisabled();
  });

  it("says the refusal in the confirmation and changes nothing", async () => {
    api.fireEmployee = vi.fn().mockResolvedValue({ accepted: false, reason: "SYNTHETIC ALI is already marked as no longer working here." });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await userEvent.click(await screen.findByRole("button", { name: "Mark SYNTHETIC ALI as fired" }));
    const confirm = await screen.findByRole("dialog", { name: "Mark SYNTHETIC ALI as fired?" });
    await userEvent.click(within(confirm).getByRole("button", { name: "Mark as fired" }));
    expect(await within(confirm).findByText(/already marked as no longer working/)).toBeInTheDocument();
  });

  it("offers Fired only where salaries are written", async () => {
    api.getWriteLeases!.mockResolvedValue(ACCOUNTS_ELSEWHERE);
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Increment SYNTHETIC ALI's salary" })).toBeDisabled());
    expect(screen.queryByRole("button", { name: "Mark SYNTHETIC ALI as fired" })).toBeNull();
  });

  // Owner, 23 Dec 2026: "make a way to permanently delete the user and edit a user".
  it("edits the details in the Add Employee form, filled in", async () => {
    api.updateEmployee = vi.fn().mockResolvedValue({ accepted: true, employee: employee({ name: "SYNTHETIC ALI KHAN", phone: null }) });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await userEvent.click(await screen.findByRole("button", { name: "Edit SYNTHETIC ALI's details" }));
    const form = await screen.findByRole("dialog", { name: /Edit SYNTHETIC ALI/ });
    expect(within(form).getByLabelText(/^Name/)).toHaveValue("SYNTHETIC ALI");
    expect(within(form).getByLabelText(/^Monthly salary/)).toHaveValue("25000");
    expect(within(form).getByLabelText(/^Monthly salary/)).toBeEnabled();
    fireEvent.change(within(form).getByLabelText(/^Name/), { target: { value: "Synthetic Ali Khan" } });
    fireEvent.change(within(form).getByLabelText(/^Phone/), { target: { value: "" } });
    await userEvent.click(within(form).getByRole("button", { name: "Save changes" }));
    expect(api.updateEmployee).toHaveBeenCalledWith({
      employeeId: "e1", name: "Synthetic Ali Khan", work: "CUTTING", phone: "", monthlySalary: "25000", joinedOn: "2026-11-01", salaryFrom: "2026-11-01", expectedSalaryPaisa: 2_500_000,
    });
    expect(await within(screen.getByRole("list", { name: "notices" })).findByText("SYNTHETIC ALI KHAN saved")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Edit SYNTHETIC ALI/ })).toBeNull());
    expect(api.getEmployee).toHaveBeenCalledTimes(2);
  });

  it("keeps a raised salary for Increment when editing", async () => {
    api.getEmployee!.mockResolvedValue({ accepted: true, employee: detail({
      monthlySalaryPaisa: 2_750_050,
      history: [...detail().history, { id: "h2", kind: "FIXED", amount: 250_050, fromPaisa: 2_500_000, toPaisa: 2_750_050, effectiveOn: "2026-12-01", note: null, createdBy: "owner" }],
    }) });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await userEvent.click(await screen.findByRole("button", { name: "Edit SYNTHETIC ALI's details" }));
    const salary = within(await screen.findByRole("dialog", { name: /Edit SYNTHETIC ALI/ })).getByLabelText(/^Monthly salary/);
    expect(salary).toHaveValue("27500.50");
    expect(salary).toBeDisabled();
    expect(salary).toHaveAccessibleDescription("Raised since it started, so it changes with Increment.");
  });

  it("deletes an employee for good only after asking, then closes the card", async () => {
    api.deleteEmployee = vi.fn().mockResolvedValue({ accepted: true, employee: employee() });
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await userEvent.click(await screen.findByRole("button", { name: "Delete SYNTHETIC ALI for good" }));
    const confirm = await screen.findByRole("dialog", { name: "Delete SYNTHETIC ALI for good?" });
    expect(confirm).toHaveTextContent("1 line");
    expect(confirm).toHaveTextContent(/cannot be undone/);
    expect(api.deleteEmployee).not.toHaveBeenCalled();
    api.listEmployees!.mockResolvedValue({ accepted: true, employees: [] });
    await userEvent.click(within(confirm).getByRole("button", { name: "Delete for good" }));
    expect(api.deleteEmployee).toHaveBeenCalledWith("e1");
    expect(await within(screen.getByRole("list", { name: "notices" })).findByText("SYNTHETIC ALI deleted")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("No employees yet")).toBeInTheDocument();
  });

  it("offers Edit and Delete only where salaries are written", async () => {
    api.getWriteLeases!.mockResolvedValue(ACCOUNTS_ELSEWHERE);
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Increment SYNTHETIC ALI's salary" })).toBeDisabled());
    expect(screen.queryByRole("button", { name: "Edit SYNTHETIC ALI's details" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete SYNTHETIC ALI for good" })).toBeNull();
  });

  it("offers Increment only where the accounts are written", async () => {
    api.getWriteLeases!.mockResolvedValue(ACCOUNTS_ELSEWHERE);
    show();
    await userEvent.click(await screen.findByRole("button", { name: "Open SYNTHETIC ALI's card" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Increment SYNTHETIC ALI's salary" })).toBeDisabled());
    expect(within(screen.getByRole("dialog")).getByText(/PC1 - SALARIES/)).toBeInTheDocument();
  });
});
