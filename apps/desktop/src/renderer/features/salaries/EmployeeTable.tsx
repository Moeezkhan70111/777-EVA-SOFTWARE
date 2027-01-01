import React from "react";
import { EMPLOYEE_STATUS } from "@erp/domain";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import { initialsOf, nextSalaryOf, salaryText, type Employee } from "./employees";

// One row per employee (owner, 23 Dec 2026: "the table can be improved for visual hierarchy"):
//
//   EMPLOYEE                     PHONE          JOINING DATE   NEXT SALARY        MONTHLY SALARY
//   (AR) ALI RAZA                0300-1234567   01 Nov 2026    15 Nov 2026          Rs 25,000
//        CUTTING
//   ── Fired · 1 ──────────────────────────────────────────────────────────────────────────────
//   (OL) OLD WORKER  [Fired]     …                                                  Rs 20,000
//
// The name leads (a round face with initials, then the name, what they do under it) and the monthly salary closes the
// row, the strongest figure (serial position); phone and dates step back. The working come first; the fired follow
// under their own heading, faded and saying "Fired" in words (R18). The Customer Balance table's look (doc-table, R1).
// A row opens the employee's card: the name is the button (keyboard and screen reader), the whole row the target for a
// mouse or a finger (Fitts).
//
// NEXT SALARY (owner, 24 Dec 2026): the salary date set for them, a month on each time it passes (nextSalaryDate), so
// the page says when each one takes their next salary, in bold (owner, 24 Dec 2026); "Today" in words on the day.

const text = copy.salaries;
const SKELETON_ROWS = Array.from({ length: 6 }, (_, index) => index);
const COLUMNS = 5;

const Head: React.FC = () => (
  <thead>
    <tr>
      <th scope="col">{text.columns.name}</th>
      <th scope="col" className="doc-col-wide">{text.columns.phone}</th>
      <th scope="col" className="doc-col-wide doc-num">{text.columns.joined}</th>
      <th scope="col" className="doc-col-wide doc-num">{text.columns.salaryFrom}</th>
      <th scope="col" className="doc-num">{text.columns.salary}</th>
    </tr>
  </thead>
);

const dateCell = (date: string | null) => (date ? formatDate(date) : <span className="doc-muted">{text.notGiven}</span>);

const NextSalary: React.FC<{ employee: Employee }> = ({ employee }) => {
  const next = nextSalaryOf(employee);
  if (next === null) return <span className="doc-muted">{text.notGiven}</span>;
  if (next.today) return <span className="badge badge-ok sal-due">{text.salaryToday}</span>;
  return <>{formatDate(next.date)}</>;
};

const Row: React.FC<{ employee: Employee; onOpen: (employeeId: string) => void }> = ({ employee, onOpen }) => {
  const fired = employee.status === EMPLOYEE_STATUS.LEFT;
  return (
    <tr className={fired ? "doc-row sal-row sal-left" : "doc-row sal-row"} onClick={() => onOpen(employee.id)}>
      <td>
        <div className="sal-who">
          <span className="sal-face sal-face--row" aria-hidden="true">{initialsOf(employee.name)}</span>
          <div className="sal-who-words">
            <span className="sal-who-line">
              <button type="button" className="cb-name sal-name" aria-label={text.openRow(employee.name)} onClick={(event) => { event.stopPropagation(); onOpen(employee.id); }}>
                {employee.name}
              </button>
              {fired ? <span className="badge badge-muted sal-status">{text.left}</span> : null}
            </span>
            {employee.work ? <span className="sal-work">{employee.work}</span> : null}
          </div>
        </div>
      </td>
      <td className="doc-col-wide sal-quiet">{employee.phone ?? <span className="doc-muted">{text.notGiven}</span>}</td>
      <td className="doc-col-wide doc-num sal-quiet">{dateCell(employee.joinedOn)}</td>
      <td className="doc-col-wide doc-num sal-next"><NextSalary employee={employee} /></td>
      <td className="doc-num sal-pay"><small>Rs</small> <strong>{salaryText(employee.monthlySalaryPaisa)}</strong></td>
    </tr>
  );
};

interface EmployeeTableProps {
  rows: readonly Employee[];
  refreshing: boolean;
  onOpen: (employeeId: string) => void;
}

export const EmployeeTable: React.FC<EmployeeTableProps> = ({ rows, refreshing, onOpen }) => {
  const working = rows.filter((employee) => employee.status === EMPLOYEE_STATUS.ACTIVE);
  const fired = rows.filter((employee) => employee.status !== EMPLOYEE_STATUS.ACTIVE);
  return (
    <div className={refreshing ? "doc-table-wrap card sal-table is-refreshing" : "doc-table-wrap card sal-table"} aria-busy={refreshing || undefined}>
      <table className="data-table doc-table" aria-label={text.tableLabel}>
        <Head />
        <tbody>{working.map((employee) => <Row key={employee.id} employee={employee} onOpen={onOpen} />)}</tbody>
        {fired.length > 0 ? (
          <tbody className="sal-fired-group">
            <tr className="sal-group-row"><th scope="colgroup" colSpan={COLUMNS}>{text.firedGroup(fired.length)}</th></tr>
            {fired.map((employee) => <Row key={employee.id} employee={employee} onOpen={onOpen} />)}
          </tbody>
        ) : null}
      </table>
    </div>
  );
};

/** The table's own shape while the first read is on its way (no layout shift). */
export const EmployeeTableSkeleton: React.FC = () => (
  <div className="doc-table-wrap card sal-table" aria-busy="true">
    <p className="sr-only" role="status">{text.loading}</p>
    <table className="data-table doc-table" aria-hidden="true">
      <Head />
      <tbody>
        {SKELETON_ROWS.map((index) => (
          <tr key={index} className="doc-skeleton-row">
            <td><span className="cl-skeleton doc-bone doc-bone--wide" /></td>
            <td className="doc-col-wide"><span className="cl-skeleton doc-bone" /></td>
            <td className="doc-col-wide"><span className="cl-skeleton doc-bone" /></td>
            <td className="doc-col-wide"><span className="cl-skeleton doc-bone" /></td>
            <td><span className="cl-skeleton doc-bone" /></td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
