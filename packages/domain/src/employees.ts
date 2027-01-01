import { isBusinessDate } from "./cartonAdjustment.js";
import { typedRupeesToPaisa } from "./money.js";

// EMPLOYEES AND THEIR SALARIES (owner, 27 Nov 2026: "add a new card on dashboard named as Salaries ... add Employee ...
// set its salary"). One employee: a name, what they do, a phone, the day they joined, and the monthly salary, kept
// in integer paisa (R15). The one set of rules for the Add Employee dialog and for the database, which checks again.

export const EMPLOYEE_STATUS = {
  ACTIVE: "ACTIVE",
  /** No longer working here: kept, with the salary they had. */
  LEFT: "LEFT",
} as const;
export type EmployeeStatus = (typeof EMPLOYEE_STATUS)[keyof typeof EMPLOYEE_STATUS];

export const EMPLOYEE_NAME_MAX = 60;
export const EMPLOYEE_WORK_MAX = 60;
export const EMPLOYEE_PHONE_MAX = 20;
/** Rs 10,00,000 a month: far above any salary here, so a slipped zero is caught. */
export const EMPLOYEE_SALARY_MAX_PAISA = 1_000_000 * 100;

/** The Add Employee form as typed. */
export interface EmployeeDraft {
  readonly name: string;
  readonly work: string;
  readonly phone: string;
  /** Rupees as typed: "25000" or "25000.50". */
  readonly monthlySalary: string;
  /** YYYY-MM-DD, or empty when not known. */
  readonly joinedOn: string;
  /**
   * YYYY-MM-DD: the day they take their salary (owner, 24 Dec 2026: "salary date is when the employee gonna take
   * salary"). Needed when adding; left out only by older callers, then the joining day. It comes round every month
   * (nextSalaryDate).
   */
  readonly salaryFrom?: string;
}

export type EmployeeField = keyof EmployeeDraft;

/** An employee ready to save: trimmed, upper-case name, salary in paisa. */
export interface EmployeeInput {
  readonly name: string;
  readonly work: string | null;
  readonly phone: string | null;
  readonly monthlySalaryPaisa: number;
  readonly joinedOn: string | null;
  /** The day they take their salary, when one was given. */
  readonly salaryFrom: string | null;
}

const PHONE = /^[0-9+\-\s()]+$/;

const salaryProblem = (typed: string): string | null => {
  if (!typed.trim()) return "Type the monthly salary in rupees, like 25000.";
  const paisa = typedRupeesToPaisa(typed.replace(/,/g, ""));
  if (paisa === null) return "Type the salary as a number of rupees, like 25000 or 25000.50.";
  if (paisa <= 0) return "The salary must be more than 0.";
  if (paisa > EMPLOYEE_SALARY_MAX_PAISA) return "That salary is over Rs 10,00,000 a month. Check for an extra zero.";
  return null;
};

/** Why each field cannot be saved, in words. Empty when the draft is ready. */
export function employeeProblems(draft: EmployeeDraft): Partial<Record<EmployeeField, string>> {
  const problems: Partial<Record<EmployeeField, string>> = {};
  const name = draft.name.trim();
  if (!name) problems.name = "Type the employee's name.";
  else if (name.length > EMPLOYEE_NAME_MAX) problems.name = `A name is at most ${EMPLOYEE_NAME_MAX} letters.`;
  if (draft.work.trim().length > EMPLOYEE_WORK_MAX) problems.work = `At most ${EMPLOYEE_WORK_MAX} letters.`;
  const phone = draft.phone.trim();
  if (phone && (!PHONE.test(phone) || phone.length > EMPLOYEE_PHONE_MAX)) problems.phone = "Type the phone number with digits only, like 0300-1234567.";
  const salary = salaryProblem(draft.monthlySalary);
  if (salary) problems.monthlySalary = salary;
  const joinedOn = draft.joinedOn.trim();
  const salaryFrom = (draft.salaryFrom ?? "").trim();
  if (joinedOn && !isBusinessDate(joinedOn)) problems.joinedOn = "Pick the day they joined from the calendar.";
  if (draft.salaryFrom !== undefined && !salaryFrom) problems.salaryFrom = "Pick the day they take their salary from the calendar.";
  else if (salaryFrom && !isBusinessDate(salaryFrom)) problems.salaryFrom = "Pick the day they take their salary from the calendar.";
  else if (salaryFrom && isBusinessDate(joinedOn) && salaryFrom < joinedOn) problems.salaryFrom = "The salary date cannot be before the day they joined.";
  return problems;
}

/** The draft as it is saved, or null while it has a problem. */
export function employeeInput(draft: EmployeeDraft): EmployeeInput | null {
  if (Object.keys(employeeProblems(draft)).length > 0) return null;
  const optional = (value: string) => (value.trim() ? value.trim() : null);
  return {
    name: draft.name.trim().toUpperCase().replace(/\s+/g, " "),
    work: optional(draft.work)?.toUpperCase().replace(/\s+/g, " ") ?? null,
    phone: optional(draft.phone),
    monthlySalaryPaisa: typedRupeesToPaisa(draft.monthlySalary.replace(/,/g, "")) ?? 0,
    joinedOn: optional(draft.joinedOn),
    salaryFrom: optional(draft.salaryFrom ?? ""),
  };
}

/** What the active employees cost in a month, in paisa. */
export const monthlySalaryTotal = (employees: ReadonlyArray<{ monthlySalaryPaisa: number; status: string }>): number =>
  employees.filter((employee) => employee.status === EMPLOYEE_STATUS.ACTIVE).reduce((sum, employee) => sum + employee.monthlySalaryPaisa, 0);

