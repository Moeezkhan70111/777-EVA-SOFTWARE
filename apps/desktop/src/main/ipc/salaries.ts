// THE SALARIES PAGE (owner, 27 Nov 2026): employees and their monthly salaries.
//
//   listEmployees    anyone given Salaries (PERMISSION.SALARIES), on any computer.
//   createEmployee   the same permission, and only where the accounts are written (the ACCOUNTS lease, PC1,
//                    leaseChannels.ts). The rules are the domain's (employees.ts), checked again by the database.
//   getEmployee      one employee and their salary history: the card opened from a row.
//   incrementEmployeeSalary   the same permission and lease: the salary up by a percentage or a fixed amount, on the
//                    salary the person saw (expectedSalaryPaisa), kept as a line of the history.
//   fireEmployee     the same permission and lease: a working employee marked as no longer working (owner, 23 Dec 2026).
//   updateEmployee   the same permission and lease: the details put right, on the salary the person saw.
//   deleteEmployee   the same permission and lease: the employee and their history removed for good, logged as a WARNING.
//
// Who added it is read here, never from the screen.
//
// WHICH COMPUTERS (owner, 8 Dec 2026; ../salariesAccess.ts): every handler first asks the salaries gate. Hidden on all
// but PC1 and PC3; on PC1 the page must be unlocked with the Salaries password. The lock's own handlers are below.

import type { IpcMainInvokeEvent } from "electron";
import { PERMISSION, SALARY_CHANGE_KIND, asRecord, asString } from "@erp/domain";
import { EmployeeRefused } from "@erp/data";
import { ipcMain } from "../leaseGuard";
import { IPC } from "../../shared/ipcChannels";
import { DATA_KIND, type DataKind } from "../../shared/dataChange";
import { rejection, type SessionUser } from "../authorize";
import { refusalReason } from "../writeRefusal";
import { SALARIES_ACCESS, SALARIES_LOCK_MESSAGES, SalariesLockedError, createSalariesGate, type SalariesGate } from "../salariesAccess";
import type { IpcContext } from "./context";

/** What an operator is told. One place, for translation later (R21). */
export const SALARY_MESSAGES = {
  BUSY: "The employee was not saved because another write is in progress. Nothing was changed. Please try again.",
  NOT_SAVED: "The employee could not be saved. Nothing was changed.",
  NOT_LOADED: "The employees could not be loaded. Try again.",
  NOT_FOUND: "That employee is not on this computer.",
  NOT_RAISED: "The salary could not be changed. Nothing was changed.",
  NOT_FIRED: "The employee could not be marked as fired. Nothing was changed.",
  NOT_DELETED: "The employee could not be deleted. Nothing was changed.",
  NOT_ALLOWED: "Your account does not have access to Salaries.",
} as const;

/** Exactly what these handlers need. */
export interface SalaryContext {
  db: IpcContext["db"];
  logger: Pick<IpcContext["logger"], "log">;
  authorizer: Pick<IpcContext["authorizer"], "requirePermission" | "requireAdmin">;
  deviceId: string;
  paths: Pick<IpcContext["paths"], "dataRoot">;
  /** Tests pass their own; the app builds it from the device id and data folder. */
  salariesGate?: SalariesGate;
  /** Tells open screens what changed (main/dataChanged.ts). Nothing when absent. */
  announce?: (kinds: readonly DataKind[]) => void;
}

/** The employee form as typed, from the screen. */
const draftOf = (fields: Record<string, unknown>) => ({
  name: asString(fields.name), work: asString(fields.work), phone: asString(fields.phone),
  monthlySalary: asString(fields.monthlySalary), joinedOn: asString(fields.joinedOn), salaryFrom: asString(fields.salaryFrom),
});

type Allowed = { ok: true; user: SessionUser } | { ok: false; reason: string };

