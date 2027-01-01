import React from "react";
import { SALARY_CHANGE_KIND } from "@erp/domain";
import { copy } from "../../config/copy";
import { formatDate } from "../../utils/dates";
import { percentText, salaryText, type EmployeeDetail, type SalaryChange } from "./employees";

// THE SALARY JOURNEY (owner, 24 Dec 2026: "make this like a journey, easy to understand, avoid heavy sub texts"):
//
//   ○  Rs 25,000   Started      01 Nov 2026
//   │
//   ○  Rs 27,500   +10%         01 Dec 2026
//   │
//   ●  Rs 28,500   +Rs 1,000    01 Jan 2027   Now
//
// Oldest first, down a line, as the salary grew; the last step is where it stands now, filled in blue and said in words
// (R18). Each step is one line: the salary, the step that got it there as a chip, and the day. A note, if one was kept,
// is in the step's tooltip, not under it.

const text = copy.salaries;

const stepText = (line: SalaryChange): string => {
  if (line.kind === SALARY_CHANGE_KIND.PERCENT && line.amount !== null) return text.historyPercent(percentText(line.amount));
  if (line.kind === SALARY_CHANGE_KIND.FIXED && line.amount !== null) return text.historyFixed(salaryText(line.amount));
  return text.historyStart;
};

export const SalaryJourney: React.FC<{ employee: EmployeeDetail }> = ({ employee }) => {
  const last = employee.history.length - 1;
  return (
    <section className="sal-history" aria-label={text.historyLabel(employee.name)}>
      <h3 className="sal-section-title">{text.historyTitle}</h3>
      <ol className="sal-journey">
        {employee.history.map((line, index) => {
          const now = index === last;
          const start = line.kind === SALARY_CHANGE_KIND.START;
          return (
            <li key={line.id} className={now ? "sal-step is-now" : "sal-step"} aria-current={now ? "step" : undefined} title={line.note ?? undefined}>
              <span className="sal-step-dot" aria-hidden="true" />
              <strong className="sal-step-pay"><small>Rs</small> {salaryText(line.toPaisa)}</strong>
              <span className={start ? "sal-step-chip is-start" : "sal-step-chip"}>{stepText(line)}</span>
              <span className="sal-step-date">{formatDate(line.effectiveOn)}</span>
              {now ? <span className="sal-step-now">{text.historyNow}</span> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
};
