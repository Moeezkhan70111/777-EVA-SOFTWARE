import React from "react";
import { copy } from "../../config/copy";
import { initialsOf, salaryText, type Employee } from "./employees";

// THE PAGE'S FIGURES AND ITS ADD TILE (owner, 23 Dec 2026: "Add Employee button causing too much empty space on the
// side ... Salaries a month and Employees card needs makeover"). One row across the page, no space left over:
//
//   ┌ SALARIES A MONTH ──────────┐ ┌ EMPLOYEES ───────────┐ ┌───────────────────────┐
//   │ Rs 97,500                   │ │ 3 working  (A)(K)(B) │ │ (+) Add Employee       │
//   │ Working employees only      │ │ 1 fired              │ │     Name, salary, dates│
//   └─────────────────────────────┘ └──────────────────────┘ └───────────────────────┘
//
// The month's total is the one blue answer (Von Restorff); the Add tile is the page's one action, big and where the
// eye already is (Fitts). The figures are the page's (monthlySalaryTotal, paisa); this only draws them.

const text = copy.salaries;
const FACES_SHOWN = 4;

interface SalarySummaryProps {
  /** Null while the first read is on its way: the figures keep their place as bones. */
  working: readonly Employee[] | null;
  firedCount: number;
  totalPaisa: number;
  canAdd: boolean;
  onAdd: () => void;
}

const Bone: React.FC = () => <span className="cl-skeleton doc-bone sal-sum-bone" aria-hidden="true" />;

export const SalarySummary: React.FC<SalarySummaryProps> = ({ working, firedCount, totalPaisa, canAdd, onAdd }) => (
  <section className="sal-summary" aria-label={text.title}>
    <div className="sal-sum-card sal-sum-hero">
      <span className="sal-sum-label">{text.monthlyLabel}</span>
      <strong className="sal-sum-figure">{working === null ? <Bone /> : <><small>Rs</small> {salaryText(totalPaisa)}</>}</strong>
      <span className="sal-sum-hint">{text.monthlyHint}</span>
    </div>
    <div className="sal-sum-card">
      <span className="sal-sum-label">{text.employeesLabel}</span>
      <div className="sal-sum-people">
        <strong className="sal-sum-figure">{working === null ? <Bone /> : <>{working.length.toLocaleString()} <small>{text.workingWord}</small></>}</strong>
        {working !== null && working.length > 0 ? (
          <span className="sal-faces" aria-hidden="true">
            {working.slice(0, FACES_SHOWN).map((employee) => <span key={employee.id} className="sal-face">{initialsOf(employee.name)}</span>)}
            {working.length > FACES_SHOWN ? <span className="sal-face sal-face--more">+{working.length - FACES_SHOWN}</span> : null}
          </span>
        ) : null}
      </div>
      <span className="sal-sum-hint">{firedCount > 0 ? text.firedCount(firedCount) : text.allWorking}</span>
    </div>
    <button type="button" className="sal-add-tile" aria-label={text.addEmployeeLabel} disabled={!canAdd} onClick={onAdd}>
      <span className="sal-add-plus" aria-hidden="true">+</span>
      <span className="sal-add-words">
        <strong>{text.addTileTitle}</strong>
        <small>{text.addTileHint}</small>
      </span>
    </button>
  </section>
);
