import React, { useEffect, useRef } from "react";

// THE END OF A LONG LIST, WHILE MORE IS COMING: a few skeleton rows at the bottom of the table. When they scroll into
// view the next rows are drawn (useInfiniteCount), so the list goes on without pages (owner, 21 Dec 2026). Shared by
// the ledgers (R1). The first row carries a spoken "loading more" for a screen reader (R18).

/** How many skeleton rows stand in for what is still coming. */
const SKELETON_ROWS = 3;

interface LoadMoreRowsProps {
  /** The table's column count, so a skeleton row spans it. */
  columns: number;
  /** How many rows are drawn now: a new count watches again, in case the skeleton is still in view. */
  drawn: number;
  label: string;
  onMore: () => void;
}

export const LoadMoreRows: React.FC<LoadMoreRowsProps> = ({ columns, drawn, label, onMore }) => {
  const first = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    const row = first.current;
    // Without an observer (an old engine, a test) the skeleton simply stays: nothing breaks.
    if (row === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onMore();
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, [onMore, drawn]);

  return (
    <>
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <tr key={index} ref={index === 0 ? first : undefined} className="cl-more-row" data-testid={index === 0 ? "load-more-rows" : undefined}>
          <td colSpan={columns}>
            {index === 0 ? <span className="sr-only" role="status">{label}</span> : null}
            <span className="cl-skeleton cl-skeleton--row" aria-hidden="true" />
          </td>
        </tr>
      ))}
    </>
  );
};
