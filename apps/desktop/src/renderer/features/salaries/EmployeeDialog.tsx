import React, { useState } from "react";
import { employeeProblems, type EmployeeDraft, type EmployeeField } from "@erp/domain";
import { DatePicker } from "../../components/shared/DatePicker";
import { Modal } from "../../components/shared/Modal";
import { SearchableCombobox, type SearchableComboboxOption } from "../../components/shared/SearchableCombobox";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { leaseRefusalText } from "../../../shared/leaseRefusal";
import { parseEmployeeReply, typedSalaryOf, wasRaised, type Employee, type EmployeeDetail } from "./employees";
import { SalaryField, type SalaryFieldProps } from "./SalaryField";
import { SALARY_ICONS } from "./SalaryIcons";

// ADD EMPLOYEE (owner, 27 Nov 2026; remade 23 Dec 2026: "the popup also needs some makeover ... two separate fields,
// joining date and salary date"), and EDIT (owner, 23 Dec 2026: "edit a user"): the one form for both (R1), in the
// card pages' look (Modal themed, docs/56):
//
//   Add Employee  /  Edit ALI RAZA                                              ×
//   WHO THEY ARE                          ┌ THEIR SALARY ────────────────────────┐
//   Name *        [ Ali Raza          ]   │ Monthly salary *  [ Rs        25000 ] │
//   Work          [ Cutting ▾         ]   │ Joining date      [ 01 Nov 2026  📅 ] │
//   Phone         [ 0300-1234567      ]   │ Salary date       [ 15 Nov 2026  📅 ] │
//                                         │ Left empty, the joining date.        │
//                                         └──────────────────────────────────────┘
//                                                    [Cancel] [Add employee / Save changes]
//
// The person on the left, the money on the right in its own tinted panel (common region), so the two halves read at a
// glance. Work is the Pictures article menu (SearchableCombobox, menu): the work already given to someone, searched as
// it is typed, and a new one offered as the first row (recognition over recall); the dates use the ERP's own calendar. Each
// problem is said under its field once Save was pressed, by the domain's rules (employees.ts); the main process checks
// everything again. Enter saves. Editing someone whose salary was raised shows the salary without letting it be typed
// in: the history says what it was, so it changes with Increment.

const text = copy.salaries;
const EMPTY: Required<EmployeeDraft> = { name: "", work: "", phone: "", monthlySalary: "", joinedOn: "", salaryFrom: "" };
const FORM_ID = "sal-add-form";

interface EmployeeDialogProps {
  /** Work already given to someone, offered as suggestions. */
  works: readonly string[];
  /** The employee being put right; absent when adding someone new. */
  editing?: EmployeeDetail;
  onClose: () => void;
  onSaved: (employee: Employee) => void;
}

const draftOf = (employee: EmployeeDetail): Required<EmployeeDraft> => ({
  name: employee.name, work: employee.work ?? "", phone: employee.phone ?? "", monthlySalary: typedSalaryOf(employee.monthlySalaryPaisa),
  joinedOn: employee.joinedOn ?? "", salaryFrom: employee.salaryFrom ?? "",
});

/** One field of the form, its id from the draft's own name. */
const Field: React.FC<Omit<SalaryFieldProps, "id"> & { field: EmployeeField }> = ({ field, ...rest }) => <SalaryField id={`sal-${field}`} {...rest} />;

/** The work menu's rows: every work in use, and the one picked now, each with the briefcase. */
const workOptions = (works: readonly string[], current: string): SearchableComboboxOption[] =>
  [...new Set([...works, current.trim()].filter(Boolean))].sort().map((work) => ({ value: work, label: work, icon: SALARY_ICONS.work }));

const WorkField: React.FC<{ works: readonly string[]; value: string; problem?: string; onChange: (value: string) => void }> = ({ works, value, problem, onChange }) => (
  <div className="form-group sal-field sal-work-field">
    <label className="input-label" htmlFor="sal-work">{text.workLabel}</label>
    <SearchableCombobox id="sal-work" value={value} options={workOptions(works, value)} placeholder={text.workPlaceholder} dropdown menu
      ariaLabel={text.workLabel} emptyLabel={text.noWorks} allowNew={{ detail: text.newWork, icon: SALARY_ICONS.newWork }} onChange={onChange} />
    {problem ? <p className="sal-problem" role="alert">⚠ {problem}</p> : null}
  </div>
);

