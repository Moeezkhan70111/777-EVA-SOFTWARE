import React, { useEffect, useState } from "react";

// ‹ 12 › : the voucher's number, and the way to the one before or after it, or to any number typed (Enter). The book's
// order, as the old voucher walked it (Jakob). Shown beside the page title, where the voucher is named. The Cash Voucher
// steps number by number; the Claim Voucher steps from claim to claim (onStep), past the cash vouchers between.

export interface VoucherNumberBarLabels {
  previous: string;
  next: string;
  number: string;
}

interface VoucherNumberBarProps {
  /** 0 for a voucher not saved yet: the box is empty. */
  number: number;
  disabled: boolean;
  labels: VoucherNumberBarLabels;
  onOpen: (number: number) => void;
  /** The voucher before (-1) or after (+1); left out, the number one less or one more is opened. */
  onStep?: (direction: -1 | 1) => void;
  /** Why ‹ and › are off, when they are (they stay off while typed work would be lost). */
  stepBlocked?: string | null;
}

export const VoucherNumberBar: React.FC<VoucherNumberBarProps> = ({ number, disabled, labels, onOpen, onStep, stepBlocked }) => {
  const [typed, setTyped] = useState(String(number || ""));
  useEffect(() => setTyped(String(number || "")), [number]);
  const go = () => {
    const value = Number(typed.trim());
    if (Number.isInteger(value) && value > 0 && value !== number) onOpen(value);
  };
  const step = (direction: -1 | 1) => (onStep ? onStep(direction) : onOpen(number + direction));
  const stepOff = disabled || Boolean(stepBlocked);
  return (
    <form className="cv-number" onSubmit={(event) => { event.preventDefault(); go(); }}>
      <button type="button" className="cv-number-step" aria-label={labels.previous} title={stepBlocked ?? labels.previous}
        disabled={stepOff || (!onStep && number <= 1)} onClick={() => step(-1)}>‹</button>
      <label className="sr-only" htmlFor="cv-number">{labels.number}</label>
      <input id="cv-number" className="cv-number-box" inputMode="numeric" value={typed} disabled={disabled} onChange={(event) => setTyped(event.target.value)} onBlur={go} />
      <button type="button" className="cv-number-step" aria-label={labels.next} title={stepBlocked ?? labels.next} disabled={stepOff} onClick={() => step(1)}>›</button>
    </form>
  );
};
