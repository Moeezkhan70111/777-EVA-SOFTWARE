import React, { useEffect, useState } from "react";
import { copy } from "../../config/copy";

// ‹ 12 › : the voucher's number, and the way to the one before or after it, or to any number typed (Enter). The book's
// order, as the old voucher walked it (Jakob). Shown beside the page title, where the voucher is named.

const words = copy.cashVoucher;

interface VoucherNumberBarProps {
  number: number;
  disabled: boolean;
  onOpen: (number: number) => void;
}

export const VoucherNumberBar: React.FC<VoucherNumberBarProps> = ({ number, disabled, onOpen }) => {
  const [typed, setTyped] = useState(String(number || ""));
  useEffect(() => setTyped(String(number || "")), [number]);
  const go = () => {
    const value = Number(typed.trim());
    if (Number.isInteger(value) && value > 0 && value !== number) onOpen(value);
  };
  return (
    <form className="cv-number" onSubmit={(event) => { event.preventDefault(); go(); }}>
      <button type="button" className="cv-number-step" aria-label={words.previous} title={words.previous} disabled={disabled || number <= 1} onClick={() => onOpen(number - 1)}>‹</button>
      <label className="sr-only" htmlFor="cv-number">{words.numberLabel}</label>
      <input id="cv-number" className="cv-number-box" inputMode="numeric" value={typed} disabled={disabled} onChange={(event) => setTyped(event.target.value)} onBlur={go} />
      <button type="button" className="cv-number-step" aria-label={words.next} title={words.next} disabled={disabled} onClick={() => onOpen(number + 1)}>›</button>
    </form>
  );
};
