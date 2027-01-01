import React from "react";
import { ConfirmDialog } from "../../components/shared/ConfirmDialog";
import { copy } from "../../config/copy";
import { useDesktopApi } from "../../hooks/useDesktopApi";
import { formatDate } from "../../utils/dates";
import { leaseRefusalText } from "../../../shared/leaseRefusal";
import { parseEmployeeDetailReply, salaryText, type EmployeeDetail } from "./employees";

// FIRED, asked once more (owner, 23 Dec 2026: "add a fired button so the employee stops working"). The shared
// ConfirmDialog, in its danger tone: who, their salary and joining date, what happens, then Mark as fired. The main
// process checks the permission, the SALARIES lease and that they still work here.

const text = copy.salaries;

export const FireConfirm: React.FC<{ employee: EmployeeDetail; onClose: () => void; onFired: (employee: EmployeeDetail) => void }> = ({ employee, onClose, onFired }) => {
  const api = useDesktopApi();
  const fire = async (): Promise<string | null> => {
    try {
      const parsed = parseEmployeeDetailReply(await api.fireEmployee(employee.id), text.notFired);
      if (!parsed.ok) return parsed.reason;
      onFired(parsed.value);
      return null;
    } catch (error) {
      return leaseRefusalText(error) ?? text.notFired;
    }
  };
  return (
    <ConfirmDialog title={text.fireTitle(employee.name)} explain={text.fireExplain} warning={text.fireWarning} confirmLabel={text.fireConfirm} busyLabel={text.firing}
      facts={[
        { label: text.factSalary, value: `Rs ${salaryText(employee.monthlySalaryPaisa)}` },
        { label: text.factJoined, value: employee.joinedOn ? formatDate(employee.joinedOn) : text.notGiven },
      ]}
      onConfirm={fire} onClose={onClose} />
  );
};
