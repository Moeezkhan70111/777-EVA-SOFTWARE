import { EMPLOYEE_STATUS, SALARY_CHANGE_KIND, businessToday, fromPaisa, nextSalaryDate, type EmployeeStatus, type SalaryChangeKind } from "@erp/domain";
import { formatMoney, formatWholeMoney } from "../../app/format";

// The Salaries page's data (owner, 27 Nov 2026): every reply from the main process is checked before it is shown
// (R25), and money stays in integer paisa until it is written on screen (R15).

export interface Employee {
  readonly id: string;
  readonly name: string;
  readonly work: string | null;
  readonly phone: string | null;
  readonly monthlySalaryPaisa: number;
  readonly joinedOn: string | null;
  /** The salary date set for them (owner, 24 Dec 2026): the day they take their salary, every month. Null where not known. */
  readonly salaryFrom: string | null;
  readonly status: EmployeeStatus;
}

/** One line of an employee's salary history. */
export interface SalaryChange {
  readonly id: string;
  readonly kind: SalaryChangeKind;
  /** Hundredths of a percent for PERCENT, paisa for FIXED, null for START. */
  readonly amount: number | null;
  readonly fromPaisa: number | null;
  readonly toPaisa: number;
  readonly effectiveOn: string;
  readonly note: string | null;
  readonly createdBy: string | null;
}

export interface EmployeeDetail extends Employee {
  readonly history: readonly SalaryChange[];
}

type Reply<T> = { ok: true; value: T } | { ok: false; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const textOrNull = (value: unknown): string | null | undefined => (value === null ? null : typeof value === "string" ? value : undefined);

/** One employee as the main process sent it, or null when it is not one. */
export function employeeOf(value: unknown): Employee | null {
  if (!isRecord(value)) return null;
  const { id, name, monthlySalaryPaisa, status } = value;
  const work = textOrNull(value.work);
  const phone = textOrNull(value.phone);
  const joinedOn = textOrNull(value.joinedOn);
  // Missing on a reply from before the salary date: read as not known.
  const salaryFrom = value.salaryFrom === undefined ? null : textOrNull(value.salaryFrom);
  if (salaryFrom === undefined) return null;
  if (typeof id !== "string" || typeof name !== "string" || work === undefined || phone === undefined || joinedOn === undefined) return null;
  if (typeof monthlySalaryPaisa !== "number" || !Number.isInteger(monthlySalaryPaisa) || monthlySalaryPaisa < 0) return null;
  if (status !== EMPLOYEE_STATUS.ACTIVE && status !== EMPLOYEE_STATUS.LEFT) return null;
  return { id, name, work, phone, monthlySalaryPaisa, joinedOn, salaryFrom, status };
}

const KINDS: ReadonlySet<string> = new Set(Object.values(SALARY_CHANGE_KIND));
const numberOrNull = (value: unknown): number | null | undefined => (value === null ? null : typeof value === "number" && Number.isInteger(value) ? value : undefined);

/** One history line as the main process sent it, or null when it is not one. */
function changeOf(value: unknown): SalaryChange | null {
  if (!isRecord(value) || typeof value.id !== "string" || !KINDS.has(String(value.kind))) return null;
  const amount = numberOrNull(value.amount);
  const fromPaisa = numberOrNull(value.fromPaisa);
  const note = textOrNull(value.note);
  const createdBy = textOrNull(value.createdBy);
  if (amount === undefined || fromPaisa === undefined || note === undefined || createdBy === undefined) return null;
  if (typeof value.toPaisa !== "number" || !Number.isInteger(value.toPaisa) || typeof value.effectiveOn !== "string") return null;
  return { id: value.id, kind: value.kind as SalaryChangeKind, amount, fromPaisa, toPaisa: value.toPaisa, effectiveOn: value.effectiveOn, note, createdBy };
}

/** An employee with their history, or null when the reply is not one. */
export function employeeDetailOf(value: unknown): EmployeeDetail | null {
  const employee = employeeOf(value);
  if (employee === null || !isRecord(value) || !Array.isArray(value.history)) return null;
  const history = value.history.map(changeOf);
  return history.every((line): line is SalaryChange => line !== null) ? { ...employee, history } : null;
}

const reasonOf = (reply: unknown, failed: string): string => (isRecord(reply) && typeof reply.reason === "string" ? reply.reason : failed);

export function parseEmployeesReply(reply: unknown, failed: string): Reply<Employee[]> {
  if (!isRecord(reply) || reply.accepted !== true || !Array.isArray(reply.employees)) return { ok: false, reason: reasonOf(reply, failed) };
  const employees = reply.employees.map(employeeOf);
  return employees.every((employee): employee is Employee => employee !== null) ? { ok: true, value: employees } : { ok: false, reason: failed };
}

export function parseEmployeeReply(reply: unknown, failed: string): Reply<Employee> {
  if (!isRecord(reply) || reply.accepted !== true) return { ok: false, reason: reasonOf(reply, failed) };
  const employee = employeeOf(reply.employee);
  return employee ? { ok: true, value: employee } : { ok: false, reason: failed };
}

export function parseEmployeeDetailReply(reply: unknown, failed: string): Reply<EmployeeDetail> {
  if (!isRecord(reply) || reply.accepted !== true) return { ok: false, reason: reasonOf(reply, failed) };
  const employee = employeeDetailOf(reply.employee);
  return employee ? { ok: true, value: employee } : { ok: false, reason: failed };
}

/** Up to two letters for a person's round face: "ALI RAZA" is "AR", "BILAL" is "BI". */
export const initialsOf = (name: string): string => {
  const words = name.trim().split(/\s+/).filter((word) => /^[A-Za-z0-9]/.test(word));
  if (words.length === 0) return "?";
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).toUpperCase();
};

