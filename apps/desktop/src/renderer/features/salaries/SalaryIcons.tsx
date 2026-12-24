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