/** A date from the ERP's calendar, with its problem (or a hint) under it. */
const DateField: React.FC<{ field: EmployeeField; label: string; value: string; problem?: string; hint?: string; onChange: (value: string) => void }> = ({ field, label, value, problem, hint, onChange }) => (
  <div className="sal-field sal-date-field">
    <DatePicker id={`sal-${field}`} label={label} value={value} onChange={onChange} />
    {problem ? <p className="sal-problem" role="alert">⚠ {problem}</p> : hint ? <p className="sal-field-hint">{hint}</p> : null}
  </div>
);

export const EmployeeDialog: React.FC<EmployeeDialogProps> = ({ works, editing, onClose, onSaved }) => {
  const api = useDesktopApi();
  const [draft, setDraft] = useState<Required<EmployeeDraft>>(() => (editing ? draftOf(editing) : EMPTY));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const problems = tried ? employeeProblems(draft) : {};
  const salaryLocked = editing !== undefined && wasRaised(editing);
  const failed = editing ? text.notEdited : text.notSaved;
  const set = (field: EmployeeField) => (value: string) => setDraft((current) => ({ ...current, [field]: value }));

  const send = (): Promise<unknown> => (editing
    ? api.updateEmployee({ ...draft, employeeId: editing.id, expectedSalaryPaisa: editing.monthlySalaryPaisa })
    : api.createEmployee(draft));

  const save = async () => {
    setTried(true);
    setRefusal(null);
    if (Object.keys(employeeProblems(draft)).length > 0) return;
    setSaving(true);
    try {
      const reply = parseEmployeeReply(await send(), failed);
      if (reply.ok) onSaved(reply.value);
      else setRefusal(reply.reason);
    } catch (error) {
      setRefusal(leaseRefusalText(error) ?? failed);
    } finally {
      setSaving(false);
    }
  };

  const saveLabel = editing ? (saving ? text.savingEdit : text.saveEdit) : (saving ? text.saving : text.save);
  const footer = <button type="submit" form={FORM_ID} className="btn btn-primary" disabled={saving}>{saveLabel}</button>;

  return (
    <Modal themed wide title={editing ? text.editTitle(editing.name) : text.dialogTitle} subtitle={editing ? text.editSubtitle : undefined} onClose={onClose} footer={footer}>
      <form id={FORM_ID} className="sal-form sal-add" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <section className="sal-add-half" aria-labelledby="sal-add-person">
          <h3 id="sal-add-person" className="sal-add-title">{text.personTitle}</h3>
          <Field field="name" label={text.nameLabel} value={draft.name} problem={problems.name} onChange={set("name")} required placeholder={text.namePlaceholder} maxLength={60} autoFocus />
          <WorkField works={works} value={draft.work} problem={problems.work} onChange={set("work")} />
          <Field field="phone" label={text.phoneLabel} value={draft.phone} problem={problems.phone} onChange={set("phone")} type="tel" inputMode="tel" placeholder={text.phonePlaceholder} maxLength={20} />
        </section>
        <section className="sal-add-half sal-add-pay" aria-labelledby="sal-add-pay">
          <h3 id="sal-add-pay" className="sal-add-title">{text.payTitle}</h3>
          <Field field="monthlySalary" label={text.salaryLabel} value={draft.monthlySalary} problem={problems.monthlySalary} onChange={set("monthlySalary")} required
            inputMode="decimal" placeholder={text.salaryPlaceholder} maxLength={14} prefix="Rs" figure
            disabled={salaryLocked} hint={salaryLocked ? text.salaryLockedHint : undefined} />
          <div className="sal-add-dates">
            <DateField field="joinedOn" label={text.joinedLabel} value={draft.joinedOn} problem={problems.joinedOn} onChange={set("joinedOn")} />
            <DateField field="salaryFrom" label={text.salaryFromLabel} value={draft.salaryFrom} problem={problems.salaryFrom} hint={text.salaryFromHint} onChange={set("salaryFrom")} />
          </div>
        </section>
        {refusal ? <p className="sal-problem sal-refusal" role="alert">⚠ {refusal}</p> : null}
      </form>
    </Modal>
  );
};