// ─── An increment (owner, 27 Nov 2026: "increment the salary by percentage or a fixed value") ───────────────────────
//
// The salary goes up by a percentage of what it is now (rounded to the nearest rupee, as salaries are paid) or by a
// fixed amount of rupees. Every change is kept as a line of the employee's salary history, never written over.

export const SALARY_CHANGE_KIND = {
  /** The salary an employee was added with. */
  START: "START",
  PERCENT: "PERCENT",
  FIXED: "FIXED",
} as const;
export type SalaryChangeKind = (typeof SALARY_CHANGE_KIND)[keyof typeof SALARY_CHANGE_KIND];
export type IncrementKind = typeof SALARY_CHANGE_KIND.PERCENT | typeof SALARY_CHANGE_KIND.FIXED;

/** A raise of more than this in one go is refused as a likely slip. */
export const INCREMENT_MAX_PERCENT = 100;
export const SALARY_NOTE_MAX = 120;

export interface IncrementDraft {
  readonly kind: IncrementKind;
  /** "10" or "7.5" for a percentage, rupees like "2500" for a fixed amount. */
  readonly value: string;
  /** YYYY-MM-DD: the day the new salary counts from. */
  readonly effectiveOn: string;
  readonly note: string;
}

export type IncrementField = "value" | "effectiveOn" | "note";

export interface Increment {
  readonly increasePaisa: number;
  readonly newSalaryPaisa: number;
  /** What was typed, kept with the change: hundredths of a percent, or paisa. */
  readonly amount: number;
}

const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

/** The increment worked out, or null when the value is not one. */
function workedOut(currentPaisa: number, draft: Pick<IncrementDraft, "kind" | "value">): Increment | null {
  const typed = draft.value.trim().replace(/,/g, "");
  if (draft.kind === SALARY_CHANGE_KIND.PERCENT) {
    if (!PERCENT.test(typed)) return null;
    const hundredths = Math.round(Number(typed) * 100);
    // Rounded to the nearest rupee: 10% of Rs 25,333 is Rs 2,533.
    const increasePaisa = Math.round((currentPaisa * hundredths) / 10_000 / 100) * 100;
    return { increasePaisa, newSalaryPaisa: currentPaisa + increasePaisa, amount: hundredths };
  }
  const paisa = typedRupeesToPaisa(typed);
  return paisa === null ? null : { increasePaisa: paisa, newSalaryPaisa: currentPaisa + paisa, amount: paisa };
}

/** Why each field of an increment cannot be saved, in words. Empty when it is ready. */
export function incrementProblems(currentPaisa: number, draft: IncrementDraft): Partial<Record<IncrementField, string>> {
  const problems: Partial<Record<IncrementField, string>> = {};
  const percent = draft.kind === SALARY_CHANGE_KIND.PERCENT;
  const result = workedOut(currentPaisa, draft);
  if (!draft.value.trim()) problems.value = percent ? "Type the increment as a percentage, like 10." : "Type the increment in rupees, like 2500.";
  else if (result === null) problems.value = percent ? "Type a percentage like 10 or 7.5." : "Type the rupees as a number, like 2500 or 2500.50.";
  else if (result.amount <= 0) problems.value = "The increment must be more than 0.";
  else if (percent && result.amount > INCREMENT_MAX_PERCENT * 100) problems.value = `An increment is at most ${INCREMENT_MAX_PERCENT}%. Check the figure.`;
  else if (result.increasePaisa <= 0) problems.value = "That is less than one rupee. Type a bigger percentage.";
  else if (result.newSalaryPaisa > EMPLOYEE_SALARY_MAX_PAISA) problems.value = "The new salary would be over Rs 10,00,000 a month. Check the figure.";
  if (!isBusinessDate(draft.effectiveOn.trim())) problems.effectiveOn = "Pick the day the new salary counts from.";
  if (draft.note.trim().length > SALARY_NOTE_MAX) problems.note = `A note is at most ${SALARY_NOTE_MAX} letters.`;
  return problems;
}

/** The increment on this salary, or null while the draft has a problem. */
export function incrementOf(currentPaisa: number, draft: IncrementDraft): Increment | null {
  return Object.keys(incrementProblems(currentPaisa, draft)).length > 0 ? null : workedOut(currentPaisa, draft);
}

// ─── The next salary (owner, 24 Dec 2026: "if an employee is taking salary at 01-dec-2026, after 01 the salary date
// automatically changes to 01-jan-2027, so we can see when the employee is going to take his next salary") ──────────
//
// The salary date set for an employee comes round every month on the same day. Shown is the first one on or after
// today: on the day itself it is still that day (due today), the day after it is a month on. A day the month does not
// have (31 in February) is the month's last day that month, and the 31st again the month after.

const daysIn = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();
const pad = (value: number): string => String(value).padStart(2, "0");

/** The salary date `months` months after `salaryDate` (YYYY-MM-DD), on the same day where the month has it. */
export function salaryDateAfter(salaryDate: string, months: number): string {
  const [year, month, day] = salaryDate.split("-").map(Number) as [number, number, number];
  const index = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  return `${nextYear}-${pad(nextMonth)}-${pad(Math.min(day, daysIn(nextYear, nextMonth)))}`;
}

/** The next time the salary is taken: the salary date itself until it has passed, then a month on each time. Null for no date. */
export function nextSalaryDate(salaryDate: string | null, today: string): string | null {
  if (!salaryDate || !isBusinessDate(salaryDate) || !isBusinessDate(today)) return null;
  if (salaryDate >= today) return salaryDate;
  const [year, month] = salaryDate.split("-").map(Number) as [number, number];
  const [thisYear, thisMonth] = today.split("-").map(Number) as [number, number];
  let months = (thisYear - year) * 12 + (thisMonth - month);
  while (salaryDateAfter(salaryDate, months) < today) months += 1;
  return salaryDateAfter(salaryDate, months);
}
