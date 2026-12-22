import { useCallback, useEffect, useState } from "react";

/** How many rows a long list draws at first, and how many more each time the reader reaches its end. */
export const INFINITE_STEP = 50;

/**
 * How many rows of a list are drawn (owner, 21 Dec 2026: "infinite scroll instead of pages"). The rows are already
 * read; this only keeps a long ledger from drawing thousands of rows at once (R20). Starts again from the top
 * whenever what is listed changes (resetKey).
 */
export const useInfiniteCount = (total: number, resetKey: string, step: number = INFINITE_STEP) => {
  const [count, setCount] = useState(step);
  useEffect(() => { setCount(step); }, [resetKey, step]);
  const more = useCallback(() => setCount((drawn) => drawn + step), [step]);
  return { count: Math.min(count, total), hasMore: count < total, more };
};