export function registerSalaryHandlers(ctx: SalaryContext): void {
  const { db, logger, authorizer, deviceId } = ctx;
  const announce = ctx.announce ?? (() => undefined);
  const gate = ctx.salariesGate ?? createSalariesGate({
    deviceId, dataRoot: ctx.paths.dataRoot,
    hashPassword: (password) => db.hashPassword(password),
    verifyPassword: (password, hash, salt) => db.verifyPassword(password, hash, salt),
  });

  /** The Salaries permission, then this computer's gate: hidden, or locked on PC1. */
  const allowed = (event: IpcMainInvokeEvent, opts: unknown): Allowed => {
    let user: SessionUser;
    try {
      user = authorizer.requirePermission(event, PERMISSION.SALARIES, asRecord(opts).token);
    } catch (error) {
      return { ok: false, reason: rejection(error, SALARY_MESSAGES.NOT_ALLOWED).reason };
    }
    try {
      gate.requireOpen(user.id);
      return { ok: true, user };
    } catch (error) {
      return { ok: false, reason: error instanceof SalariesLockedError ? error.message : SALARY_MESSAGES.NOT_ALLOWED };
    }
  };

  registerSalariesLockHandlers(ctx, gate);

  ipcMain.handle(IPC.listEmployees, (event, opts?: unknown) => {
    const who = allowed(event, opts);
    if (!who.ok) return { accepted: false, reason: who.reason };
    try {
      return { accepted: true, employees: db.listEmployees() };
    } catch {
      return { accepted: false, reason: SALARY_MESSAGES.NOT_LOADED };
    }
  });

  ipcMain.handle(IPC.getEmployee, (event, employeeId?: unknown, opts?: unknown) => {
    const who = allowed(event, opts);
    if (!who.ok) return { accepted: false, reason: who.reason };
    try {
      const employee = db.getEmployee(asString(employeeId));
      return employee ? { accepted: true, employee } : { accepted: false, reason: SALARY_MESSAGES.NOT_FOUND };
    } catch {
      return { accepted: false, reason: SALARY_MESSAGES.NOT_LOADED };
    }
  });

  ipcMain.handle(IPC.incrementEmployeeSalary, (event, input?: unknown, opts?: unknown) => {
    const who = allowed(event, opts);
    if (!who.ok) return { accepted: false, reason: who.reason };
    const fields = asRecord(input);
    const kind = fields.kind === SALARY_CHANGE_KIND.FIXED ? SALARY_CHANGE_KIND.FIXED : SALARY_CHANGE_KIND.PERCENT;
    const draft = { kind, value: asString(fields.value), effectiveOn: asString(fields.effectiveOn), note: asString(fields.note) } as const;
    const expectedSalaryPaisa = typeof fields.expectedSalaryPaisa === "number" ? fields.expectedSalaryPaisa : -1;
    try {
      const employee = db.incrementEmployeeSalary({ employeeId: asString(fields.employeeId), draft, expectedSalaryPaisa }, who.user.username);
      logger.log({ module: "salaries", severity: "INFO", operation: "increment-salary", deviceId, userId: who.user.id, message: `${employee.name}: ${expectedSalaryPaisa} to ${employee.monthlySalaryPaisa} paisa a month (${kind} ${draft.value})` });
      announce([DATA_KIND.SALARIES]);
      return { accepted: true, employee };
    } catch (error) {
      const reason = error instanceof EmployeeRefused ? error.message : refusalReason(error, SALARY_MESSAGES.BUSY, SALARY_MESSAGES.NOT_RAISED);
      logger.log({ module: "salaries", severity: "WARNING", operation: "increment-salary-refused", deviceId, userId: who.user.id, message: reason });
      return { accepted: false, reason };
    }
  });

  ipcMain.handle(IPC.fireEmployee, (event, employeeId?: unknown, opts?: unknown) => {
    const who = allowed(event, opts);
    if (!who.ok) return { accepted: false, reason: who.reason };
    try {
      const employee = db.fireEmployee(asString(employeeId));
      logger.log({ module: "salaries", severity: "WARNING", operation: "fire-employee", deviceId, userId: who.user.id, message: `${employee.name} marked as fired by ${who.user.username}` });
      announce([DATA_KIND.SALARIES]);
      return { accepted: true, employee };
    } catch (error) {
      const reason = error instanceof EmployeeRefused ? error.message : refusalReason(error, SALARY_MESSAGES.BUSY, SALARY_MESSAGES.NOT_FIRED);
      logger.log({ module: "salaries", severity: "WARNING", operation: "fire-employee-refused", deviceId, userId: who.user.id, message: reason });
      return { accepted: false, reason };
    }
  });

  ipcMain.handle(IPC.updateEmployee, (event, input?: unknown, opts?: unknown) => {
    const who = allowed(event, opts);
    if (!who.ok) return { accepted: false, reason: who.reason };
    const fields = asRecord(input);
    const expectedSalaryPaisa = typeof fields.expectedSalaryPaisa === "number" ? fields.expectedSalaryPaisa : -1;
    try {
      const employee = db.updateEmployee({ employeeId: asString(fields.employeeId), draft: draftOf(fields), expectedSalaryPaisa });
      logger.log({ module: "salaries", severity: "INFO", operation: "update-employee", deviceId, userId: who.user.id, message: `${employee.name} edited by ${who.user.username}, ${employee.monthlySalaryPaisa} paisa a month` });
      announce([DATA_KIND.SALARIES]);
      return { accepted: true, employee };
    } catch (error) {
      const reason = error instanceof EmployeeRefused ? error.message : refusalReason(error, SALARY_MESSAGES.BUSY, SALARY_MESSAGES.NOT_SAVED);
      logger.log({ module: "salaries", severity: "WARNING", operation: "update-employee-refused", deviceId, userId: who.user.id, message: reason });
      return { accepted: false, reason };
    }
  });

  ipcMain.handle(IPC.deleteEmployee, (event, employeeId?: unknown, opts?: unknown) => {
    const who = allowed(event, opts);
    if (!who.ok) return { accepted: false, reason: who.reason };
    try {
      const employee = db.deleteEmployee(asString(employeeId));
      logger.log({ module: "salaries", severity: "WARNING", operation: "delete-employee", deviceId, userId: who.user.id, message: `${employee.name} (${employee.id}, ${employee.monthlySalaryPaisa} paisa a month) deleted for good by ${who.user.username}` });
      announce([DATA_KIND.SALARIES]);
      return { accepted: true, employee };
    } catch (error) {
      const reason = error instanceof EmployeeRefused ? error.message : refusalReason(error, SALARY_MESSAGES.BUSY, SALARY_MESSAGES.NOT_DELETED);
      logger.log({ module: "salaries", severity: "WARNING", operation: "delete-employee-refused", deviceId, userId: who.user.id, message: reason });
      return { accepted: false, reason };
    }
  });

  ipcMain.handle(IPC.createEmployee, (event, input?: unknown, opts?: unknown) => {
    const who = allowed(event, opts);
    if (!who.ok) return { accepted: false, reason: who.reason };
    const draft = draftOf(asRecord(input));
    try {
      const employee = db.createEmployee(draft, who.user.username);
      logger.log({ module: "salaries", severity: "INFO", operation: "create-employee", deviceId, userId: who.user.id, message: `${employee.name}, ${employee.monthlySalaryPaisa} paisa a month` });
      announce([DATA_KIND.SALARIES]);
      return { accepted: true, employee };
    } catch (error) {
      const reason = error instanceof EmployeeRefused ? error.message : refusalReason(error, SALARY_MESSAGES.BUSY, SALARY_MESSAGES.NOT_SAVED);
      logger.log({ module: "salaries", severity: "WARNING", operation: "create-employee-refused", deviceId, userId: who.user.id, message: reason });
      return { accepted: false, reason };
    }
  });
}

