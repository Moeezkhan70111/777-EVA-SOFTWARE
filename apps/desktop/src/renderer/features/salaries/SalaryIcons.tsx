import React from "react";

// Pictures for the Salaries pop-ups' menus. The same family as NavIcons and PictureIcons (Lucide shapes, ISC licence,
// 24px grid, round caps, currentColor) and decorative only: the label beside each one is what is read (R18).

const Svg = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const SALARY_ICONS = {
  // briefcase (a work already given to someone)
  work: <Svg><path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" /><rect width="20" height="14" x="2" y="6" rx="2" /></Svg>,
  // circle-plus (a new work, as typed)
  newWork: <Svg><circle cx="12" cy="12" r="10" /><path d="M8 12h8" /><path d="M12 8v8" /></Svg>,
} as const;

/** The key hanging from the Salaries lock card's top right corner, on its cord (owner, 24 Dec 2026). Decorative only. */
export const HangingKey: React.FC<{ className?: string }> = ({ className = "sal-lock-key" }) => (
  <svg className={className} viewBox="0 0 48 132" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M24 0v30" strokeWidth="2" />
    <circle cx="24" cy="40" r="10" />
    <circle cx="24" cy="68" r="14" />
    <circle cx="24" cy="68" r="5" />
    <path d="M24 82v44" />
    <path d="M24 108h9" />
    <path d="M24 119h7" />
  </svg>
);

/** A padlock in the same line as HangingKey, for the password page's bottom right corner (owner, 24 Dec 2026). Decorative only. */
export const LockMark: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 80 100" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 44V30a18 18 0 0 1 36 0v14" />
    <rect x="10" y="44" width="60" height="50" rx="9" />
    <circle cx="40" cy="64" r="6" />
    <path d="M40 70v10" />
  </svg>
);
