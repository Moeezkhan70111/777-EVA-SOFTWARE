import React, { useMemo, useRef, useState } from "react";
import { EMPLOYEE_STATUS, LEASE_DOMAIN, monthlySalaryTotal } from "@erp/domain";
import { SearchField } from "../../components/shared/SearchField";
import { ReadOnlyNotice } from "../../components/shared/ReadOnlyNotice";
import { StateView } from "../../components/shared/StateView";
import { copy } from "../../config/copy";
import { useNotifications } from "../../state/NotificationsContext";
import { useWriteLease } from "../sync/useWriteLease";
import { EmployeeDialog } from "./EmployeeDialog";
import { EmployeeCard } from "./EmployeeCard";
import { EmployeeTable, EmployeeTableSkeleton } from "./EmployeeTable";
import { SalarySummary } from "./SalarySummary";
import { bySalaryHighestFirst, employeeMatches, salaryText } from "./employees";
import { useEmployees } from "./useEmployees";

// SALARIES (owner, 27 Nov 2026: "add a new card on dashboard named as Salaries. in this page put an add Employee
// Button"):
//
//   Salaries
//   ┌ Salaries a month  Rs 3,40,000 ┐ ┌ Employees  12 working ┐ ┌ (+) Add Employee ┐   one row, no empty side
//   Employee (work) | Phone | Joining date | Salary date | Monthly salary   working first, then the fired
//   (owner, 23 Dec 2026: the figures, the Add button and the table remade; SalarySummary.tsx, EmployeeTable.tsx)
//
// Employees are written where the accounts are (ACCOUNTS, PC1): anywhere else the page reads and says why it cannot
// add (ReadOnlyNotice). The month's total is the domain's (monthlySalaryTotal), in paisa, working employees only.
// The search (owner, 24 Dec 2026) narrows the table only: by name, work or phone; the figures above stay everyone's.

const text = copy.salaries;

export const SalariesPage: React.FC = () => {
  const employees = useEmployees();
  const lease = useWriteLease(LEASE_DOMAIN.SALARIES);
  const { push } = useNotifications();
  const [adding, setAdding] = useState(false);
  /** The employee whose card is open. */
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = employees.rows;
  const working = useMemo(() => (rows === null ? null : rows.filter((employee) => employee.status === EMPLOYEE_STATUS.ACTIVE)), [rows]);
  const firedCount = rows === null || working === null ? 0 : rows.length - working.length;
  const total = useMemo(() => monthlySalaryTotal(rows ?? []), [rows]);
  /** Work already given to someone, offered when adding the next (recognition over recall). */
  const works = useMemo(() => [...new Set((rows ?? []).map((employee) => employee.work).filter((work): work is string => Boolean(work)))].sort(), [rows]);
  const refreshing = employees.loading && rows !== null;
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => (rows === null ? null : bySalaryHighestFirst(rows.filter((employee) => employeeMatches(employee, search)))), [rows, search]);

  const body = () => {
    if (employees.error && rows === null) return <StateView kind="error" title={text.failed} onRetry={employees.reload} />;
    if (rows === null) return <EmployeeTableSkeleton />;
    if (rows.length === 0) return <StateView kind="empty" title={text.emptyTitle} hint={text.emptyHint} />;
    if (shown === null || shown.length === 0) return <StateView kind="empty" title={text.noMatchTitle(search.trim())} hint={text.noMatchHint} />;
    return <EmployeeTable rows={shown} refreshing={refreshing} onOpen={setOpenId} />;
  };

  return (
    <div className="page doc-themed cl-page sal-page">
      <header className="cl-head sal-head">
        <div className="cl-head-title"><h1>{text.title}</h1></div>
      </header>
      <ReadOnlyNotice status={lease.status} />
      <SalarySummary working={working} firedCount={firedCount} totalPaisa={total} canAdd={lease.canWrite} onAdd={() => setAdding(true)} />
      {employees.error && rows !== null ? <StateView kind="error" compact message={text.failed} onRetry={employees.reload} /> : null}
      {rows !== null && rows.length > 0 ? (
        <div className="sal-toolbar">
          <SearchField value={search} onChange={setSearch} label={text.searchLabel} placeholder={text.searchPlaceholder} clearLabel={text.searchClear}
            shortcutHint={text.searchShortcut} inputRef={searchRef} />
        </div>
      ) : null}
      {body()}
      {openId ? (
        <EmployeeCard
          employeeId={openId}
          lease={lease}
          works={works}
          onClose={() => setOpenId(null)}
          onEdited={(employee) => {
            push("success", text.editedTitle(employee.name), text.editedBody);
            employees.reload();
          }}
          onDeleted={(employee) => {
            setOpenId(null);
            push("success", text.removedTitle(employee.name), text.removedBody);
            employees.reload();
          }}
          onRaised={(employee) => {
            push("success", text.raisedTitle(employee.name), text.raisedBody(salaryText(employee.monthlySalaryPaisa)));
            employees.reload();
          }}
          onFired={(employee) => {
            push("success", text.firedTitle(employee.name), text.firedBody);
            employees.reload();
          }}
        />
      ) : null}
      {adding ? (
        <EmployeeDialog
          works={works}
          onClose={() => setAdding(false)}
          onSaved={(employee) => {
            setAdding(false);
            push("success", text.addedTitle(employee.name), text.addedBody(salaryText(employee.monthlySalaryPaisa)));
            employees.reload();
          }}
        />
      ) : null}
    </div>
  );
};