/** A percentage kept in hundredths, on screen: 1000 is "10", 750 is "7.5". */
export const percentText = (hundredths: number): string => String(hundredths / 100);

/** A salary on screen: whole rupees, or with its paisa when it has some. */
export const salaryText = (paisa: number): string => (paisa % 100 === 0 ? formatWholeMoney(fromPaisa(paisa)) : formatMoney(fromPaisa(paisa)));

/** Paisa as the salary box takes it: "25000", or "25000.50" (R15: whole numbers, no float). */
export const typedSalaryOf = (paisa: number): string => {
  const rupees = Math.trunc(paisa / 100);
  const rest = paisa % 100;
  return rest === 0 ? String(rupees) : `${rupees}.${String(rest).padStart(2, "0")}`;
};

/** Whether the salary was ever raised: then only Increment changes it. */
export const wasRaised = (employee: EmployeeDetail): boolean => employee.history.some((line) => line.kind !== SALARY_CHANGE_KIND.START);

/** When they take their next salary (the domain's nextSalaryDate), with whether it is today. Null for the fired. */
export function nextSalaryOf(employee: Employee, today: string = businessToday()): { date: string; today: boolean } | null {
  if (employee.status !== EMPLOYEE_STATUS.ACTIVE) return null;
  const date = nextSalaryDate(employee.salaryFrom, today);
  return date === null ? null : { date, today: date === today };
}

/** Whether an employee matches what was typed in the Salaries search: name, work or phone, any case; digits only for the phone. */
export const employeeMatches = (employee: Pick<Employee, "name" | "work" | "phone">, search: string): boolean => {
  const wanted = search.trim().toLowerCase();
  if (!wanted) return true;
  if (employee.name.toLowerCase().includes(wanted) || (employee.work ?? "").toLowerCase().includes(wanted)) return true;
  const digits = wanted.replace(/\D/g, "");
  return digits.length > 0 && (employee.phone ?? "").replace(/\D/g, "").includes(digits);
};

/**
 * The Salaries table's order (owner, 25 Dec 2026: "sort salaries from highest to lowest"): working staff before the
 * fired, as before, and within each the highest monthly salary first; equal salaries by name.
 */
export function bySalaryHighestFirst(rows: readonly Employee[]): Employee[] {
  const rank = (employee: Employee): number => (employee.status === EMPLOYEE_STATUS.ACTIVE ? 0 : 1);
  return [...rows].sort((a, b) => rank(a) - rank(b) || b.monthlySalaryPaisa - a.monthlySalaryPaisa || a.name.localeCompare(b.name));
}
