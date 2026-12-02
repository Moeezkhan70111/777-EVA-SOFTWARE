import React from "react";

// THE "EXPORT PDF" BUTTON, one for every PDF download (R1): Daily Production, Carton Stock, Upper Stock. A quiet
// secondary action: white, a grey-blue border, a blue download icon and the words (owner, 16 Nov 2026). While its PDF
// is being made it says so to a screen reader (aria-busy); while any PDF is being made, it waits (disabled).

interface PdfDownloadButtonProps {
  label: string;
  /** A fuller name for a screen reader, starting with the words on screen. */
  ariaLabel?: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  /** "btn btn-secondary" beside other controls; "btn btn-ghost btn-sm" inside a section heading. */
  className?: string;
}

export const PdfDownloadButton: React.FC<PdfDownloadButtonProps> = ({ label, ariaLabel, busy, disabled, onClick, className = "btn btn-secondary" }) => (
  <button type="button" className={`${className} pd-pdf-button`} disabled={disabled} aria-label={ariaLabel} aria-busy={busy} onClick={onClick}>
    <svg className="pd-pdf-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 14.5V16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-1.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
    {label}
  </button>
);
