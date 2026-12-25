import { useEffect, useState } from "react";
import { useDesktopApi } from "../../hooks/useDesktopApi";

// The other sizes of an article's set (same article, same product group) with their NORMAL prices, for the product
// form's live B price (owner, 25 Dec 2026: the set's 7/10, 6/9 or 7/11 sets the deduction, else the highest price).
// The saved B price everywhere else comes from the data layer; this only lets the form show it while typing.

export interface SetPrice {
  size: string;
  price: number | null;
}

export const useSetPrices = (article: string, groupId: string, size: string): SetPrice[] => {
  const api = useDesktopApi();
  const [others, setOthers] = useState<SetPrice[]>([]);
  useEffect(() => {
    const wanted = article.trim().toUpperCase();
    if (!wanted) { setOthers([]); return undefined; }
    let alive = true;
    // Through a promise, so a test double with no listProducts reads as "no other sizes", not a crash.
    void Promise.resolve().then(() => api.listProducts({ search: wanted, status: "ACTIVE", pageSize: 200 }))
      .then((result) => {
        if (!alive) return;
        const set = result.rows.filter((row) => row.article.toUpperCase() === wanted && (row.groupId ?? "") === groupId && row.size !== size);
        setOthers(set.map((row) => ({ size: row.size, price: row.sellingPrice })));
      })
      .catch(() => { if (alive) setOthers([]); });
    return () => { alive = false; };
  }, [api, article, groupId, size]);
  return others;
};