/** The page's lock: whether Salaries show here, unlocking with the password, and setting or changing it (admins). */
function registerSalariesLockHandlers(ctx: SalaryContext, gate: SalariesGate): void {
  const { logger, authorizer, deviceId } = ctx;
  const permitted = (event: IpcMainInvokeEvent): SessionUser | null => {
    try {
      return authorizer.requirePermission(event, PERMISSION.SALARIES);
    } catch {
      return null;
    }
  };
  const refused = (error: unknown, fallback: string) => ({ accepted: false as const, reason: error instanceof SalariesLockedError ? error.message : fallback });
  const passwordOf = (value: unknown): string => (typeof value === "string" ? value : "");

  ipcMain.handle(IPC.getSalariesAccess, (event) => {
    const user = permitted(event);
    // Without the Salaries permission it reads as hidden: the card is not offered at all.
    if (!user) return { accepted: true, access: SALARIES_ACCESS.HIDDEN, passwordSet: false, unlocked: false };
    return { accepted: true, ...gate.status(user.id) };
  });

  ipcMain.handle(IPC.unlockSalaries, (event, password?: unknown) => {
    const user = permitted(event);
    if (!user) return { accepted: false, reason: SALARY_MESSAGES.NOT_ALLOWED };
    try {
      gate.unlock(user.id, passwordOf(password));
      logger.log({ module: "salaries", severity: "INFO", operation: "salaries-unlocked", deviceId, userId: user.id, message: `${user.username} opened Salaries with the password` });
      return { accepted: true, ...gate.status(user.id) };
    } catch (error) {
      logger.log({ module: "salaries", severity: "WARNING", operation: "salaries-unlock-refused", deviceId, userId: user.id, message: `${user.username}: Salaries password refused` });
      return refused(error, SALARY_MESSAGES.NOT_ALLOWED);
    }
  });

  ipcMain.handle(IPC.lockSalaries, () => {
    gate.lock();
    return { accepted: true };
  });

  ipcMain.handle(IPC.setSalariesPassword, (event, input?: unknown) => {
    let admin: SessionUser;
    try {
      admin = authorizer.requireAdmin(event);
    } catch (error) {
      return { accepted: false, reason: rejection(error, SALARY_MESSAGES.NOT_ALLOWED).reason };
    }
    const fields = asRecord(input);
    try {
      if (gate.status(admin.id).passwordSet) gate.changePassword(passwordOf(fields.current), passwordOf(fields.next), admin.username);
      else gate.setFirstPassword(passwordOf(fields.next), admin.username);
      logger.log({ module: "salaries", severity: "WARNING", operation: "salaries-password-set", deviceId, userId: admin.id, message: `${admin.username} set the Salaries password` });
      return { accepted: true, ...gate.status(admin.id) };
    } catch (error) {
      return refused(error, SALARIES_LOCK_MESSAGES.NOT_SAVED);
    }
  });
}
