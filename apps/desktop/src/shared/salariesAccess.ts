// Where Salaries may be seen (owner, 8 Dec 2026). Shared by the main process (main/salariesAccess.ts, which decides)
// and the screens (features/salaries/salariesAccess.ts, which ask).

export const SALARIES_ACCESS = {
  /** PC3: the page opens like any other. */
  OPEN: "OPEN",
  /** PC1: the page asks for the Salaries password each time it is opened. */
  PASSWORD: "PASSWORD",
  /** Every other computer: no card, and every salary read and write is refused. */
  HIDDEN: "HIDDEN",
} as const;

export type SalariesAccess = (typeof SALARIES_ACCESS)[keyof typeof SALARIES_ACCESS];

export const SALARIES_PASSWORD_MIN_LENGTH = 4;
