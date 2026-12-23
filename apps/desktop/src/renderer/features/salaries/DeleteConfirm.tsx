import React from "react";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { formatDate } from "../../utils/dates";
import { leaseRefusalText } from "../../../shared/leaseRefusal";
import { parseEmployeeReply, salaryText, type EmployeeDetail } from "./employees";

// DELETE FOR GOOD, asked once more (owner, 23 Dec 2026: "a way to permanently delete the user"). The shared
// ConfirmDialog in its danger tone: who, their salary, joining date and how much history goes with them, that it reaches
// every computer and cannot be undone, and that Fired keeps the record instead. The main process checks the permission,
// the SALARIES lease, and logs it.

const text = copy.salaries;

export const DeleteConfirm: React.FC<{ employee: EmployeeDetail; onClose: () => void; onDeleted: (employee: EmployeeDetail) => void }> = ({ employee, onClose, onDeleted }) => {
  const api = useDesktopApi();
  const remove = async (): Promise<string | null> => {
    try {
      const parsed = parseEmployeeReply(await api.deleteEmployee(employee.id), text.notRemoved);
      if (!parsed.ok) return parsed.reason;
      onDeleted(employee);
      return null;
    } catch (error) {
      return leaseRefusalText(error) ?? text.notRemoved;
    }
  };
  return (
    <ConfirmDialog title={text.removeTitle(employee.name)} explain={text.removeExplain} warning={text.removeWarning} confirmLabel={text.removeConfirm} busyLabel={text.removing}
      facts={[
        { label: text.factSalary, value: `Rs ${salaryText(employee.monthlySalaryPaisa)}` },
        { label: text.factJoined, value: employee.joinedOn ? formatDate(employee.joinedOn) : text.notGiven },
        { label: text.factHistory, value: text.historyLines(employee.history.length) },
      ]}
      onConfirm={remove} onClose={onClose} />
  );
};
