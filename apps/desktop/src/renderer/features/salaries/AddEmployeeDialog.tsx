import React, { useState } from "react";
import { employeeProblems, type EmployeeDraft, type EmployeeField } from "@erp/domain";
import { DatePicker } from "../../components/shared/DatePicker";
import { Modal } from "../../components/shared/Modal";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { leaseRefusalText } from "../../../shared/leaseRefusal";
import { parseEmployeeReply, type Employee } from "./employees";
import { SalaryField, type SalaryFieldProps } from "./SalaryField";

// ADD EMPLOYEE (owner, 27 Nov 2026; remade 23 Dec 2026: "the popup also needs some makeover ... two separate fields,
// joining date and salary date"), in the card pages' look (Modal themed, docs/56):
//
//   Add Employee                                                                ×
//   WHO THEY ARE                          ┌ THEIR SALARY ────────────────────────┐
//   Name *        [ Ali Raza          ]   │ Monthly salary *  [ Rs        25000 ] │
//   Work          [ Cutting ▾         ]   │ Joining date      [ 01 Nov 2026  📅 ] │
//   Phone         [ 0300-1234567      ]   │ Salary date       [ 15 Nov 2026  📅 ] │
//                                         │ Left empty, the joining date.        │
//                                         └──────────────────────────────────────┘
//                                                           [Cancel] [Add employee]
//
// The person on the left, the money on the right in its own tinted panel (common region), so the two halves read at a
// glance. Work offers what is already in use (recognition over recall); the dates use the ERP's own calendar. Each
// problem is said under its field once Save was pressed, by the domain's rules (employees.ts); the main process checks
// everything again. Enter saves.

const text = copy.salaries;
const EMPTY: Required<EmployeeDraft> = { name: "", work: "", phone: "", monthlySalary: "", joinedOn: "", salaryFrom: "" };
const FORM_ID = "sal-add-form";

interface AddEmployeeDialogProps {
  /** Work already given to someone, offered as suggestions. */
  works: readonly string[];
  onClose: () => void;
  onAdded: (employee: Employee) => void;
}

/** One field of the form, its id from the draft's own name. */
const Field: React.FC<Omit<SalaryFieldProps, "id"> & { field: EmployeeField }> = ({ field, ...rest }) => <SalaryField id={`sal-${field}`} {...rest} />;

/** A date from the ERP's calendar, with its problem (or a hint) under it. */
const DateField: React.FC<{ field: EmployeeField; label: string; value: string; problem?: string; hint?: string; onChange: (value: string) => void }> = ({ field, label, value, problem, hint, onChange }) => (
  <div className="sal-field sal-date-field">
    <DatePicker id={`sal-${field}`} label={label} value={value} onChange={onChange} />
    {problem ? <p className="sal-problem" role="alert">⚠ {problem}</p> : hint ? <p className="sal-field-hint">{hint}</p> : null}
  </div>
);

export const AddEmployeeDialog: React.FC<AddEmployeeDialogProps> = ({ works, onClose, onAdded }) => {
  const api = useDesktopApi();
  const [draft, setDraft] = useState<Required<EmployeeDraft>>(EMPTY);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const problems = tried ? employeeProblems(draft) : {};
  const set = (field: EmployeeField) => (value: string) => setDraft((current) => ({ ...current, [field]: value }));

  const save = async () => {
    setTried(true);
    setRefusal(null);
    if (Object.keys(employeeProblems(draft)).length > 0) return;
    setSaving(true);
    try {
      const reply = parseEmployeeReply(await api.createEmployee(draft), text.notSaved);
      if (reply.ok) onAdded(reply.value);
      else setRefusal(reply.reason);
    } catch (error) {
      setRefusal(leaseRefusalText(error) ?? text.notSaved);
    } finally {
      setSaving(false);
    }
  };

  const footer = <button type="submit" form={FORM_ID} className="btn btn-primary" disabled={saving}>{saving ? text.saving : text.save}</button>;

  return (
    <Modal themed wide title={text.dialogTitle} subtitle={text.dialogSubtitle} onClose={onClose} footer={footer}>
      <form id={FORM_ID} className="sal-form sal-add" noValidate onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <section className="sal-add-half" aria-labelledby="sal-add-person">
          <h3 id="sal-add-person" className="sal-add-title">{text.personTitle}</h3>
          <Field field="name" label={text.nameLabel} value={draft.name} problem={problems.name} onChange={set("name")} required placeholder={text.namePlaceholder} maxLength={60} autoFocus />
          <Field field="work" label={text.workLabel} value={draft.work} problem={problems.work} onChange={set("work")} placeholder={text.workPlaceholder} maxLength={60} suggestions={works} />
          <Field field="phone" label={text.phoneLabel} value={draft.phone} problem={problems.phone} onChange={set("phone")} type="tel" inputMode="tel" placeholder={text.phonePlaceholder} maxLength={20} />
        </section>
        <section className="sal-add-half sal-add-pay" aria-labelledby="sal-add-pay">
          <h3 id="sal-add-pay" className="sal-add-title">{text.payTitle}</h3>
          <Field field="monthlySalary" label={text.salaryLabel} value={draft.monthlySalary} problem={problems.monthlySalary} onChange={set("monthlySalary")} required
            inputMode="decimal" placeholder={text.salaryPlaceholder} maxLength={14} prefix="Rs" figure />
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
