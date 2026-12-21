import React from "react";
import { copy } from "../../config/copy";
import { LineNumberInput } from "../billing/LineNumberInput";

// The less per pair typed once for the whole cash bill (owner, 17 Dec 2026): every line takes it, and any line's less
// may be changed on its own after (useCashBillLines). In rupees, as the bill's other boxes.

interface BillLessFieldProps {
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}

const text = copy.showroomBill;

export const BillLessField: React.FC<BillLessFieldProps> = ({ value, disabled, onChange }) => (
  <div className="gp-field sr-less-field">
    <label htmlFor="sr-bill-less">{text.billLessLabel}</label>
    <LineNumberInput id="sr-bill-less" className="form-input" value={value} label={text.billLessLabel} disabled={disabled} onChange={onChange} />
  </div>
);
