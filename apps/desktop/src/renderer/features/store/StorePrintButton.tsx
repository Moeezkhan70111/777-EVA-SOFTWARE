import React from "react";
import { ProgressButton, useProgress } from "../../components/shared/ProgressButton";
import { copy } from "../../config/copy";

// EVERY PRINT BUTTON IN THE STORE (owner, 24 Dec 2026: "add states in print receipts button, in every one in store: three
// states, pressed, process, success/completed"). The shared ProgressButton: it sinks when pressed, turns a ring with
// "Printing…" while the slip is made and sent, and goes green with a tick and "Printed" once the slip printer took it.
// Colours (owner, 24 Dec 2026): blue to press, yellow while printing with a bar running along its foot (no spinning
// ring), green when printed: class spb in theme.css.
// When it did not (a window opened instead, or it failed), it goes back to its label and the notice says why
// (printAndAnnounce). One press at a time: it takes no second press while printing.

interface StorePrintButtonProps {
  /** Prints, announces, and resolves true only when the slip reached the printer. */
  onPrint: () => Promise<boolean>;
  label: React.ReactNode;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}

export const StorePrintButton: React.FC<StorePrintButtonProps> = ({ onPrint, label, className = "btn btn-secondary", disabled, "aria-label": ariaLabel }) => {
  const { state, run } = useProgress();
  return (
    <ProgressButton state={state} idleLabel={label} busyLabel={copy.storeVoucherPrint.printing} doneLabel={copy.storeVoucherPrint.printed}
      className={`${className} spb`} disabled={disabled} aria-label={state === "idle" ? ariaLabel : undefined} onClick={() => void run(onPrint)} />
  );
};
